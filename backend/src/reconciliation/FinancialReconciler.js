const supabase = require('../config/supabase');

/**
 * FinancialReconciler
 * Nightly cron script to audit the financial integrity of the system.
 * It does not mutate data, but logs critical alerts if impossible 
 * accounting states are detected (e.g. negative balances, broken invariants).
 */
class FinancialReconciler {
    constructor() {
        this.lastRun = null;
        this.anomaliesFound = 0;
        this.activeErrors = [];
    }

    async runAudit() {
        this.lastRun = new Date();
        this.activeErrors = [];
        console.log('🏦 [FinancialReconciler] Starting nightly financial audit...');
        let anomalies = 0;

        try {
            // 1. Audit Profiles for Negative Balances
            const { data: negativeProfiles, error: profErr } = await supabase
                .from('profiles')
                .select('id, credits, clerk_id')
                .lt('credits', 0);
            
            if (profErr) throw profErr;

            if (negativeProfiles.length > 0) {
                console.error(`🚨 [FinancialReconciler] ALARM: Found ${negativeProfiles.length} profiles with NEGATIVE credits!`);
                negativeProfiles.forEach(p => console.error(`   -> Profile ${p.id} (Clerk: ${p.clerk_id}) has ${p.credits} credits.`));
                anomalies += negativeProfiles.length;
            }

            // 2. Audit Campaigns for Impossible Accounting States
            const { data: brokenCampaigns, error: campErr } = await supabase
                .from('campaigns')
                .select('id, status, credits_reserved, credits_consumed, credits_refunded')
                .gt('credits_consumed', supabase.sql`credits_reserved`); // simplistic check

            if (campErr) throw campErr;

            if (brokenCampaigns && brokenCampaigns.length > 0) {
                console.error(`🚨 [FinancialReconciler] ALARM: Found ${brokenCampaigns.length} campaigns where consumed > reserved!`);
                anomalies += brokenCampaigns.length;
            }

            this.anomaliesFound = anomalies;

            if (anomalies === 0) {
                console.log('✅ [FinancialReconciler] Audit passed perfectly. No financial anomalies detected.');
            } else {
                console.warn(`⚠️ [FinancialReconciler] Audit completed with ${anomalies} critical anomalies requiring admin intervention.`);
            }

        } catch (err) {
            this.activeErrors.push(err.message);
            console.error('❌ [FinancialReconciler] Audit failed to run:', err.message);
        }
    }
}

module.exports = new FinancialReconciler();
