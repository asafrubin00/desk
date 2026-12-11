import { NextResponse } from 'next/server';
import Anthropic from '@anthropic-ai/sdk';
import { z } from 'zod';
import { handler } from '@/lib/server/api';
import { cacheSet } from '@/lib/server/db';
import { pdfPages } from '@/lib/server/annual-report/pages';
import { readAnnualReport } from '@/lib/server/annual-report/read';
import { fetchReport, ReportFetchError } from '@/lib/server/annual-report/fetch';

export const maxDuration = 300;
const MAX_FORM = 30 * 1024 * 1024;

const Body = z.union([
  z.object({ url: z.string().min(8).max(2000), company: z.string().max(200).optional() }),
  z.object({
    // Text read from the PDFs in the browser, so big files never have to be uploaded.
    files: z.array(z.object({ name: z.string().max(300), pages: z.array(z.string().max(60_000)).min(1).max(2000) })).min(1).max(3),
    sourceUrl: z.string().max(2000).optional(),
    company: z.string().max(200).optional(),
  }),
]);

const bad = (error: string, extra: object = {}) => NextResponse.json({ error, ...extra }, { status: 400 });

/**
 * Reads key figures from an annual report or prospectus, given as a link the server
 * downloads, as page text read in the browser, or (older clients) as uploaded PDFs.
 * Nothing is saved except the figures, for the confirm step.
 */
export const POST = handler(async (req, user) => {
  let files: { name: string; pages: string[] }[] = [];
  let sourceUrl: string | null = null;
  let company: string | undefined;

  if ((req.headers.get('content-type') ?? '').includes('application/json')) {
    const parsed = Body.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return bad('The request was not understood. Reload the page and try again.');
    company = parsed.data.company;
    if ('url' in parsed.data) {
      try {
        const got = await fetchReport(parsed.data.url);
        files = [{ name: got.name, pages: got.pages }];
        sourceUrl = got.url;
      } catch (e) {
        if (e instanceof ReportFetchError) return bad(e.message, { links: e.links });
        throw e;
      }
    } else {
      files = parsed.data.files;
      const s = parsed.data.sourceUrl?.trim();
      if (s && !/^https:\/\/\S+$/i.test(s)) return bad('The link must start with https://');
      sourceUrl = s || null;
      const empty = files.find((f) => f.pages.join('').replace(/\s/g, '').length < 5000);
      if (empty) return bad(`${empty.name} has almost no text. It may be scanned images, which can't be read; try the version from the company's website.`);
    }
  } else {
    const form = await req.formData();
    const uploads = form.getAll('file').filter((f): f is File => f instanceof File);
    if (!uploads.length) return bad('Choose the annual report PDF.');
    if (uploads.length > 3) return bad('Up to three reports at a time.');
    if (uploads.reduce((a, f) => a + f.size, 0) > MAX_FORM) return bad('The files add up to more than 30 MB. Paste a link to the report instead.');
    sourceUrl = String(form.get('sourceUrl') ?? '').trim() || null;
    company = String(form.get('company') ?? '') || undefined;
    for (const f of uploads) {
      const data = new Uint8Array(await f.arrayBuffer());
      if (String.fromCharCode(...data.slice(0, 5)) !== '%PDF-') return bad(`${f.name} is not a PDF.`);
      try {
        files.push({ name: f.name, pages: await pdfPages(data) });
      } catch {
        return bad(`Couldn't open ${f.name} as a PDF.`);
      }
    }
  }

  try {
    const ex = await readAnnualReport({ files, userEmail: user.email, sourceUrl, company });
    await cacheSet(`ar:read:${ex.id}`, ex);
    return NextResponse.json(ex);
  } catch (e) {
    if (e instanceof Anthropic.APIError) {
      const busy = e.status === 429 || e.status === 529 || (e.status ?? 0) >= 500;
      return NextResponse.json({ error: busy ? 'The AI service is busy right now. Wait a minute and try again.' : `The AI service couldn't read this report (${e.status}). Try again, or try a different version of the report.` }, { status: 502 });
    }
    return NextResponse.json({ error: (e as Error).message }, { status: 502 });
  }
});
