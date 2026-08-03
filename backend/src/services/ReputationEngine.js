const supabase = require('../config/supabase');

class ReputationEngine {

  /**
   * Retrieves or initializes the reputation record for a WhatsApp session.
   * NEVER throws — always returns a safe default if the table is missing or DB fails.
   */
  async getOrInitReputation(profileId, sessionId) {
    const SAFE_DEFAULT = {
      session_id: sessionId,
      profile_id: profileId,
      status: 'WARMUP',
      total_sent: 0,
      total_failed: 0,
      disconnect_count: 0,
      first_connected_at: new Date().toISOString(),
    };

    try {
      // 1. Try to fetch existing record
      const { data: existing } = await supabase
        .from('whatsapp_session_reputation')
        .select('*')
        .eq('session_id', sessionId)
        .maybeSingle();

      if (existing) return existing;

      // 2. Row doesn't exist — try to create it
      const { data: inserted, error: insertErr } = await supabase
        .from('whatsapp_session_reputation')
        .insert({
          profile_id: profileId,
          session_id: sessionId,
          first_connected_at: new Date().toISOString(),
          status: 'WARMUP',
          total_sent: 0,
          total_failed: 0,
          disconnect_count: 0,
        })
        .select('*')
        .single();

      if (insertErr) {
        // Insert failed (race condition or table doesn't exist) — try re-fetching
        const { data: refetched } = await supabase
          .from('whatsapp_session_reputation')
          .select('*')
          .eq('session_id', sessionId)
          .maybeSingle();

        return refetched || SAFE_DEFAULT;
      }

      return inserted || SAFE_DEFAULT;

    } catch (err) {
      // Table might not exist at all — return safe default, never crash
      console.warn(`[ReputationEngine] getOrInitReputation failed (${err.message}). Using safe default.`);
      return SAFE_DEFAULT;
    }
  }

  /**
   * Evaluates if a session is safe to send a message right now.
   * NEVER blocks sends due to DB/table errors — reputation is analytics, not a gatekeeper.
   */
  async evaluateSafety(profileId, sessionId) {
    const SAFE_DEFAULT = { status: 'WARMUP', total_sent: 0, total_failed: 0, disconnect_count: 0 };

    let rep;
    try {
      rep = await this.getOrInitReputation(profileId, sessionId);
    } catch (err) {
      console.warn(`[ReputationEngine] evaluateSafety skipped: ${err.message}`);
      return SAFE_DEFAULT;
    }

    if (!rep) return SAFE_DEFAULT;

    // Only block if explicitly banned
    if (rep.status === 'BANNED' || rep.status === 'RESTRICTED') {
      throw new Error(`CircuitBreaker: Session is in ${rep.status} state.`);
    }

    // Warmup daily limit check
    try {
      const firstConnected = new Date(rep.first_connected_at || Date.now());
      const daysActive = Math.floor((Date.now() - firstConnected) / (1000 * 60 * 60 * 24)) + 1;

      let dailyLimit = Infinity;
      if (daysActive === 1) dailyLimit = 50;
      else if (daysActive === 2) dailyLimit = 200;
      else if (daysActive === 3) dailyLimit = 500;

      if (daysActive <= 3 && (rep.total_sent || 0) >= dailyLimit) {
        throw new Error(`WarmupLimitExceeded: Day ${daysActive} limit is ${dailyLimit} sends.`);
      }

      // Circuit breaker: > 30% failure rate after 10+ sends
      const totalAttempts = (rep.total_sent || 0) + (rep.total_failed || 0);
      if (totalAttempts >= 10) {
        const failureRate = (rep.total_failed || 0) / totalAttempts;
        if (failureRate > 0.3) {
          try {
            await supabase
              .from('whatsapp_session_reputation')
              .update({ status: 'RESTRICTED' })
              .eq('session_id', sessionId);
            const SocketManager = require('../sockets/SocketManager');
            SocketManager.emitCircuitBreakerTripped(profileId, { sessionId, failureRate });
          } catch (_) { /* non-fatal */ }
          throw new Error(`CircuitBreaker: Critical failure rate of ${(failureRate * 100).toFixed(1)}%. Halting.`);
        }
      }
    } catch (limitErr) {
      if (limitErr.message.includes('WarmupLimitExceeded') || limitErr.message.includes('CircuitBreaker')) {
        throw limitErr; // Re-throw legitimate business logic errors
      }
      // Any other error (DB schema issue etc.) — don't block the send
      console.warn(`[ReputationEngine] Limit check failed (${limitErr.message}). Proceeding with send.`);
    }

    return rep;
  }

  /**
   * Dynamic delay multiplier — safe to call even with a default rep object
   */
  calculateDynamicDelay(baseDelayMs, repRecord) {
    if (!repRecord) return baseDelayMs;
    if (repRecord.status === 'RESTRICTED') return baseDelayMs * 5.0;

    const totalAttempts = (repRecord.total_sent || 0) + (repRecord.total_failed || 0);
    if (totalAttempts === 0) return baseDelayMs;

    const failureRate = (repRecord.total_failed || 0) / totalAttempts;
    if (failureRate > 0.15 || (repRecord.disconnect_count || 0) > 5) return baseDelayMs * 2.0;
    if ((repRecord.total_sent || 0) > 1000 && failureRate < 0.05 && (repRecord.disconnect_count || 0) < 2) return baseDelayMs * 0.8;
    return baseDelayMs;
  }

  async recordSuccess(sessionId, profileId) {
    try {
      await supabase.rpc('increment_reputation_success', { p_session_id: sessionId });
      if (profileId) {
        const SocketManager = require('../sockets/SocketManager');
        SocketManager.emitSessionHealthUpdated(profileId, { sessionId });
      }
    } catch (_) { /* non-fatal */ }
  }

  async recordFailure(sessionId, profileId) {
    try {
      await supabase.rpc('increment_reputation_failure', { p_session_id: sessionId });
      if (profileId) {
        const SocketManager = require('../sockets/SocketManager');
        SocketManager.emitSessionHealthUpdated(profileId, { sessionId });
      }
    } catch (_) { /* non-fatal */ }
  }

  async recordDisconnect(sessionId, profileId) {
    try {
      await supabase.rpc('increment_reputation_disconnect', { p_session_id: sessionId });
      if (profileId) {
        const SocketManager = require('../sockets/SocketManager');
        SocketManager.emitSessionHealthUpdated(profileId, { sessionId });
        SocketManager.emitOperationalEvent(profileId, 'disconnect_detected', {
          sessionId,
          message: 'WhatsApp connection lost. Automatic recovery initiated.',
        });
      }
    } catch (_) { /* non-fatal */ }
  }
}

module.exports = new ReputationEngine();
