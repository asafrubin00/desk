# Method: data, formulas, fallbacks and limits

## Data sources

| Data | Source | Cost / licence | Notes |
|---|---|---|---|
| Financial statements | SEC EDGAR XBRL `companyfacts` API | Free, public domain | Requires a descriptive `User-Agent` with a contact; ≤10 requests/s. |
| Identity, industry code, filing index | SEC EDGAR `submissions` API | Free | Used for SIC routing and to link each figure to its primary document. |
| Filing text (for AI drafting) | The 10-K primary document on EDGAR | Free | Cached permanently; filings do not change. |
| Ticker → CIK | `sec.gov/files/company_tickers.json` | Free | Cached 24 h; a stale copy is used if SEC is unreachable. |
| Price, splits, USD/ZAR | Yahoo Finance chart endpoint | **Free, unofficial, unlicensed** | Delayed ~15 min in market hours. Fine for internal, non-redistributed use; replace with a licensed feed if that changes. |
| AI drafting | Anthropic API, model `claude-opus-5` | Pay per use | About $0.40–0.50 per 10-K draft; cached per filing. Optional. |

Every reported figure carries its XBRL tag, form, accession number, filing date and period, and
links to the filing's primary document. Hover a figure for the detail.

## Reading the filings

- **Tag chains.** Each line item has an ordered list of alternative XBRL tags (e.g. capex:
  `PaymentsToAcquirePropertyPlantAndEquipment`, `PaymentsToAcquireProductiveAssets`, …). All tags in a
  chain are merged, because filers switch tags mid-history; within one period the higher-priority tag
  wins, then the latest filing (restatements win). Tags that only approximate an item (e.g.
  `Depreciation` without amortisation) are flagged.
- **Annual periods** are 330–400-day durations from 10-K/10-KT (and 20-F/40-F, which are routed
  away). Fiscal years ending in early January are labelled as the prior year, as retailers do.
- **Quarters.** Interim cash-flow statements are year-to-date. Quarters come from direct quarterly
  facts where tagged, otherwise from differences of year-to-date figures that start at the fiscal
  year start (12–16 weeks accepted, for 52/53-week calendars). Derived quarters are marked `*`.
- **Trailing twelve months** = last fiscal year + current year-to-date − prior-year year-to-date of
  the same length, where both year-to-date figures must start at their fiscal year start. The method
  is always shown beside the figure:
  - `annual-plus-ytd` — built as above;
  - `latest-fiscal-year` — the latest reported period *is* the fiscal year (e.g. Microsoft in
    September, before its first-quarter 10-Q): TTM equals FY and says so;
  - `fallback-fiscal-year` — an interim report exists but could not be reconciled; the fiscal year is
    used and a caution is raised;
  - `unavailable` — including when an item was last reported for an older fiscal year: an old figure is
    never presented as trailing.
- **Balance sheet** items are all read at one date (the latest cash date). An item reported only at
  another date is excluded and listed, not mixed in.
- **Share count.** Diluted weighted-average shares of the most recent period for per-share values;
  the cover-page count for market capitalisation. Per-share figures filed before a later stock split
  are adjusted by the split ratio, with a note.
- **Registrant substitution.** If a ticker maps to an entity with no annual history (XOM → ExxonMobil
  Holdings), the registrant that files the 10-Ks is found by name, and the substitution is flagged.

## Company routing

The first release assesses ordinary operating companies. Others are detected and explained, not
valued:

| Route | Detection | Why no DCF | Future method |
|---|---|---|---|
| Bank | SIC 6021–6036, or deposits + bank interest tags | Debt is raw material; cash flow is lending flows | CET1, credit quality, ROTE vs cost of equity, P/TBV |
| Insurer | SIC 6311–6411, premiums or policy-reserve tags | Float and reserves drive earnings | Combined ratio, reserve development, solvency, P/B |
| REIT | SIC 6798 or real-estate investment tags | Valued on FFO/AFFO and NAV | FFO/AFFO, occupancy, NAV, LTV |
| Fund / ETF / trust | SIC 6722/6726/6221, or no XBRL at all | Value is the holdings | Index, holdings, fees, concentration, overlap |
| SPAC | SIC 6770 | No operating business | — |
| Foreign private issuer | 20-F/40-F annual reports | ADR ratio not in filings; IFRS | Reconcile ADR ratio and currency |
| Non-USD reporter | Units not USD | No currency conversion yet | — |

Other financial companies (brokers, asset managers) are assessed with a caution about cash flow.
The qualitative questions can still be answered for unsupported companies.

## Formulas

### Free cash flow and the valuation basis

Reported free cash flow = operating cash flow − cash capital expenditure.

The DCF starting cash flow is built line by line, and the page lists what it includes and excludes:

```
  Operating cash flow                      (TTM, last FY, 3-yr average, or custom)
− Cash capex                               (or D&A as a maintenance-capex proxy — an assumption)
− Assets obtained under new finance leases (optional)
− Stock-based compensation                 (optional)
+ (interest expense − interest income) × (1 − tax rate)   (unlevering; on by default)
= Unlevered starting cash flow
```

Under US GAAP operating cash flow is already after interest. Discounting it at WACC and then also
subtracting net debt would count debt twice — a common error in simple DCF models. Unlevering
fixes that. The interest adjustment uses the latest fiscal year.

### DCF

```
g_t   = g₀ + (g_T − g₀) × (t − 1)/(N − 1)            growth fades linearly, t = 1…N
CF_t  = CF_{t−1} × (1 + g_t)
PV    = Σ CF_t / (1 + WACC)^t
TV    = CF_N × (1 + g_T) / (WACC − g_T)
Modelled enterprise value = PV + TV / (1 + WACC)^N
Modelled equity value     = modelled EV − net debt
Modelled value per share  = modelled equity value / diluted shares
```

**Modelled enterprise value** is the output of these assumptions. **Market enterprise value** =
price × cover-page shares + net debt. They are shown separately and never used interchangeably.

**WACC** is the market-value-weighted blend of the cost of equity and the after-tax cost of debt —
the return required by *all* capital providers. It is not "your required return" and not the cost of equity. It can be entered directly or built:
`WACC = E/(D+E) × Ke + D/(D+E) × Kd × (1 − t)`. The investor's own hurdle for equity returns is a separate
input, applied to the scenario returns.

**Net debt** = short-term debt and current maturities + long-term debt (+ finance lease liabilities,
on by default) (+ operating lease liabilities, off by default: under US GAAP their cost is already
in operating cash flow) − cash − short-term investments (− long-term investments, off by default).

**Reverse DCF**: the initial growth rate g₀ at which modelled value per share equals a price, all
else fixed; solved by bisection over −50% to +150% and reported as unsolvable outside that range.

**Sensitivity**: value per share across WACC ±1pt and ±2pt and terminal growth ±0.5pt and ±1pt. The
headline is the range across the central 3×3 (±1pt WACC, ±0.5pt terminal), not a point estimate.

There is no "overvalued/undervalued" verdict.

### Five-year shareholder-return scenarios

For bear, base and bull over the same holding period (default 5 years):

```
M_t        = M₀ × (1 + g)^t               M₀ = working EPS or FCF per share
Dividend_t = max(M_t, 0) × payout ratio
Exit price = M_N × exit multiple          (zero if M_N ≤ 0)
Annualised return r solves:  Σ Dividend_t/(1+r)^t + Exit/(1+r)^N = entry price
```

Returns are shown at the current price and at our proposed entry price separately. Default inputs
are placeholders (base growth from the three-year revenue CAGR capped at 15%; exit multiple from the
current P/E capped at 8–35×; bear a third of base growth at 60% of the multiple) and are flagged
"not yet reviewed" until a person ticks them. **The bear case is a plausible adverse outcome, not the
maximum loss.**

### Earnings

Working EPS = reported diluted EPS + Σ accepted adjustments × (1 − tax rate) / diluted shares.

The code proposes an adjustment only from standard-tagged items (impairments, restructuring,
investment and disposal gains, litigation, debt extinguishment, discontinued operations) that are at
least 2% of pre-tax income in some recent year, and:

- never proposes adding back a charge that appears in three or more of the last five years;
- always may propose removing a gain (which can only lower earnings);
- never proposes stock-based compensation or reinvestment as one-off.

Proposals are not applied until a person accepts them. TTM EPS, where built, is trailing net income
÷ latest diluted shares, labelled as a calculated approximation.

### Portfolio fit

Position value = position % × planned portfolio size (base currency; USD equivalent at our entered
FX rate). Sleeve after = (entered holdings in sleeve + position) ÷ planned size. ETF look-through
exposure = ETF value × entered weight of the ticker. Bear-case portfolio impact = position % × bear
total return at entry; stress impact = −position % × stress drawdown (default 50%). Neither is the
maximum loss.

### IPS limits

Optional limits set in Portfolio settings: maximum exposure to one company (direct holdings plus ETF
look-through) and to one sector or theme, plus other rules in words. Blank means not set; nothing is
assumed. The sector check uses the assessment's own sector/theme label (defaulting to the SEC industry
description) so it can match the labels on holdings. A breach is a material gap; unset limits are a
minor gap.

### Readiness

Status is one of *Not supported*, *Material gaps outstanding (n)*, *Ready for discussion*, or
*Decision recorded* (a saved version with a decision that every listed decision-maker has agreed to).
The gaps are always listed. Unreviewed AI drafts, unreviewed default assumptions, a missing entry
price, sleeve, size, owner or review date, a Buy without a funding source, and any IPS-limit breach
all count as material gaps. There is no composite score.

## AI rules

- AI drafts only five fields (business, risks, evidence, open questions, monitoring) from the latest
  10-K's Business, Risk Factors and MD&A sections, and only into empty fields.
- Every claim and every question must carry a verbatim quote. The server checks each quote against
  the filing text (whitespace and typographic quotes normalised) and rejects any claim whose quote is
  not found, or which states a number absent from its quote. Rejected claims are shown struck
  through with the reason; they are never merged.
- AI performs no arithmetic. All numbers in the worksheet come from deterministic code.
- AI drafts count as incomplete until a person accepts or rewrites them, and are labelled in the
  review.
- The model, filing, sections read (and any truncation) are recorded with each draft.

## Known coverage limits

- US SEC registrants reporting in USD only; foreign private issuers are routed away.
- Items a company tags only under its own XBRL extension (e.g. Microsoft's acquisitions and
  "depreciation, amortisation and other") show as "—". The unusual-items scan cannot see them either.
- Debt maturities, pensions, preferred stock, minority interests and purchase commitments are not
  modelled; the balance-sheet section says so.
- The interest adjustment and tax rate use the latest fiscal year for all periods.
- Prices come from an unofficial source; if it fails, a price can be entered manually and is labelled.
- Portfolio holdings, look-through weights and FX are manual inputs.
- AI drafting reads at most 100,000 characters per 10-K section and states when it truncates.
