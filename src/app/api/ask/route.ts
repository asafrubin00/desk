import { NextResponse } from 'next/server';
import Anthropic from '@anthropic-ai/sdk';
import { z } from 'zod';
import { handler } from '@/lib/server/api';
import { normTicker } from '@/lib/server/assessments';
import { ask } from '@/lib/server/ask';

export const maxDuration = 120;

const Body = z.object({
  messages: z.array(z.object({ role: z.enum(['user', 'assistant']), content: z.string().max(20_000) })).min(1).max(40),
  ticker: z.string().max(20).nullable().optional(),
  brief: z.boolean().optional(),
});

/** Ask the Desk. Streams plain text. */
export const POST = handler(async (req, user) => {
  const p = Body.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: 'The question could not be read. Reload and try again.' }, { status: 400 });
  const t = p.data.ticker ? normTicker(p.data.ticker) : null;
  const ticker = t && /^[A-Z0-9][A-Z0-9.\-]{0,13}$/.test(t) ? t : null;
  const enc = new TextEncoder();
  const gen = ask(p.data.messages, { ticker, brief: !!p.data.brief, user });
  const body = new ReadableStream<Uint8Array>({
    async pull(ctl) {
      try {
        const { value, done } = await gen.next();
        if (done) return ctl.close();
        ctl.enqueue(enc.encode(value));
      } catch (e) {
        const busy = e instanceof Anthropic.APIError && (e.status === 429 || e.status === 529 || (e.status ?? 0) >= 500);
        console.error('ask', e);
        ctl.enqueue(enc.encode(`\n\n${busy ? 'The AI service is busy right now. Try again in a minute.' : 'Something went wrong while answering. Try again.'}`));
        ctl.close();
      }
    },
    cancel() {
      void gen.return(undefined);
    },
  });
  return new Response(body, { headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' } });
});
