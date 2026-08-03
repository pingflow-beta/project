const BaseWorker = require('./BaseWorker');
const { MESSAGE_QUEUE_NAME } = require('../queues/messageQueue');
const CampaignRepository = require('../repositories/CampaignRepository');
const WhatsAppService = require('../services/WhatsAppService');
const SocketManager = require('../sockets/SocketManager');
const { getQueueConnection } = require('../config/redis');
const supabase = require('../config/supabase');

/**
 * MessageWorker (Delivery Layer)
 * 
 * Responsibilities:
 * - Safely process individual contact delivery jobs.
 * - Idempotency checks to prevent double-sends.
 * - Enforce Session rate limiting (max 1 send per session, 3500ms delay).
 * - Handle WhatsApp sending via Puppeteer.
 * - Handle terminal failures by issuing credit refunds via DB.
 */
class MessageWorker extends BaseWorker {
    // PACING: Each message slot is exactly PACE_MS total.
    // We start the send immediately (no pre-delay), then sleep for
    // the remaining time so the next job starts at T+PACE_MS.
    // This eliminates the BullMQ limiter overhead that was adding
    // 5s BEFORE the job even started, causing 6-8s per message.
    static PACE_MS = 5000;

    constructor() {
        super(
            MESSAGE_QUEUE_NAME,
            async (job) => this._processMessage(job),
            {
                concurrency: 1, // Single-threaded per worker — pacing via in-job sleep
            }
        );
    }

    async _processMessage(job) {
        const { contactId, campaignId, profileId, clerkId, sessionId, phoneNumber, contactName, message, mediaUrl } = job.data;
        const redis = getQueueConnection();

        // 1. Verify Campaign State
        const campaign = await CampaignRepository.getCampaignById(campaignId);
        if (!campaign) {
            // Campaign was deleted or doesn't exist — silently skip, no retry needed
            console.warn(`[MessageWorker] Campaign ${campaignId} not found in DB. Silently skipping stale job.`);
            return { skipped: true, reason: 'Campaign not found' };
        }

        if (['completed', 'partially_completed', 'failed', 'cancelled'].includes(campaign.status)) {
            console.warn(`[MessageWorker] Campaign ${campaignId} is in terminal state '${campaign.status}'. Skipping.`);
            return { skipped: true, reason: 'Campaign in terminal state' };
        }

        if (campaign.status !== 'running') {
            // Technically it might be paused. We fail so it retries later.
            throw new Error(`Campaign ${campaignId} is not running (status: ${campaign.status}).`);
        }

        // 2. Verify Cancellation Signal
        const isCancelled = await redis.get(`pingflow:cancel:${campaignId}`);
        if (isCancelled) {
            console.warn(`[MessageWorker] Campaign ${campaignId} is cancelled. Skipping contact.`);
            return { skipped: true, reason: 'Campaign cancelled' };
        }

        // 2.5 Dynamic Throttling & Circuit Breaker (Reputation Engine)
        const ReputationEngine = require('../services/ReputationEngine');
        let repRecord;
        try {
            repRecord = await ReputationEngine.evaluateSafety(profileId, sessionId);
        } catch (err) {
            if (err.message.includes('CircuitBreaker') || err.message.includes('WarmupLimitExceeded')) {
                console.error(`🛑 [MessageWorker] Circuit Breaker Tripped: ${err.message}. Pausing campaign ${campaignId}.`);
                await CampaignRepository.transitionStatus(campaignId, 'running', 'paused', {
                    failure_reason: err.message
                });
                return { skipped: true, reason: err.message };
            }
            throw err;
        }

        // 3. Verify Contact State (CRITICAL: Anti-duplication)
        const { data: contact, error: fetchErr } = await supabase
            .from('campaign_contacts')
            .select('status')
            .eq('id', contactId)
            .maybeSingle();

        if (fetchErr) throw fetchErr;

        // Guard: contact row was deleted or never existed (stale job from recovered orphan)
        if (!contact) {
            console.warn(`[MessageWorker] Contact ${contactId} not found in DB. Silently skipping stale job.`);
            return { skipped: true, reason: 'Contact not found' };
        }

        if (contact.status === 'sent') {
            console.log(`♻️ [MessageWorker] Contact ${contactId} already sent. Idempotent skip.`);
            return { skipped: true, reason: 'Already sent' };
        }

        // If it's already terminal (failed or skipped), do not send.
        if (contact.status === 'skipped' || contact.status === 'failed') {
            console.log(`[MessageWorker] Contact ${contactId} is in terminal state '${contact.status}'. Skipping.`);
            return { skipped: true, reason: `Terminal state: ${contact.status}` };
        }

        // 4. Verify Session State
        if (!WhatsAppService.isReady(sessionId)) {
            throw new Error(`WhatsApp session ${sessionId} is disconnected/not ready.`);
        }

        const client = WhatsAppService.getClient(sessionId);
        if (!client) {
            throw new Error(`Failed to retrieve WhatsApp client for ${sessionId}`);
        }

        // 5. Personalize Message & Load Media
        const chatId = `${String(phoneNumber).replace(/\D/g, '')}@c.us`;
        let finalName = contactName ? String(contactName).trim() : null;

        if (!finalName && message.includes('{name}')) {
            try {
                const waContact = await client.getContactById(chatId);
                const resolvedName = waContact.pushname || waContact.name;
                if (resolvedName && resolvedName.trim() !== '') {
                    finalName = resolvedName.trim();
                }
            } catch (err) {
                console.error(`[MessageWorker] WhatsApp contact lookup failed for ${phoneNumber}:`, err.message);
            }
        }

        if (!finalName) {
            finalName = phoneNumber;
        }

        const personalizedMessage = message.replace(/{name}/g, finalName);

        let media = null;
        if (mediaUrl) {
            const { MessageMedia } = require('whatsapp-web.js');
            try {
                media = await MessageMedia.fromUrl(mediaUrl, { unsafeMime: true });
            } catch (err) {
                console.error(`[MessageWorker] Failed to load media for contact ${contactId}:`, err.message);
                // Non-fatal, send without media
            }
        }

        // 6. Send Message — record slot start time for precise pacing
        const slotStart = Date.now();
        console.log(`📤 [MessageWorker] Sending message to ${phoneNumber} via session ${sessionId}...`);
        try {
            await client.sendMessage(
                chatId,
                media || personalizedMessage,
                media ? { caption: personalizedMessage } : {}
            );

            // 7. Mark Sent Atomically & Update Reputation
            await CampaignRepository.markContactSent(contactId, campaignId);
            await ReputationEngine.recordSuccess(sessionId, profileId);

            // 8. Emit Progress
            const updatedCamp = await CampaignRepository.getCampaignById(campaignId);
            SocketManager.emitCampaignProgress(clerkId, {
                campaignId,
                status: 'sent',
                number: phoneNumber,
                sent: updatedCamp?.sent_count || 0,
                failed: updatedCamp?.failed_count || 0,
                total: updatedCamp?.total_contacts || 0
            });

            console.log(`✅ [MessageWorker] Successfully sent to ${phoneNumber}`);
            return { success: true };
        } catch (err) {
            console.error(`❌ [MessageWorker] Delivery failed for ${phoneNumber}:`, err.message);
            // Throw so BullMQ can capture the error and retry if attempts remain
            throw err;
        } finally {
            // 9. Precise pacing: sleep for the remainder of paceMs so that
            //    total slot time = paceMs regardless of how long the send took.
            //    Example: send took 1.2s → sleep 18.8s → next message at exactly T+20s
            const paceMs = 120000; // 2 minutes fixed delay
            const elapsed = Date.now() - slotStart;
            const remaining = Math.max(0, paceMs - elapsed);
            if (remaining > 0) {
                await new Promise(r => setTimeout(r, remaining));
            }
        }
    }

    /**
     * BullMQ Failed Event Hook
     * This is where we handle the terminal failure of a message job.
     */
    async onFailed(job, err) {
        if (!job) return;

        const maxAttempts = job.opts.attempts || 1;
        const { contactId, campaignId, profileId, clerkId, phoneNumber } = job.data;

        // Check if this failure exhausted all available retries
        if (job.attemptsMade >= maxAttempts) {
            console.log(`💥 [MessageWorker] Terminal failure for job ${job.id} (Attempt ${job.attemptsMade}/${maxAttempts}). Processing refund...`);

            try {
                // Mark terminal failure in DB
                await CampaignRepository.markContactFailed(contactId, err.message, false);

                // Record failure in reputation engine
                const ReputationEngine = require('../services/ReputationEngine');
                await ReputationEngine.recordFailure(job.data.sessionId, profileId).catch(() => { });

                // Refund 1 credit for this failed send
                await CampaignRepository.refundCredits(
                    profileId, campaignId, 1,
                    `Failed send to ${phoneNumber}`,
                    `contact:${contactId}`
                );

                // Emit final progress update for this contact
                const updatedCamp = await CampaignRepository.getCampaignById(campaignId);
                SocketManager.emitCampaignProgress(clerkId, {
                    campaignId,
                    status: 'failed',
                    number: phoneNumber,
                    sent: updatedCamp?.sent_count || 0,
                    failed: updatedCamp?.failed_count || 0,
                    total: updatedCamp?.total_contacts || 0
                });
            } catch (dbErr) {
                console.error(`💥 [MessageWorker] DB update failed during terminal failure of ${job.id}:`, dbErr.message);
            }
        } else {
            // Transient failure, scheduled for retry
            console.log(`🔄 [MessageWorker] Job ${job.id} failed (Attempt ${job.attemptsMade}/${maxAttempts}). Scheduled for retry.`);

            try {
                // Keep status 'pending' but increment retry count in DB
                const nextRetry = new Date(Date.now() + 10000); // Rough estimate, actual is driven by BullMQ backoff
                await CampaignRepository.markContactFailed(contactId, err.message, true, nextRetry);

                // Emit progress so the UI doesn't look frozen during exponential backoff
                const updatedCamp = await CampaignRepository.getCampaignById(campaignId);
                SocketManager.emitCampaignProgress(clerkId, {
                    campaignId,
                    status: 'delayed', // Special status to show 'Retrying...' in UI
                    number: phoneNumber,
                    failed_reason: err.message,
                    sent: updatedCamp?.sent_count || 0,
                    failed: updatedCamp?.failed_count || 0,
                    total: updatedCamp?.total_contacts || 0,
                    next_retry: nextRetry
                });
            } catch (dbErr) {
                console.error(`🔄 [MessageWorker] DB update failed during transient failure of ${job.id}:`, dbErr.message);
            }
        }
    }
}

module.exports = MessageWorker;
