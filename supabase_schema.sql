-- PINGFLOW DATABASE SCHEMA (Clerk + Supabase)
-- Copy this into the Supabase SQL Editor to set up your database.
-- This version uses Clerk for auth and Supabase for data only.

-- ============================================================
-- 1. PROFILES TABLE (Users and Credits)
-- ============================================================
CREATE TABLE IF NOT EXISTS profiles (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  clerk_id TEXT UNIQUE NOT NULL,              -- Links to Clerk user ID
  full_name TEXT,
  email TEXT UNIQUE,
  terms_accepted_at TIMESTAMP WITH TIME ZONE,
  credits INTEGER DEFAULT 0 CHECK (credits >= 0),  -- Cannot go negative
  role TEXT DEFAULT 'user' CHECK (role IN ('user', 'admin')),
  created_at TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL
);

-- Index for fast lookups by clerk_id
CREATE INDEX IF NOT EXISTS idx_profiles_clerk_id ON profiles(clerk_id);

-- ============================================================
-- 2. WHATSAPP SESSIONS TABLE
-- ============================================================
CREATE TABLE IF NOT EXISTS whatsapp_sessions (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  profile_id UUID REFERENCES profiles(id) ON DELETE CASCADE NOT NULL,
  session_name TEXT NOT NULL,
  phone_number TEXT,                          -- The linked WhatsApp number
  status TEXT DEFAULT 'disconnected' CHECK (status IN ('connected', 'disconnected', 'linking')),
  last_active TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc'::text, NOW()),
  created_at TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sessions_profile ON whatsapp_sessions(profile_id);

-- ============================================================
-- 3. CAMPAIGNS TABLE
-- ============================================================
CREATE TABLE IF NOT EXISTS campaigns (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  profile_id UUID REFERENCES profiles(id) ON DELETE CASCADE NOT NULL,
  session_id UUID REFERENCES whatsapp_sessions(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  message_body TEXT NOT NULL,
  total_contacts INTEGER DEFAULT 0,
  sent_count INTEGER DEFAULT 0,
  failed_count INTEGER DEFAULT 0,
  credits_used INTEGER DEFAULT 0,
  delay_seconds INTEGER DEFAULT 5 CHECK (delay_seconds >= 3),  -- Min 3s delay for safety
  status TEXT DEFAULT 'pending' CHECK (status IN ('pending', 'running', 'completed', 'paused', 'failed')),
  started_at TIMESTAMP WITH TIME ZONE,
  completed_at TIMESTAMP WITH TIME ZONE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_campaigns_profile ON campaigns(profile_id);
CREATE INDEX IF NOT EXISTS idx_campaigns_status ON campaigns(status);

-- ============================================================
-- 4. CAMPAIGN CONTACTS TABLE (Individual message tracking)
-- ============================================================
CREATE TABLE IF NOT EXISTS campaign_contacts (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  campaign_id UUID REFERENCES campaigns(id) ON DELETE CASCADE NOT NULL,
  phone_number TEXT NOT NULL,
  contact_name TEXT,
  status TEXT DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'failed', 'skipped')),
  error_message TEXT,
  sent_at TIMESTAMP WITH TIME ZONE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_contacts_campaign ON campaign_contacts(campaign_id);
CREATE INDEX IF NOT EXISTS idx_contacts_status ON campaign_contacts(status);

-- ============================================================
-- 5. CREDIT TRANSACTIONS TABLE (Audit trail for credits)
-- ============================================================
CREATE TABLE IF NOT EXISTS credit_transactions (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  profile_id UUID REFERENCES profiles(id) ON DELETE CASCADE NOT NULL,
  amount INTEGER NOT NULL,                   -- Positive = added, Negative = deducted
  type TEXT NOT NULL CHECK (type IN ('purchase', 'deduction', 'refund', 'bonus', 'admin_adjust')),
  description TEXT,
  balance_after INTEGER NOT NULL,            -- Snapshot of balance after this transaction
  reference_id TEXT,                         -- Payment gateway reference / campaign ID
  created_at TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_transactions_profile ON credit_transactions(profile_id);

-- ============================================================
-- SECURITY: ROW LEVEL SECURITY (RLS)
-- ============================================================
-- Note: Since we use Clerk (not Supabase Auth), RLS policies here
-- are for defense-in-depth. The API routes enforce auth via Clerk.
-- For admin operations, we use the service_role key which bypasses RLS.

ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE whatsapp_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE campaigns ENABLE ROW LEVEL SECURITY;
ALTER TABLE campaign_contacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE credit_transactions ENABLE ROW LEVEL SECURITY;

-- Allow service_role (backend) full access
CREATE POLICY "Service role full access" ON profiles FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Service role full access" ON whatsapp_sessions FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Service role full access" ON campaigns FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Service role full access" ON campaign_contacts FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Service role full access" ON credit_transactions FOR ALL USING (true) WITH CHECK (true);

-- ============================================================
-- FUNCTION: Deduct credits safely (atomic, prevents race conditions)
-- ============================================================
CREATE OR REPLACE FUNCTION deduct_credits(
  p_profile_id UUID,
  p_amount INTEGER,
  p_description TEXT DEFAULT 'Campaign message sent'
)
RETURNS BOOLEAN AS $$
DECLARE
  v_current_credits INTEGER;
  v_new_balance INTEGER;
BEGIN
  -- Lock the row to prevent race conditions
  SELECT credits INTO v_current_credits
  FROM profiles
  WHERE id = p_profile_id
  FOR UPDATE;

  IF v_current_credits IS NULL THEN
    RETURN FALSE;
  END IF;

  IF v_current_credits < p_amount THEN
    RETURN FALSE;  -- Not enough credits
  END IF;

  v_new_balance := v_current_credits - p_amount;

  -- Update the balance
  UPDATE profiles SET credits = v_new_balance, updated_at = NOW() WHERE id = p_profile_id;

  -- Log the transaction
  INSERT INTO credit_transactions (profile_id, amount, type, description, balance_after)
  VALUES (p_profile_id, -p_amount, 'deduction', p_description, v_new_balance);

  RETURN TRUE;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- ============================================================
-- FUNCTION: Add credits (for purchases / admin top-ups)
-- ============================================================
CREATE OR REPLACE FUNCTION add_credits(
  p_profile_id UUID,
  p_amount INTEGER,
  p_type TEXT DEFAULT 'purchase',
  p_description TEXT DEFAULT 'Credit purchase',
  p_reference_id TEXT DEFAULT NULL
)
RETURNS INTEGER AS $$
DECLARE
  v_new_balance INTEGER;
BEGIN
  UPDATE profiles
  SET credits = credits + p_amount, updated_at = NOW()
  WHERE id = p_profile_id
  RETURNING credits INTO v_new_balance;

  -- Log the transaction
  INSERT INTO credit_transactions (profile_id, amount, type, description, balance_after, reference_id)
  VALUES (p_profile_id, p_amount, p_type, p_description, v_new_balance, p_reference_id);

  RETURN v_new_balance;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;
