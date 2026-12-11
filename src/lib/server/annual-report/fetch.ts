import 'server-only';

// Fetching a report from a link: a PDF from the company's website, or an HTML filing
// (an annual report or IPO prospectus) on SEC EDGAR. The server downloads it, so size
// limits on uploads don't apply. Links to private network addresses are refused.

import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { htmlPages, pdfPages } from './pages';

const MAX_BYTES = 150 * 1024 * 1024;
const BROWSER_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15';
const SEC_UA = process.env.SEC_USER_AGENT ?? 'Desk internal research';

/** A problem the reader can act on; the message is shown as it is. */
export class ReportFetchError extends Error {
  constructor(
    message: string,
    /** PDF links found on a web page that wasn't itself a report. */
    public readonly links: { url: string; text: string }[] = [],
  ) {
    super(message);
  }
}

function privateAddress(ip: string) {
  if (isIP(ip) === 6) {
    const v = ip.toLowerCase();
    if (v.startsWith('::ffff:')) return privateAddress(v.slice(7));
    return v === '::1' || v === '::' || v.startsWith('fc') || v.startsWith('fd') || v.startsWith('fe80');
  }
  const [a, b] = ip.split('.').map(Number);
  return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
}

async function checkUrl(raw: string): Promise<URL> {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    throw new ReportFetchError("That doesn't look like a web link. Copy the full address, starting with https://");
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new ReportFetchError('The link must start with https://');
  if (u.username || u.password) throw new ReportFetchError('Links with a username or password are not supported.');
  const host = u.hostname.replace(/^\[|\]$/g, '');
  const addrs = isIP(host) ? [{ address: host }] : await lookup(host, { all: true }).catch(() => []);
  if (!addrs.length) throw new ReportFetchError(`Couldn't find the website ${u.hostname}. Check the link.`);
  if (addrs.some((a) => privateAddress(a.address))) throw new ReportFetchError('That link points to a private network address, which is not allowed.');
  return u;
}

/** Downloads the link, following up to five redirects (each one checked), within the size limit. */
async function download(raw: string): Promise<{ url: string; type: string; data: Uint8Array }> {
  let u = await checkUrl(raw);
  for (let hop = 0; hop < 6; hop++) {
    const sec = /(^|\.)sec\.gov$/i.test(u.hostname);
    let res: Response;
    try {
      res = await fetch(u, {
        redirect: 'manual',
        headers: { 'User-Agent': sec ? SEC_UA : BROWSER_UA, Accept: 'application/pdf,text/html;q=0.9,*/*;q=0.5' },
        signal: AbortSignal.timeout(90_000),
        cache: 'no-store',
      });
    } catch (e) {
      const timeout = (e as Error).name === 'TimeoutError';
      throw new ReportFetchError(timeout ? 'The website took too long to send the report. Try again, or download the PDF and upload it instead.' : `Couldn't reach ${u.hostname}. The site may be down or blocking automated downloads; download the PDF and upload it instead.`);
    }
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
      u = await checkUrl(new URL(res.headers.get('location')!, u).toString());
      continue;
    }
    if (res.status === 401 || res.status === 403)
      throw new ReportFetchError(`${u.hostname} refused to send the file to our server (it blocks automated downloads). Open the link yourself, download the PDF and upload it instead.`);
    if (res.status === 404) throw new ReportFetchError('That page no longer exists on the website (404). The report may have moved; try "Find it for me" or find the current link.');
    if (!res.ok) throw new ReportFetchError(`${u.hostname} answered with an error (${res.status}). Try again in a minute, or upload the PDF instead.`);
    const len = Number(res.headers.get('content-length'));
    if (len > MAX_BYTES) throw new ReportFetchError(`The file is ${Math.round(len / 1048576)} MB, more than the ${MAX_BYTES / 1048576} MB we can read.`);
    const reader = res.body?.getReader();
    if (!reader) throw new ReportFetchError('The website sent an empty response.');
    const chunks: Uint8Array[] = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_BYTES) {
        await reader.cancel();
        throw new ReportFetchError(`The file is more than ${MAX_BYTES / 1048576} MB, more than we can read.`);
      }
      chunks.push(value);
    }
    const data = new Uint8Array(total);
    let at = 0;
    for (const c of chunks) {
      data.set(c, at);
      at += c.byteLength;
    }
    return { url: u.toString(), type: res.headers.get('content-type') ?? '', data };
  }
  throw new ReportFetchError('The link redirected too many times.');
}

/** PDF links on a web page, most report-like first. */
export function pdfLinks(html: string, base: string): { url: string; text: string }[] {
  const out = new Map<string, { url: string; text: string; score: number }>();
  for (const m of html.matchAll(/<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    let url: string;
    try {
      url = new URL(m[1].replace(/&amp;/g, '&'), base).toString();
    } catch {
      continue;
    }
    if (!/\.pdf($|[?#])/i.test(url)) continue;
    const file = decodeURIComponent(new URL(url).pathname.split('/').pop() ?? url);
    const label = m[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
    // "View" or "Download" says nothing; the file name usually does.
    const text = label.length < 8 || /^(view|download|pdf|open|here|read more)\b/i.test(label) ? file : label;
    const hay = `${text} ${url}`.toLowerCase();
    const score = (/annual|integrated|20-?f|10-?k|prospectus/.test(hay) ? 3 : 0) + (/report/.test(hay) ? 1 : 0) + (/financial statements|accounts/.test(hay) ? 1 : 0) - (/summary|presentation|slides|notice|proxy|esg|sustainab|remuneration|governance/.test(hay) ? 2 : 0);
    if (!out.has(url)) out.set(url, { url, text, score });
  }
  return [...out.values()].sort((a, b) => b.score - a.score).slice(0, 6).map(({ url, text }) => ({ url, text }));
}

/** The text of each page of the report at `link`. */
export async function fetchReport(link: string): Promise<{ name: string; pages: string[]; url: string; kind: 'pdf' | 'html' }> {
  const got = await download(link);
  const name = decodeURIComponent(new URL(got.url).pathname.split('/').pop() || new URL(got.url).hostname);
  const head = String.fromCharCode(...got.data.slice(0, 1024));
  if (head.includes('%PDF-')) {
    let pages: string[];
    try {
      pages = await pdfPages(got.data);
    } catch {
      throw new ReportFetchError("The file at that link couldn't be opened as a PDF. It may be damaged or password-protected.");
    }
    if (pages.join('').replace(/\s/g, '').length < 5000) throw new ReportFetchError('The PDF has almost no text (it may be scanned images), so it can\'t be read. Look for a text version on the company\'s website.');
    return { name, pages, url: got.url, kind: 'pdf' };
  }
  if (/html|xml|text\/plain/i.test(got.type) || /<html|<!doctype html|<document>/i.test(head)) {
    const html = new TextDecoder().decode(got.data);
    const pages = htmlPages(html);
    const text = pages.join('').length;
    // A filing or prospectus is long; a short page is an investor-relations page with links on it.
    if (text > 150_000 && /consolidated|balance sheet|statement of financial position/i.test(html)) return { name, pages, url: got.url, kind: 'html' };
    const links = pdfLinks(html, got.url);
    throw new ReportFetchError(
      links.length ? "That link is a web page, not the report itself. These PDFs are on it; pick the annual report:" : "That link is a web page, not the report. Open it, find the annual report PDF and copy that link (it usually ends in .pdf).",
      links,
    );
  }
  throw new ReportFetchError(`The link is to a ${got.type || 'file type'} we can't read. It needs to be a PDF or an SEC filing.`);
}
