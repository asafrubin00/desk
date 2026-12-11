'use client';

import { lastN } from '@/lib/calc/analysis';
import { useWs } from './context';
import { CalcCell, FigCell, Table } from './Earnings';
import { LineTable } from './Cash';
import { Card, Flags, SectionTitle, Toggle } from '../ui';
import { date, money, pct, shares as fmtShares } from '../format';

export function BalanceSection() {
  const { ds, an, edit, setA } = useWs();
  const a = edit.assumptions;
  const years = lastN(ds.annual, 6);
  const b = ds.balance;
  const nd = an.netDebt.value;
  const flags = ds.flags.filter((f) => ['dilution', 'buybacks', 'returns-exceed-fcf', 'net-borrowing', 'split-adjusted'].includes(f.code) || f.code.startsWith('bs-misaligned'));

  return (
    <section>
      <SectionTitle id="w-balance" sub="Claims on future cash that come ahead of shareholders, and whether per-share results depend on dilution or borrowing.">
        Balance sheet and dilution
      </SectionTitle>
      <Flags flags={flags} />
      <div className="grid lg:grid-cols-2 gap-4 mt-4">
        <Card title={`Net debt at ${date(b.asOf)}`}>
          <LineTable lines={an.netDebt.lines} totalLabel={nd.ok && nd.value < 0 ? 'Net cash (negative net debt)' : 'Net debt'} total={nd.ok ? { ok: true, value: nd.value } : { ok: false, reason: nd.reason }} />
          <div className="mt-3 border-t border-rule pt-2">
            <Toggle checked={a.includeFinanceLeases} onChange={(x) => setA({ includeFinanceLeases: x })} label="Count finance lease liabilities as debt" />
            <Toggle checked={a.includeOperatingLeases} onChange={(x) => setA({ includeOperatingLeases: x })} label="Count operating lease liabilities as debt" hint="Only if lease payments are not already a cost inside operating cash flow - they are under US GAAP, so this double-counts unless you know why." />
            <Toggle checked={a.includeLongTermInvestments} onChange={(x) => setA({ includeLongTermInvestments: x })} label="Treat long-term investments as cash" hint="Often equity stakes or illiquid holdings; include only if readily realisable." />
          </div>
          <p className="text-[11px] text-muted mt-2">Debt maturities, pension deficits, preferred stock, minority interests and purchase commitments are in the filing notes and are not modelled here.</p>
        </Card>
        <Card title="Other balance-sheet items">
          <table className="w-full text-sm">
            <tbody>
              {[
                ['Total assets', b.totalAssets],
                ["Shareholders' equity", b.equity],
                ['Goodwill', b.goodwill],
                ['Operating lease liabilities', b.operatingLeaseLiabilities],
              ].map(([label, fig]) => (
                <tr key={label as string} className="border-b border-rule/70">
                  <td className="py-1.5 text-ink-2">{label as string}</td>
                  <td className="py-1.5 text-right"><FigCell fig={fig as never} /></td>
                </tr>
              ))}
              <tr className="border-b border-rule/70">
                <td className="py-1.5 text-ink-2">Goodwill ÷ equity</td>
                <td className="py-1.5 text-right"><CalcCell v={b.goodwill && b.equity && b.equity.value > 0 ? b.goodwill.value / b.equity.value : null} fmt={(v) => pct(v, 0)} /></td>
              </tr>
            </tbody>
          </table>
        </Card>
      </div>
      <Card className="mt-4" title="Share count">
        <Table
          head={['', ...years.map((y) => y.label)]}
          rows={[
            ['Diluted weighted-average shares', ...years.map((y) => <FigCell key={y.label} fig={y.dilutedShares} fmt={fmtShares} />)],
            [
              'Change on prior year',
              ...years.map((y, i) => {
                const prev = i > 0 ? years[i - 1].dilutedShares : ds.annual[ds.annual.indexOf(y) - 1]?.dilutedShares;
                return <CalcCell key={y.label} v={y.dilutedShares && prev ? y.dilutedShares.value / prev.value - 1 : null} fmt={(v) => pct(v, 1, true)} />;
              }),
            ],
            ['Buybacks', ...years.map((y) => <FigCell key={y.label} fig={y.buybacks} />)],
            ['Stock-based compensation', ...years.map((y) => <FigCell key={y.label} fig={y.sbc} />)],
          ]}
        />
        <p className="text-xs text-muted mt-2">
          Latest diluted count: {an.shares.ok ? `${fmtShares(an.shares.value.value)} - ${an.shares.value.label}` : '-'}. Cover-page count:{' '}
          {ds.shares.coverPage ? `${fmtShares(ds.shares.coverPage.value)} at ${date(ds.shares.coverPage.src.end)}` : 'not reported'}. Buybacks that only offset share-based pay return nothing net to owners.
        </p>
        <p className="text-xs text-muted mt-1">Market capitalisation: {an.market.marketCap.ok ? money(an.market.marketCap.value) : '-'} (price × cover-page shares).</p>
      </Card>
    </section>
  );
}
