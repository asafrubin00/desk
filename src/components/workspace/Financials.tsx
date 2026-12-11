'use client';

// Banks and insurers: the figures that describe them (in place of cash flow) and
// price to book (in place of the DCF).

import { defaultFinAssumptions, lastN, type FinAssumptions } from '@/lib/calc/analysis';
import { useWs } from './context';
import { CalcCell, FigCell, Table } from './Earnings';
import { Calc, Card, Flags, NumInput, Reviewed, SectionTitle, Segmented, Unavailable } from '../ui';
import { date, money, mult, pct, perShare } from '../format';

const pc = (v: number) => pct(v, 1);

export function FinancialsSection() {
  const { ds, an, edit, setA } = useWs();
  const a = edit.assumptions;
  const f = an.financial;
  if (!f || !ds.fin) return <Unavailable reason="No bank or insurer figures could be read from the filings." />;
  const bank = f.kind === 'bank';
  const years = lastN(f.years, 6);
  const flags = ds.flags.filter((x) => x.code === 'shares-implied');

  const rows: React.ReactNode[][] = bank
    ? [
        ['Net income to ordinary shareholders', ...years.map((y) => <FigCell key={y.label} fig={y.row.netIncomeCommon ?? y.row.netIncome} />)],
        ['Return on tangible equity', ...years.map((y) => <CalcCell key={y.label} v={y.rote} fmt={pc} />)],
        ['Return on equity', ...years.map((y) => <CalcCell key={y.label} v={y.roe} fmt={pc} />)],
        ['Net interest income', ...years.map((y) => <FigCell key={y.label} fig={y.row.netInterestIncome} />)],
        ['Fees and other income', ...years.map((y) => <FigCell key={y.label} fig={y.row.nonInterestIncome} />)],
        ['Operating costs', ...years.map((y) => <FigCell key={y.label} fig={y.row.nonInterestExpense} />)],
        ['Efficiency ratio (costs ÷ income)', ...years.map((y) => <CalcCell key={y.label} v={y.efficiency} fmt={pc} />)],
        ['Provisions for bad loans', ...years.map((y) => <FigCell key={y.label} fig={y.row.provisions} />)],
        ['Cost of risk (provisions ÷ loans)', ...years.map((y) => <CalcCell key={y.label} v={y.costOfRisk} fmt={(v) => pct(v, 2)} />)],
        ['Loans, net', ...years.map((y) => <FigCell key={y.label} fig={y.row.loans} />)],
        ['Deposits', ...years.map((y) => <FigCell key={y.label} fig={y.row.deposits} />)],
        ['Loans ÷ deposits', ...years.map((y) => <CalcCell key={y.label} v={y.loansToDeposits} fmt={(v) => pct(v, 0)} />)],
        ['Equity ÷ total assets', ...years.map((y) => <CalcCell key={y.label} v={y.equityToAssets} fmt={pc} />)],
      ]
    : [
        ['Net income', ...years.map((y) => <FigCell key={y.label} fig={y.row.netIncome} />)],
        ['Investment gains in net income', ...years.map((y) => <FigCell key={y.label} fig={y.row.investmentGains} />)],
        ['Net income excluding investment gains (approx.)', ...years.map((y) => <CalcCell key={y.label} v={y.netIncomeExGains} fmt={(v) => money(v)} />)],
        ['Return on equity', ...years.map((y) => <CalcCell key={y.label} v={y.roe} fmt={pc} />)],
        ['Premiums earned', ...years.map((y) => <FigCell key={y.label} fig={y.row.premiumsEarned} />)],
        ['Claims and benefits', ...years.map((y) => <FigCell key={y.label} fig={y.row.claims} />)],
        ['Loss ratio (claims ÷ premiums)', ...years.map((y) => <CalcCell key={y.label} v={y.lossRatio} fmt={pc} />)],
        ['Net investment income', ...years.map((y) => <FigCell key={y.label} fig={y.row.netInvestmentIncome} />)],
        ['Equity ÷ total assets', ...years.map((y) => <CalcCell key={y.label} v={y.equityToAssets} fmt={pc} />)],
      ];

  const l = ds.fin.latest;
  return (
    <section>
      <SectionTitle
        id="w-cash"
        sub={
          bank
            ? 'What a bank earns on its shareholders’ capital, what its bad loans cost, and how efficiently it runs. These replace cash flow, which does not describe a bank.'
            : 'What an insurer earns on its shareholders’ capital, how much of its premiums go on claims, and what it earns on the money it holds. These replace cash flow, which does not describe an insurer.'
        }
      >
        {bank ? 'Bank figures' : 'Insurer figures'}
      </SectionTitle>
      <Flags flags={flags} />
      <Card className="mt-4" title="By year" aside={<Reviewed what={bank ? 'Bank figures' : 'Insurer figures'} checked={a.reviewed.cashFlow} onChange={(x) => setA({ reviewed: { ...a.reviewed, cashFlow: x } })} />}>
        <Table head={['', ...years.map((y) => y.label)]} rows={rows} />
        <p className="text-xs text-muted mt-3">
          Returns use the average of opening and closing equity. Tangible equity is shareholders’ equity less preferred shares, goodwill and other intangible assets.
          {bank
            ? ' Not in the standard filings data, so read them from the latest report: regulatory capital (CET1 ratio), non-performing loans and the deposit mix.'
            : ' Not in the standard filings data, so read them from the latest report: the combined ratio (claims plus expenses), reserve development on past years, and solvency capital.'}
          {!bank && ' Net income excluding investment gains takes off gains after tax at 21%, as a rough guide to underlying earnings; the company’s own operating-earnings figure is better where it reports one.'}
        </p>
      </Card>

      <Card className="mt-4" title={`Book value at ${date(l.asOf)}`}>
        <table className="w-full text-sm">
          <tbody>
            <tr className="border-b border-rule/70"><td className="py-1 text-ink-2">Shareholders’ equity</td><td className="text-right"><FigCell fig={l.equity} /></td></tr>
            <tr className="border-b border-rule/70"><td className="py-1 text-ink-2">Less: preferred shares</td><td className="text-right"><FigCell fig={l.preferred} /></td></tr>
            <tr className="border-b border-rule/70"><td className="py-1 font-medium">Ordinary shareholders’ equity</td><td className="text-right font-medium"><Calc m={f.commonEquity} render={(v) => money(v)} /></td></tr>
            <tr className="border-b border-rule/70"><td className="py-1 text-ink-2">Less: goodwill</td><td className="text-right"><FigCell fig={l.goodwill} /></td></tr>
            <tr className="border-b border-rule/70"><td className="py-1 text-ink-2">Less: other intangible assets</td><td className="text-right"><FigCell fig={l.intangibles} /></td></tr>
            <tr className="border-b border-rule/70"><td className="py-1 font-medium">Tangible ordinary equity</td><td className="text-right font-medium"><Calc m={f.tangibleCommonEquity} render={(v) => money(v)} /></td></tr>
            <tr className="border-b border-rule/70"><td className="py-1 text-ink-2">Book value per share</td><td className="text-right"><Calc m={f.bvps} render={(v) => perShare(v)} /></td></tr>
            <tr><td className="py-1 text-ink-2">Tangible book value per share</td><td className="text-right"><Calc m={f.tbvps} render={(v) => perShare(v)} /></td></tr>
          </tbody>
        </table>
        <p className="text-xs text-muted mt-2">Shares: {an.marketShares.ok ? an.marketShares.value.label : an.marketShares.reason}</p>
      </Card>
    </section>
  );
}

export function PriceToBookSection() {
  const { ds, an, edit, setA } = useWs();
  const a = edit.assumptions;
  const f = an.financial;
  const fa: FinAssumptions | undefined = a.fin ?? defaultFinAssumptions(ds);
  if (!f || !fa) return <Unavailable reason="Price to book needs bank or insurer figures." />;
  const setF = (patch: Partial<FinAssumptions>) => setA({ fin: { ...fa, ...patch } });
  const multipleNow = fa.tangible ? f.priceToTangibleBook : f.priceToBook;
  const hist = fa.tangible ? f.avgRote : f.avgRoe;
  const px = an.price.ok ? an.price.value.value : null;

  return (
    <section>
      <SectionTitle
        id="w-dcf"
        sub="What a bank or insurer is worth relative to its book value depends on how much it earns on that book compared with what shareholders require. One lens among several."
      >
        Price to book
      </SectionTitle>
      <Card title="Inputs and result" aside={<Reviewed what="Price-to-book assumptions" checked={a.reviewed.dcf} onChange={(x) => setA({ reviewed: { ...a.reviewed, dcf: x } })} />}>
        <div className="grid lg:grid-cols-[22rem_1fr] gap-6">
          <div className="space-y-3 text-sm">
            <div>
              <p className="text-xs text-muted mb-1">Value against</p>
              <Segmented<'tangible' | 'total'>
                ariaLabel="Book basis"
                value={fa.tangible ? 'tangible' : 'total'}
                onChange={(x) => setF({ tangible: x === 'tangible' })}
                options={[
                  { value: 'tangible', label: 'Tangible book' },
                  { value: 'total', label: 'Total book' },
                ]}
              />
            </div>
            <label className="flex items-center justify-between">
              Sustainable return on {fa.tangible ? 'tangible ' : ''}equity <NumInput ariaLabel="Sustainable return on equity" pct value={fa.roe} onChange={(x) => setF({ roe: x ?? 0 })} />
            </label>
            <p className="text-xs text-muted -mt-1">Five-year average: {hist === null ? 'not available' : pct(hist, 1)}.</p>
            <label className="flex items-center justify-between">
              Long-run growth <NumInput ariaLabel="Long-run growth" pct value={fa.growth} onChange={(x) => setF({ growth: x ?? 0 })} step={0.25} />
            </label>
            <label className="flex items-center justify-between">
              Cost of equity (what shareholders require) <NumInput ariaLabel="Cost of equity" pct value={fa.costOfEquity} onChange={(x) => setF({ costOfEquity: x ?? 0.1 })} step={0.25} />
            </label>
            <p className="text-xs text-muted leading-relaxed">
              A business that earns exactly its cost of equity is worth its book value (1.0×). Earning more is worth a premium; earning less, a discount. Justified multiple = (return − growth) ÷ (cost of equity − growth).
            </p>
          </div>
          <div>
            <div className="grid sm:grid-cols-2 gap-4 mb-4">
              <div className="border border-rule rounded p-3">
                <p className="text-xs text-muted">Justified multiple and value per share</p>
                <p className="font-serif text-2xl calc">
                  <Calc m={f.justifiedMultiple} render={(v) => mult(v)} /> · <Calc m={f.impliedValue} render={(v) => perShare(v, 0)} />
                </p>
                <p className="text-xs text-muted">
                  on {f.basisLabel} of <Calc m={fa.tangible ? f.tbvps : f.bvps} render={(v) => perShare(v)} />
                  {px ? <> vs price {perShare(px, 0)}</> : null}
                </p>
              </div>
              <div className="border border-rule rounded p-3">
                <p className="text-xs text-muted">What the current price implies</p>
                <p className="font-serif text-2xl calc">
                  <Calc m={f.impliedRoe} render={(v) => pct(v, 1)} />
                </p>
                <p className="text-xs text-muted">
                  sustained return on {fa.tangible ? 'tangible ' : ''}equity, at today’s <Calc m={multipleNow} render={(v) => mult(v)} /> {fa.tangible ? 'price to tangible book' : 'price to book'}, {pct(fa.costOfEquity)} cost of equity and {pct(fa.growth)} growth.
                </p>
              </div>
            </div>
            <table className="w-full text-sm">
              <tbody>
                <tr className="border-b border-rule/70"><td className="py-1 text-ink-2">Price to book</td><td className="text-right"><Calc m={f.priceToBook} render={(v) => mult(v)} /></td></tr>
                <tr className="border-b border-rule/70"><td className="py-1 text-ink-2">Price to tangible book</td><td className="text-right"><Calc m={f.priceToTangibleBook} render={(v) => mult(v)} /></td></tr>
                <tr className="border-b border-rule/70"><td className="py-1 text-ink-2">Price to reported earnings</td><td className="text-right"><Calc m={an.multiples[0].value} render={(v) => mult(v)} /></td></tr>
                <tr className="border-b border-rule/70"><td className="py-1 text-ink-2">Five-year average return on equity</td><td className="text-right calc">{f.avgRoe === null ? '-' : pct(f.avgRoe, 1)}</td></tr>
                {f.kind === 'bank' && <tr><td className="py-1 text-ink-2">Five-year average return on tangible equity</td><td className="text-right calc">{f.avgRote === null ? '-' : pct(f.avgRote, 1)}</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
        <div className="mt-4 border-t border-rule pt-3">
          <p className="text-xs font-medium text-ink-2 mb-1">Limitations</p>
          <ul className="text-xs text-muted list-disc pl-4 space-y-0.5">
            <li>The result moves a lot with small changes in the return and cost of equity: test a range, not one number.</li>
            <li>Book value is only as good as the loan-loss and claims reserves behind it; a bank under-provisioning or an insurer under-reserving overstates it.</li>
            {f.kind === 'insurer' && <li>Large investment portfolios (Berkshire’s, for one) put market swings straight into book value and net income.</li>}
          </ul>
        </div>
      </Card>
    </section>
  );
}

/** Banks and insurers: the balance-sheet view is the book-value build-up, not net debt. */
export function FinancialBalanceNote() {
  const { ds } = useWs();
  return (
    <section>
      <SectionTitle id="w-balance">Balance sheet</SectionTitle>
      <Card>
        <p className="text-sm text-ink-2">
          {ds.route.financial === 'bank'
            ? 'For a bank, deposits and borrowing are what it lends out, so net debt does not describe it.'
            : 'For an insurer, reserves and borrowing fund the investment portfolio, so net debt does not describe it.'}
          Shareholders’ equity, tangible equity and book value per share are under <a href="#n-cash" className="src">{ds.route.financial === 'bank' ? 'Bank figures' : 'Insurer figures'}</a>, and leverage (equity ÷ assets) is in the yearly table there.
        </p>
      </Card>
    </section>
  );
}
