const { Queue } = require('bullmq');
const { getQueueConnection } = require('../config/redis');

// ─────────────────────────────────────────────────────────────────────────────
// CAMPAIGN QUEUE
//
// Purpose: Campaign coordinator jobs.
// Each job represents one full campaign to be orchestrated.
//
// Ownership: CampaignWorker.js processes these jobs.
// Producer:  CampaignService.submitCampaign() enqueues here.
//
// Deduplication: jobId = `campaign:{campaignId}`
//   → Re-enqueuing the same campaign (crash recovery, HTTP retry) is a no-op.
//
// Concurrency: 5 — up to 5 campaigns can be coordinated simultaneously.
//   Each coordinator fetches contacts and enqueues into message-queue.
//   The actual WhatsApp sends are serialized PER SESSION in message-queue.
// ─────────────────────────────────────────────────────────────────────────────

const CAMPAIGN_QUEUE_NAME = 'pingflow_campaigns';

const campaignQueue = new Queue(CAMPAIGN_QUEUE_NAME, {
  connection: getQueueConnection(),

  defaultJobOptions: {
    attempts: 3,
    backoff: {
      type:  'exponential',
      delay: 5000,           // 5s, 10s, 20s between retries
    },

    // Stalled job detection — if a worker holds a job lock for longer than
    // stalledInterval without renewal, the job is re-queued automatically.
    // BullMQ QueueScheduler (or built-in v4+ scheduler) handles this.

    removeOnComplete: { count: 100 },   // Keep last 100 completed jobs for inspection
    removeOnFail:     { count: 500 },   // Keep last 500 failed jobs for debugging
  },
});

campaignQueue.on('error', err => {
  console.error('❌ [campaign-queue] Queue error:', err.message);
});

/**
 * Enqueue a campaign for coordinated execution.
 *
 * Idempotent: calling this multiple times with the same campaignId
 * is safe — BullMQ will ignore subsequent calls if the job already
 * exists in any active state (waiting, active, delayed).
 *
 * @param {object} data
 * @param {string}  data.campaignId  - DB campaign UUID
 * @param {string}  data.profileId   - DB profile UUID
 * @param {string}  data.clerkId     - Clerk user ID (for Socket.io)
 * @param {string}  data.sessionId   - WhatsApp session name
 * @param {string}  data.message     - Message template
 * @param {string|null} data.mediaUrl
 * @param {number}  data.delayMs     - Per-message pacing (default 3500)
 * @returns {Promise<import('bullmq').Job>}
 */
async function enqueueCampaign(data) {
  const jobId = `campaign-${data.campaignId}`;
  const job   = await campaignQueue.add('run-campaign', data, { jobId });
  console.log(`📥 [campaign-queue] Enqueued job ${jobId}`);
  return job;
}

/**
 * Get queue metrics for health checks and dashboards.
 * @returns {Promise<object>}
 */
async function getCampaignQueueCounts() {
  const counts = await campaignQueue.getJobCounts(
    'waiting', 'active', 'completed', 'failed', 'delayed'
  );
  return counts;
}

module.exports = {
  campaignQueue,
  enqueueCampaign,
  getCampaignQueueCounts,
  CAMPAIGN_QUEUE_NAME,
};
