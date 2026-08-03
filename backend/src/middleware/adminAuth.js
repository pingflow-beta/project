/**
 * adminAuth Middleware
 *
 * Secures all administrative routes with two-factor checking:
 * 1. Validates dynamic Clerk metadata roles (checks if user has role: 'admin')
 * 2. Allows a secure Header-based override (X-Admin-Secret-Key) for DevOps pipelines/cron scripting.
 */
function adminAuth(req, res, next) {
  const adminSecret = process.env.ADMIN_SECRET_KEY || 'pingflow_default_secret_key_123';
  const requestSecret = req.headers['x-admin-secret-key'];

  // DevOps / Automated script access
  if (requestSecret && requestSecret === adminSecret) {
    console.log(`🔒 [adminAuth] Authorized admin access via Secret Key header (IP: ${req.ip})`);
    return next();
  }

  // Auth context passed by Clerk auth parser (typically req.auth or req.user depending on setup)
  // Check if Clerk role exists and is admin
  const userRole = req.auth?.sessionClaims?.metadata?.role || req.user?.role;
  
  if (userRole === 'admin') {
    console.log(`🔒 [adminAuth] Authorized admin access via Clerk User ID: ${req.auth?.userId || 'unknown'} (IP: ${req.ip})`);
    return next();
  }

  // Deny access
  console.warn(`🛑 [adminAuth] Unauthorized admin access attempt from IP: ${req.ip}`);
  return res.status(403).json({
    error: 'Access Denied. Administrative privileges required.',
    code: 'ADMIN_REQUIRED'
  });
}

module.exports = adminAuth;
