'use client';

import { useRef } from 'react';
import { MSFT_EXAMPLE as ex } from '@/content/approach';

function Section({ n, title, body }: { n: number; title: string; body: string }) {
  return (
    <section className="mt-5">
      <h3 className="font-serif text-lg text-ink">
        <span className="text-accent mr-1.5">{n}</span>
        {title}
      </h3>
      {body.split('\n\n').map((p, i) => (
        <p key={i} className="text-[15px] text-ink-2 leading-relaxed mt-1.5">
          {p}
        </p>
      ))}
    </section>
  );
}

export function ExampleDialog() {
  const ref = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button onClick={() => ref.current?.showModal()} className="px-4 py-2.5 rounded border border-rule-strong text-sm text-ink hover:bg-card">
        See the worked example: Microsoft
      </button>
      <dialog
        ref={ref}
        onClick={(e) => e.target === ref.current && ref.current?.close()}
        className="m-auto w-[min(760px,calc(100vw-2rem))] max-h-[88vh] rounded-lg bg-paper text-ink border border-rule p-0 backdrop:bg-black/60"
        aria-labelledby="example-title"
      >
        <div className="sticky top-0 bg-paper/95 backdrop-blur border-b border-rule px-6 py-4 flex items-center justify-between">
          <div>
            <p className="text-[11px] uppercase tracking-[0.18em] text-muted">What a completed review looks like</p>
            <h2 id="example-title" className="font-serif text-2xl">{ex.title}</h2>
          </div>
          <button onClick={() => ref.current?.close()} className="text-sm px-3 py-1.5 rounded border border-rule hover:bg-card" autoFocus>
            Close
          </button>
        </div>
        <div className="px-6 pb-8">
          {ex.sections.map((s) => (
            <Section key={s.n} {...s} />
          ))}
          <section className="mt-5">
            <h3 className="font-serif text-lg text-ink">
              <span className="text-accent mr-1.5">4</span>Price and possible outcomes
            </h3>
            <p className="text-[15px] text-ink-2 mt-1.5">
              <span className="text-caution font-medium">Illustrative. </span>
              {ex.price.intro}
            </p>
            <div className="overflow-x-auto mt-3">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-rule-strong text-xs text-muted">
                    <th className="text-left font-medium py-1.5">Case</th>
                    <th className="text-right font-medium">EPS growth / yr</th>
                    <th className="text-right font-medium">Exit P/E</th>
                    <th className="text-right font-medium">Exit price</th>
                    <th className="text-right font-medium">Return / yr</th>
                  </tr>
                </thead>
                <tbody>
                  {ex.price.rows.map((r) => (
                    <tr key={r.case} className="border-b border-rule/70">
                      <td className="py-1.5">{r.case}</td>
                      <td className="text-right num">{r.growth}</td>
                      <td className="text-right num">{r.exitPe}</td>
                      <td className="text-right num">{r.exitPrice}</td>
                      <td className="text-right num font-medium">{r.ret}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="text-xs text-muted mt-2">{ex.price.note}</p>
          </section>
          {ex.after.map((s) => (
            <Section key={s.n} {...s} />
          ))}
        </div>
      </dialog>
    </>
  );
}
