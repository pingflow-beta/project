require('dotenv').config({ path: require('path').resolve(__dirname, '../../.env') });
const WorkerManager = require('./WorkerManager');
const BrowserWatchdog = require('../watchdogs/BrowserWatchdog');
const { closeAllConnections } = require('../config/redis');

let isShuttingDown = false;

// ─────────────────────────────────────────────────────────────────────────────
// SELF-HEALING QUEUE PURGE
//
// On EVERY server boot, we obliterate the pingflow_messages queue.
//
// WHY: BullMQ persists individual message jobs in Redis across server restarts.
// Each message job carries a contactId. If the DB was cleaned up, the campaign
// was re-run, or the contact was deleted, those Redis jobs reference rows that
// no longer exist — causing null-crash loops that block real work.
//
// The pingflow_campaigns queue (campaign orchestrator) is safe to keep — it
// re-enters at the "get pending contacts from DB" step, so re-running a
// campaign orchestrator job is always safe and idempotent.
//
// Message jobs (individual sends) are NOT idempotent across restarts because
// the contactId is ephemeral. We always re-derive them from DB on each run.
// ─────────────────────────────────────────────────────────────────────────────
async function selfHealQueues() {
  const { Queue } = require('bullmq');
  const { getQueueConnection } = require('../config/redis');
  const conn = getQueueConnection();

  try {
    // Destroy all individual message jobs — they reference ephemeral contactIds
    const messageQ = new Queue('pingflow_messages', { connection: conn });
    const counts = await messageQ.getJobCounts('waiting', 'active', 'delayed', 'failed');
    const total = Object.values(counts).reduce((a, b) => a + b, 0);

    if (total > 0) {
      await messageQ.obliterate({ force: true });
      console.log(`🧹 [selfHeal] Purged ${total} stale message jobs from Redis queue.`);
    } else {
      console.log('✅ [selfHeal] Message queue is clean — nothing to purge.');
    }

    // Also drain failed campaign jobs (orchestrator) — they'll be re-derived from DB
    const campaignQ = new Queue('pingflow_campaigns', { connection: conn });
    const failedCampaignJobs = await campaignQ.getFailed();
    if (failedCampaignJobs.length > 0) {
      for (const job of failedCampaignJobs) {
        await job.remove().catch(() => {});
      }
      console.log(`🧹 [selfHeal] Removed ${failedCampaignJobs.length} failed campaign orchestrator jobs.`);
    }

  } catch (err) {
    // Non-fatal: if Redis is down, workers will handle it gracefully
    console.error('⚠️ [selfHeal] Queue purge encountered an error (non-fatal):', err.message);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// STALE DB CAMPAIGN CLEANUP
//
// On EVERY boot, scan for campaigns stuck in 'queued' or 'running' state
// that have NO pending contacts remaining. These are zombie records from
// previous crashed sessions. Mark them completed/failed and refund credits.
// ─────────────────────────────────────────────────────────────────────────────
async function selfHealDB() {
  const supabase = require('../config/supabase');

  try {
    // Find all campaigns stuck in non-terminal states
    const { data: staleCampaigns } = await supabase
      .from('campaigns')
      .select('id, profile_id, status, sent_count, failed_count, credits_reserved, credits_refunded, session_name')
      .in('status', ['queued', 'running', 'paused']);

    if (!staleCampaigns || staleCampaigns.length === 0) {
      console.log('✅ [selfHeal] No zombie campaigns found in DB.');
      return;
    }

    for (const campaign of staleCampaigns) {
      try {
        // Count how many contacts are still pending for this campaign
        const { count } = await supabase
          .from('campaign_contacts')
          .select('id', { count: 'exact', head: true })
          .eq('campaign_id', campaign.id)
          .eq('status', 'pending');

        const pendingCount = count || 0;

        if (pendingCount === 0) {
          // No pending contacts → this campaign is a zombie
          // Determine the correct terminal status
          const finalStatus = campaign.sent_count > 0
            ? (campaign.failed_count > 0 ? 'partially_completed' : 'completed')
            : 'failed';

          await supabase
            .from('campaigns')
            .update({
              status: finalStatus,
              failure_reason: finalStatus === 'failed'
                ? 'Zombie campaign auto-closed on server boot: no pending contacts found.'
                : null,
              completed_at: new Date().toISOString(),
            })
            .eq('id', campaign.id);

          // Refund any unreturned reserved credits
          const toRefund = (campaign.credits_reserved || 0) - (campaign.credits_refunded || 0);
          if (toRefund > 0 && finalStatus === 'failed') {
            // Only auto-refund on full failure; partial/completed already consumed correctly
            const { error: refundErr } = await supabase.rpc('refund_credits', {
              p_profile_id: campaign.profile_id,
              p_campaign_id: campaign.id,
              p_amount: toRefund,
              p_reason: 'Auto-refund: zombie campaign closed on server boot',
              p_idempotency_key: `boot-refund:${campaign.id}`,
            });
            if (refundErr) {
              console.warn(`⚠️ [selfHeal] Credit refund for campaign ${campaign.id} failed: ${refundErr.message}`);
            } else {
              console.log(`💰 [selfHeal] Refunded ${toRefund} credits for zombie campaign ${campaign.id}`);
            }
          }

          console.log(`🧹 [selfHeal] Zombie campaign ${campaign.id} → '${finalStatus}' (${campaign.sent_count} sent, ${pendingCount} pending)`);
        } else {
          console.log(`📋 [selfHeal] Campaign ${campaign.id} has ${pendingCount} pending contacts — eligible for recovery.`);
        }
      } catch (campaignErr) {
        console.error(`⚠️ [selfHeal] Error processing campaign ${campaign.id}:`, campaignErr.message);
      }
    }
  } catch (err) {
    console.error('⚠️ [selfHeal] DB self-heal encountered an error (non-fatal):', err.message);
  }
}

/**
 * Bootstraps the Worker lifecycle with self-healing.
 *
 * Boot order:
 *   1. Purge stale Redis message jobs (prevents null-crash loops)
 *   2. Close zombie DB campaigns (prevents infinite recovery loops)
 *   3. Start workers (now with clean state)
 *   4. Start browser watchdog
 *   5. Register OS shutdown signals
 */
async function bootstrapWorkers() {
  console.log('🏁 [bootstrapWorkers] Starting PingFlow Worker infrastructure...');

  // ── Step 1: Self-heal Redis queues (remove stale message jobs) ────
  console.log('🔧 [bootstrapWorkers] Running self-heal: purging stale Redis jobs...');
  await selfHealQueues();

  // ── Step 2: Self-heal DB (close zombie campaigns) ─────────────────
  console.log('🔧 [bootstrapWorkers] Running self-heal: closing zombie DB campaigns...');
  await selfHealDB();

  // ── Step 3: Initialize all workers via the manager ────────────────
  WorkerManager.initialize();

  // ── Step 4: Start the zombie browser watchdog ─────────────────────
  BrowserWatchdog.start();

  // ── Step 5: Register process-level signals for clean exits ────────
  process.on('SIGTERM', () => handleSignal('SIGTERM'));
  process.on('SIGINT',  () => handleSignal('SIGINT'));
}

/**
 * Orchestrate clean shutdown sequence on system signals.
 * @param {string} signal - The signal received (e.g. 'SIGTERM')
 */
async function handleSignal(signal) {
  if (isShuttingDown) {
    console.warn(`⚠️ [bootstrapWorkers] Duplicate signal ${signal} received. Shutdown already in progress.`);
    return;
  }
  isShuttingDown = true;

  console.warn(`🚨 [bootstrapWorkers] Signal ${signal} received. Initiating graceful shutdown...`);

  // Fallback timer to force-kill process if shutdown hangs (e.g. frozen Puppeteer)
  const forceKillTimeout = setTimeout(() => {
    console.error('💥 [bootstrapWorkers] Graceful shutdown exceeded 30s limit. Force quitting!');
    process.exit(1);
  }, 30000);
  forceKillTimeout.unref();

  try {
    await WorkerManager.shutdownAll();
    await closeAllConnections();
    console.log('🏁 [bootstrapWorkers] Graceful shutdown complete. Exiting.');
    process.exit(0);
  } catch (err) {
    console.error('💥 [bootstrapWorkers] Error during shutdown sequence:', err.message);
    process.exit(1);
  }
}

if (require.main === module) {
  bootstrapWorkers().catch(err => {
    console.error('💥 [bootstrapWorkers] Fatal startup error:', err);
    process.exit(1);
  });
}

module.exports = bootstrapWorkers;
