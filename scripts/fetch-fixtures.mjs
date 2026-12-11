// Downloads SEC company facts and submissions for the test companies and trims them
// to the tags the app reads, so tests run offline against real filings.
//   node scripts/fetch-fixtures.mjs MSFT AAPL RIVN JPM
import fs from 'node:fs';

const UA = process.env.SEC_USER_AGENT ?? 'Desk test fixtures (set SEC_USER_AGENT to include a contact address)';
const src = fs.readFileSync(new URL('../src/lib/server/xbrl.ts', import.meta.url), 'utf8');
const keep = new Set([...src.matchAll(/'([A-Z][A-Za-z0-9]+)'/g)].map((m) => m[1]));
for (const t of ['Deposits', 'InterestAndDividendIncomeOperating', 'InterestExpenseDeposits', 'PremiumsEarnedNet', 'LiabilityForFuturePolicyBenefits', 'RealEstateInvestmentPropertyNet']) keep.add(t);

const get = async (url) => {
  const r = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!r.ok) throw new Error(`${url} ${r.status}`);
  return r.json();
};
const tickers = await get('https://www.sec.gov/files/company_tickers.json');
const map = Object.fromEntries(Object.values(tickers).map((e) => [e.ticker, e]));
for (const t of process.argv.slice(2)) {
  const e = map[t];
  const cik = String(e.cik_str).padStart(10, '0');
  const facts = await get(`https://data.sec.gov/api/xbrl/companyfacts/CIK${cik}.json`);
  for (const ns of Object.keys(facts.facts)) for (const tag of Object.keys(facts.facts[ns])) if (!keep.has(tag)) delete facts.facts[ns][tag];
  const subs = await get(`https://data.sec.gov/submissions/CIK${cik}.json`);
  const r = subs.filings.recent;
  const idx = r.form.map((f, i) => (/^(10-K|10-Q|20-F|40-F)/.test(f) ? i : -1)).filter((i) => i >= 0);
  const pick = (arr) => idx.map((i) => arr[i]);
  subs.filings = { recent: { accessionNumber: pick(r.accessionNumber), filingDate: pick(r.filingDate), reportDate: pick(r.reportDate), form: pick(r.form), primaryDocument: pick(r.primaryDocument) } };
  fs.writeFileSync(new URL(`../tests/fixtures/${t}.facts.json`, import.meta.url), JSON.stringify(facts));
  fs.writeFileSync(new URL(`../tests/fixtures/${t}.submissions.json`, import.meta.url), JSON.stringify(subs));
  console.log(t, e.title, `${(JSON.stringify(facts).length / 1024).toFixed(0)}KB`);
  await new Promise((res) => setTimeout(res, 300));
}
