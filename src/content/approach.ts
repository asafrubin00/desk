// "Before we invest" - the decision framework behind every assessment.
// Edit here to change the Approach page; the seven questions in each assessment are
// defined separately in src/lib/assessment.ts.

export const KEY_INFORMATION = ['Investment / ticker', 'Sleeve', 'Owner and review date', 'Price and currency', 'Holding period'];

export const QUESTIONS_GUIDE = [
  {
    n: 1,
    title: 'What are we buying?',
    body: 'Explain what we own, how it makes money and the main risks. For a fund, explain its exposure, holdings, concentration, fees and structure. If we cannot explain it simply, we are not ready to invest.',
  },
  {
    n: 2,
    title: 'Why do we want to own it?',
    body: 'State the thesis in two or three sentences. What will drive returns? Why is this attractive now, and why choose it over a broad index or another use of the money?',
  },
  {
    n: 3,
    title: 'What do we know - and what don’t we know?',
    body: 'List the strongest evidence, with sources and dates. Separate facts from assumptions. Name the important unknowns and decide which need answers before we buy.',
  },
  {
    n: 4,
    title: 'Does the price make sense?',
    body: 'Set out a bull, base and bear case over the same holding period. Show the assumptions, valuation and potential return in each. What must happen to justify today’s price? Consider permanent loss as well as a temporary fall; the bear case is not the worst possible outcome.',
  },
  {
    n: 5,
    title: 'What would change our minds?',
    body: 'Name the developments that would weaken or break the thesis, and what we will monitor. When an investment falls in price, reassess the investment case before buying more. A review trigger calls for a decision, not an automatic trade.',
  },
  {
    n: 6,
    title: 'How does it fit the portfolio?',
    body: 'Propose a starting size in % and money terms. Check the sleeve, IPS limits and overlap with existing holdings, including ETFs. Show what a serious loss would cost the whole portfolio and identify any further funding commitments.',
  },
  {
    n: 7,
    title: 'What is the decision?',
    body: 'BUY / WATCH / PASS. Record why. For a buy, agree the entry price or range, position size and funding source. For a watch, state what would make it investable. Name the person responsible for monitoring it and the next review date.',
  },
];

export const APPROVAL =
  'I understand the investment, can defend the price and size, and have resolved any unknowns that could change the decision. Record the decision and reasons before trading.';

export const FINANCIAL_CHECK = [
  {
    question: 'What does it normally earn?',
    calculation: 'Reported profit → remove clearly unusual gains or losses → adjust for an unusually strong or weak year → divide by shares',
    checking: 'A reasonable starting earnings-per-share figure. Write down every adjustment and why it’s justified.',
  },
  {
    question: 'How much cash does it produce?',
    calculation: 'Cash from operations − capital spending = free cash flow',
    checking: 'Whether profit is turning into cash after reinvestment. Look at several years, not one quarter.',
  },
  {
    question: 'What might we earn as shareholders?',
    calculation: 'Forecast earnings or cash under bear/base/bull cases → estimate a future share price → add dividends → compare with today’s price',
    checking: 'Whether the likely return justifies the risks and beats the alternatives.',
  },
];

export const METHODS_BY_TYPE = [
  { type: 'Bank', note: 'Ordinary “cash from operations minus capex” is generally the wrong lens; focus on loan quality, capital, return on equity and the price relative to book value.' },
  { type: 'Cyclical company', note: '“Normal” earnings should reflect a full cycle rather than one boom year.' },
  { type: 'ETF', note: 'Assess the index, holdings, concentration, fees and fit with our portfolio instead of modelling the fund’s earnings.' },
  { type: 'Early-stage or loss-making company', note: 'Needs a path to profitability, cash runway and likely future dilution.' },
];

export const MSFT_EXAMPLE = {
  title: 'Example | Microsoft',
  sections: [
    {
      n: 1,
      title: 'What are we buying?',
      body: 'Microsoft (MSFT): a business selling enterprise software, cloud infrastructure and other technology products. Recurring customer demand is attractive; competition, regulation and heavy infrastructure spending are material risks.',
    },
    {
      n: 2,
      title: 'Why own it?',
      body: 'Proposed thesis: Microsoft can grow earnings through Azure, its installed software base and paid AI products. The investment works only if that growth produces enough cash to justify the price paid. A strong company alone is not a reason to buy.',
    },
    {
      n: 3,
      title: 'Evidence and unknowns',
      body: 'Known: FY2026 revenue was $331.8bn and operating income was $155.2bn. In Q4, operating cash flow was $55.4bn and cash spending on property and equipment was $35.8bn.\n\nUnknown: the durable return on AI spending, the future level of capex, and how much growth the share price already assumes. We need 1) normalized earnings (an estimate of the profits of the ongoing business after separating out unusual or volatile items) and 2) a cash-flow model (how much cash the business can generate over the next few years) before committing capital.',
    },
  ],
  price: {
    intro: 'Dummy numbers: $500 purchase price, $16 starting annual earnings per share and a five-year holding period.',
    rows: [
      { case: 'Bear', growth: '5%', exitPe: '20×', exitPrice: '$408', ret: '−4.0%' },
      { case: 'Base', growth: '12%', exitPe: '28×', exitPrice: '$790', ret: '+9.6%' },
      { case: 'Bull', growth: '18%', exitPe: '32×', exitPrice: '$1,171', ret: '+18.6%' },
    ],
    note: 'Exit price = starting EPS × five years of earnings growth × exit P/E. Returns exclude dividends, costs, taxes and FX movements.',
  },
  after: [
    {
      n: 5,
      title: 'What would change our minds?',
      body: 'Sustained loss of cloud competitiveness, weaker customer retention or evidence that AI spending cannot earn adequate returns would challenge the thesis. Monitor growth, margins, capital spending and cash generation against the assumptions in our model.',
    },
    {
      n: 6,
      title: 'Portfolio fit and size',
      body: 'Illustrative starting size: 3% = R300,000. A 50% loss would cost 1.5% of the portfolio before FX effects and losses elsewhere. Check Microsoft exposure through Core ETFs and total technology exposure before approving a size.',
    },
    {
      n: 7,
      title: 'Decision: WATCH',
      body: 'Find the current price, build the earnings and cash-flow cases, compare alternatives and check portfolio overlap. Assign a review owner before proceeding.',
    },
  ],
};
