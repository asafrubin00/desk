// How a ticker is written on the Desk, whichever way it arrives.
//
// - US share classes use a dot: BRK-B and BRK/B are BRK.B.
// - Home-market listings use CNBC's country suffix with a dash: RHM.DE, RHM-DE and rhm-de
//   are all RHM-DE (Yahoo writes Xetra as .DE, CNBC as -DE).
// - CNBC's London symbols already mix both (BA.-GB) and are left alone.

export const COUNTRY_CODES = [
  'CH', 'GB', 'NL', 'FR', 'DE', 'IT', 'ES', 'CA', 'HK', 'ZA', 'SE', 'DK', 'NO', 'AU', 'JP', 'BE', 'FI', 'IE', 'PT', 'AT',
  'PE', 'CL', 'BR', 'MX', 'AR', 'CO', 'IN', 'KR', 'TW', 'SG', 'NZ', 'IL', 'PL', 'TR', 'SA', 'AE', 'EG', 'NG', 'KE', 'ID', 'TH', 'MY', 'PH', 'CN',
] as const;
const COUNTRY = new RegExp(`^([A-Z0-9&]+)[.-](${COUNTRY_CODES.join('|')})$`);

export function canonTicker(t: string): string {
  const u = t.trim().toUpperCase();
  const m = u.match(COUNTRY);
  if (m) return `${m[1]}-${m[2]}`;
  return u.includes('.') ? u : u.replace(/[-/]/g, '.');
}

/** Country suffix of a home-market listing (ZA for FSR-ZA), or null for a US ticker. */
export const countryOf = (t: string) => t.match(/-([A-Z]{2})$/)?.[1] ?? null;

/** Country name and currency for each suffix, for listings our data sources say nothing about. */
export const COUNTRY_INFO: Record<string, [string, string]> = {
  CH: ['Switzerland', 'CHF'], GB: ['United Kingdom', 'GBP'], NL: ['Netherlands', 'EUR'], FR: ['France', 'EUR'], DE: ['Germany', 'EUR'], IT: ['Italy', 'EUR'],
  ES: ['Spain', 'EUR'], CA: ['Canada', 'CAD'], HK: ['Hong Kong', 'HKD'], ZA: ['South Africa', 'ZAR'], SE: ['Sweden', 'SEK'], DK: ['Denmark', 'DKK'],
  NO: ['Norway', 'NOK'], AU: ['Australia', 'AUD'], JP: ['Japan', 'JPY'], BE: ['Belgium', 'EUR'], FI: ['Finland', 'EUR'], IE: ['Ireland', 'EUR'],
  PT: ['Portugal', 'EUR'], AT: ['Austria', 'EUR'], PE: ['Peru', 'PEN'], CL: ['Chile', 'CLP'], BR: ['Brazil', 'BRL'], MX: ['Mexico', 'MXN'],
  AR: ['Argentina', 'ARS'], CO: ['Colombia', 'COP'], IN: ['India', 'INR'], KR: ['South Korea', 'KRW'], TW: ['Taiwan', 'TWD'], SG: ['Singapore', 'SGD'],
  NZ: ['New Zealand', 'NZD'], IL: ['Israel', 'ILS'], PL: ['Poland', 'PLN'], TR: ['Turkey', 'TRY'], SA: ['Saudi Arabia', 'SAR'], AE: ['United Arab Emirates', 'AED'],
  EG: ['Egypt', 'EGP'], NG: ['Nigeria', 'NGN'], KE: ['Kenya', 'KES'], ID: ['Indonesia', 'IDR'], TH: ['Thailand', 'THB'], MY: ['Malaysia', 'MYR'],
  PH: ['Philippines', 'PHP'], CN: ['China', 'CNY'],
};
