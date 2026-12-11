import Link from 'next/link';
import { ExampleDialog } from '@/components/ExampleDialog';
import { APPROVAL, FINANCIAL_CHECK, KEY_INFORMATION, METHODS_BY_TYPE, QUESTIONS_GUIDE } from '@/content/approach';
import { LivePanel } from '@/components/dash/LivePanel';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Approach · Desk' };

const APPROACH_TOC: { id: string; label: string; sub?: boolean }[] = [
  { id: 'key', label: 'Key investment information' },
  { id: 'questions', label: 'The seven questions' },
  ...QUESTIONS_GUIDE.map((q) => ({ id: `q${q.n}`, label: `${q.n}. ${q.title}`, sub: true })),
  { id: 'approval', label: 'Approval' },
  { id: 'check', label: 'Basic financial check' },
  { id: 'method', label: 'The method changes with the investment' },
];

export default async function Approach() {
  const toc = APPROACH_TOC;
  return (
    <div className="px-4 sm:px-6 xl:px-10 py-8 grid gap-10 lg:grid-cols-[14rem_minmax(0,1fr)] 2xl:grid-cols-[16rem_minmax(0,48rem)_minmax(20rem,1fr)] 2xl:gap-16">
      <aside className="hidden lg:block">
        <nav className="sticky top-24 text-sm" aria-label="On this page">
          <div className="text-[11px] uppercase tracking-[0.15em] text-muted mb-2">On this page</div>
          <ul className="space-y-1.5 border-l border-rule">
            {toc.map((t) => (
              <li key={t.id}>
                <a href={`#${t.id}`} className={`block -ml-px border-l border-transparent hover:border-accent hover:text-ink ${t.sub ? 'pl-6 text-xs text-muted' : 'pl-3 text-ink-2'}`}>{t.label}</a>
              </li>
            ))}
          </ul>
        </nav>
      </aside>

      <main className="min-w-0 max-w-3xl">
        <ApproachBody />
      </main>

      <aside className="hidden 2xl:block">
        <div className="sticky top-24">
          <LivePanel />
        </div>
      </aside>
    </div>
  );
}

function ApproachBody() {
  return (
    <div className="pt-4">
      <p className="text-[11px] uppercase tracking-[0.2em] text-muted">Desk · how investment decisions get made</p>
      <h1 className="font-serif text-4xl sm:text-5xl text-ink tracking-tight mt-2">Before we invest</h1>
      <p className="text-ink-2 mt-4 text-[17px] leading-relaxed">
        Every investment is assessed against the same seven questions, and nothing is bought without a recorded decision.
      </p>
      <div className="flex flex-wrap gap-3 mt-6">
        <Link href="/assessments" className="px-4 py-2.5 rounded bg-ink text-paper text-sm font-medium">
          Start or open an assessment →
        </Link>
        <ExampleDialog />
      </div>

      <section id="key" className="mt-12 scroll-mt-24">
        <h2 className="text-[13px] font-semibold uppercase tracking-wide text-ink-2">Key investment information</h2>
        <p className="text-[15px] text-ink-2 mt-2">{KEY_INFORMATION.join(' · ')}</p>
      </section>

      <section id="questions" className="mt-10 scroll-mt-24">
        <h2 className="text-[13px] font-semibold uppercase tracking-wide text-ink-2 mb-2">The seven questions</h2>
        <ol className="divide-y divide-rule border-y border-rule">
          {QUESTIONS_GUIDE.map((q) => (
            <li key={q.n} id={`q${q.n}`} className="scroll-mt-24 py-5 grid grid-cols-[2rem_1fr] gap-x-2">
              <span className="font-serif text-2xl text-accent leading-none pt-0.5">{q.n}</span>
              <div>
                <h3 className="font-serif text-xl text-ink">{q.title}</h3>
                <p className="text-[15px] text-ink-2 leading-relaxed mt-1.5">{q.body}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>

      <section id="approval" className="mt-8 scroll-mt-24 border-l-4 border-accent bg-card rounded-r px-5 py-4">
        <h2 className="text-[13px] font-semibold uppercase tracking-wide text-ink">Approval</h2>
        <p className="text-[15px] text-ink mt-1.5 leading-relaxed">{APPROVAL}</p>
      </section>

      <section id="check" className="mt-12 scroll-mt-24">
        <h2 className="font-serif text-2xl text-ink">Basic financial check</h2>
        <div className="mt-4 space-y-5">
          {FINANCIAL_CHECK.map((r) => (
            <div key={r.question} className="grid sm:grid-cols-[13rem_1fr] gap-x-6 gap-y-1">
              <h3 className="font-medium text-ink">{r.question}</h3>
              <div>
                <p className="text-[15px] text-ink">{r.calculation}</p>
                <p className="text-sm text-muted mt-1">{r.checking}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      <section id="method" className="mt-12 scroll-mt-24">
        <h2 className="font-serif text-2xl text-ink">The method changes with the investment</h2>
        <dl className="mt-4 space-y-3">
          {METHODS_BY_TYPE.map((m) => (
            <div key={m.type} className="grid sm:grid-cols-[13rem_1fr] gap-x-6">
              <dt className="font-medium text-ink">{m.type}</dt>
              <dd className="text-[15px] text-ink-2">{m.note}</dd>
            </div>
          ))}
        </dl>
        <p className="text-sm text-muted mt-5">
          The assessment tool covers US-listed operating companies, banks and insurers (banks and insurers on returns on equity and price to book).
          REITs and funds are recognised and explained, but not yet valued.
        </p>
      </section>

      <div className="mt-12 pt-6 border-t border-rule">
        <Link href="/assessments" className="px-4 py-2.5 rounded bg-ink text-paper text-sm font-medium">
          Start or open an assessment →
        </Link>
      </div>
    </div>
  );
}
