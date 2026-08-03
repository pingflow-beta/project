import { currentUser } from '@clerk/nextjs/server';

const SUPER_ADMIN_EMAILS = (process.env.SUPER_ADMIN_EMAILS || '')
  .split(',')
  .map(e => e.trim().toLowerCase());

/**
 * Check if the current logged-in user is a super admin.
 * Only whitelisted emails get admin access.
 */
export async function isAdmin(): Promise<boolean> {
  const user = await currentUser();
  if (!user) return false;
  
  const email = user.emailAddresses?.[0]?.emailAddress?.toLowerCase() || '';
  const isSuperAdmin = email === 'kakkirenivishwas@gmail.com' || SUPER_ADMIN_EMAILS.includes(email);
  const isAdmin = email === 'kakkirenivishwas1409@gmail.com' || isSuperAdmin;
  return isAdmin;
}

/**
 * Get the current user's role.
 */
export async function getUserRole(): Promise<'admin' | 'user'> {
  return (await isAdmin()) ? 'admin' : 'user';
}

/**
 * Get current user info (server-side).
 */
export async function getCurrentUserInfo() {
  const user = await currentUser();
  if (!user) return null;

  const email = user.emailAddresses?.[0]?.emailAddress?.toLowerCase() || '';
  const isSuperAdmin = email === 'kakkirenivishwas@gmail.com' || SUPER_ADMIN_EMAILS.includes(email);
  const isAdminCheck = email === 'kakkirenivishwas1409@gmail.com' || isSuperAdmin;

  return {
    clerkId: user.id,
    email,
    fullName: [user.firstName, user.lastName].filter(Boolean).join(' ') || 'User',
    imageUrl: user.imageUrl,
    role: isAdminCheck ? 'admin' as const : 'user' as const,
  };
}
