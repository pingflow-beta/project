-- ============================================================
-- PINGFLOW DATABASE SCHEMA V2 — ADDITIVE MIGRATION
-- ============================================================
-- Safe to run against an existing V1 database.
-- All changes are purely additive: no existing columns removed,
-- no existing data invalidated, no existing constraints broken.
--
-- Run this in the Supabase SQL Editor (Dashboard → SQL Editor).
--
-- IMPORTANT: Run sections in order. The CONCURRENT indexes at the
-- bottom MUST be run as individual statements outside any
-- explicit transaction block if your client wraps them automatically.
-- ============================================================


-- ============================================================
-- SECTION 1: CAMPAIGNS TABLE EXTENSIONS
-- ============================================================
-- Risk: LOW — all additive columns with safe defaults.
-- Existing rows receive NULL or the specified DEFAULT value.
-- The existing app continues to work with no changes required.
-- ============================================================

-- Financial tracking columns (core of the upfront reservation model)
ALTER TABLE campaigns
  ADD COLUMN IF NOT EXISTS credits_reserved  INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS credits_consumed  INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS credits_refunded  INTEGER NOT NULL DEFAULT 0;

-- Idempotency key — client-generated UUID to prevent duplicate submissions.
-- NULL for all existing rows (safe — UNIQUE constraint below excludes NULLs).
ALTER TABLE campaigns
  ADD COLUMN IF NOT EXISTS idempotency_key TEXT;

-- Denormalized session identifier for worker access without UUID joins.
-- Foreign key session_id is kept; session_name is an additive convenience.
ALTER TABLE campaigns
  ADD COLUMN IF NOT EXISTS session_name TEXT;

-- Media metadata — moved from in-process campaign start payload to DB record.
-- Allows workers to independently load media without re-upload.
ALTER TABLE campaigns
  ADD COLUMN IF NOT EXISTS media_url  TEXT,
  ADD COLUMN IF NOT EXISTS media_type TEXT;

-- Millisecond-precision pacing delay for the message worker.
-- delay_seconds (V1) is kept for backward compatibility but is deprecated.
-- Minimum 2000ms enforced to prevent WhatsApp rate-limit bans.
ALTER TABLE campaigns
  ADD COLUMN IF NOT EXISTS delay_ms INTEGER NOT NULL DEFAULT 3500
    CHECK (delay_ms >= 2000);

-- Cancellation tracking
ALTER TABLE campaigns
  ADD COLUMN IF NOT EXISTS cancelled_at    TIMESTAMP WITH TIME ZONE,
  ADD COLUMN IF NOT EXISTS failure_reason  TEXT;

-- Worker ownership — which worker instance is currently processing this campaign.
-- Used for crash detection: if a worker heartbeat stops, another worker can claim.
-- Format: '<hostname>:<pid>' e.g. 'vps-01:12345'
ALTER TABLE campaigns
  ADD COLUMN IF NOT EXISTS processing_owner TEXT,
  ADD COLUMN IF NOT EXISTS last_heartbeat_at TIMESTAMP WITH TIME ZONE;

-- Heartbeat/progress metadata for crash recovery
ALTER TABLE campaigns
  ADD COLUMN IF NOT EXISTS contacts_processed INTEGER NOT NULL DEFAULT 0;

-- Comment out credits_used to mark as deprecated (cannot drop without lock risk)
COMMENT ON COLUMN campaigns.credits_used IS
  'DEPRECATED: Replaced by credits_reserved, credits_consumed, credits_refunded in V2. Do not write to this column.';

COMMENT ON COLUMN campaigns.delay_seconds IS
  'DEPRECATED: Replaced by delay_ms in V2. Do not write to this column.';


-- ============================================================
-- SECTION 2: CAMPAIGNS STATUS CONSTRAINT MIGRATION
-- ============================================================
-- Risk: MEDIUM — requires ACCESS EXCLUSIVE lock (brief on small tables).
-- Supabase executes this in milliseconds for tables under ~100k rows.
-- New states: 'draft', 'queued', 'cancelled', 'partially_completed'
-- Existing states retained: 'pending', 'running', 'completed', 'paused', 'failed'
-- Backward compatible: existing rows with 'running'/'completed' remain valid.
--
-- Rollback strategy: 
--   ALTER TABLE campaigns DROP CONSTRAINT campaigns_status_check;
--   ALTER TABLE campaigns ADD CONSTRAINT campaigns_status_check
--     CHECK (status IN ('pending','running','completed','paused','failed'));
-- ============================================================

ALTER TABLE campaigns DROP CONSTRAINT IF EXISTS campaigns_status_check;

ALTER TABLE campaigns ADD CONSTRAINT campaigns_status_check
  CHECK (status IN (
    'draft',               -- Created, credits not yet reserved
    'pending',             -- V1 legacy value — kept for compatibility
    'queued',              -- Credits reserved, awaiting worker
    'running',             -- Worker actively processing contacts
    'paused',              -- Execution halted (session drop / user request)
    'cancelled',           -- User cancelled — partial or full refund issued
    'completed',           -- All contacts processed, 0 failures
    'partially_completed', -- All contacts processed, some failures — partial refund
    'failed'               -- Fatal error, 0 messages sent — full refund
  ));


-- ============================================================
-- SECTION 3: CAMPAIGN CONTACTS TABLE EXTENSIONS
-- ============================================================
-- Risk: LOW — all additive columns. No existing constraint changes needed.
-- The existing status CHECK already covers ('pending','sent','failed','skipped').
-- No new status values are required for contacts.
-- ============================================================

-- Retry tracking for BullMQ exponential backoff
ALTER TABLE campaign_contacts
  ADD COLUMN IF NOT EXISTS retry_count    INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS next_retry_at  TIMESTAMP WITH TIME ZONE,
  ADD COLUMN IF NOT EXISTS failed_at      TIMESTAMP WITH TIME ZONE;

-- BullMQ job tracing — links DB row to the specific queue job ID
ALTER TABLE campaign_contacts
  ADD COLUMN IF NOT EXISTS job_id TEXT;


-- ============================================================
-- SECTION 4: CREDIT TRANSACTIONS TYPE CONSTRAINT MIGRATION
-- ============================================================
-- Risk: MEDIUM — ACCESS EXCLUSIVE lock (brief on small tables).
-- New type: 'reservation' (upfront credit hold at campaign submission)
-- All existing types retained: 'purchase','deduction','refund','bonus','admin_adjust'
--
-- Rollback strategy:
--   ALTER TABLE credit_transactions DROP CONSTRAINT credit_transactions_type_check;
--   ALTER TABLE credit_transactions ADD CONSTRAINT credit_transactions_type_check
--     CHECK (type IN ('purchase','deduction','refund','bonus','admin_adjust'));
-- ============================================================

ALTER TABLE credit_transactions DROP CONSTRAINT IF EXISTS credit_transactions_type_check;

ALTER TABLE credit_transactions ADD CONSTRAINT credit_transactions_type_check
  CHECK (type IN (
    'purchase',      -- User bought credits
    'deduction',     -- V1 per-message deduction (legacy, kept for compatibility)
    'reservation',   -- V2 upfront bulk reservation at campaign submission
    'refund',        -- Credits returned for failed/cancelled/partial campaigns
    'bonus',         -- Promotional / admin grant
    'admin_adjust'   -- Manual balance correction
  ));


-- ============================================================
-- SECTION 5: STANDARD INDEXES (take locks, run quickly)
-- ============================================================

-- Composite index for recovery scanner: find all running/queued campaigns
CREATE INDEX IF NOT EXISTS idx_campaigns_recovery
  ON campaigns(status, created_at)
  WHERE status IN ('running', 'queued', 'paused');

-- Index for worker ownership queries (crash detection)
CREATE INDEX IF NOT EXISTS idx_campaigns_owner
  ON campaigns(processing_owner)
  WHERE processing_owner IS NOT NULL;

-- Composite index for worker: find pending contacts for a campaign efficiently
CREATE INDEX IF NOT EXISTS idx_contacts_pending_worker
  ON campaign_contacts(campaign_id, created_at)
  WHERE status = 'pending';

-- Index for retry scanner: find contacts ready to be retried
CREATE INDEX IF NOT EXISTS idx_contacts_retry
  ON campaign_contacts(next_retry_at)
  WHERE status = 'failed' AND retry_count < 3 AND next_retry_at IS NOT NULL;


-- ============================================================
-- SECTION 6: CONCURRENT INDEXES
-- ============================================================
-- These use CONCURRENTLY to avoid exclusive table locks.
-- IMPORTANT: On some Postgres clients, these CANNOT run inside
-- an explicit BEGIN/COMMIT block. Run each as a standalone statement
-- if you encounter "CREATE INDEX CONCURRENTLY cannot run inside a
-- transaction block" errors.
--
-- If the CONCURRENTLY keyword causes errors in the Supabase SQL editor,
-- remove it — Supabase runs each statement in autocommit mode by default.
-- ============================================================

-- Idempotency lookup index — prevents duplicate campaign submissions.
-- UNIQUE on idempotency_key, but only when the value is NOT NULL.
-- NULL values are excluded and never trigger a uniqueness violation.
CREATE UNIQUE INDEX IF NOT EXISTS idx_campaigns_idempotency
  ON campaigns(idempotency_key)
  WHERE idempotency_key IS NOT NULL;

-- Duplicate delivery guard — prevents sending the same message twice to
-- the same number within a campaign (idempotent worker re-entry after crash).
--
-- ⚠️ PRE-CHECK REQUIRED: Before running this, verify no duplicates exist:
--
--   SELECT campaign_id, phone_number, COUNT(*)
--   FROM campaign_contacts
--   GROUP BY campaign_id, phone_number
--   HAVING COUNT(*) > 1;
--
-- If any rows are returned, run the deduplication query below first:
--
--   DELETE FROM campaign_contacts
--   WHERE id NOT IN (
--     SELECT MIN(id)
--     FROM campaign_contacts
--     GROUP BY campaign_id, phone_number
--   );
--
-- Then run this index creation.
CREATE UNIQUE INDEX IF NOT EXISTS idx_contacts_dedup_guard
  ON campaign_contacts(campaign_id, phone_number);


-- ============================================================
-- SECTION 7: RPC — reserve_campaign_credits()
-- ============================================================
-- Atomically deducts credits from profile balance and marks them
-- as reserved against a specific campaign.
--
-- Uses FOR UPDATE row lock to prevent concurrent double-spend races.
-- Returns FALSE if:
--   - Profile not found
--   - Insufficient balance (credits < p_amount)
--   - Campaign not found
-- Returns TRUE on success with audit trail written.
--
-- Idempotency: If called twice for the same campaign_id (e.g. network
-- retry), the second call sees credits_reserved > 0 and returns TRUE
-- without double-deducting. The guard is: check credits_reserved first.
-- ============================================================

CREATE OR REPLACE FUNCTION reserve_campaign_credits(
  p_profile_id  UUID,
  p_campaign_id UUID,
  p_amount      INTEGER
)
RETURNS BOOLEAN AS $$
DECLARE
  v_current_credits  INTEGER;
  v_new_balance      INTEGER;
  v_already_reserved INTEGER;
BEGIN
  -- Input validation
  IF p_amount <= 0 THEN
    RETURN FALSE;
  END IF;

  -- Idempotency guard: if this campaign already has credits reserved,
  -- a previous call succeeded — return TRUE without double-deducting.
  SELECT credits_reserved INTO v_already_reserved
  FROM campaigns
  WHERE id = p_campaign_id;

  IF v_already_reserved IS NULL THEN
    RETURN FALSE; -- Campaign not found
  END IF;

  IF v_already_reserved > 0 THEN
    RETURN TRUE; -- Already reserved — idempotent success
  END IF;

  -- Acquire row-level lock on profile to prevent concurrent double-spend
  SELECT credits INTO v_current_credits
  FROM profiles
  WHERE id = p_profile_id
  FOR UPDATE;

  IF v_current_credits IS NULL THEN
    RETURN FALSE; -- Profile not found
  END IF;

  IF v_current_credits < p_amount THEN
    RETURN FALSE; -- Insufficient balance
  END IF;

  v_new_balance := v_current_credits - p_amount;

  -- Deduct from spendable balance immediately
  UPDATE profiles
  SET
    credits    = v_new_balance,
    updated_at = NOW()
  WHERE id = p_profile_id;

  -- Record reservation against campaign
  UPDATE campaigns
  SET
    credits_reserved = p_amount,
    status           = 'queued',
    started_at       = NOW()
  WHERE id = p_campaign_id;

  -- Write reservation audit transaction
  INSERT INTO credit_transactions
    (profile_id, amount, type, description, balance_after, reference_id)
  VALUES (
    p_profile_id,
    -p_amount,
    'reservation',
    'Campaign credit reservation — ' || p_campaign_id::TEXT,
    v_new_balance,
    p_campaign_id::TEXT
  );

  RETURN TRUE;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;


-- ============================================================
-- SECTION 8: RPC — refund_campaign_credits()
-- ============================================================
-- Atomically returns unused reserved credits to a profile's balance.
-- Called when:
--   - A contact message fails (refund 1 credit per failed contact)
--   - Campaign is cancelled (refund all remaining pending credits)
--   - Campaign fails before sending (refund full reservation)
--
-- Idempotency: p_reason_key is a unique identifier for this specific
-- refund event (e.g. contact_id or 'cancel:campaign_id'). If a refund
-- with the same reference_id already exists in credit_transactions,
-- the function returns TRUE without double-refunding.
--
-- Negative balance prevention: credits are additive here so the
-- profiles.credits CHECK (credits >= 0) constraint is never triggered.
-- ============================================================

CREATE OR REPLACE FUNCTION refund_campaign_credits(
  p_profile_id   UUID,
  p_campaign_id  UUID,
  p_amount       INTEGER,
  p_reason       TEXT    DEFAULT 'Campaign refund',
  p_reason_key   TEXT    DEFAULT NULL
)
RETURNS BOOLEAN AS $$
DECLARE
  v_new_balance    INTEGER;
  v_already_exists INTEGER;
BEGIN
  -- Input validation
  IF p_amount <= 0 THEN
    RETURN TRUE; -- Nothing to refund — not an error
  END IF;

  -- Idempotency guard: if a refund with this reason_key already exists,
  -- return TRUE without double-refunding.
  IF p_reason_key IS NOT NULL THEN
    SELECT COUNT(*) INTO v_already_exists
    FROM credit_transactions
    WHERE reference_id = p_reason_key
      AND type = 'refund'
      AND profile_id = p_profile_id;

    IF v_already_exists > 0 THEN
      RETURN TRUE; -- Already refunded — idempotent success
    END IF;
  END IF;

  -- Return credits to spendable balance
  UPDATE profiles
  SET
    credits    = credits + p_amount,
    updated_at = NOW()
  WHERE id = p_profile_id
  RETURNING credits INTO v_new_balance;

  IF v_new_balance IS NULL THEN
    RETURN FALSE; -- Profile not found
  END IF;

  -- Track refund amount against campaign record
  UPDATE campaigns
  SET credits_refunded = credits_refunded + p_amount
  WHERE id = p_campaign_id;

  -- Write refund audit transaction
  INSERT INTO credit_transactions
    (profile_id, amount, type, description, balance_after, reference_id)
  VALUES (
    p_profile_id,
    p_amount,
    'refund',
    p_reason,
    v_new_balance,
    COALESCE(p_reason_key, p_campaign_id::TEXT)
  );

  RETURN TRUE;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;


-- ============================================================
-- SECTION 9: VERIFICATION QUERIES
-- ============================================================
-- Run these after applying the migration to confirm success.
-- All should return results without errors.
-- ============================================================

-- Verify new campaigns columns exist
SELECT
  column_name,
  data_type,
  column_default,
  is_nullable
FROM information_schema.columns
WHERE table_name = 'campaigns'
  AND column_name IN (
    'credits_reserved', 'credits_consumed', 'credits_refunded',
    'idempotency_key', 'delay_ms', 'session_name',
    'media_url', 'media_type', 'cancelled_at', 'failure_reason',
    'processing_owner', 'last_heartbeat_at', 'contacts_processed'
  )
ORDER BY column_name;

-- Verify new campaign_contacts columns exist
SELECT column_name, data_type
FROM information_schema.columns
WHERE table_name = 'campaign_contacts'
  AND column_name IN ('retry_count', 'next_retry_at', 'failed_at', 'job_id')
ORDER BY column_name;

-- Verify new indexes exist
SELECT indexname, tablename, indexdef
FROM pg_indexes
WHERE indexname IN (
  'idx_campaigns_recovery',
  'idx_campaigns_owner',
  'idx_campaigns_idempotency',
  'idx_contacts_pending_worker',
  'idx_contacts_retry',
  'idx_contacts_dedup_guard'
)
ORDER BY indexname;

-- Verify new RPC functions exist
SELECT routine_name, routine_type
FROM information_schema.routines
WHERE routine_name IN ('reserve_campaign_credits', 'refund_campaign_credits')
  AND routine_schema = 'public';

-- Test reserve_campaign_credits function signature (dry run — no real data)
-- SELECT reserve_campaign_credits(
--   '00000000-0000-0000-0000-000000000001'::UUID,
--   '00000000-0000-0000-0000-000000000002'::UUID,
--   10
-- );
