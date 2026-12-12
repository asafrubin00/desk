// Prints each holding's value on the days around a jump in the portfolio's value.
// Run on a machine with DATABASE_URL: npx tsx --conditions=react-server scripts/debug-book.mts 2024-12-23
import { listEntries, holdingMeta, bookPrices } from '../src/lib/server/books';
import { getSnapshot } from '../src/lib/server/t212';
import { holdingsOn, cashOn, closeOn } from '../src/lib/calc/book';

const day = process.argv[2];
const entries = await listEntries();
const tickers = [...new Set(entries.filter((e) => e.ticker).map((e) => e.ticker!))];
const meta = await holdingMeta(tickers);
const snap = await getSnapshot();
const { prices } = await bookPrices(entries, meta, snap, snap?.currency ?? 'GBP');
const prev = new Date(Date.parse(day) - 86400000 * (new Date(day).getUTCDay() === 1 ? 3 : 1)).toISOString().slice(0, 10);
for (const d of [prev, day]) {
  const h = holdingsOn(entries, d);
  let tot = cashOn(entries, d);
  const rows: string[] = [];
  for (const [t, q] of h) {
    const p = closeOn(prices[t], d);
    tot += (p ?? 0) * q;
    rows.push(`${t}:${q.toFixed(3)}x${p?.toFixed(2)}=${((p ?? 0) * q).toFixed(0)} [${prices[t]?.source}]`);
  }
  console.log(d, 'cash', cashOn(entries, d).toFixed(2), 'total', tot.toFixed(2));
  console.log('  ' + rows.join('  '));
}
console.log(entries.filter((e) => e.date >= prev && e.date <= day).map((e) => `${e.date} ${e.kind} ${e.ticker ?? ''} ${e.qty ?? ''} @${e.price ?? ''} ${e.amount}`).join('\n'));
process.exit(0);
