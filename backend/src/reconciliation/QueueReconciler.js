const CampaignRepository = require('../repositories/CampaignRepository');

/**
 * QueueReconciler
 * Periodically scans for campaigns that are technically 'running' or 'queued'
 * but have been abandoned by the workers (e.g. due to severe OOM crashes).
 */
class QueueReconciler {
    constructor() {
        this.lastRun = null;
        this.recoveredCount = 0;
        this.activeErrors = [];
    }

    async scanAndRecover() {
        this.lastRun = new Date();
        this.activeErrors = [];
        console.log('🔍 [QueueReconciler] Starting periodic queue reconciliation scan...');
        try {
            // Find campaigns with heartbeats older than 5 minutes
            const stale = await CampaignRepository.getCampaignRecoveryCandidates(5);
            let recovered = 0;
            
            for (const campaign of stale) {
                if (campaign.sent_count > 0 || campaign.status === 'paused') {
                    // If it made some progress, pause it so the user can resume manually
                    const didTransition = await CampaignRepository.transitionStatus(
                        campaign.id, campaign.status, 'paused', {
                            failure_reason: 'Campaign stalled (worker crash) — paused by Reconciler.'
                        }
                    ).catch(() => false);

                    if (didTransition) {
                        console.log(`⏸️ [QueueReconciler] Paused stalled campaign ${campaign.id}`);
                        recovered++;
                    }
                } else {
                    // If no messages were sent, fail it and issue a full refund
                    const didTransition = await CampaignRepository.transitionStatus(
                        campaign.id, campaign.status, 'failed', {
                            failure_reason: 'Campaign abandoned before sending any messages.'
                        }
                    ).catch(() => false);
                    
                    if (didTransition) {
                        const toRefund = (campaign.credits_reserved || 0) - (campaign.credits_refunded || 0);
                        if (toRefund > 0) {
                            await CampaignRepository.refundCredits(
                                campaign.profile_id, campaign.id, toRefund,
                                'Campaign abandoned — full refund',
                                `reconciler_fail:${campaign.id}`
                            ).catch(() => {});
                        }
                        console.log(`🛑 [QueueReconciler] Failed and refunded abandoned campaign ${campaign.id}`);
                        recovered++;
                    }
                }
            }
            this.recoveredCount += recovered;
            console.log(`✅ [QueueReconciler] Scan complete. Handled ${recovered} stalled campaigns.`);
        } catch (err) {
            this.activeErrors.push(err.message);
            console.error('❌ [QueueReconciler] Scan failed:', err.message);
        }
    }
}
module.exports = new QueueReconciler();
