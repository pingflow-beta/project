const BaseWorker = require('./BaseWorker');
const { CAMPAIGN_QUEUE_NAME } = require('../queues/campaignQueue');
const { enqueueMessage } = require('../queues/messageQueue');
const CampaignRepository = require('../repositories/CampaignRepository');
const SocketManager = require('../sockets/SocketManager');
const { getQueueConnection } = require('../config/redis');

const HEARTBEAT_INTERVAL_MS = 15000;
const PROCESSING_OWNER = `bullmq:${require('os').hostname()}:${process.pid}`;

/**
 * CampaignWorker (Orchestration Layer)
 * 
 * Responsibilities:
 * - Claim queued campaigns and transition to running.
 * - Fetch pending contacts in batches.
 * - Enqueue message jobs into messageQueue (does NOT send messages directly).
 * - Maintain heartbeat updates in DB.
 * - Respect cancellation signals via Redis.
 * - Wait for messageQueue to drain for the campaign.
 * - Finalize campaign state and handle refunds if necessary.
 */
class CampaignWorker extends BaseWorker {
  constructor() {
    super(
      CAMPAIGN_QUEUE_NAME,
      async (job) => this._processCampaign(job),
      {
        concurrency: 5,
      }
    );
  }

  async _processCampaign(job) {
    const { campaignId, profileId, clerkId, sessionId, message, mediaUrl } = job.data;
    const redis = getQueueConnection();

    console.log(`🚀 [CampaignWorker] Orchestrating campaign ${campaignId}`);

    // 1. Validate state and acquire DB-level optimistic lock
    const campaign = await CampaignRepository.getCampaignById(campaignId);
    if (!campaign) throw new Error(`Campaign ${campaignId} not found`);

    if (['completed', 'partially_completed', 'failed', 'cancelled'].includes(campaign.status)) {
        console.warn(`[CampaignWorker] Campaign ${campaignId} is in terminal state '${campaign.status}'. Skipping.`);
        return { skipped: true, reason: 'Terminal state' };
    }

    if (campaign.status === 'queued' || campaign.status === 'paused') {
        const started = await CampaignRepository.transitionStatus(
          campaignId, campaign.status, 'running', { processing_owner: PROCESSING_OWNER }
        );
        if (!started) {
             throw new Error(`Failed to transition campaign ${campaignId} to running. Optimistic lock failed.`);
        }
    } else if (campaign.status === 'running') {
        // If already running, this worker likely picked up a stalled job. Update heartbeat to claim it.
        await CampaignRepository.updateHeartbeat(campaignId, PROCESSING_OWNER, campaign.sent_count + campaign.failed_count);
    }

    // 2. Start heartbeat
    let heartbeatTimer = setInterval(() => {
        CampaignRepository.getCampaignById(campaignId).then(camp => {
             if (camp) {
                 const processed = camp.sent_count + camp.failed_count;
                 CampaignRepository.updateHeartbeat(campaignId, PROCESSING_OWNER, processed).catch(err => {
                     console.error(`[CampaignWorker] Heartbeat error for ${campaignId}:`, err.message);
                 });
             }
        }).catch(()=>{});
    }, HEARTBEAT_INTERVAL_MS);

    try {
        // Fetch all pending contacts for this campaign at once (up to 100,000).
        // This is safe because enqueuing is extremely fast, and it prevents the infinite enqueuing loop
        // caused by decoupled database status changes (contacts remain 'pending' until delivered).
        const pendingContacts = await CampaignRepository.getPendingContacts(campaignId, 100000);
        console.log(`📥 [CampaignWorker] Orchestrating: enqueuing ${pendingContacts.length} pending messages for campaign ${campaignId}...`);

        for (const contact of pendingContacts) {
             const cancelKey = `pingflow:cancel:${campaignId}`;
             const isCancelled = await redis.get(cancelKey);
             if (isCancelled) {
                  console.log(`🛑 [CampaignWorker] Cancellation detected for ${campaignId} during enqueue phase.`);
                  break;
             }

             await enqueueMessage({
                 contactId: contact.id,
                 campaignId,
                 profileId,
                 clerkId,
                 sessionId,
                 phoneNumber: contact.phone_number,
                 contactName: contact.contact_name,
                 message,
                 mediaUrl
             });
        }

        // 4. Wait for message worker to finish processing this campaign's contacts
        await this._waitForCompletion(campaignId, redis);

    } catch (err) {
        console.error(`💥 [CampaignWorker] Fatal error in campaign orchestrator ${campaignId}:`, err.message);
        await CampaignRepository.transitionStatus(campaignId, 'running', 'paused', {
            failure_reason: `Campaign orchestrator error: ${err.message}. Awaiting recovery.`
        }).catch(dbErr => console.error('Failed to transition campaign to paused:', dbErr.message));
        throw err;
    } finally {
        clearInterval(heartbeatTimer);
    }

    // 5. Finalize
    await this._finalizeCampaign(campaignId, profileId, clerkId, redis);
    return { success: true };
  }

  async _waitForCompletion(campaignId, redis) {
       console.log(`⏳ [CampaignWorker] Waiting for messageQueue to drain for campaign ${campaignId}...`);
       while (true) {
            const pendingCount = await CampaignRepository.countPendingContacts(campaignId);
            if (pendingCount === 0) {
                 break;
            }

            const cancelKey = `pingflow:cancel:${campaignId}`;
            const isCancelled = await redis.get(cancelKey);
            if (isCancelled) {
                 console.log(`🛑 [CampaignWorker] Cancellation detected while waiting for completion.`);
                 break;
            }

            await new Promise(resolve => setTimeout(resolve, 2000)); // Poll every 2s
       }
  }

  async _finalizeCampaign(campaignId, profileId, clerkId, redis) {
       const isCancelled = await redis.get(`pingflow:cancel:${campaignId}`);
       
       if (isCancelled) {
            const pendingCount = await CampaignRepository.countPendingContacts(campaignId);
            if (pendingCount > 0) {
                await CampaignRepository.skipPendingContacts(campaignId);
                await CampaignRepository.refundCredits(
                     profileId, campaignId, pendingCount,
                     `Campaign cancelled with ${pendingCount} messages unsent`,
                     `cancel:${campaignId}`
                );
            }
            
            const finalCamp = await CampaignRepository.getCampaignById(campaignId);
            await CampaignRepository.transitionStatus(campaignId, 'running', 'cancelled', {
                 cancelled_at: new Date().toISOString()
            });
            
            SocketManager.emitCampaignCompleted(clerkId, { 
                campaignId, 
                sent: finalCamp.sent_count, 
                failed: finalCamp.failed_count, 
                cancelled: true 
            });
            await redis.del(`pingflow:cancel:${campaignId}`);
            console.log(`🛑 [CampaignWorker] Finalized ${campaignId} as cancelled.`);
            return;
       }

       const campaign = await CampaignRepository.getCampaignById(campaignId);
       const finalStatus = campaign.failed_count === 0 ? 'completed' : (campaign.sent_count === 0 ? 'failed' : 'partially_completed');

       await CampaignRepository.transitionStatus(campaignId, 'running', finalStatus);
       
       if (finalStatus === 'failed') {
            const toRefund = (campaign.credits_reserved || 0) - (campaign.credits_refunded || 0);
            if (toRefund > 0) {
                 await CampaignRepository.refundCredits(
                      profileId, campaignId, toRefund,
                      'Campaign failed — full refund',
                      `fail:${campaignId}`
                 );
            }
       }
       
       SocketManager.emitCampaignCompleted(clerkId, { 
           campaignId, 
           sent: campaign.sent_count, 
           failed: campaign.failed_count 
       });
       console.log(`✅ [CampaignWorker] Finalized ${campaignId} as ${finalStatus}.`);
  }
}

module.exports = CampaignWorker;
