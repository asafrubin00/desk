// Reading an annual report PDF: the text of each page, and the pages that hold the
// primary financial statements. Pure apart from the PDF parser.

import { extractText, getDocumentProxy } from 'unpdf';

/** Text of each page, in order (index 0 is page 1). */
export async function pdfPages(data: Uint8Array): Promise<string[]> {
  const pdf = await getDocumentProxy(data);
  const { text } = await extractText(pdf, { mergePages: false });
  return text.map((t) => t.replace(/[ \t]+/g, ' '));
}

const SIGNALS: [RegExp, number][] = [
  [/consolidated (income statements?|statements? of (profit|comprehensive income|income|operations))/i, 6],
  [/consolidated (balance sheets?|statements? of financial position)/i, 6],
  [/consolidated (cash ?flow statements?|statements? of cash ?flows?)/i, 6],
  [/(group|consolidated) (income statement|balance sheet|cash ?flow statement)/i, 4],
  [/earnings per (ordinary )?share/i, 3],
  [/weighted average number of (ordinary )?shares/i, 4],
  [/(five|5|ten|10)[- ]year (summary|record|review)|financial record|historical summary/i, 5],
  [/net cash (inflow|outflow|generated|from|used)/i, 2],
  [/purchases? of property, plant and equipment/i, 3],
  [/total equity|equity attributable to/i, 2],
  [/revenue|turnover/i, 1],
  [/share-based payment/i, 1],
  [/depreciation|amortisation|amortization/i, 1],
  [/borrowings|loans and overdrafts/i, 1],
];

/** Page numbers (1-based) most likely to hold the statements, best first, up to `max`. */
export function statementPages(pages: string[], max = 28): number[] {
  const scored = pages.map((t, i) => {
    const head = t.slice(0, 600);
    let s = 0;
    for (const [re, w] of SIGNALS) {
      if (re.test(t)) s += w;
      if (w >= 4 && re.test(head)) s += w; // a statement title at the top of the page
    }
    const digits = (t.match(/\d/g) ?? []).length / Math.max(t.length, 1);
    return { page: i + 1, s: s * (0.5 + Math.min(digits * 4, 1)) };
  });
  const top = scored.filter((x) => x.s >= 6).sort((a, b) => b.s - a.s).slice(0, max).map((x) => x.page);
  return top.sort((a, b) => a - b);
}

const ENTITIES: Record<string, string> = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", mdash: '—', ndash: '–', minus: '−', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', pound: '£', euro: '€', hellip: '…', bull: '•' };
const decode = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1));
      return n === 160 ? ' ' : Number.isFinite(n) ? String.fromCodePoint(n) : m;
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });

/**
 * Text "pages" of an HTML document (an SEC filing or prospectus). Pages split where the
 * filing marks a printed page break; filings without them are cut into pieces of about
 * `size` characters at line ends, so the statements still come out as small pages.
 * Table rows become lines with cells separated by spaces.
 */
const STATEMENT_TITLE = /^(condensed )?consolidated (balance sheets?|statements? of (operations|income|profit|comprehensive|financial position|cash ?flows?)[a-z ,()']*|income statements?|cash ?flow statements?)$/i;

export function htmlPages(html: string, size = 6000): string[] {
  let h = html.replace(/<(script|style|head)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<!--[\s\S]*?-->/g, ' ');
  h = h.replace(/\s+/g, ' '); // source line breaks mean nothing in HTML
  const BREAK = '\u000c';
  h = h.replace(/<[^>]+page-break-(?:before|after)\s*:\s*always[^>]*>/gi, (m) => (/before/i.test(m) ? `${BREAK}${m}` : `${m}${BREAK}`));
  // Inside a table row, paragraphs and divs are cell content, not lines.
  h = h.replace(/<tr\b[\s\S]*?<\/tr>/gi, (row) => row.replace(/<\/(p|div)>|<br\s*\/?>/gi, ' '));
  h = h
    .replace(/<\/(tr|p|div|h[1-6]|li|table)>|<br\s*\/?>/gi, '\n')
    .replace(/<\/t[dh]>/gi, ' ')
    .replace(/<[^>]+>/g, '');
  const text = decode(h)
    .replace(/[\u200b\u200c\u200d\ufeff]/g, '')
    .replace(/(\s?\.){4,}/g, ' ') // dot leaders
    .replace(/[ \t\u00a0]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n');
  const marked = text.split(BREAK).map((p) => p.trim()).filter((p) => p.length > 0);
  if (marked.length > 5) return marked;
  const out: string[] = [];
  let cur = '';
  for (const line of text.replace(new RegExp(BREAK, 'g'), '\n').split('\n')) {
    // Start a new page at a statement title, so the title is at the top as on a printed page.
    const title = line.length < 90 && STATEMENT_TITLE.test(line.trim());
    if ((title && cur.length > 400) || (cur.length + line.length > size && cur.length > size / 3)) {
      out.push(cur.trim());
      cur = '';
    }
    cur += line + '\n';
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}
