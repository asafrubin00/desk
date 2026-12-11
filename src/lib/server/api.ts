import 'server-only';
import { NextResponse } from 'next/server';
import { ProviderError } from './http';
import { requireUser, Unauthorised, type User } from './session';
import { TickerNotFound } from './build';
import { Conflict } from './assessments';

/** Wraps a route handler: requires an allowlisted user and maps errors to responses. */
export function handler<C>(fn: (req: Request, user: User, ctx: C) => Promise<Response>) {
  return async (req: Request, ctx: C) => {
    try {
      const user = await requireUser();
      return await fn(req, user, ctx);
    } catch (err) {
      if (err instanceof Unauthorised) return NextResponse.json({ error: 'Not signed in.' }, { status: 401 });
      if (err instanceof TickerNotFound) return NextResponse.json({ error: err.message }, { status: 404 });
      if (err instanceof Conflict) return NextResponse.json({ error: err.message, current: err.current }, { status: 409 });
      if (err instanceof ProviderError) {
        const limited = err.status === 429;
        return NextResponse.json(
          { error: limited ? `${err.provider} is rate-limiting requests. Wait a minute and try again.` : err.message },
          { status: limited ? 429 : 502 },
        );
      }
      console.error(err);
      return NextResponse.json({ error: (err as Error).message ?? 'Unexpected error.' }, { status: 500 });
    }
  };
}
