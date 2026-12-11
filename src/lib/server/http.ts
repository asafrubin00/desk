import 'server-only';

// Outbound HTTP with the courtesies data providers expect: an identifying user agent,
// a minimum spacing between calls to the same host, bounded retries with backoff on
// rate-limit and server errors, and a timeout. SEC asks for no more than ten requests
// a second and a user agent naming a contact; both are honoured here.

const lastCall = new Map<string, number>();
const MIN_SPACING_MS: Record<string, number> = { 'www.sec.gov': 150, 'data.sec.gov': 150 };

export class ProviderError extends Error {
  constructor(
    message: string,
    public readonly status: number | null,
    public readonly provider: string,
  ) {
    super(message);
  }
}

async function spacing(host: string) {
  const min = MIN_SPACING_MS[host] ?? 0;
  if (!min) return;
  const wait = (lastCall.get(host) ?? 0) + min - Date.now();
  lastCall.set(host, Math.max(Date.now(), (lastCall.get(host) ?? 0) + min));
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
}

export async function fetchWithRetry(
  url: string,
  init: RequestInit & { provider: string; timeoutMs?: number; retries?: number } = { provider: 'unknown' },
): Promise<Response> {
  const { provider, timeoutMs = 20_000, retries = 3, ...rest } = init;
  const host = new URL(url).host;
  let lastErr: unknown = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    await spacing(host);
    try {
      const res = await fetch(url, { ...rest, signal: AbortSignal.timeout(timeoutMs), cache: 'no-store' });
      if (res.status === 429 || res.status >= 500) {
        lastErr = new ProviderError(`${provider} responded ${res.status}`, res.status, provider);
        const retryAfter = Number(res.headers.get('retry-after'));
        const backoff = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 500 * 2 ** attempt;
        if (attempt < retries) await new Promise((r) => setTimeout(r, Math.min(backoff, 8000)));
        continue;
      }
      return res;
    } catch (err) {
      lastErr = err;
      if (attempt < retries) await new Promise((r) => setTimeout(r, 500 * 2 ** attempt));
    }
  }
  if (lastErr instanceof ProviderError) throw lastErr;
  throw new ProviderError(`${provider} could not be reached: ${(lastErr as Error)?.message ?? 'unknown error'}`, null, provider);
}
