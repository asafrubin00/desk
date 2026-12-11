// Company-type routing.
//
// Ordinary operating companies are assessed on cash flow. Banks and insurers are
// assessed on book value and returns on equity instead - a free-cash-flow DCF on a
// bank is not a conservative approximation, it is the wrong model. REITs, funds and
// similar filers are detected and explained rather than valued. Detection uses the SEC industry code first and
// the presence of sector-specific XBRL tags as a second signal.

import type { RouteDecision } from '../dataset';
import type { CompanyFacts } from './xbrl';

const has = (facts: CompanyFacts, tag: string) => !!facts.facts['us-gaap']?.[tag];

export function classify(input: {
  sic: string | null;
  sicDescription: string | null;
  facts: CompanyFacts | null;
  annualForms: Set<string>;
  usdReported: boolean;
  entityType?: string | null;
  /** Figures have been restated in USD and per US share (see foreign.ts). */
  foreignRestated?: boolean;
}): RouteDecision {
  const sic = Number(input.sic ?? NaN);
  const f = input.facts;

  if (!f || !Object.keys(f.facts ?? {}).length) {
    return {
      route: 'no-data',
      supported: false,
      label: 'No machine-readable filings',
      reason:
        'This registrant files no XBRL financial data with the SEC. That is common for exchange-traded funds, unit trusts, some depositary receipts and newly listed entities. There is nothing to assess from filings.',
      futureMethod: 'ETFs would be assessed on index, holdings, fees, concentration and portfolio overlap.',
    };
  }

  const bankSic = [6021, 6022, 6029, 6035, 6036].includes(sic) || (sic >= 6710 && sic <= 6712 && has(f, 'Deposits'));
  const bankTags = has(f, 'Deposits') && (has(f, 'InterestAndDividendIncomeOperating') || has(f, 'InterestExpenseDeposits'));
  if (bankSic || (bankTags && sic >= 6000 && sic < 6800)) {
    return {
      route: 'bank',
      supported: true,
      financial: 'bank',
      label: 'Bank',
      reason:
        'Banks take deposits and lend; their cash flow is dominated by lending and funding flows, and debt is raw material rather than financing. So instead of free cash flow and a DCF, a bank is assessed on what it earns on shareholders’ capital (return on tangible equity), the cost of its bad loans, its efficiency, and the price paid for its book value. Regulatory capital (CET1) is not in the standard filings data: read it from the latest report.',
    };
  }
  if ((sic >= 6311 && sic <= 6411) || has(f, 'PremiumsEarnedNet') || has(f, 'LiabilityForFuturePolicyBenefits')) {
    return {
      route: 'insurer',
      supported: true,
      financial: 'insurer',
      label: 'Insurer',
      reason:
        'Insurers invest policyholder money (float) and set aside reserves for future claims; operating cash flow and capital spending do not capture that. So an insurer is assessed on its return on equity, how much of its premiums go on claims, its investment income, and the price paid for its book value. Reserve development and solvency capital are not in the standard filings data: read them from the latest report.',
    };
  }
  if (sic === 6798 || has(f, 'RealEstateInvestmentPropertyNet')) {
    return {
      route: 'reit',
      supported: false,
      label: 'Real estate investment trust',
      reason:
        'REITs must distribute most of their income and are valued on property cash flows (FFO/AFFO), net asset value and leverage rather than a standard free-cash-flow DCF.',
      futureMethod: 'FFO/AFFO per share, occupancy and lease terms, NAV and loan-to-value.',
    };
  }
  if (sic === 6770) {
    return {
      route: 'spac',
      supported: false,
      label: 'Blank-cheque company',
      reason: 'A special-purpose acquisition company has no operating business to assess until it completes an acquisition.',
    };
  }
  if ([6722, 6726, 6798, 6221].includes(sic) || input.entityType === 'fund') {
    return {
      route: 'fund',
      supported: false,
      label: 'Fund or trust',
      reason: 'Investment companies and trusts are valued on their holdings and net asset value, not operating cash flow.',
      futureMethod: 'Holdings, fees, discount/premium to NAV and portfolio overlap.',
    };
  }
  if (!input.foreignRestated && [...input.annualForms].some((form) => /^(20-F|40-F)/.test(form))) {
    return {
      route: 'foreign-filer',
      supported: false,
      label: 'Foreign private issuer',
      reason:
        'This company files annual reports on Form 20-F or 40-F, and its figures could not be restated in US dollars per US share (no exchange rate was found).',
    };
  }
  if (!input.usdReported) {
    return {
      route: 'non-usd',
      supported: false,
      label: 'Reports in a non-USD currency',
      reason: 'Financial statements are not reported in US dollars, and no exchange rate could be found to convert them.',
    };
  }
  // Other financial companies (brokers, asset managers, consumer lenders) are operating
  // companies but their cash flow is distorted by client and lending balances.
  if (sic >= 6000 && sic < 6800) {
    return {
      route: 'operating',
      supported: true,
      label: 'Financial services - operating company (use caution)',
      reason: `Classified by the SEC as "${input.sicDescription ?? 'financial services'}". It is assessed as an operating company, but lending, client-money and investment balances can distort operating cash flow. Check the cash-flow statement before relying on free cash flow.`,
    };
  }
  return {
    route: 'operating',
    supported: true,
    label: 'Operating company',
    reason: `Classified by the SEC as "${input.sicDescription ?? 'unknown industry'}". Assessed with the operating-company method.`,
  };
}
