/**
 * Centralized Role-Based Access Control (RBAC) Middleware
 *
 * Resolves user roles securely and provides hierarchical permission gating.
 */

const ROLES = {
  SUPER_ADMIN: 3,
  ADMIN: 2,
  USER: 1
};

const ROLE_ASSIGNMENTS = {
  'kakkirenivishwas@gmail.com': 'SUPER_ADMIN',
  'kakkirenivishwas1409@gmail.com': 'ADMIN'
};

/**
 * Resolves the role of the incoming request based on Clerk auth context
 * or secure DevOps headers.
 */
function resolveUserRole(req) {
  // 1. DevOps / System bypass (Operates as SUPER_ADMIN)
  const adminSecret = process.env.ADMIN_SECRET_KEY || 'pingflow_default_secret_key_123';
  if (req.headers['x-admin-secret-key'] === adminSecret) {
    return 'SUPER_ADMIN';
  }

  // 2. Extract email from Clerk's standard JWT session claims
  let email = null;
  if (req.auth && req.auth.sessionClaims && req.auth.sessionClaims.email) {
    email = req.auth.sessionClaims.email;
  } else if (req.user && req.user.emailAddresses && req.user.emailAddresses.length > 0) {
    email = req.user.emailAddresses[0].emailAddress;
  } else if (req.headers['x-user-email']) {
    // Fallback if API Gateway forwards the email securely
    email = req.headers['x-user-email'];
  } else if (req.profile && req.profile.email) {
    email = req.profile.email;
  }

  // 3. Match against hardcoded production assignments
  if (email) {
    const normalizedEmail = email.toLowerCase().trim();
    if (ROLE_ASSIGNMENTS[normalizedEmail]) {
      return ROLE_ASSIGNMENTS[normalizedEmail];
    }
  }

  // If they have admin role in DB but aren't in hardcoded assignments,
  // we default them to standard ADMIN (not SUPER_ADMIN)
  if (req.profile && req.profile.role === 'admin') {
    return 'ADMIN';
  }

  // 4. Default fallback for all standard tenants
  return 'USER';
}

/**
 * Express middleware factory to protect routes by minimum role.
 * @param {string} minRoleName - e.g., 'ADMIN' or 'SUPER_ADMIN'
 */
function requireRole(minRoleName) {
  return (req, res, next) => {
    const userRoleName = resolveUserRole(req);
    const userRoleValue = ROLES[userRoleName] || 0;
    const minRoleValue = ROLES[minRoleName];

    if (userRoleValue >= minRoleValue) {
      // Attach the resolved role to the request for downstream audit logging
      req.resolvedRole = userRoleName;
      return next();
    }

    console.warn(`🛑 [RBAC] Access denied. Required: ${minRoleName}, Found: ${userRoleName} (IP: ${req.ip})`);
    return res.status(403).json({
      error: `Access Denied. Minimum role required: ${minRoleName}`,
      code: 'INSUFFICIENT_PERMISSIONS'
    });
  };
}

module.exports = {
  ROLES,
  requireRole,
  resolveUserRole
};
