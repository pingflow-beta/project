-- ==============================================================================
-- PINGFLOW V3: MONETIZATION, SUBSCRIPTIONS & RAZORPAY BILLING
-- ==============================================================================

-- 1. SUBSCRIPTIONS TABLE
CREATE TABLE IF NOT EXISTS subscriptions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    profile_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE UNIQUE,
    plan_tier TEXT NOT NULL CHECK (plan_tier IN ('STARTER', 'SCALE', 'GROWTH', 'ENTERPRISE')),
    razorpay_customer_id TEXT,
    razorpay_subscription_id TEXT UNIQUE,
    status TEXT NOT NULL CHECK (status IN ('TRIAL', 'ACTIVE', 'PAST_DUE', 'CANCELLED', 'EXPIRED', 'SUSPENDED')),
    current_period_start TIMESTAMPTZ,
    current_period_end TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX idx_subscriptions_profile_id ON subscriptions(profile_id);
CREATE INDEX idx_subscriptions_status ON subscriptions(status);

-- 2. SPLIT WALLETS (Migrating from single `credits`)
-- We add the new columns, copy existing credits into topup (as a safe migration), and default to 0.
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS monthly_credits INTEGER DEFAULT 0 CHECK (monthly_credits >= 0);
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS topup_credits INTEGER DEFAULT 0 CHECK (topup_credits >= 0);

-- Safe migration: Move existing legacy credits to topup_credits
-- UPDATE profiles SET topup_credits = credits WHERE credits > 0 AND topup_credits = 0;

-- 3. PAYMENT TRANSACTIONS (Topups & Renewals)
CREATE TABLE IF NOT EXISTS payment_transactions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    profile_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    razorpay_order_id TEXT UNIQUE NOT NULL,
    razorpay_payment_id TEXT UNIQUE,
    amount_inr_paise INTEGER NOT NULL,
    currency TEXT DEFAULT 'INR',
    type TEXT NOT NULL CHECK (type IN ('TOPUP', 'SUBSCRIPTION_CREATION', 'SUBSCRIPTION_RENEWAL')),
    credits_added INTEGER DEFAULT 0,
    status TEXT NOT NULL CHECK (status IN ('CREATED', 'AUTHORIZED', 'CAPTURED', 'FAILED', 'REFUNDED')),
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX idx_payment_transactions_profile ON payment_transactions(profile_id);
CREATE INDEX idx_payment_transactions_order ON payment_transactions(razorpay_order_id);

-- 4. WEBHOOK IDEMPOTENCY
CREATE TABLE IF NOT EXISTS webhook_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    event_id TEXT UNIQUE NOT NULL, -- Razorpay event ID
    event_type TEXT NOT NULL,
    payload JSONB NOT NULL,
    processed_at TIMESTAMPTZ DEFAULT NOW()
);

-- 5. ATOMIC CREDIT RESERVATION V3 (Multi-wallet Support)
-- This replaces the V2 function to prioritize monthly_credits over topup_credits.
CREATE OR REPLACE FUNCTION reserve_campaign_credits_v3(
    p_profile_id UUID,
    p_campaign_id UUID,
    p_amount INTEGER
)
RETURNS BOOLEAN
LANGUAGE plpgsql
AS $$
DECLARE
    v_monthly_balance INTEGER;
    v_topup_balance INTEGER;
    v_total_available INTEGER;
    v_monthly_deduction INTEGER := 0;
    v_topup_deduction INTEGER := 0;
    v_already_reserved INTEGER;
BEGIN
    -- 1. Idempotency Check
    SELECT credits_reserved INTO v_already_reserved
    FROM campaigns
    WHERE id = p_campaign_id;

    IF v_already_reserved > 0 THEN
        RETURN TRUE; 
    END IF;

    -- 2. Lock the user's profile for multi-wallet deduction
    SELECT monthly_credits, topup_credits 
    INTO v_monthly_balance, v_topup_balance
    FROM profiles
    WHERE id = p_profile_id
    FOR UPDATE;

    v_total_available := v_monthly_balance + v_topup_balance;

    IF v_total_available < p_amount THEN
        RAISE EXCEPTION 'Insufficient total credits (Requires %, Has %)', p_amount, v_total_available;
    END IF;

    -- 3. Calculate Deductions (Monthly first, then Topup)
    IF v_monthly_balance >= p_amount THEN
        v_monthly_deduction := p_amount;
    ELSE
        v_monthly_deduction := v_monthly_balance;
        v_topup_deduction := p_amount - v_monthly_balance;
    END IF;

    -- 4. Execute atomic updates
    UPDATE profiles 
    SET 
        monthly_credits = monthly_credits - v_monthly_deduction,
        topup_credits = topup_credits - v_topup_deduction
    WHERE id = p_profile_id;

    -- 5. Link reservation to campaign
    UPDATE campaigns
    SET credits_reserved = p_amount, status = 'queued'
    WHERE id = p_campaign_id;

    -- Log transaction in ledger
    INSERT INTO credit_transactions (profile_id, reference_id, amount, description)
    VALUES (p_profile_id, p_campaign_id, -p_amount, 'V3 Campaign Reservation: ' || v_monthly_deduction || ' Monthly, ' || v_topup_deduction || ' Topup');

    RETURN TRUE;
END;
$$;

-- 6. ATOMIC PAYMENT PROCESSOR
CREATE OR REPLACE FUNCTION process_topup_payment(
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

    -- Add credits
    UPDATE profiles
    SET topup_credits = topup_credits + p_credits
    WHERE id = p_profile_id;

    -- Log to ledger
    INSERT INTO credit_transactions (profile_id, amount, description)
    VALUES (p_profile_id, p_credits, 'Topup Credits Purchased (Tx: ' || p_payment_id || ')');

    RETURN TRUE;
END;
$$;

-- ==============================================================================
-- PINGFLOW V3.1: WARMUP & REPUTATION ENGINE
-- ==============================================================================

-- 7. REPUTATION & WARMUP TABLE
CREATE TABLE IF NOT EXISTS whatsapp_session_reputation (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    session_id TEXT NOT NULL UNIQUE, -- References whatsapp_sessions(session_name)
    profile_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    first_connected_at TIMESTAMPTZ DEFAULT NOW(),
    total_sent INTEGER DEFAULT 0,
    total_failed INTEGER DEFAULT 0,
    disconnect_count INTEGER DEFAULT 0,
    status TEXT DEFAULT 'WARMUP' CHECK (status IN ('WARMUP', 'ACTIVE', 'RESTRICTED', 'BANNED')),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX idx_reputation_session ON whatsapp_session_reputation(session_id);

-- 8. ATOMIC REPUTATION UPDATES
CREATE OR REPLACE FUNCTION increment_reputation_success(p_session_id TEXT)
RETURNS VOID
LANGUAGE plpgsql
AS $$
BEGIN
    UPDATE whatsapp_session_reputation
    SET total_sent = total_sent + 1, updated_at = NOW()
    WHERE session_id = p_session_id;
END;
$$;

CREATE OR REPLACE FUNCTION increment_reputation_failure(p_session_id TEXT)
RETURNS VOID
LANGUAGE plpgsql
AS $$
BEGIN
    UPDATE whatsapp_session_reputation
    SET total_failed = total_failed + 1, updated_at = NOW()
    WHERE session_id = p_session_id;
END;
$$;

CREATE OR REPLACE FUNCTION increment_reputation_disconnect(p_session_id TEXT)
RETURNS VOID
LANGUAGE plpgsql
AS $$
BEGIN
    UPDATE whatsapp_session_reputation
    SET disconnect_count = disconnect_count + 1, updated_at = NOW()
    WHERE session_id = p_session_id;
END;
$$;
