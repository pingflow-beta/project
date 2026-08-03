-- ══════════════════════════════════════════════════════════════════════════════
-- ADMIN OPERATIONAL CONTROL PLANE SCHEMA
-- Migration: admin_control_plane_v1
-- ══════════════════════════════════════════════════════════════════════════════

-- Append-only admin audit log.
-- Every admin action is recorded BEFORE execution (optimistic) and
-- updated with an outcome AFTER (completed | failed | reverted).
-- This provides a complete, immutable incident timeline for replay.
CREATE TABLE IF NOT EXISTS admin_audit_log (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  operator_id     UUID NOT NULL,          -- Profile UUID of the admin performing the action
  action_type     TEXT NOT NULL,          -- e.g., CAMPAIGN_PAUSE, ACCOUNT_SUSPEND
  target_type     TEXT NOT NULL,          -- e.g., 'campaign', 'session', 'profile', 'system'
  target_id       TEXT NOT NULL,          -- The ID of the affected entity
  reason          TEXT,                   -- Human-readable justification (required for audit)
  outcome         TEXT DEFAULT 'started', -- started | completed | failed | reverted
  meta            JSONB DEFAULT '{}',     -- Arbitrary structured data (refund count, new status, etc.)
  created_at      TIMESTAMPTZ DEFAULT NOW(),
  completed_at    TIMESTAMPTZ             -- Set when action resolves
);

-- RLS: Only service_role (backend) can write. Admins read via service_role API.
ALTER TABLE admin_audit_log ENABLE ROW LEVEL SECURITY;
CREATE POLICY "service_role_only" ON admin_audit_log
  USING (auth.role() = 'service_role');

-- Index for fast paginated reads by operator or by target
CREATE INDEX IF NOT EXISTS idx_audit_log_operator    ON admin_audit_log (operator_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_log_target      ON admin_audit_log (target_type, target_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_log_action_type ON admin_audit_log (action_type, created_at DESC);

-- Add cooldown_until column to whatsapp_session_reputation if the table exists.
-- Safe to run even if the base reputation schema hasn't been applied yet.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public'
      AND table_name   = 'whatsapp_session_reputation'
  ) THEN
    -- Add column if missing
    ALTER TABLE whatsapp_session_reputation
      ADD COLUMN IF NOT EXISTS cooldown_until TIMESTAMPTZ;

    -- Partial index for quick active-cooldown lookups
    IF NOT EXISTS (
      SELECT 1 FROM pg_indexes
      WHERE tablename = 'whatsapp_session_reputation'
        AND indexname  = 'idx_rep_cooldown'
    ) THEN
      CREATE INDEX idx_rep_cooldown
        ON whatsapp_session_reputation (cooldown_until)
        WHERE cooldown_until IS NOT NULL;
    END IF;

    RAISE NOTICE 'cooldown_until column and index applied to whatsapp_session_reputation.';
  ELSE
    RAISE NOTICE 'whatsapp_session_reputation does not exist yet — skipping cooldown_until migration. Run your reputation schema first, then re-run this file.';
  END IF;
END $$;
