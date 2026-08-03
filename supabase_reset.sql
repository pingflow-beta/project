-- ⚠️ STEP 1: DROP OLD TABLES (Run this FIRST)
-- This removes the old Phase 1 tables so we can recreate them properly.

DROP FUNCTION IF EXISTS deduct_credits;
DROP FUNCTION IF EXISTS add_credits;
DROP FUNCTION IF EXISTS handle_new_user CASCADE;
DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;

DROP TABLE IF EXISTS credit_transactions CASCADE;
DROP TABLE IF EXISTS campaign_contacts CASCADE;
DROP TABLE IF EXISTS campaigns CASCADE;
DROP TABLE IF EXISTS whatsapp_sessions CASCADE;
DROP TABLE IF EXISTS profiles CASCADE;

-- ✅ You should see "Success" after running this.
-- Then run the main schema file (supabase_schema.sql) next.
