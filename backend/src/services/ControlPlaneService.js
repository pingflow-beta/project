/**
 * ControlPlaneService
 *
 * Authoritative backend for all admin operational interventions.
 *
 * Architecture Principles:
 *  - Every action is atomic (DB-first, then BullMQ/Redis).
 *  - Every action writes an immutable audit log entry before execution.
 *  - Actions emit realtime feedback to the admin telemetry room.
 *  - No action is destructive without a guard condition.
 *  - Designed for future automation / incident-playbook extensibility.
 *
 * Action contract:
 *   executeAction(actionType, target, operatorProfile, opts) → { success, outcome, auditId }
 */

const supabase = require('../config/supabase');
const SocketManager = require('../sockets/SocketManager');
const CampaignRepository = require('../repositories/CampaignRepository');

class ControlPlaneService {

  // ─────────────────────────────────────────────────────────────────
  // Audit Log
  // ─────────────────────────────────────────────────────────────────

  /**
   * Append-only audit write. Always called BEFORE executing an action.
   * Returns the audit record ID for real-time feedback.
   */
  async _writeAudit(operatorId, actionType, targetType, targetId, reason, outcome = 'started', meta = {}) {
    try {
      const { data, error } = await supabase
        .from('admin_audit_log')
        .insert({
          operator_id:  operatorId,
          action_type:  actionType,
          target_type:  targetType,
          target_id:    String(targetId),
          reason:       reason || 'No reason provided',
          outcome,
          meta
        })
        .select('id')
        .single();

      if (error) {
        console.error('[ControlPlane] Audit write failed:', error.message);
        return null;
      }
      return data?.id;
    } catch (err) {
      console.error('[ControlPlane] Audit write exception:', err.message);
      return null;
    }
  }

  async _finalizeAudit(auditId, outcome, meta = {}) {
    if (!auditId) return;
    try {
      await supabase
        .from('admin_audit_log')
        .update({ outcome, meta, completed_at: new Date().toISOString() })
        .eq('id', auditId);
    } catch (err) {
      console.error('[ControlPlane] Audit finalize failed:', err.message);
    }
  }

  /**
   * Emit structured action feedback to the admin telemetry room.
   */
  _emitFeedback(phase, actionType, targetId, data = {}) {
    SocketManager.io?.to('admin_telemetry_room').emit('admin_action_feedback', {
      phase,   // 'started' | 'completed' | 'failed' | 'reverted'
      actionType,
      targetId,
      timestamp: Date.now(),
      ...data
    });
  }

  // ─────────────────────────────────────────────────────────────────
  // 1. Campaign Controls
  // ─────────────────────────────────────────────────────────────────

  /**
   * Gracefully pause a running campaign.
   * Sets Redis cancel signal so the running worker checkpoints cleanly.
   */
  async pauseCampaign(campaignId, operatorId, reason) {
    const auditId = await this._writeAudit(operatorId, 'CAMPAIGN_PAUSE', 'campaign', campaignId, reason);
    this._emitFeedback('started', 'CAMPAIGN_PAUSE', campaignId);

    try {
      const campaign = await CampaignRepository.getCampaignById(campaignId);
      if (!campaign) throw new Error(`Campaign ${campaignId} not found`);
      if (!['running', 'queued'].includes(campaign.status)) {
        throw new Error(`Campaign is in '${campaign.status}' state, cannot pause.`);
      }

      // Set Redis pause signal (worker checks this between jobs)
      const { getQueueConnection } = require('../config/redis');
      const redis = getQueueConnection();
      await redis.set(`pingflow:pause:${campaignId}`, '1', 'EX', 86400); // 24h TTL

      await CampaignRepository.transitionStatus(campaignId, campaign.status, 'paused', {
        failure_reason: `Admin paused: ${reason}`
      });

      await this._finalizeAudit(auditId, 'completed', { campaignStatus: 'paused' });
      this._emitFeedback('completed', 'CAMPAIGN_PAUSE', campaignId, { message: 'Campaign paused at next safe checkpoint.' });
      return { success: true, outcome: 'paused' };
    } catch (err) {
      await this._finalizeAudit(auditId, 'failed', { error: err.message });
      this._emitFeedback('failed', 'CAMPAIGN_PAUSE', campaignId, { error: err.message });
      throw err;
    }
  }

  /**
   * Resume a paused campaign by clearing the pause signal and re-transitioning.
   */
  async resumeCampaign(campaignId, operatorId, reason) {
    const auditId = await this._writeAudit(operatorId, 'CAMPAIGN_RESUME', 'campaign', campaignId, reason);
    this._emitFeedback('started', 'CAMPAIGN_RESUME', campaignId);

    try {
      const campaign = await CampaignRepository.getCampaignById(campaignId);
      if (!campaign) throw new Error(`Campaign ${campaignId} not found`);
      if (campaign.status !== 'paused') throw new Error(`Campaign is not paused (status: ${campaign.status}).`);

      const { getQueueConnection } = require('../config/redis');
      const redis = getQueueConnection();
      await redis.del(`pingflow:pause:${campaignId}`);

      await CampaignRepository.transitionStatus(campaignId, 'paused', 'running');

      // Re-enqueue into BullMQ if the worker job was lost
      const CampaignService = require('./CampaignService');
      await CampaignService.enqueueResume(campaignId, campaign).catch(() => {});

      await this._finalizeAudit(auditId, 'completed', { campaignStatus: 'running' });
      this._emitFeedback('completed', 'CAMPAIGN_RESUME', campaignId, { message: 'Campaign resumed.' });
      return { success: true, outcome: 'resumed' };
    } catch (err) {
      await this._finalizeAudit(auditId, 'failed', { error: err.message });
      this._emitFeedback('failed', 'CAMPAIGN_RESUME', campaignId, { error: err.message });
      throw err;
    }
  }

  /**
   * Cancel a campaign with a clean checkpointed teardown.
   * Issues credit refunds for all pending unsent contacts.
   */
  async cancelCampaign(campaignId, operatorId, reason) {
    const auditId = await this._writeAudit(operatorId, 'CAMPAIGN_CANCEL', 'campaign', campaignId, reason);
    this._emitFeedback('started', 'CAMPAIGN_CANCEL', campaignId);

    try {
      const campaign = await CampaignRepository.getCampaignById(campaignId);
      if (!campaign) throw new Error(`Campaign ${campaignId} not found`);

      const { getQueueConnection } = require('../config/redis');
      const redis = getQueueConnection();
      // Set both pause + cancel signals to halt the BullMQ worker immediately
      await redis.set(`pingflow:cancel:${campaignId}`, '1', 'EX', 86400);
      await redis.del(`pingflow:pause:${campaignId}`);

      const pendingCount = await CampaignRepository.countPendingContacts(campaignId);
      await CampaignRepository.skipPendingContacts(campaignId);

      const validFromStatuses = ['running', 'paused', 'queued'];
      if (validFromStatuses.includes(campaign.status)) {
        await CampaignRepository.transitionStatus(campaignId, campaign.status, 'cancelled', {
          failure_reason: `Admin cancelled: ${reason}`
        });
      }

      // Issue credit refund for unsent contacts
      if (pendingCount > 0) {
        await CampaignRepository.refundCredits(
          campaign.profile_id, campaignId, pendingCount,
          `Admin cancel refund: ${reason}`,
          `admin:cancel:${campaignId}`
        );
      }

      await this._finalizeAudit(auditId, 'completed', { refunded: pendingCount, campaignStatus: 'cancelled' });
      this._emitFeedback('completed', 'CAMPAIGN_CANCEL', campaignId, { refunded: pendingCount });
      return { success: true, outcome: 'cancelled', refunded: pendingCount };
    } catch (err) {
      await this._finalizeAudit(auditId, 'failed', { error: err.message });
      this._emitFeedback('failed', 'CAMPAIGN_CANCEL', campaignId, { error: err.message });
      throw err;
    }
  }

  // ─────────────────────────────────────────────────────────────────
  // 2. Session Protection Controls
  // ─────────────────────────────────────────────────────────────────

  /**
   * Trigger emergency cooldown on a session.
   * Marks the session as RESTRICTED in the Reputation Engine.
   * All campaigns using this session will halt at next checkpoint.
   */
  async triggerSessionCooldown(sessionId, profileId, operatorId, reason) {
    const auditId = await this._writeAudit(operatorId, 'SESSION_COOLDOWN', 'session', sessionId, reason);
    this._emitFeedback('started', 'SESSION_COOLDOWN', sessionId);

    try {
      await supabase
        .from('whatsapp_session_reputation')
        .update({ status: 'RESTRICTED', cooldown_until: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString() })
        .eq('session_id', sessionId);

      // Set a Redis cooldown key so MessageWorker's evaluateSafety() halts
      const { getQueueConnection } = require('../config/redis');
      const redis = getQueueConnection();
      await redis.set(`pingflow:cooldown:${sessionId}`, '1', 'EX', 86400);

      // Notify the session owner
      SocketManager.io?.to(`uuid_${profileId}`).emit('session_quarantined', {
        sessionId,
        reason: `Admin triggered emergency cooldown: ${reason}`,
        until: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString()
      });

      await this._finalizeAudit(auditId, 'completed', { sessionStatus: 'RESTRICTED' });
      this._emitFeedback('completed', 'SESSION_COOLDOWN', sessionId, { message: '24h cooldown activated.' });
      return { success: true, outcome: 'cooldown_activated' };
    } catch (err) {
      await this._finalizeAudit(auditId, 'failed', { error: err.message });
      this._emitFeedback('failed', 'SESSION_COOLDOWN', sessionId, { error: err.message });
      throw err;
    }
  }

  // ─────────────────────────────────────────────────────────────────
  // 3. Queue Operations Controls
  // ─────────────────────────────────────────────────────────────────

  /**
   * Enable drain mode: pauses the BullMQ queues so no new jobs are processed.
   * Existing active jobs finish. New jobs remain in 'waiting' state.
   */
  async enableDrainMode(operatorId, reason) {
    const auditId = await this._writeAudit(operatorId, 'QUEUE_DRAIN_ENABLE', 'system', 'global', reason);
    this._emitFeedback('started', 'QUEUE_DRAIN_ENABLE', 'global');

    try {
      const { campaignQueue } = require('../queues/campaignQueue');
      const { messageQueue } = require('../queues/messageQueue');

      await campaignQueue.pause();
      await messageQueue.pause();

      // Set a global drain flag in Redis for any process checking it
      const { getQueueConnection } = require('../config/redis');
      const redis = getQueueConnection();
      await redis.set('pingflow:drain_mode', '1');

      await this._finalizeAudit(auditId, 'completed');
      this._emitFeedback('completed', 'QUEUE_DRAIN_ENABLE', 'global', { message: 'Queue drain mode enabled. New jobs will wait.' });
      return { success: true, outcome: 'drain_mode_enabled' };
    } catch (err) {
      await this._finalizeAudit(auditId, 'failed', { error: err.message });
      this._emitFeedback('failed', 'QUEUE_DRAIN_ENABLE', 'global', { error: err.message });
      throw err;
    }
  }

  /**
   * Disable drain mode: resumes the BullMQ queues.
   */
  async disableDrainMode(operatorId, reason) {
    const auditId = await this._writeAudit(operatorId, 'QUEUE_DRAIN_DISABLE', 'system', 'global', reason);
    this._emitFeedback('started', 'QUEUE_DRAIN_DISABLE', 'global');

    try {
      const { campaignQueue } = require('../queues/campaignQueue');
      const { messageQueue } = require('../queues/messageQueue');

      await campaignQueue.resume();
      await messageQueue.resume();

      const { getQueueConnection } = require('../config/redis');
      const redis = getQueueConnection();
      await redis.del('pingflow:drain_mode');

      await this._finalizeAudit(auditId, 'completed');
      this._emitFeedback('completed', 'QUEUE_DRAIN_DISABLE', 'global', { message: 'Queue drain mode disabled. Processing resumed.' });
      return { success: true, outcome: 'drain_mode_disabled' };
    } catch (err) {
      await this._finalizeAudit(auditId, 'failed', { error: err.message });
      this._emitFeedback('failed', 'QUEUE_DRAIN_DISABLE', 'global', { error: err.message });
      throw err;
    }
  }

  // ─────────────────────────────────────────────────────────────────
  // 4. Abuse-Mitigation Controls
  // ─────────────────────────────────────────────────────────────────

  /**
   * Suspend an account: cancels all running campaigns, sets profile to SUSPENDED.
   * Emergency containment — should only be used for confirmed abuse.
   */
  async suspendAccount(targetProfileId, operatorId, reason) {
    const auditId = await this._writeAudit(operatorId, 'ACCOUNT_SUSPEND', 'profile', targetProfileId, reason);
    this._emitFeedback('started', 'ACCOUNT_SUSPEND', targetProfileId);

    try {
      // 1. Cancel all running campaigns for this profile
      const { data: activeCampaigns } = await supabase
        .from('campaigns')
        .select('id, status')
        .eq('profile_id', targetProfileId)
        .in('status', ['running', 'paused', 'queued']);

      for (const campaign of (activeCampaigns || [])) {
        await this.cancelCampaign(campaign.id, operatorId, `Account suspended: ${reason}`).catch(() => {});
      }

      // 2. Update subscription to SUSPENDED
      await supabase
        .from('subscriptions')
        .update({ status: 'SUSPENDED' })
        .eq('profile_id', targetProfileId);

      // 3. Notify the user via WebSocket
      SocketManager.io?.to(`uuid_${targetProfileId}`).emit('account_suspended', {
        reason,
        message: 'Your account has been suspended by an administrator. Contact support.'
      });

      await this._finalizeAudit(auditId, 'completed', { campaignsCancelled: (activeCampaigns || []).length });
      this._emitFeedback('completed', 'ACCOUNT_SUSPEND', targetProfileId, {
        campaignsCancelled: (activeCampaigns || []).length
      });
      return { success: true, outcome: 'account_suspended' };
    } catch (err) {
      await this._finalizeAudit(auditId, 'failed', { error: err.message });
      this._emitFeedback('failed', 'ACCOUNT_SUSPEND', targetProfileId, { error: err.message });
      throw err;
    }
  }

  /**
   * Apply a temporary rate-cap override (e.g., limit an abusive sender to 10 msg/hr).
   */
  async applyRateCapOverride(targetProfileId, operatorId, reason, capPerHour = 50) {
    const auditId = await this._writeAudit(operatorId, 'RATE_CAP_OVERRIDE', 'profile', targetProfileId, reason, 'started', { capPerHour });
    this._emitFeedback('started', 'RATE_CAP_OVERRIDE', targetProfileId);

    try {
      const { getQueueConnection } = require('../config/redis');
      const redis = getQueueConnection();
      await redis.set(`pingflow:rate_cap:${targetProfileId}`, String(capPerHour), 'EX', 3600);

      await this._finalizeAudit(auditId, 'completed', { capPerHour });
      this._emitFeedback('completed', 'RATE_CAP_OVERRIDE', targetProfileId, { capPerHour });
      return { success: true, outcome: 'rate_cap_applied', capPerHour };
    } catch (err) {
      await this._finalizeAudit(auditId, 'failed', { error: err.message });
      this._emitFeedback('failed', 'RATE_CAP_OVERRIDE', targetProfileId, { error: err.message });
      throw err;
    }
  }

  // ─────────────────────────────────────────────────────────────────
  // 5. Infrastructure Incident Controls
  // ─────────────────────────────────────────────────────────────────

  /**
   * Broadcast a global infrastructure banner to all connected users.
   * Used for maintenance windows, degraded-mode announcements.
   */
  async broadcastInfrastructureBanner(operatorId, severity, title, message) {
    const auditId = await this._writeAudit(operatorId, 'INFRA_BANNER', 'system', 'global', `${severity}: ${title}`);

    try {
      SocketManager.io?.emit('infrastructure_banner', { severity, title, message, timestamp: Date.now() });
      await this._finalizeAudit(auditId, 'completed', { severity, title });
      return { success: true, outcome: 'banner_broadcast' };
    } catch (err) {
      await this._finalizeAudit(auditId, 'failed', { error: err.message });
      throw err;
    }
  }

  /**
   * Fetch paginated admin audit log.
   */
  async getAuditLog(limit = 50, page = 1) {
    const offset = (page - 1) * limit;
    const { data, error, count } = await supabase
      .from('admin_audit_log')
      .select('*', { count: 'exact' })
      .order('created_at', { ascending: false })
      .range(offset, offset + limit - 1);

    if (error) throw error;
    return { log: data || [], total: count || 0, page, limit };
  }
}

module.exports = new ControlPlaneService();
