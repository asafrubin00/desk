import 'server-only';
import { z } from 'zod';

const SIGN: Record<string, 1 | -1 | 0> = { deposit: 1, withdrawal: -1, buy: -1, sell: 1, dividend: 1, interest: 1, fee: -1, split: 0 };

/** One money-record entry as submitted by the form or the statement import. */
export const EntrySchema = z
  .object({
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    account: z.string().min(1).max(40),
    kind: z.enum(['deposit', 'withdrawal', 'buy', 'sell', 'dividend', 'interest', 'fee', 'split']),
    ticker: z.string().max(20).regex(/^[A-Z0-9.\-^]*$/).nullable().optional(),
    qty: z.number().positive().nullable().optional(),
    price: z.number().positive().nullable().optional(),
    currency: z.string().regex(/^[A-Z]{3}$/).nullable().optional(),
    amount: z.number().finite(),
    note: z.string().max(500).nullable().optional(),
  })
  .superRefine((e, ctx) => {
    const needsTicker = ['buy', 'sell', 'dividend', 'split'].includes(e.kind);
    if (needsTicker && !e.ticker) ctx.addIssue({ code: 'custom', message: 'Ticker required.' });
    if ((e.kind === 'buy' || e.kind === 'sell' || e.kind === 'split') && !e.qty) ctx.addIssue({ code: 'custom', message: 'Share quantity required.' });
    const s = SIGN[e.kind];
    if (s === 0 && e.amount !== 0) ctx.addIssue({ code: 'custom', message: 'A split carries no cash amount.' });
    if (s !== 0 && e.kind !== 'fee' && Math.sign(e.amount) !== s) ctx.addIssue({ code: 'custom', message: 'The amount has the wrong sign for this kind of entry.' });
    if (e.date > new Date(Date.now() + 86_400_000).toISOString().slice(0, 10)) ctx.addIssue({ code: 'custom', message: 'The date is in the future.' });
  });
