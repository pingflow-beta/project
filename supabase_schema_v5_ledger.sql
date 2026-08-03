-- ==============================================================================
-- PINGFLOW V5: LEDGER-BASED ACCOUNTING & SEPARATE CREDIT EXPIRATIONS
-- ==============================================================================

-- 1. CREDIT BALANCES TABLE
-- Replaces single integer columns with distinct batches of credits.
CREATE TABLE IF NOT EXISTS credit_balances (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    profile_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    amount INTEGER NOT NULL CHECK (amount >= 0),
    type TEXT NOT NULL CHECK (type IN ('FREE', 'PLAN', 'TOPUP')),
    expires_at TIMESTAMPTZ, -- NULL means it never expires (Topup)
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX idx_credit_balances_profile_active 
  ON credit_balances(profile_id, expires_at) 
  WHERE amount > 0;

-- 2. ATOMIC CREDIT RESERVATION V4 (Ledger Deductions)
-- Deducts from the closest expiring batches first.
CREATE OR REPLACE FUNCTION reserve_campaign_credits_v4(
    p_profile_id UUID,
    p_campaign_id UUID,
    p_amount INTEGER
)
RETURNS BOOLEAN
LANGUAGE plpgsql
AS $$
DECLARE
    v_already_reserved INTEGER;
    v_total_available INTEGER;
    v_remaining_to_deduct INTEGER := p_amount;
    v_batch RECORD;
    v_deduction INTEGER;
    v_total_monthly INTEGER := 0;
    v_total_topup INTEGER := 0;
BEGIN
    -- 1. Idempotency Check
    SELECT credits_reserved INTO v_already_reserved
    FROM campaigns
    WHERE id = p_campaign_id;

    IF v_already_reserved > 0 THEN
        RETURN TRUE; 
    END IF;

    -- 2. Lock and sum active balances
    SELECT COALESCE(SUM(amount), 0) INTO v_total_available
    FROM credit_balances
    WHERE profile_id = p_profile_id
      AND amount > 0
      AND (expires_at IS NULL OR expires_at > NOW())
    FOR UPDATE; -- Lock rows

    IF v_total_available < p_amount THEN
        RAISE EXCEPTION 'Insufficient total credits (Requires %, Has %)', p_amount, v_total_available;
    END IF;

    -- 3. Deduct iteratively from batches
    -- Order: Expires soonest first, then NULLs (Topups) last.
    FOR v_batch IN 
        SELECT id, amount, type 
        FROM credit_balances
        WHERE profile_id = p_profile_id
          AND amount > 0
          AND (expires_at IS NULL OR expires_at > NOW())
        ORDER BY expires_at ASC NULLS LAST
        FOR UPDATE
    LOOP
        IF v_remaining_to_deduct = 0 THEN
            EXIT;
        END IF;

        IF v_batch.amount >= v_remaining_to_deduct THEN
            v_deduction := v_remaining_to_deduct;
        ELSE
            v_deduction := v_batch.amount;
        END IF;

        -- Update the batch
        UPDATE credit_balances 
        SET amount = amount - v_deduction, updated_at = NOW()
        WHERE id = v_batch.id;

        v_remaining_to_deduct := v_remaining_to_deduct - v_deduction;
    END LOOP;

    -- 4. Sync denormalized columns on profiles for UI compatibility
    SELECT 
        COALESCE(SUM(CASE WHEN type IN ('FREE', 'PLAN') THEN amount ELSE 0 END), 0),
        COALESCE(SUM(CASE WHEN type = 'TOPUP' THEN amount ELSE 0 END), 0)
    INTO v_total_monthly, v_total_topup
    FROM credit_balances
    WHERE profile_id = p_profile_id
      AND amount > 0
      AND (expires_at IS NULL OR expires_at > NOW());

    UPDATE profiles
    SET monthly_credits = v_total_monthly,
        topup_credits = v_total_topup
    WHERE id = p_profile_id;

    -- 5. Finalize Campaign Reservation
    UPDATE campaigns
    SET credits_reserved = p_amount,
        status = 'queued',
        started_at = NOW()
    WHERE id = p_campaign_id;

    RETURN TRUE;
END;
$$;

-- 6. ATOMIC PAYMENT PROCESSOR V5 (Ledger)
CREATE OR REPLACE FUNCTION process_topup_payment_v5(
    p_transaction_id UUID,
    p_payment_id TEXT,
    p_profile_id UUID,
    p_credits INTEGER
)
RETURNS BOOLEAN
LANGUAGE plpgsql
AS $$
BEGIN
    -- Ensure transaction is not already captured
    UPDATE payment_transactions
    SET status = 'CAPTURED', razorpay_payment_id = p_payment_id, credits_added = p_credits, updated_at = NOW()
    WHERE id = p_transaction_id AND status = 'CREATED';

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Transaction not found or already processed.';
    END IF;

    -- Add to Ledger (TOPUP type never expires)
    INSERT INTO credit_balances (profile_id, amount, type, expires_at)
    VALUES (p_profile_id, p_credits, 'TOPUP', NULL);

    -- Sync UI totals
    UPDATE profiles
    SET topup_credits = COALESCE((SELECT SUM(amount) FROM credit_balances WHERE profile_id = p_profile_id AND type = 'TOPUP'), 0)
    WHERE id = p_profile_id;

    -- Log to legacy ledger
    INSERT INTO credit_transactions (profile_id, amount, description)
    VALUES (p_profile_id, p_credits, 'Topup Credits Purchased (Tx: ' || p_payment_id || ')');

    RETURN TRUE;
END;
$$;
