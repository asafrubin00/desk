// Shared by the proxy (which cannot import server-only modules that read request
// headers through next/headers) and session.ts.
import { isAllowed } from '@/auth';

const LOCAL_HOSTS = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;

export function devBypassEnabled(host: string | null): boolean {
  return (
    process.env.NODE_ENV !== 'production' &&
    process.env.DEV_AUTH_BYPASS === '1' &&
    isAllowed(process.env.DEV_AUTH_EMAIL) &&
    !!host &&
    LOCAL_HOSTS.test(host)
  );
}
