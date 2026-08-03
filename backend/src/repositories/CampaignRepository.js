const supabase = require('../config/supabase');

// ─────────────────────────────────────────────────────────────────────────────
// TRANSITION RULES
// Source of truth for all valid campaign state transitions.
// Any code that changes campaign status MUST go through assertValidTransition().
//
// Terminal states (COMPLETED, PARTIALLY_COMPLETED, FAILED, CANCELLED) are
// immutable — no transition out of them is ever permitted.
// ─────────────────────────────────────────────────────────────────────────────
const VALID_TRANSITIONS = {
  draft:               ['queued'],
  pending:             ['queued', 'running', 'failed'],  // legacy V1 compat
  queued:              ['running', 'cancelled', 'failed'],
  running:             ['paused', 'completed', 'partially_completed', 'failed', 'cancelled'],
  paused:              ['running', 'cancelled'],
  // Terminal states — no outbound transitions allowed
  completed:           [],
  partially_completed: [],
  failed:              [],
  cancelled:           [],
};

// Human-readable labels used in error messages
const TERMINAL_STATES = new Set([
  'completed', 'partially_completed', 'failed', 'cancelled'
]);

class CampaignRepository {

  // ═══════════════════════════════════════════════════════════════════════════
  // V1 METHODS — PRESERVED EXACTLY, NO CHANGES
  // ═══════════════════════════════════════════════════════════════════════════

  /**
   * Fetch all campaigns for a profile UUID.
   * @param {string} profileId - The profile UUID
   * @returns {Promise<array>}
   */
  async getCampaignsByProfileId(profileId) {
    const { data, error } = await supabase
      .from('campaigns')
      .select('*')
      .eq('profile_id', profileId)
      .order('created_at', { ascending: false });

    if (error) {
      console.error(`Error fetching campaigns for profile UUID ${profileId}:`, error.message);
      throw error;
    }
    return data || [];
  }

  /**
   * Fetch a single campaign by ID.
   * @param {string} id - Campaign UUID
   * @returns {Promise<object|null>}
   */
  async getCampaignById(id) {
    const { data, error } = await supabase
      .from('campaigns')
      .select('*')
      .eq('id', id)
      .maybeSingle();

    if (error) {
      console.error(`Error fetching campaign details for ID ${id}:`, error.message);
      throw error;
    }
    return data;
  }

  /**
   * Fetch all campaign contact dispatches for a specific campaign ID.
   * @param {string} campaignId - Campaign UUID
   * @returns {Promise<array>}
   */
  async getCampaignContacts(campaignId) {
    const { data, error } = await supabase
      .from('campaign_contacts')
      .select('*')
      .eq('campaign_id', campaignId);

    if (error) {
      console.error(`Error fetching contacts for campaign ID ${campaignId}:`, error.message);
      throw error;
    }
    return data || [];
  }

  /**
   * Insert a new campaign record.
   * V1 behavior preserved: status starts as 'running' for backward compatibility
   * with the existing in-process execution loop.
   * @param {object} campaignData
   * @returns {Promise<object>}
   */
  async createCampaign({ profileId, name, messageBody, totalContacts }) {
    const { data, error } = await supabase
      .from('campaigns')
      .insert({
        profile_id: profileId,
        name,
        message_body: messageBody,
        total_contacts: totalContacts,
        status: 'running',
        started_at: new Date().toISOString()
      })
      .select()
      .single();

    if (error) {
      console.error('Error inserting new campaign record:', error.message);
      throw error;
    }
    return data;
  }

  /**
   * Insert an individual campaign contact log row.
   * V1 method — used by the existing in-process execution loop.
   * @param {object} contactData
   * @returns {Promise<void>}
   */
  async insertCampaignContact({ campaignId, phoneNumber, status, sentAt = null }) {
    const { error } = await supabase
      .from('campaign_contacts')
      .insert({
        campaign_id: campaignId,
        phone_number: phoneNumber,
        status,
        sent_at: sentAt
      });

    if (error) {
      console.error(`Error logging campaign contact dispatch for campaign ${campaignId}:`, error.message);
      throw error;
    }
  }

  /**
   * Update the final counters and state of a campaign upon completion.
   * V1 method — used by the existing in-process execution loop.
   * @param {string} campaignId - Campaign UUID
   * @param {object} updateData
   * @returns {Promise<void>}
   */
  async updateCampaignCompletion(campaignId, { sentCount, failedCount }) {
    const { error } = await supabase
      .from('campaigns')
      .update({
        status: 'completed',
        completed_at: new Date().toISOString(),
        sent_count: sentCount,
        failed_count: failedCount
      })
      .eq('id', campaignId);

    if (error) {
      console.error(`Error updating campaign completion status for campaign ${campaignId}:`, error.message);
      throw error;
    }
  }

  async countSentMessagesByProfileId(profileId) {
    // V2 Optimization: Aggregate sent_count directly from campaigns
    // Avoids massive COUNT(*) operations across the contacts table
    const { data, error } = await supabase
      .from('campaigns')
      .select('sent_count')
      .eq('profile_id', profileId);

    if (error) {
      console.error(`Error counting sent messages for profile UUID ${profileId}:`, error.message);
      throw error;
    }

    const totalSent = data.reduce((sum, row) => sum + (row.sent_count || 0), 0);
    return totalSent;
  }

  /**
   * Count active running campaigns for a specific profile UUID.
   * @param {string} profileId
   * @returns {Promise<number>}
   */
  async countActiveCampaignsByProfileId(profileId) {
    const { count, error } = await supabase
      .from('campaigns')
      .select('*', { count: 'exact', head: true })
      .eq('profile_id', profileId)
      .eq('status', 'running');

    if (error) {
      console.error(`Error counting active campaigns for profile UUID ${profileId}:`, error.message);
      throw error;
    }
    return count || 0;
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // V2 METHODS — FINANCIAL RESERVATION MODEL
  // ═══════════════════════════════════════════════════════════════════════════

  /**
   * [V2] Reserve credits upfront for a campaign using the atomic DB RPC.
   *
   * Wraps reserve_campaign_credits() which:
   *   - Acquires a FOR UPDATE row lock on profiles to prevent double-spend
   *   - Deducts p_amount from profile.credits immediately
   *   - Sets campaign.credits_reserved = p_amount
   *   - Transitions campaign status to 'queued'
   *   - Writes a 'reservation' audit entry to credit_transactions
   *   - Is idempotent: calling twice for the same campaign_id is a no-op
   *
   * @param {string} profileId  - Profile UUID (NOT Clerk ID)
   * @param {string} campaignId - Campaign UUID
   * @param {number} amount     - Number of credits to reserve (= contact count)
   * @returns {Promise<boolean>} true = reserved, false = insufficient credits
   */
  async reserveCredits(profileId, campaignId, amount) {
    if (amount <= 0) return true; // Nothing to reserve

    const { data: success, error } = await supabase.rpc('reserve_campaign_credits', {
      p_profile_id:  profileId,
      p_campaign_id: campaignId,
      p_amount:      amount
    });

    if (error) {
      console.error(`reserveCredits RPC failed [campaign=${campaignId}]:`, error.message);
      return false;
    }

    return !!success;
  }

  /**
   * [V2] Refund reserved credits back to a profile's spendable balance.
   *
   * Wraps refund_campaign_credits() which:
   *   - Adds p_amount back to profile.credits
   *   - Increments campaign.credits_refunded
   *   - Writes a 'refund' audit entry to credit_transactions
   *   - Is idempotent via p_reasonKey: duplicate calls with same key are no-ops
   *
   * Use cases:
   *   - Contact send failed (refund 1 credit, reasonKey = 'contact:{contactId}')
   *   - Campaign cancelled (refund all pending credits, reasonKey = 'cancel:{campaignId}')
   *   - Campaign failed before any sends (full refund, reasonKey = 'fail:{campaignId}')
   *
   * @param {string} profileId  - Profile UUID
   * @param {string} campaignId - Campaign UUID
   * @param {number} amount     - Credits to return
   * @param {string} reason     - Human-readable description for audit trail
   * @param {string} reasonKey  - Unique key for idempotency (prevents double-refund)
   * @returns {Promise<boolean>}
   */
  async refundCredits(profileId, campaignId, amount, reason = 'Campaign refund', reasonKey = null) {
    if (amount <= 0) return true; // Nothing to refund

    const { data: success, error } = await supabase.rpc('refund_campaign_credits', {
      p_profile_id:  profileId,
      p_campaign_id: campaignId,
      p_amount:      amount,
      p_reason:      reason,
      p_reason_key:  reasonKey
    });

    if (error) {
      console.error(`refundCredits RPC failed [campaign=${campaignId}]:`, error.message);
      return false;
    }

    return !!success;
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // V2 METHODS — BULK CONTACT MANAGEMENT
  // ═══════════════════════════════════════════════════════════════════════════

  /**
   * [V2] Pre-insert all contacts for a campaign as 'pending' before execution begins.
   *
   * This is the queue-readiness pattern: all contacts exist as DB rows BEFORE
   * any message is sent. Workers then query getPendingContacts() to fetch their
   * work units. This makes execution idempotent — a crashed worker re-starts
   * from the first 'pending' row, not from an in-memory array position.
   *
   * Duplicate guard: ON CONFLICT (campaign_id, phone_number) DO NOTHING
   * ensures calling this twice for the same campaign is safe.
   *
   * @param {string} campaignId - Campaign UUID
   * @param {Array<{number: string, name?: string}>} contacts - Contact list from spreadsheet
   * @returns {Promise<number>} Count of rows actually inserted
   */
  async bulkInsertContacts(campaignId, contacts) {
    if (!contacts || contacts.length === 0) return 0;

    // Deduplicate contacts by clean phone number in-memory to prevent
    // single-transaction unique constraint violations (idx_contacts_dedup_guard).
    const seenNumbers = new Set();
    const rows = [];
    
    for (const c of contacts) {
      const cleanNum = String(c.number).replace(/\D/g, '');
      if (!cleanNum || seenNumbers.has(cleanNum)) continue;
      seenNumbers.add(cleanNum);
      
      rows.push({
        campaign_id:  campaignId,
        phone_number: cleanNum,
        contact_name: c.name || null,
        status:       'pending'
      });
    }

    if (rows.length === 0) return 0;

    // Process in batches of 500 to avoid Supabase request size limits
    const BATCH_SIZE = 500;
    let totalInserted = 0;

    for (let i = 0; i < rows.length; i += BATCH_SIZE) {
      const batch = rows.slice(i, i + BATCH_SIZE);
      const { error, count } = await supabase
        .from('campaign_contacts')
        .insert(batch, { count: 'exact', ignoreDuplicates: true });

      if (error) {
        console.error(`bulkInsertContacts batch error [campaign=${campaignId}]:`, error.message);
        throw error;
      }
      totalInserted += (count || batch.length);
    }

    return totalInserted;
  }

  /**
   * [V2] Fetch the next batch of pending contacts for a campaign.
   *
   * Workers call this to get their work units. Uses idx_contacts_pending_worker
   * (campaign_id, created_at WHERE status='pending') for efficient queries.
   * Ordering by created_at guarantees deterministic resume order after crashes.
   *
   * Idempotency: Already-sent contacts are never returned (status != 'pending').
   *
   * @param {string} campaignId - Campaign UUID
   * @param {number} limit      - Max contacts to fetch per batch (default 50)
   * @returns {Promise<array>}
   */
  async getPendingContacts(campaignId, limit = 50) {
    const { data, error } = await supabase
      .from('campaign_contacts')
      .select('*')
      .eq('campaign_id', campaignId)
      .eq('status', 'pending')
      .order('created_at', { ascending: true })
      .limit(limit);

    if (error) {
      console.error(`getPendingContacts failed [campaign=${campaignId}]:`, error.message);
      throw error;
    }
    return data || [];
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // V2 METHODS — CONTACT STATUS MUTATIONS (Worker-safe, idempotent)
  // ═══════════════════════════════════════════════════════════════════════════

  /**
   * [V2] Mark a contact as successfully sent.
   *
   * Idempotent: If the contact is already 'sent', this is a no-op (returns
   * without error). Workers can safely call this after a retry without
   * double-crediting or corrupting the sent_count.
   *
   * Also increments the parent campaign's sent_count and contacts_processed.
   *
   * @param {string} contactId  - campaign_contacts UUID
   * @param {string} campaignId - Parent campaign UUID (for counter increment)
   * @returns {Promise<boolean>} true if marked sent, false if already terminal
   */
  async markContactSent(contactId, campaignId) {
    const { data: success, error } = await supabase.rpc('mark_contact_sent_atomic', {
      p_contact_id: contactId,
      p_campaign_id: campaignId
    });

    if (error) {
      console.error(`markContactSent failed [contact=${contactId}]:`, error.message);
      throw error;
    }

    return !!success;
  }

  /**
   * [V2] Mark a contact as failed after all retries are exhausted.
   *
   * Idempotent: If already 'failed', returns true without modifying.
   * Increments retry_count on transient failures (not yet exhausted).
   *
   * @param {string} contactId    - campaign_contacts UUID
   * @param {string} errorMessage - Error description for audit trail
   * @param {boolean} isRetriable - If true, increments retry_count instead of failing
   * @param {Date|null} nextRetryAt - When to retry (null = terminal failure)
   * @returns {Promise<boolean>}
   */
  async markContactFailed(contactId, errorMessage = 'Unknown error', isRetriable = false, nextRetryAt = null) {
    const { data: existing, error: fetchErr } = await supabase
      .from('campaign_contacts')
      .select('status, retry_count')
      .eq('id', contactId)
      .maybeSingle();

    if (fetchErr) throw fetchErr;
    if (!existing) return false;

    // Already in terminal state — no-op
    if (existing.status === 'sent' || existing.status === 'failed' || existing.status === 'skipped') {
      return true;
    }

    if (isRetriable && nextRetryAt) {
      // Transient failure — schedule retry, keep status as 'pending'
      const { error } = await supabase
        .from('campaign_contacts')
        .update({
          retry_count:   (existing.retry_count || 0) + 1,
          next_retry_at: nextRetryAt.toISOString(),
          error_message: errorMessage
        })
        .eq('id', contactId);

      if (error) throw error;
    } else {
      // Terminal failure — mark as failed
      const { error } = await supabase
        .from('campaign_contacts')
        .update({
          status:        'failed',
          error_message: errorMessage,
          failed_at:     new Date().toISOString(),
          retry_count:   (existing.retry_count || 0) + 1
        })
        .eq('id', contactId);

      if (error) {
        console.error(`markContactFailed failed [contact=${contactId}]:`, error.message);
        throw error;
      }
    }

    return true;
  }

  /**
   * [V2] Mark all pending contacts for a campaign as 'skipped'.
   * Used during cancellation to close out the contact list cleanly.
   * @param {string} campaignId
   * @returns {Promise<number>} Count of rows updated
   */
  async skipPendingContacts(campaignId) {
    const { error, count } = await supabase
      .from('campaign_contacts')
      .update({ status: 'skipped' }, { count: 'exact' })
      .eq('campaign_id', campaignId)
      .eq('status', 'pending');

    if (error) {
      console.error(`skipPendingContacts failed [campaign=${campaignId}]:`, error.message);
      throw error;
    }
    return count || 0;
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // V2 METHODS — STATE MACHINE
  // ═══════════════════════════════════════════════════════════════════════════

  /**
   * [V2] Assert that a state transition is valid according to VALID_TRANSITIONS.
   *
   * Throws a descriptive Error if:
   *   - fromStatus is not a known state
   *   - toStatus is not in fromStatus's allowed set
   *   - fromStatus is a terminal state (no outbound transitions)
   *
   * This is called internally by transitionStatus() and can be called
   * by any controller before performing a status mutation.
   *
   * @param {string} fromStatus
   * @param {string} toStatus
   * @throws {Error} if the transition is invalid
   */
  assertValidTransition(fromStatus, toStatus) {
    const allowed = VALID_TRANSITIONS[fromStatus];

    if (allowed === undefined) {
      throw new Error(
        `Invalid campaign status: '${fromStatus}'. ` +
        `Known states: ${Object.keys(VALID_TRANSITIONS).join(', ')}`
      );
    }

    if (TERMINAL_STATES.has(fromStatus)) {
      throw new Error(
        `Cannot transition from terminal state '${fromStatus}'. ` +
        `Terminal states are immutable.`
      );
    }

    if (!allowed.includes(toStatus)) {
      throw new Error(
        `Invalid transition: '${fromStatus}' → '${toStatus}'. ` +
        `Allowed from '${fromStatus}': [${allowed.join(', ') || 'none'}]`
      );
    }
  }

  /**
   * [V2] Atomically transition a campaign's status with guard validation.
   *
   * Safety properties:
   *   1. Validates transition via assertValidTransition() before touching DB
   *   2. Uses conditional UPDATE (WHERE status = fromStatus) to prevent
   *      concurrent workers from applying the same transition twice
   *   3. Returns false (not an error) if the row's current status no longer
   *      matches fromStatus — indicates another worker already transitioned it
   *
   * @param {string} campaignId
   * @param {string} fromStatus - Expected current status (optimistic concurrency)
   * @param {string} toStatus   - Desired new status
   * @param {object} extraFields - Additional columns to update alongside status
   * @returns {Promise<boolean>} true = transitioned, false = precondition failed
   * @throws {Error} if transition is structurally invalid
   */
  async transitionStatus(campaignId, fromStatus, toStatus, extraFields = {}) {
    // Validate before touching the DB
    this.assertValidTransition(fromStatus, toStatus);

    const updatePayload = {
      status: toStatus,
      ...extraFields
    };

    // Append terminal timestamps automatically
    if (toStatus === 'completed' || toStatus === 'partially_completed') {
      updatePayload.completed_at = new Date().toISOString();
    }
    if (toStatus === 'cancelled') {
      updatePayload.cancelled_at = new Date().toISOString();
    }

    // Conditional update: only applies if current DB status matches fromStatus.
    // This is the optimistic concurrency guard — prevents double-transition.
    const { error, count } = await supabase
      .from('campaigns')
      .update(updatePayload, { count: 'exact' })
      .eq('id', campaignId)
      .eq('status', fromStatus); // ← The concurrency guard

    if (error) {
      console.error(
        `transitionStatus failed [campaign=${campaignId}] ${fromStatus}→${toStatus}:`,
        error.message
      );
      throw error;
    }

    const didTransition = (count || 0) > 0;
    if (!didTransition) {
      console.warn(
        `transitionStatus no-op [campaign=${campaignId}]: ` +
        `status was no longer '${fromStatus}' (already transitioned by another process)`
      );
    }
    return didTransition;
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // V2 METHODS — CRASH RECOVERY & QUEUE SCANNING
  // ═══════════════════════════════════════════════════════════════════════════

  /**
   * [V2] Find campaigns that need recovery after a server crash or restart.
   *
   * Recovery candidates are campaigns stuck in 'running' status with no
   * active worker (identified by last_heartbeat_at being stale or NULL).
   *
   * Called by the boot-time recovery scanner in WhatsAppService or a
   * dedicated startup job BEFORE any new campaign processing begins.
   *
   * Staleness threshold: campaigns with last_heartbeat_at older than
   * 2 minutes are considered abandoned (default BullMQ lock window = 30s).
   *
   * @param {number} staleMinutes - Heartbeat age threshold (default 2 minutes)
   * @returns {Promise<array>}
   */
  async getCampaignRecoveryCandidates(staleMinutes = 2) {
    const staleThreshold = new Date(
      Date.now() - staleMinutes * 60 * 1000
    ).toISOString();

    const { data, error } = await supabase
      .from('campaigns')
      .select('id, profile_id, status, sent_count, total_contacts, session_name, credits_reserved, last_heartbeat_at')
      .in('status', ['running', 'paused'])
      .or(`last_heartbeat_at.is.null,last_heartbeat_at.lt.${staleThreshold}`)
      .order('created_at', { ascending: true });

    if (error) {
      console.error('getCampaignRecoveryCandidates failed:', error.message);
      throw error;
    }
    return data || [];
  }

  /**
   * [V2] Fetch all campaigns in 'queued' status awaiting a worker.
   *
   * Used by the startup scanner to re-enqueue campaigns that were accepted
   * (credits reserved, status=queued) but whose BullMQ jobs were lost in
   * a crash before the worker could pick them up.
   *
   * @returns {Promise<array>}
   */
  async getQueuedCampaigns() {
    const { data, error } = await supabase
      .from('campaigns')
      .select('id, profile_id, session_name, message_body, media_url, media_type, delay_ms, total_contacts, credits_reserved')
      .eq('status', 'queued')
      .order('created_at', { ascending: true });

    if (error) {
      console.error('getQueuedCampaigns failed:', error.message);
      throw error;
    }
    return data || [];
  }

  /**
   * [V2] Update the worker heartbeat timestamp for a running campaign.
   *
   * Workers call this every N seconds during execution. The recovery scanner
   * uses last_heartbeat_at to determine if a campaign is abandoned.
   * Also updates contacts_processed counter for progress visibility.
   *
   * @param {string} campaignId
   * @param {string} processingOwner - '<hostname>:<pid>' identifier
   * @param {number} contactsProcessed - Current progress count
   * @returns {Promise<void>}
   */
  async updateHeartbeat(campaignId, processingOwner, contactsProcessed = 0) {
    const { error } = await supabase
      .from('campaigns')
      .update({
        last_heartbeat_at:  new Date().toISOString(),
        processing_owner:   processingOwner,
        contacts_processed: contactsProcessed
      })
      .eq('id', campaignId);

    if (error) {
      // Heartbeat failure is non-fatal — log but do not throw
      console.warn(`updateHeartbeat failed [campaign=${campaignId}]:`, error.message);
    }
  }

  /**
   * [V2] Count pending contacts remaining for a campaign.
   * Used by cancellation and refund calculators.
   * @param {string} campaignId
   * @returns {Promise<number>}
   */
  async countPendingContacts(campaignId) {
    const { count, error } = await supabase
      .from('campaign_contacts')
      .select('*', { count: 'exact', head: true })
      .eq('campaign_id', campaignId)
      .eq('status', 'pending');

    if (error) {
      console.error(`countPendingContacts failed [campaign=${campaignId}]:`, error.message);
      throw error;
    }
    return count || 0;
  }

  /**
   * [V2] Create a campaign in 'draft' status for the V2 submission flow.
   *
   * Unlike createCampaign() (V1, immediately 'running'), this creates the
   * record in 'draft' state. Credits are NOT reserved yet.
   * The caller must subsequently call reserveCredits() to transition to 'queued'.
   *
   * @param {object} params
   * @returns {Promise<object>}
   */
  async createCampaignDraft({
    profileId,
    name,
    messageBody,
    totalContacts,
    sessionName,
    mediaUrl    = null,
    mediaType   = null,
    delayMs     = 3500,
    idempotencyKey = null
  }) {
    const { data, error } = await supabase
      .from('campaigns')
      .insert({
        profile_id:      profileId,
        name,
        message_body:    messageBody,
        total_contacts:  totalContacts,
        session_name:    sessionName,
        media_url:       mediaUrl,
        media_type:      mediaType,
        delay_ms:        delayMs,
        idempotency_key: idempotencyKey,
        status:          'draft'
      })
      .select()
      .single();

    if (error) {
      // Check for idempotency key collision — return existing campaign
      if (error.code === '23505' && idempotencyKey) {
        const existing = await supabase
          .from('campaigns')
          .select('*')
          .eq('idempotency_key', idempotencyKey)
          .maybeSingle();
        if (existing.data) return { ...existing.data, _idempotent: true };
      }
      console.error('createCampaignDraft failed:', error.message);
      throw error;
    }
    return data;
  }

}

module.exports = new CampaignRepository();
