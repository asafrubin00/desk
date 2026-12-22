# Desk

A private investment research and portfolio desk: one person's place to follow companies,
assess them properly before buying, and keep score of a real trading account.

**[Try the demo →](https://desk-demo-921891284579.europe-west1.run.app)** It runs on a made-up portfolio with real prices; anything
you change is yours alone and disappears after a day.

## What's in it

- **Portfolio**: a Trading 212 account, synced through its read-only API: holdings, trades,
  dividends and cash, performance against the S&P 500 (time-weighted, in the account's own
  currency), alerts, upcoming results, and written notes on each holding: why it's owned, the sell
  trigger, what to watch.
- **Price alerts**: a notification on your phone when a price reaches your target (private Desk only).
- **Companies**: everything held, assessed or watched, with live prices, analyst consensus,
  results dates, watchlists, a results calendar, a heatmap and side-by-side comparison.
- **Company pages**: financials from SEC filings (or an uploaded annual report), a statements
  chart, a rough fair-value model, a spidergram, ownership, insiders and leadership, news, and a
  results plan.
- **Assessments**: seven questions and a valuation worksheet for any company, sized against the
  live portfolio or a paper plan, saved as frozen versions.
- **Playground**: paper portfolios, back-tested from 2016 in pounds or dollars.
- **Ask**: a chat that knows the portfolio and the company on screen, and can search the web.

## Assessments in detail

1. **Assess an investment** — enter a ticker or reopen a saved assessment.
2. **Company data** — identity, price with provider timestamp, latest filing, reporting currency,
   five-plus years of annual figures, recent quarters and a correctly built trailing twelve months,
   each figure linked to the exact SEC filing, period and filing date.
3. **Seven questions** — what we are buying; why own it; what we know and don't; does the price make
   sense; what would change our minds; portfolio fit; the decision. Empty answers stay visibly
   incomplete.
4. **Worksheet** — earnings (reported vs working EPS, with human-approved adjustments), cash
   generation (with an explicit cash-flow basis), valuation (five-year return scenarios, DCF,
   reverse DCF, sensitivity, multiples), balance sheet and dilution. Assumptions update results
   immediately.
5. **Versions** — a dated, frozen snapshot of data, price, assumptions, words, portfolio settings and
   decision. Saved versions are append-only in the database; later edits cannot rewrite them.
6. **Review** — a printable review readable without the modelling screens.

Reported figures, our calculations, our inputs and AI drafts are visually distinct throughout.

## Running it locally

```bash
npm install
cp .env.example .env.local   # then fill in values; see below
npm run dev                  # http://localhost:3100 (bound to 127.0.0.1 only)
npm test                     # calculations, real-filing fixtures, storage guarantees
```

Local data lives in an embedded Postgres (PGlite) under `.data/` — no accounts or services needed.
To try the demo locally, set `DEMO_MODE=1` (no sign-in; a sample portfolio is created on first load).
For local use without Google credentials set `DEV_AUTH_BYPASS=1` and `DEV_AUTH_EMAIL` to an
allowlisted address; the bypass is refused in production builds and on any non-loopback host.

## Access control

- Google sign-in (Auth.js), limited to the address in `ALLOWED_EMAILS`, which is checked at sign-in
  and on every request. Unverified Google addresses are refused.
- The Trading 212 key has read permissions only: the Desk can't trade or move money.
- The public demo is a separate deployment with its own database. Each visitor's first change gives
  them their own copy of the sample data (a Postgres schema named in a cookie), dropped after a day,
  so visitors never see each other's edits. AI calls share a daily cap.
- `src/proxy.ts` blocks every page and API route for anyone not signed in and allowlisted; every
  server handler checks again.
- Pages send `noindex` headers and `robots.txt` disallows everything.
- API keys, prompts and assessment content never reach the browser except for the signed-in user's
  own assessment data.

## If the account is compromised

1. Change the Google account's password and sign out its other sessions.
2. Rotate `AUTH_SECRET` in Secret Manager and redeploy: every Desk session ends.
3. Delete the Trading 212 API key in the app and make a new read-only one.
4. Check the Security page's activity log; restore from a nightly backup if needed.

## Documentation

- [docs/METHOD.md](docs/METHOD.md) — data sources, formulas, fallbacks, AI rules and coverage limits.
- [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) — the private Desk and the demo on Cloud Run, step by step.
- [docs/VERIFICATION.md](docs/VERIFICATION.md) — sample figures checked against original filings.

## Structure

```
src/lib/calc/        pure calculations (DCF, reverse DCF, scenarios, earnings, analysis) — no I/O
src/lib/server/      SEC, price and broker providers, XBRL parsing, storage, demo sandboxes, AI, auth
src/lib/assessment.ts  the seven questions, readiness rules, portfolio fit
src/components/      UI (workspace, worksheet sections, review, portfolio)
tests/               vitest suites and trimmed real-filing fixtures (npm run fixtures refreshes them)
scripts/             fixture download, filing verification
```
