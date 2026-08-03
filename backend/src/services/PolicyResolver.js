const supabase = require('../config/supabase');

/**
 * Centrally manages all operational constraints based on Plan Tiers and Roles.
 * SINGLE SOURCE OF TRUTH for limits, queues, watermarks, and capacities.
 */

const PLAN_CONSTRAINTS = {
  STARTER: {
    maxSessions: 1,
    maxActiveCampaigns: 1,
    queuePriority: 10,
    watermarkEnforced: true,
    concurrencyLimit: 5,
    dailyMessageLimit: 50,
  },
  SCALE: {
    maxSessions: 2,
    maxActiveCampaigns: 2,
    queuePriority: 5,
    watermarkEnforced: false,
    concurrencyLimit: 20,
    dailyMessageLimit: 10000,
  },
  GROWTH: {
    maxSessions: 4,
    maxActiveCampaigns: 5,
    queuePriority: 1,
    watermarkEnforced: false,
    concurrencyLimit: 50,
    dailyMessageLimit: 50000,
  },
  SUPER_ADMIN: {
    maxSessions: 99,
    maxActiveCampaigns: 99,
    queuePriority: 1,
    watermarkEnforced: false,
    concurrencyLimit: 100,
    dailyMessageLimit: null, // Unlimited
  }
};

class PolicyResolver {
  /**
   * Resolves the full operational policy for a given profile ID.
   */
  async resolveOperationalPolicy(profileId) {
    // 1. Fetch Profile & Role
    const { data: profile, error: profileErr } = await supabase
      .from('profiles')
      .select('role, has_purchase_history, topup_credits')
      .eq('id', profileId)
      .single();

    if (profileErr || !profile) {
      throw new Error(`Policy resolution failed: Profile ${profileId} not found.`);
    }

    // Admins bypass standard SaaS tier restrictions
    if (profile.role === 'admin') {
      return {
        tier: 'SUPER_ADMIN',
        status: 'ACTIVE',
        ...PLAN_CONSTRAINTS.SUPER_ADMIN
      };
    }

    // 2. Fetch Subscription Tier
    const { data: subscription, error: subErr } = await supabase
      .from('subscriptions')
      .select('plan_tier, status')
      .eq('profile_id', profileId)
      .single();

    // Default to STARTER trial if no subscription exists
    let tier = 'STARTER';
    let status = 'TRIAL';

    if (!subErr && subscription) {
      tier = subscription.plan_tier;
      status = subscription.status;
    }

    // 3. Construct canonical policy
    const baseConstraints = PLAN_CONSTRAINTS[tier] || PLAN_CONSTRAINTS.STARTER;
    const constraints = { ...baseConstraints };

    // Premium perk: If the user has ever purchased a plan or top-up, remove the watermark.
    if (profile.has_purchase_history) {
      constraints.watermarkEnforced = false;
    }

    return {
      tier,
      status,
      hasPurchaseHistory: profile.has_purchase_history,
      topupCredits: profile.topup_credits || 0,
      ...constraints
    };
  }

  /**
   * Checks if the subscription status allows executing tasks.
   */
  isActive(policy) {
    if (policy.topupCredits > 0) return true;
    return ['ACTIVE', 'TRIAL'].includes(policy.status);
  }

  async validateCampaignCapacity(profileId, policy) {
    if (!this.isActive(policy)) {
      throw new Error(`Subscription status '${policy.status}' does not allow launching campaigns.`);
    }

    const { count, error } = await supabase
      .from('campaigns')
      .select('id', { count: 'exact', head: true })
      .eq('profile_id', profileId)
      .in('status', ['queued', 'running', 'paused']);

    if (error) {
      throw new Error('Failed to validate campaign capacity.');
    }

    if (count >= policy.maxActiveCampaigns) {
      throw new Error(`Plan limit reached: You can only have ${policy.maxActiveCampaigns} active campaigns at a time.`);
    }
  }

  async validateSessionCapacity(profileId, policy) {
    if (!this.isActive(policy)) {
      throw new Error(`Subscription status '${policy.status}' does not allow linking sessions.`);
    }

    const { count, error } = await supabase
      .from('whatsapp_sessions')
      .select('id', { count: 'exact', head: true })
      .eq('profile_id', profileId);

    if (error) {
      throw new Error('Failed to validate session capacity.');
    }

    if (count >= policy.maxSessions) {
      throw new Error(`Plan limit reached: You can only link ${policy.maxSessions} WhatsApp numbers.`);
    }
  }
}

module.exports = new PolicyResolver();
