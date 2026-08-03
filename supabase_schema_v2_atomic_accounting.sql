-- ==============================================================================
-- PINGFLOW V2: ATOMIC ACCOUNTING & PERFORMANCE INDEXES
-- ==============================================================================

-- 1. ADD CREDITS CONSUMED COLUMN
-- Safely add credits_consumed if it doesn't already exist (V2 baseline)
ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS credits_consumed integer DEFAULT 0 NOT NULL;

-- 2. MISSING PERFORMANCE INDEXES
-- Required for fast boot-time recovery scanning and queue state fetching
CREATE INDEX IF NOT EXISTS idx_campaigns_status ON campaigns(status);
CREATE INDEX IF NOT EXISTS idx_contacts_campaign_status ON campaign_contacts(campaign_id, status);
CREATE INDEX IF NOT EXISTS idx_credit_transactions_reference ON credit_transactions(reference_id) WHERE reference_id IS NOT NULL;

-- 3. ATOMIC SENT ACCOUNTING RPC
-- Replaces multiple discrete API calls with a single ACID transaction.
-- Prevents financial desync if a Node.js worker crashes mid-update.
CREATE OR REPLACE FUNCTION mark_contact_sent_atomic(
    p_contact_id UUID,
    p_campaign_id UUID
)
RETURNS BOOLEAN
LANGUAGE plpgsql
AS $$
DECLARE
    v_current_status TEXT;
BEGIN
    -- 1. Lock the contact row for update to prevent concurrent modification
    SELECT status INTO v_current_status
    FROM campaign_contacts
    WHERE id = p_contact_id
    FOR UPDATE;

    -- If contact doesn't exist, return false
    IF v_current_status IS NULL THEN
        RETURN FALSE;
    END IF;

    -- Idempotency: If already sent, skipped, or failed, do nothing and return true
    IF v_current_status IN ('sent', 'skipped', 'failed') THEN
        RETURN TRUE;
    END IF;

    -- 2. Update contact status to 'sent'
    UPDATE campaign_contacts
    SET status = 'sent', sent_at = NOW()
    WHERE id = p_contact_id;

    -- 3. Atomically increment campaign counters (including credits_consumed)
    IF p_campaign_id IS NOT NULL THEN
        UPDATE campaigns
        SET 
            sent_count = sent_count + 1,
            contacts_processed = contacts_processed + 1,
            credits_consumed = credits_consumed + 1
        WHERE id = p_campaign_id;
    END IF;

    RETURN TRUE;
END;
$$;
