import 'server-only';
import { headers } from 'next/headers';
import { auth, isAllowed } from '@/auth';
import { devBypassEnabled } from './session-edge';
import { DEMO_USER, demoMode } from './demo';

export interface User {
  email: string;
  name: string;
}

export { devBypassEnabled };

export async function currentUser(): Promise<User | null> {
  if (demoMode()) return DEMO_USER;
  const host = (await headers()).get('host');
  if (devBypassEnabled(host)) return { email: process.env.DEV_AUTH_EMAIL!.toLowerCase(), name: 'Local development' };
  const session = await auth();
  const email = session?.user?.email;
  if (!isAllowed(email)) return null;
  return { email: email!.toLowerCase(), name: session?.user?.name ?? email! };
}

export class Unauthorised extends Error {}

export async function requireUser(): Promise<User> {
  const u = await currentUser();
  if (!u) throw new Unauthorised('Not signed in or not on the allowlist.');
  return u;
}
