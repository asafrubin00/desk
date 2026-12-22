import { NextResponse } from 'next/server';
import { auth, isAllowed } from '@/auth';
import type { NextRequest } from 'next/server';
import { devBypassEnabled } from '@/lib/server/session-edge';

// The public demo (DEMO_MODE=1) has no sign-in; the owner-only parts are switched off.
// Kept in step with blockedInDemo in lib/server/demo.ts, which the proxy can't import.
function demoProxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const blocked =
    /^\/(widget|security|quick|login)(\/|$)/.test(pathname) ||
    /^\/api\/(backup|widget|quick|auth|annual-report)(\/|$)/.test(pathname) ||
    pathname.startsWith('/api/portfolio/sync') ||
    pathname.startsWith('/api/watchlists/follow') ||
    pathname.startsWith('/api/price-alerts') ||
    (pathname === '/api/portfolio/entries' && req.method !== 'GET');
  if (!blocked) return NextResponse.next();
  if (pathname.startsWith('/api/')) return NextResponse.json({ error: 'That’s switched off in the demo.' }, { status: 403 });
  return NextResponse.redirect(new URL('/', req.nextUrl.origin));
}

// Every page and API route requires a signed-in, allowlisted user, except the
// sign-in page and Auth.js's own endpoints. Server handlers check again.
const signedIn = auth((req) => {
  const { pathname } = req.nextUrl;
  if (pathname === '/login' || pathname.startsWith('/api/auth')) return NextResponse.next();
  // The nightly backup authenticates with its own secret token (see the route).
  if (pathname === '/api/backup/nightly' && req.method === 'POST') return NextResponse.next();
  // So does the hourly Trading 212 sync, with the same token.
  if (pathname === '/api/portfolio/sync/scheduled' && req.method === 'POST') return NextResponse.next();
  // And the price-alert check.
  if (pathname === '/api/price-alerts/check' && req.method === 'POST') return NextResponse.next();
  // The phone widget authenticates with a personal access code (see the route).
  if (pathname === '/api/widget/performance' && req.method === 'GET') return NextResponse.next();
  // Quick add to watchlist from the phone, also by access code (watchlists scope); see that route.
  if (pathname === '/api/widget/quick' && (req.method === 'GET' || req.method === 'POST')) return NextResponse.next();
  if (devBypassEnabled(req.headers.get('host'))) return NextResponse.next();
  if (req.auth?.user?.email && isAllowed(req.auth.user.email)) return NextResponse.next();
  if (pathname.startsWith('/api/')) return NextResponse.json({ error: 'Not signed in.' }, { status: 401 });
  const url = new URL('/login', req.nextUrl.origin);
  return NextResponse.redirect(url);
});

export default function proxy(req: NextRequest, ev: unknown) {
  if (process.env.DEMO_MODE === '1') return demoProxy(req);
  return (signedIn as unknown as (r: NextRequest, e: unknown) => unknown)(req, ev);
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|icon.svg|apple-icon|manifest.webmanifest|sw.js|robots.txt).*)'],
};
