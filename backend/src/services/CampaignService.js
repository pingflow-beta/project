const { MessageMedia } = require('whatsapp-web.js');
const { v4: uuidv4 } = require('uuid');
const fs = require('fs');

const CampaignRepository = require('../repositories/CampaignRepository');
const ProfileRepository  = require('../repositories/ProfileRepository');
const WhatsAppService    = require('./WhatsAppService');
const SocketManager      = require('../sockets/SocketManager');
const { uploadToR2 }     = require('../config/r2');

// ─────────────────────────────────────────────────────────────────────────────
// SUBMISSION SAGA STEPS
//
// The V2 campaign submission follows a Saga pattern (compensating transactions)
// because Supabase's JS client does not support multi-statement transactions.
//
// Steps and their compensations:
//
//  Step 1: createCampaignDraft()
//    Compensation: deleteDraft(campaignId)
//
//  Step 2: bulkInsertContacts()
//    Compensation: deleteDraft(campaignId)  ← cascade deletes contacts
//
//  Step 3: reserveCredits()  [transitions draft → queued]
//    Compensation: deleteDraft(campaignId)  ← credits returned by RPC on failure
//    [On RPC success: credits are held. On RPC failure: no credits were taken.]
//
//  Step 4: execute() [queued → running → completed/partially_completed/failed]
//    Compensation: refundPendingCredits() + transitionStatus('failed'/'cancelled')
//
// If a crash occurs after Step 3 (status = 'queued'), the boot-time recovery
// scanner calls recoverOrphanedCampaigns(), which re-enters at Step 4.
// ─────────────────────────────────────────────────────────────────────────────

const HEARTBEAT_INTERVAL_MS = 15000; // Update heartbeat every 15s during execution
const PROCESSING_OWNER      = `${require('os').hostname()}:${process.pid}`;

class CampaignService {

  // ═══════════════════════════════════════════════════════════════════════════
  // PUBLIC: V2 SUBMISSION ENTRY POINT
  // ═══════════════════════════════════════════════════════════════════════════

  /**
   * Submit a campaign using the V2 lifecycle:
   *   draft → bulk contacts → reserve credits → queued → running → complete
   *
   * Returns immediately after transitioning to 'queued'.
   * Execution runs asynchronously after HTTP response is sent.
   *
   * Idempotency: If idempotencyKey is provided and matches an existing
   * campaign in a non-draft state, returns that campaign immediately
   * without re-executing.
   *
   * @param {object} params
   * @param {string}   params.clerkProfileId  - Clerk user ID (for session lookup)
   * @param {string}   params.profileUuid     - DB profile UUID
   * @param {string}   params.sessionId       - WhatsApp session name
   * @param {string}   params.campaignName
   * @param {string}   params.message
   * @param {Array}    params.contacts        - [{number, name?}]
   * @param {string}   [params.mediaUrl]      - Pre-uploaded R2 URL
   * @param {string}   [params.uploadedFilePath]  - Local temp file path (if uploaded)
   * @param {string}   [params.uploadedFileName]
   * @param {string}   [params.uploadedFileMime]
   * @param {string}   [params.idempotencyKey]
   *
   * @returns {Promise<{campaignId: string, status: string, idempotent: boolean}>}
   * @throws  {Error} with .code property for known rejection reasons:
   *   'SESSION_NOT_READY' | 'INSUFFICIENT_CREDITS' | 'NO_CONTACTS' | 'RESERVATION_FAILED'
   */
  async submitCampaign({
    clerkProfileId,
    profileUuid,
    sessionId,
    campaignName,
    message,
    contacts,
    mediaUrl          = null,
    uploadedFilePath  = null,
    uploadedFileName  = null,
    uploadedFileMime  = null,
    idempotencyKey    = null,
  }) {
    // ── Guard: contacts must be non-empty ──────────────────────────
    if (!contacts || contacts.length === 0) {
      const e = new Error('No contacts provided.');
      e.code = 'NO_CONTACTS';
      throw e;
    }

    // ── Guard: session must be ready ───────────────────────────────
    if (!WhatsAppService.isReady(sessionId)) {
      const e = new Error('WhatsApp session is not ready. Please wait and try again.');
      e.code = 'SESSION_NOT_READY';
      throw e;
    }

    // ── Guard: sufficient credits ──────────────────────────────────
    // Re-fetch profile for fresh credit balance (avoids stale reads)
    const profile = await ProfileRepository.getOrCreateProfile(clerkProfileId, 50);
    
    // ── Policy Enforcement: Validate Constraints ──────────────────
    const PolicyResolver = require('./PolicyResolver');
    const policy = await PolicyResolver.resolveOperationalPolicy(profile.id);
    
    await PolicyResolver.validateCampaignCapacity(profile.id, policy);

    // Apply Watermark if required by policy
    let finalMessage = message;
    if (policy.watermarkEnforced) {
      finalMessage = `${message}\n\n*Sent using PingFlow* - https://pingflow.in`;
    }

    const availableCredits = profile.monthly_credits + profile.topup_credits;
    let isPartial = false;
    let originalContactCount = contacts.length;

    if (availableCredits < contacts.length) {
      if (availableCredits === 0) {
        const e = new Error(
          `Insufficient credits. You need ${contacts.length} but have 0.`
        );
        e.code = 'INSUFFICIENT_CREDITS';
        throw e;
      }
      // Truncate contacts to available credits
      contacts = contacts.slice(0, availableCredits);
      isPartial = true;
    }

    // ── Idempotency: return existing campaign if key matches ────────
    if (idempotencyKey) {
      const existing = await this._findByIdempotencyKey(idempotencyKey);
      if (existing) {
        console.log(`♻️ Idempotent submission [key=${idempotencyKey}]: returning campaign ${existing.id}`);
        // If it was queued but never executed (crash recovery case), re-execute
        if (existing.status === 'queued') {
          console.log(`♻️ [${existing.id}] Enqueuing idempotent campaign to BullMQ...`);
          const { enqueueCampaign } = require('../queues/campaignQueue');
          enqueueCampaign({
            campaignId: existing.id,
            profileId: profile.id,
            clerkId: clerkProfileId,
            sessionId: sessionId,
            message: finalMessage,
            mediaUrl: existing.media_url,
            priority: policy.queuePriority
          }).catch(err => console.error(`Failed to enqueue idempotent campaign ${existing.id}:`, err));
        }
        return { campaignId: existing.id, status: existing.status, idempotent: true };
      }
    }

    // ── Generate idempotency key if not provided ───────────────────
    const iKey = idempotencyKey || uuidv4();

    // ── SAGA STEP 1: Create draft campaign record ──────────────────
    let campaign;
    try {
      campaign = await CampaignRepository.createCampaignDraft({
        profileId:      profile.id,
        name:           campaignName || `Campaign ${new Date().toLocaleTimeString()}`,
        messageBody:    finalMessage,
        totalContacts:  contacts.length,
        sessionName:    sessionId,
        mediaUrl:       mediaUrl,
        mediaType:      uploadedFileMime ? uploadedFileMime.split('/')[0] : null,
        delayMs:        120000,
        idempotencyKey: iKey,
      });
    } catch (err) {
      // If idempotency collision, return existing (race between two concurrent requests)
      if (err.code === '23505' || campaign?._idempotent) {
        const existing = await this._findByIdempotencyKey(iKey);
        if (existing) {
          return { campaignId: existing.id, status: existing.status, idempotent: true };
        }
      }
      throw err;
    }

    const campaignId = campaign.id;
    console.log(`📋 [${campaignId}] Draft created. Contacts: ${contacts.length}`);

    // ── SAGA STEP 2: Bulk-insert all contacts as 'pending' ─────────
    try {
      await CampaignRepository.bulkInsertContacts(campaignId, contacts);
      console.log(`📋 [${campaignId}] ${contacts.length} contacts pre-loaded as pending.`);
    } catch (err) {
      console.error(`[${campaignId}] bulkInsertContacts failed:`, err.message);
      // Compensation: delete the orphaned draft
      await this._deleteDraft(campaignId);
      throw new Error(`Failed to load contact list: ${err.message}`);
    }

    // ── Handle media upload before reserving credits ───────────────
    // Upload to R2 now so the final URL is stored in the campaign record.
    // Must happen BEFORE reservation so we can store media_url on the record.
    if (uploadedFilePath) {
      try {
        const publicUrl = await uploadToR2(uploadedFilePath, uploadedFileName, uploadedFileMime);
        mediaUrl = publicUrl;
        // Store on campaign record for worker access after reservation
        await this._updateCampaignMediaUrl(campaignId, publicUrl, uploadedFileMime.split('/')[0]);
        console.log(`☁️ [${campaignId}] Media uploaded to R2: ${publicUrl}`);
      } catch (err) {
        console.error(`[${campaignId}] R2 upload failed:`, err.message);
        // Non-fatal: campaign can proceed without media
      } finally {
        try { fs.unlinkSync(uploadedFilePath); } catch (_) {}
      }
    }

    // ── SAGA STEP 3: Reserve credits atomically ────────────────────
    // This is the financial commitment point.
    // After this succeeds: credits_reserved = contacts.length, status = 'queued'.
    // If this fails: no credits were taken, we compensate by deleting the draft.
    const reserved = await CampaignRepository.reserveCredits(profile.id, campaignId, contacts.length);
    if (!reserved) {
      console.error(`[${campaignId}] reserveCredits failed — cleaning up draft.`);
      await this._deleteDraft(campaignId);
      const e = new Error('Credit reservation failed. Please check your balance and try again.');
      e.code = 'RESERVATION_FAILED';
      throw e;
    }

    console.log(`💰 [${campaignId}] ${contacts.length} credits reserved. Status → queued.`);

    // ── SAGA STEP 4: Submit to Durable Background Queue ────────────
    console.log(`[${campaignId}] Enqueuing to BullMQ campaignQueue...`);
    const { enqueueCampaign } = require('../queues/campaignQueue');
    await enqueueCampaign({
      campaignId,
      profileId: profile.id,
      clerkId: clerkProfileId,
      sessionId,
      message: finalMessage,
      mediaUrl,
      priority: policy.queuePriority
    });

    const responsePayload = { campaignId, status: 'queued', idempotent: false };
    if (isPartial) {
      responsePayload.warning = 'PARTIAL_SUCCESS_DUE_TO_CREDITS';
      responsePayload.message = `Processed ${availableCredits} contacts. Remaining ${originalContactCount - availableCredits} were skipped due to insufficient credits. Please topup or upgrade your plan.`;
    }
    return responsePayload;
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // PUBLIC: BOOT-TIME CRASH RECOVERY
  // ═══════════════════════════════════════════════════════════════════════════

  /**
   * Scan for orphaned campaigns after a server restart and re-execute them.
   *
   * Called once during server bootstrap BEFORE accepting HTTP traffic.
   *
   * Handles two cases:
   *   1. status = 'queued'  → credits reserved, job never started → re-execute
   *   2. status = 'running' → job was mid-execution → transition to 'paused',
   *      then attempt to resume if session is available
   *
   * @returns {Promise<void>}
   */
  async recoverOrphanedCampaigns() {
    console.log('🔍 Scanning for orphaned campaigns...');

    // Wait for WhatsApp sessions to auto-load and become ready before re-queuing
    await new Promise(r => setTimeout(r, 10000));

    const supabase = require('../config/supabase');

    // Case 1: Queued campaigns — re-queue only if they have actual pending contacts
    const queued = await CampaignRepository.getQueuedCampaigns().catch(() => []);
    for (const campaign of queued) {
      try {
        // VALIDATION: count actual pending contacts before re-queuing
        // If contacts are gone (stale campaign), auto-close instead of crashing the worker
        const { count } = await supabase
          .from('campaign_contacts')
          .select('id', { count: 'exact', head: true })
          .eq('campaign_id', campaign.id)
          .eq('status', 'pending');

        const pendingCount = count || 0;

        if (pendingCount === 0) {
          // No work to do — close the campaign gracefully
          const finalStatus = (campaign.total_contacts || 0) > 0 ? 'completed' : 'failed';
          console.log(`🧹 [Recovery] Campaign ${campaign.id} has 0 pending contacts. Auto-closing as '${finalStatus}'.`);
          await supabase
            .from('campaigns')
            .update({ status: finalStatus, completed_at: new Date().toISOString() })
            .eq('id', campaign.id);
          continue;
        }

        // Extract Clerk user ID from session_name (format: "user_<clerkId>_<timestamp>")
        const sessionName = campaign.session_name || '';
        const parts = sessionName.split('_');
        const clerkId = parts.length > 2 ? parts.slice(0, -1).join('_') : sessionName;

        console.log(`♻️ [Recovery] Campaign ${campaign.id} has ${pendingCount} pending contacts. Re-queuing (session: ${sessionName})...`);
        const { enqueueCampaign } = require('../queues/campaignQueue');
        await enqueueCampaign({
          campaignId: campaign.id,
          profileId: campaign.profile_id,
          clerkId: clerkId,
          sessionId: sessionName,
          message: campaign.message_body,
          mediaUrl: campaign.media_url,
        }).catch(err => console.error(`❌ [Recovery] Failed to enqueue campaign ${campaign.id}:`, err.message));

      } catch (err) {
        console.error(`❌ [Recovery] Error processing queued campaign ${campaign.id}:`, err.message);
      }
    }

    // Case 2: Running/paused campaigns abandoned mid-execution
    const stale = await CampaignRepository.getCampaignRecoveryCandidates(2).catch(() => []);
    for (const campaign of stale) {
      try {
        const { count } = await supabase
          .from('campaign_contacts')
          .select('id', { count: 'exact', head: true })
          .eq('campaign_id', campaign.id)
          .eq('status', 'pending');

        const pendingCount = count || 0;

        if (pendingCount > 0 && campaign.sent_count > 0) {
          // Partial progress with work remaining — pause and await session reconnect
          await CampaignRepository.transitionStatus(campaign.id, campaign.status, 'paused', {
            failure_reason: 'Server restart — paused, awaiting session reconnect to resume.'
          }).catch(() => {});
          console.log(`⏸️ [Recovery] Campaign ${campaign.id} paused (${campaign.sent_count} sent, ${pendingCount} remaining).`);
        } else if (pendingCount === 0) {
          // Nothing left to send — finalize it
          const finalStatus = campaign.sent_count > 0 ? 'completed' : 'failed';
          await supabase
            .from('campaigns')
            .update({ status: finalStatus, completed_at: new Date().toISOString() })
            .eq('id', campaign.id);
          console.log(`✅ [Recovery] Campaign ${campaign.id} auto-closed as '${finalStatus}'.`);
        } else {
          // Zero sent AND has pending contacts — server crashed at very start, refund all
          await this._failCampaign(campaign.id, campaign.profile_id, campaign.credits_reserved,
            'Server crashed before any messages were sent. Full refund issued.', campaign.status);
          console.log(`💰 [Recovery] Campaign ${campaign.id} failed with full refund (0 sent).`);
        }
      } catch (err) {
        console.error(`❌ [Recovery] Error processing stale campaign ${campaign.id}:`, err.message);
      }
    }

    console.log('✅ Campaign recovery scan complete.');
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // Execution engine has been fully migrated to BullMQ (CampaignWorker.js).
  // ═══════════════════════════════════════════════════════════════════════════

  // ═══════════════════════════════════════════════════════════════════════════
  // PUBLIC: CANCELLATION
  // ═══════════════════════════════════════════════════════════════════════════

  /** In-memory cancellation flag set — keyed by campaignId */
  get _cancelFlags() {
    if (!this.__cancelFlags) this.__cancelFlags = new Set();
    return this.__cancelFlags;
  }

  /**
   * Signal a running campaign to stop after the current contact finishes.
   * Safe to call multiple times (idempotent).
   * @param {string} campaignId
   */
  requestCancellation(campaignId) {
    this._cancelFlags.add(campaignId);
    console.log(`🛑 Cancellation requested for campaign ${campaignId}`);
  }

  _isCancelled(campaignId) {
    return this._cancelFlags.has(campaignId);
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // PRIVATE: HELPERS
  // ═══════════════════════════════════════════════════════════════════════════

  _personalize(message, contactName, fallback = '') {
    return message.replace(/{name}/g, contactName || fallback);
  }

  /**
   * Find an existing campaign by idempotency key.
   * @param {string} key
   * @returns {Promise<object|null>}
   */
  async _findByIdempotencyKey(key) {
    const supabase = require('../config/supabase');
    const { data } = await supabase
      .from('campaigns')
      .select('*')
      .eq('idempotency_key', key)
      .maybeSingle();
    return data || null;
  }

  /**
   * Update media URL on an existing campaign record.
   */
  async _updateCampaignMediaUrl(campaignId, mediaUrl, mediaType) {
    const supabase = require('../config/supabase');
    await supabase
      .from('campaigns')
      .update({ media_url: mediaUrl, media_type: mediaType })
      .eq('id', campaignId);
  }

  /**
   * Delete an orphaned draft campaign (and cascade-delete its contacts).
   * @param {string} campaignId
   */
  async _deleteDraft(campaignId) {
    const supabase = require('../config/supabase');
    await supabase
      .from('campaigns')
      .delete()
      .eq('id', campaignId)
      .in('status', ['draft']); // Safety guard: only delete drafts
    console.log(`🗑️ [${campaignId}] Orphaned draft deleted.`);
  }

  /**
   * Transition a campaign to 'failed' and issue a full credit refund.
   * @param {string} campaignId
   * @param {string} profileId   - Profile UUID
   * @param {number} refundAmount
   * @param {string} reason
   * @param {string} fromStatus
   */
  async _failCampaign(campaignId, profileId, refundAmount, reason, fromStatus = 'running') {
    await CampaignRepository.transitionStatus(campaignId, fromStatus, 'failed', {
      failure_reason: reason
    }).catch(() => {});

    if (refundAmount > 0) {
      await CampaignRepository.refundCredits(
        profileId, campaignId, refundAmount,
        reason, `fail:${campaignId}`
      ).catch(() => {});
    }
  }

  _sleep(ms) {
    return new Promise(r => setTimeout(r, ms));
  }
}

module.exports = new CampaignService();
