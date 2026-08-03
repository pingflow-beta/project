const { createClient } = require('@supabase/supabase-js');

/**
 * Singleton Supabase client using the service role key.
 * This key bypasses RLS — use only on the backend, never expose to clients.
 */
const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY
);

module.exports = supabase;
