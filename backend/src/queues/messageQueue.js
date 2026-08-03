const { Queue } = require('bullmq');
const { getQueueConnection } = require('../config/redis');

// ─────────────────────────────────────────────────────────────────────────────
// MESSAGE QUEUE
//
// Purpose: Individual message dispatch jobs.
// Each job represents sending one WhatsApp message to a specific contact.
//
// Ownership: MessageWorker.js processes these jobs.
// Producer:  CampaignWorker.js enqueues jobs here during campaign execution.
//
// Deduplication: jobId = `msg:${contactId}`
//   → Guarantees that the same contact is never enqueued twice in active states.
//
// Concurrency & Rate Limiting (SESSION SERIALIZATION):
//   To protect accounts from getting banned, WhatsApp requires sequential pacing.
//   We MUST NEVER send concurrent messages from the same session.
//   This is handled at the WORKER level using BullMQ's rate-limiter:
//
//   Worker options:
//     limiter: {
//       max: 1,                    // 1 message at a time per group
//       duration: 3500,            // Minimum 3.5s delay between messages
//       groupKey: 'sessionId'      // Group by WhatsApp session name
//     }
// ─────────────────────────────────────────────────────────────────────────────

const MESSAGE_QUEUE_NAME = 'pingflow_messages';

const messageQueue = new Queue(MESSAGE_QUEUE_NAME, {
  connection: getQueueConnection(),

  defaultJobOptions: {
    attempts: 3,
    backoff: {
      type: 'exponential',
      delay: 10000,          // 10s, 20s, 40s between retries
    },

    // Retain a limited history of jobs to prevent Redis from running out of memory
    removeOnComplete: { count: 1000 },
    removeOnFail:     { count: 5000 },
  },
});

messageQueue.on('error', err => {
  console.error('❌ [message-queue] Queue error:', err.message);
});

/**
 * Enqueue an individual WhatsApp message send job.
 *
 * Idempotent: uses contactId in the jobId. If a job with this contactId
 * is already in a non-failed queue state, this call is ignored.
 *
 * @param {object} data
 * @param {string}  data.contactId   - DB campaign_contacts UUID (idempotency anchor)
 * @param {string}  data.campaignId  - DB campaign UUID
 * @param {string}  data.profileId   - DB profile UUID
 * @param {string}  data.clerkId     - Clerk user ID (for Socket.io room updates)
 * @param {string}  data.sessionId   - WhatsApp session name (used as groupKey)
 * @param {string}  data.phoneNumber - E.164 phone number
 * @param {string|null} data.contactName - For template token personalization
 * @param {string}  data.message     - The resolved/personalized message body
 * @param {string|null} data.mediaUrl - Pre-resolved media URL (if any)
 * @returns {Promise<import('bullmq').Job>}
 */
async function enqueueMessage(data) {
  const jobId = `msg-${data.contactId}`;
  const job = await messageQueue.add('send-message', data, {
    jobId,
    // Add custom metadata if needed
  });
  console.log(`📥 [message-queue] Enqueued job ${jobId} for session ${data.sessionId}`);
  return job;
}

/**
 * Get queue metrics for health checks.
 * @returns {Promise<object>}
 */
async function getMessageQueueCounts() {
  return await messageQueue.getJobCounts(
    'waiting', 'active', 'completed', 'failed', 'delayed'
  );
}

module.exports = {
  messageQueue,
  enqueueMessage,
  getMessageQueueCounts,
  MESSAGE_QUEUE_NAME,
};
