import 'server-only';
import { NextResponse } from 'next/server';
import { handler } from './api';
import { priceAlertsOn } from './price-alerts';
import type { User } from './session';

/** The usual route wrapper, for the price alert routes: they don't exist in the public demo. */
export const alertsHandler = (fn: (req: Request, user: User) => Promise<Response>) =>
  handler(async (req, user) => (priceAlertsOn() ? fn(req, user) : NextResponse.json({ error: 'That’s switched off in the demo.' }, { status: 403 })));
