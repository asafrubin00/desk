import { headers } from 'next/headers';
import { requireUser } from '@/lib/server/session';
import { listWidgetTokens, widgetData } from '@/lib/server/widget';
import { Panel } from '@/components/dash/bits';
import { WidgetSetup } from '@/components/widget/WidgetSetup';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Phone widget · Desk' };

const pct = (r: number | null) => (r === null ? '-' : `${r >= 0 ? '+' : '−'}${Math.abs(r * 100).toFixed(1)}%`);

export default async function WidgetPage() {
  const user = await requireUser();
  const h = await headers();
  const origin = process.env.AUTH_URL ?? `${h.get('x-forwarded-proto') ?? 'https'}://${h.get('host')}`;
  const [codes, data] = await Promise.all([listWidgetTokens(user.email), widgetData(origin).catch(() => null)]);

  return (
    <div className="px-4 sm:px-6 xl:px-10 py-6 space-y-5 max-w-3xl">
      <header>
        <h1 className="font-serif text-4xl text-ink">Phone widget</h1>
        <p className="text-ink-2 mt-1">
          A home-screen widget showing how the portfolio has done against the S&amp;P 500 since its first trade, and a quick way to add companies to watchlists. Both run in Scriptable, a free iPhone app.
        </p>
      </header>

      {data && (
        <Panel title={`What it shows · since ${data.startLabel}`} aside="Refreshes about every 30 minutes">
          <table className="w-full text-sm num">
            <thead className="text-xs text-muted">
              <tr>
                <th className="text-left font-medium pb-2" />
                <th className="text-right font-medium pb-2">Since {data.startLabel}</th>
                <th className="text-right font-medium pb-2">Last month</th>
              </tr>
            </thead>
            <tbody>
              {data.lines.map((l) => (
                <tr key={l.key} className="border-t border-rule">
                  <td className="py-2">
                    <span className="inline-block w-2.5 h-2.5 rounded-full mr-2 align-middle" style={{ background: l.color }} />
                    {l.label}
                  </td>
                  <td className="py-2 text-right text-ink">{pct(l.ret)}</td>
                  <td className="py-2 text-right text-ink-2">{pct(l.month)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="text-xs text-muted mt-3">
            The portfolio line is the time-weighted return (deposits and withdrawals don&apos;t count as gains). The S&amp;P 500 is converted to the account&apos;s currency.
          </p>
        </Panel>
      )}

      <WidgetSetup codes={codes} origin={origin} />
    </div>
  );
}
