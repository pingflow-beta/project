import { clerkMiddleware, createRouteMatcher } from '@clerk/nextjs/server';
import { NextResponse } from 'next/server';

// Define which routes are PUBLIC (no login required)
const isPublicRoute = createRouteMatcher([
  '/',
  '/sign-in(.*)',
  '/sign-up(.*)',
  '/sso-callback(.*)',  // OAuth redirect callback
  '/api/webhooks(.*)',  // Clerk webhooks must be public
]);

export default clerkMiddleware(async (auth, request) => {
  const session = await auth();

  // If the user is logged in, and tries to access /, /sign-in, or /sign-up,
  // redirect them directly to the operations dashboard.
  if (session.userId) {
    const url = new URL(request.url);
    if (url.pathname === '/' || url.pathname.startsWith('/sign-in') || url.pathname.startsWith('/sign-up')) {
      return NextResponse.redirect(new URL('/dashboard', request.url));
    }
  }

  // If the route is NOT public, force the user to be signed in
  if (!isPublicRoute(request)) {
    await auth.protect();
  }
});

export const config = {
  matcher: [
    // Skip Next.js internals and static files
    '/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)',
    // Always run for API routes
    '/(api|trpc)(.*)',
  ],
};
