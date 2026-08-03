const { ClerkExpressRequireAuth } = require('@clerk/clerk-sdk-node');
const ProfileRepository = require('../repositories/ProfileRepository');

// 1. Strict JWT validation middleware
// Validates cryptographic signature and token expiration from Clerk JWKS.
const requireAuth = ClerkExpressRequireAuth({});

// 2. Hydration middleware (requires requireAuth to run first)
// Derives the internal database UUID strictly from the trusted JWT claims.
async function hydrateProfile(req, res, next) {
  try {
    const clerkId = req.auth.userId;
    if (!clerkId) {
      return res.status(401).json({ error: 'Unauthorized. Valid token required.' });
    }
    req.clerkId = clerkId;

    const supabase = require('../config/supabase');
    let profile = await ProfileRepository.getOrCreateProfile(clerkId, 50);
    
    if (!profile) {
      return res.status(500).json({ error: 'Failed to resolve internal profile mapping.' });
    }

    // Self-healing: if email is missing, fetch from Clerk API and sync to Supabase
    if (!profile.email) {
      try {
        const { clerkClient } = require('@clerk/clerk-sdk-node');
        const user = await clerkClient.users.getUser(clerkId);
        const email = user.emailAddresses?.[0]?.emailAddress || null;
        
        let fullName = [user.firstName, user.lastName].filter(Boolean).join(' ');
        if (!fullName) {
          fullName = email ? email.split('@')[0] : 'Unknown';
        }

        if (email) {
          const normalizedEmail = email.toLowerCase().trim();
          const isSuperAdmin = normalizedEmail === 'kakkirenivishwas@gmail.com' || 
            (process.env.SUPER_ADMIN_EMAILS || '').toLowerCase().includes(normalizedEmail);
          const role = (normalizedEmail === 'kakkirenivishwas1409@gmail.com' || isSuperAdmin) ? 'admin' : 'user';
          
          const { data: updatedProfile, error: updateError } = await supabase
            .from('profiles')
            .update({ role, email: normalizedEmail, full_name: fullName })
            .eq('clerk_id', clerkId)
            .select()
            .single();

          if (updatedProfile) {
            profile = updatedProfile;
          }
        }
      } catch (syncErr) {
        console.error('🛑 [authMiddleware] Self-healing sync failed:', syncErr.message);
      }
    }

    // Ledger Accounting: Free Tier Reset Logic
    if (profile.role !== 'admin') {
      // 1. Check if they have an active paid subscription or ANY purchase history
      const { data: sub } = await supabase
        .from('subscriptions')
        .select('plan_tier, status')
        .eq('profile_id', profile.id)
        .eq('status', 'ACTIVE')
        .maybeSingle();

      const { data: payments } = await supabase
        .from('payment_transactions')
        .select('id')
        .eq('profile_id', profile.id)
        .eq('status', 'CAPTURED')
        .limit(1);

      const hasPaid = (sub && sub.plan_tier !== 'STARTER') || (payments && payments.length > 0);
      const isStarter = !hasPaid;

      if (isStarter) {
        const now = new Date();
        const resetMonthStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
        const resetReference = `reset_${resetMonthStr}`;
        
        // Ensure atomic logic: if they don't have the reference ID in transactions, we reset
        const { data: existingReset } = await supabase
          .from('credit_transactions')
          .select('id')
          .eq('profile_id', profile.id)
          .eq('reference_id', resetReference)
          .maybeSingle();
          
        if (!existingReset) {
          // Expire any existing FREE balances
          await supabase
            .from('credit_balances')
            .update({ amount: 0, updated_at: now.toISOString() })
            .eq('profile_id', profile.id)
            .eq('type', 'FREE');
            
          // Grant exact 50 FREE credits
          const endOfMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59).toISOString();
          await supabase
            .from('credit_balances')
            .insert({
              profile_id: profile.id,
              amount: 50,
              type: 'FREE',
              expires_at: endOfMonth
            });

          // Log transaction
          const { error: txError } = await supabase.from('credit_transactions').insert({
            profile_id: profile.id,
            amount: 50,
            type: 'admin_adjust',
            description: `Monthly 50 free credits reset for ${resetMonthStr}`,
            reference_id: resetReference,
            balance_after: 50
          });
          
          if (txError) {
             console.error('🛑 [authMiddleware] Failed to log reset transaction:', txError.message);
          }

          // Sync denormalized UI totals
          const { data: sumData } = await supabase
            .from('credit_balances')
            .select('amount')
            .eq('profile_id', profile.id)
            .in('type', ['FREE', 'PLAN'])
            .gt('amount', 0)
            .or(`expires_at.is.null,expires_at.gt.${now.toISOString()}`);

          const totalMonthly = (sumData || []).reduce((acc, row) => acc + row.amount, 0);

          await supabase.from('profiles').update({ monthly_credits: totalMonthly }).eq('id', profile.id);
          profile.monthly_credits = totalMonthly;
        }
      }
    }

    // Attach the securely resolved DB profile to the request
    req.profile = profile;
    
    next();
  } catch (err) {
    console.error('🛑 [authMiddleware] hydrateProfile failed:', err.message);
    res.status(500).json({ error: 'Internal server error during authentication.' });
  }
}

// 3. Isolated Auth Error Handler
// Prevents Express from leaking raw HTML stack traces when a JWT is missing/expired.
function handleAuthError(err, req, res, next) {
  console.error('🛑 [handleAuthError] Caught authentication/authorization error:', err);
  const status = err.status || err.statusCode || 401;
  return res.status(status).json({ 
    success: false, 
    error: err.message || 'Unauthenticated. Invalid or missing JWT token.' 
  });
}

// 4. Strict Admin Authorization Middleware
async function requireAdmin(req, res, next) {
  try {
    const profile = req.profile;
    if (!profile) {
      return res.status(401).json({ error: 'Unauthorized.' });
    }
    
    const email = profile.email?.toLowerCase() || '';
    const isAdmin = profile.role === 'admin' || email === 'kakkirenivishwas@gmail.com';
    
    if (!isAdmin) {
      return res.status(403).json({ error: 'Access Denied: Super Admin permissions required.' });
    }
    
    next();
  } catch (err) {
    console.error('🛑 [authMiddleware] requireAdmin check failed:', err.message);
    res.status(500).json({ error: 'Internal server error during authorization check.' });
  }
}

module.exports = {
  requireAuth,
  hydrateProfile,
  handleAuthError,
  requireAdmin
};
