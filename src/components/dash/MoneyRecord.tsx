'use client';

// Transactions: every deposit, trade, dividend and fee, newest first. Synced from the
// broker; the form is for anything the sync doesn't cover.

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { LedgerEntry } from '@/lib/books/types';
import { day, money, Pill } from './bits';

const KINDS: { id: LedgerEntry['kind']; label: string; sign: 1 | -1 | 0 }[] = [
  { id: 'buy', label: 'Buy', sign: -1 },
  { id: 'sell', label: 'Sell', sign: 1 },
  { id: 'dividend', label: 'Dividend', sign: 1 },
  { id: 'interest', label: 'Interest', sign: 1 },
  { id: 'fee', label: 'Fee', sign: -1 },
  { id: 'deposit', label: 'Deposit', sign: 1 },
  { id: 'withdrawal', label: 'Withdrawal', sign: -1 },
  { id: 'split', label: 'Stock split', sign: 0 },
];
const label = (k: string) => KINDS.find((x) => x.id === k)?.label ?? k;

export function MoneyRecord({
  entries,
  accounts,
  tickers,
  currency,
  readOnly = false,
}: {
  entries: LedgerEntry[];
  accounts: string[];
  tickers: { ticker: string; name: string; account: string }[];
  currency: string;
  readOnly?: boolean;
}) {
  const [adding, setAdding] = useState(false);
  const [filter, setFilter] = useState<'all' | 'trades' | 'income' | 'fees'>('all');
  const [showAll, setShowAll] = useState(false);
  const router = useRouter();
  const shown = useMemo(() => {
    const f = entries.filter((e) =>
      filter === 'all' ? true : filter === 'trades' ? ['buy', 'sell', 'split'].includes(e.kind) : filter === 'income' ? ['dividend', 'interest'].includes(e.kind) : e.kind === 'fee',
    );
    return showAll ? f : f.slice(0, 25);
  }, [entries, filter, showAll]);

  async function remove(id: string) {
    if (!confirm('Remove this transaction? It remains in the audit log.')) return;
    await fetch(`/api/portfolio/entries?id=${id}`, { method: 'DELETE' });
    router.refresh();
  }

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 mb-3">
        {(['all', 'trades', 'income', 'fees'] as const).map((f) => (
          <button key={f} onClick={() => setFilter(f)} className={`px-3 py-1 rounded-full text-xs border ${filter === f ? 'bg-ink text-paper border-ink' : 'border-rule text-ink-2 hover:text-ink'}`}>
            {f === 'all' ? 'All' : f === 'trades' ? 'Trades' : f === 'income' ? 'Income' : 'Fees'}
          </button>
        ))}
        {!readOnly && (
          <button onClick={() => setAdding(true)} className="ml-auto px-3 py-1.5 rounded border border-rule text-ink-2 hover:text-ink text-sm">
            + Add by hand
          </button>
        )}
      </div>
      {adding && <EntryForm currency={currency} accounts={accounts} tickers={tickers} onDone={() => { setAdding(false); router.refresh(); }} onCancel={() => setAdding(false)} />}
      <div className="overflow-x-auto -mx-5">
        <table className="w-full text-sm min-w-[760px]">
          <thead className="text-xs text-muted border-b border-rule">
            <tr>
              <th className="pl-5 px-3 py-2 text-left font-medium">Date</th>
              <th className="px-3 py-2 text-left font-medium">Type</th>
              <th className="px-3 py-2 text-left font-medium">Account</th>
              <th className="px-3 py-2 text-right font-medium">Shares</th>
              <th className="px-3 py-2 text-right font-medium">Price</th>
              <th className="px-3 py-2 text-right font-medium">Cash flow</th>
              <th className="px-3 py-2 text-left font-medium">Note</th>
              <th className="pr-5 px-3 py-2" />
            </tr>
          </thead>
          <tbody>
            {shown.map((e) => (
              <tr key={e.id} className="border-t border-rule">
                <td className="pl-5 px-3 py-2 whitespace-nowrap text-ink-2">{day(e.date, { year: true })}</td>
                <td className="px-3 py-2">
                  {label(e.kind)} {e.ticker && <span className="font-medium text-ink">{e.ticker}</span>}
                </td>
                <td className="px-3 py-2 text-ink-2">{e.account}</td>
                <td className="px-3 py-2 text-right num">{e.kind === 'split' ? `${e.qty}-for-1` : e.qty ?? ''}</td>
                <td className="px-3 py-2 text-right num text-ink-2">{e.price ? money(e.price, e.currency ?? currency, 2) : ''}</td>
                <td className={`px-3 py-2 text-right num ${e.amount > 0 ? 'text-good' : e.amount < 0 ? 'text-ink' : 'text-muted'}`}>{e.amount === 0 ? '-' : `${e.amount > 0 ? '+' : ''}${money(e.amount, currency, 2)}`}</td>
                <td className="px-3 py-2 text-xs text-muted max-w-[18rem] truncate" title={`${e.note ?? ''}\nAdded by ${e.createdBy ?? ''}`}>
                  {e.note}
                  {e.createdBy && !e.createdBy.startsWith('sync') && <Pill>by hand</Pill>}
                </td>
                <td className="pr-5 px-3 py-2 text-right">
                  {!readOnly && <button onClick={() => remove(e.id)} className="text-xs text-muted hover:text-bad" aria-label="Remove entry">
                    remove
                  </button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!showAll && entries.length > 25 && (
        <button onClick={() => setShowAll(true)} className="mt-3 text-sm text-link">
          Show all {entries.length} transactions
        </button>
      )}
    </div>
  );
}

function EntryForm({
  currency,
  accounts,
  tickers,
  onDone,
  onCancel,
}: {
  currency: string;
  accounts: string[];
  tickers: { ticker: string; name: string; account: string }[];
  onDone: () => void;
  onCancel: () => void;
}) {
  const [kind, setKind] = useState<LedgerEntry['kind']>('buy');
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [ticker, setTicker] = useState('');
  const [account, setAccount] = useState(accounts[0] ?? '');
  const [qty, setQty] = useState('');
  const [price, setPrice] = useState('');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const k = KINDS.find((x) => x.id === kind)!;
  const needsTicker = ['buy', 'sell', 'dividend', 'split'].includes(kind);
  const needsShares = ['buy', 'sell', 'split'].includes(kind);
  const est = qty && price ? Number(qty) * Number(price) : null;

  const pickTicker = (t: string) => {
    const up = t.toUpperCase().trim();
    setTicker(up);
    const known = tickers.find((x) => x.ticker === up);
    if (known) setAccount(known.account);
  };

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    const amt = kind === 'split' ? 0 : Math.abs(Number(amount || (est ?? 0))) * k.sign;
    if (kind !== 'split' && !amt) return setErr('Amount required.');
    setBusy(true);
    const res = await fetch('/api/portfolio/entries', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        date, account, kind, ticker: needsTicker ? ticker : ticker || null,
        qty: needsShares ? Number(qty) : null, price: price ? Number(price) : null, currency, amount: amt, note: note || null,
      }),
    });
    setBusy(false);
    if (!res.ok) return setErr((await res.json()).error ?? 'Could not save.');
    onDone();
  }

  const field = 'field-input px-2.5 py-1.5 text-sm w-full';
  return (
    <form onSubmit={submit} className="border border-rule rounded-lg bg-paper p-4 mb-4">
      <div className="grid sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-8 gap-3 items-end">
        <label className="text-xs text-muted xl:col-span-2">
          Type
          <select className={field} value={kind} onChange={(e) => setKind(e.target.value as LedgerEntry['kind'])}>
            {KINDS.map((x) => (
              <option key={x.id} value={x.id}>{x.label}</option>
            ))}
          </select>
        </label>
        <label className="text-xs text-muted">
          Date
          <input type="date" className={field} value={date} onChange={(e) => setDate(e.target.value)} required />
        </label>
        <label className="text-xs text-muted">
          Ticker {needsTicker ? '' : '(optional)'}
          <input list="book-tickers" className={field + ' uppercase'} value={ticker} onChange={(e) => pickTicker(e.target.value)} placeholder="e.g. AAPL" required={needsTicker} />
          <datalist id="book-tickers">
            {tickers.map((t) => (
              <option key={t.ticker} value={t.ticker}>{t.name}</option>
            ))}
          </datalist>
        </label>
        <label className="text-xs text-muted">
          Account
          <select className={field} value={account} onChange={(e) => setAccount(e.target.value)}>
            {accounts.map((a) => (
              <option key={a}>{a}</option>
            ))}
          </select>
        </label>
        {needsShares && (
          <label className="text-xs text-muted">
            {kind === 'split' ? 'Ratio (2 = 2-for-1)' : 'Shares'}
            <input type="number" step="any" min="0" className={field} value={qty} onChange={(e) => setQty(e.target.value)} required />
          </label>
        )}
        {(kind === 'buy' || kind === 'sell') && (
          <label className="text-xs text-muted">
            Price ({currency})
            <input type="number" step="any" min="0" className={field} value={price} onChange={(e) => setPrice(e.target.value)} />
          </label>
        )}
        {kind !== 'split' && (
          <label className="text-xs text-muted">
            {kind === 'buy' ? `Total debited (${currency}, incl. costs)` : kind === 'sell' ? `Total credited (${currency}, net of costs)` : `Amount (${currency})`}
            <input type="number" step="any" min="0" className={field} value={amount} onChange={(e) => setAmount(e.target.value)} placeholder={est ? est.toFixed(2) : ''} />
          </label>
        )}
      </div>
      <label className="text-xs text-muted block mt-3">
        Note
        <input className={field} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional" />
      </label>
      <p className="text-xs text-muted mt-2">
        Trades, dividends and cash movements come across from Trading 212 by themselves. Add something here only if the sync misses it, using the figures on the broker’s statement.
      </p>
      {err && <p className="text-sm text-bad mt-2">{err}</p>}
      <div className="flex gap-2 mt-3">
        <button disabled={busy} className="px-4 py-2 rounded bg-ink text-paper text-sm font-medium disabled:opacity-50">{busy ? 'Saving…' : 'Save'}</button>
        <button type="button" onClick={onCancel} className="px-4 py-2 rounded border border-rule text-sm">Cancel</button>
      </div>
    </form>
  );
}
