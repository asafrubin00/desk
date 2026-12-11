// Display formatting. Precision is deliberately limited: a modelled value to the cent
// implies accuracy the model does not have.

export function money(n: number | null | undefined, opts: { ccy?: string; digits?: number } = {}): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '-';
  const sym = opts.ccy === 'ZAR' ? 'R' : opts.ccy === 'GBP' ? '£' : opts.ccy === 'EUR' ? '€' : opts.ccy && opts.ccy !== 'USD' ? `${opts.ccy} ` : '$';
  const abs = Math.abs(n);
  const sign = n < 0 ? '−' : '';
  const d = opts.digits;
  if (abs >= 1e12) return `${sign}${sym}${(abs / 1e12).toFixed(d ?? 2)}tn`;
  if (abs >= 1e9) return `${sign}${sym}${(abs / 1e9).toFixed(d ?? 1)}bn`;
  if (abs >= 1e6) return `${sign}${sym}${(abs / 1e6).toFixed(d ?? 1)}m`;
  if (abs >= 1e4) return `${sign}${sym}${Math.round(abs).toLocaleString('en-GB')}`;
  return `${sign}${sym}${abs.toFixed(d ?? 2)}`;
}

/** Whole US dollars with thousands separators: $2,754. */
export function usdWhole(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '-';
  return `${n < 0 ? '−' : ''}$${Math.round(Math.abs(n)).toLocaleString('en-US')}`;
}

export function perShare(n: number | null | undefined, digits = 2): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '-';
  return `${n < 0 ? '−' : ''}$${Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
}

export function pct(n: number | null | undefined, digits = 1, signed = false): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '-';
  const s = (n * 100).toFixed(digits);
  return `${signed && n > 0 ? '+' : ''}${s.replace('-', '−')}%`;
}

export function mult(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '-';
  return `${n.toFixed(1)}×`;
}

export function shares(n: number | null | undefined): string {
  if (n === null || n === undefined) return '-';
  return n >= 1e9 ? `${(n / 1e9).toFixed(3)}bn` : `${(n / 1e6).toFixed(1)}m`;
}

export function date(iso: string | null | undefined, withTime = false): string {
  if (!iso) return '-';
  const d = new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso);
  if (Number.isNaN(d.getTime())) return iso;
  const base = d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  if (!withTime) return base;
  return `${base}, ${d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'America/New_York' })} New York`;
}

export function relative(iso: string | null | undefined): string {
  if (!iso) return '';
  const mins = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const h = Math.round(mins / 60);
  if (h < 48) return `${h} h ago`;
  return `${Math.round(h / 24)} days ago`;
}

/** SEC names are often upper case ("MICROSOFT CORP"); show them as a person would write them. */
export function displayName(name: string) {
  if (name !== name.toUpperCase()) return name;
  return name
    .toLowerCase()
    .replace(/\b([a-z])/g, (m) => m.toUpperCase())
    .replace(/\b(Inc|Corp|Co|Ltd|Plc|Llc|Lp|Nv|Sa|Ag)\b/g, (m) => (['Llc', 'Lp', 'Nv', 'Sa', 'Ag', 'Plc'].includes(m) ? m.toUpperCase() : m))
    .replace(/\s+\/[A-Z]{2}\/?$/i, '');
}
