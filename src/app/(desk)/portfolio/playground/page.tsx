import { Playground } from '@/components/playground/Playground';
import { PortfolioEditor } from '@/components/PortfolioEditor';
import { getPortfolio } from '@/lib/server/assessments';
import { requireUser } from '@/lib/server/session';
import { listSketches } from '@/lib/server/sketches';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Playground · Desk' };

export default async function PlaygroundPage() {
  const user = await requireUser();
  const [plan, sketches] = await Promise.all([getPortfolio(), listSketches(user)]);
  const names = Object.fromEntries(plan.members.filter((m) => m.email).map((m) => [m.email.toLowerCase(), m.name]));
  return (
    <div className="space-y-6">
      <header>
        <h1 className="font-serif text-4xl text-ink">Playground</h1>
        <p className="text-ink-2 mt-1">Paper portfolios: sketch a mix, see how it would have done, and compare ideas before putting real money in.</p>
      </header>
      <Playground initial={sketches} me={user.email} names={names} plan={plan} />
      <div className="rounded-lg border border-dashed border-rule-strong bg-card px-6 py-5 text-ink-2">
        <div className="font-medium text-ink">The plan</div>
        <p className="text-sm mt-1 max-w-3xl">
          A target portfolio on paper. Assessments can be sized against it instead of the live account. Any sketch can become the plan with “Make it the plan”.
        </p>
      </div>
      <PortfolioEditor key={JSON.stringify(plan).length + ':' + plan.holdings.map((h) => h.ticker + h.value).join(',')} initial={plan} />
    </div>
  );
}
