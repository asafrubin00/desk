import NextAuth from 'next-auth';
import Google from 'next-auth/providers/google';

// Access control.
//
// Only Google accounts whose email is on ALLOWED_EMAILS can sign in. The allowlist is
// checked when signing in and again on every request (see currentUser), so removing
// an address takes effect immediately rather than when a session expires.

export function allowedEmails(): Set<string> {
  return new Set(
    (process.env.ALLOWED_EMAILS ?? '')
      .split(',')
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean),
  );
}

export function isAllowed(email: string | null | undefined): boolean {
  return !!email && allowedEmails().has(email.toLowerCase());
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  providers: [Google],
  // Sessions expire after 24 hours, so a lost or stolen signed-in device has a short window.
  session: { strategy: 'jwt', maxAge: 24 * 60 * 60 },
  pages: { signIn: '/login', error: '/login' },
  trustHost: true,
  events: {
    // Every sign-in is recorded in the append-only audit log (shown on the Security page).
    async signIn({ user }) {
      try {
        const { audit } = await import('@/lib/server/db');
        await audit((user.email ?? 'unknown').toLowerCase(), 'auth.signin', null, null);
      } catch {}
    },
  },
  callbacks: {
    signIn({ profile }) {
      // Google marks whether it has verified the address; an unverified address
      // proves nothing about who is signing in.
      return !!profile?.email_verified && isAllowed(profile.email);
    },
  },
});
