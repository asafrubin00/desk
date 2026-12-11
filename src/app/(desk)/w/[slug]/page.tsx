import { notFound, redirect } from 'next/navigation';
import { requireUser } from '@/lib/server/session';
import { watchlistBySlug } from '@/lib/server/companies';

/** Short watchlist links (/w/interesting-stuff) open the Companies table filtered to that list. */
export default async function ShortWatchlist({ params }: PageProps<'/w/[slug]'>) {
  await requireUser();
  const { slug } = await params;
  const id = /^[a-z0-9-]{1,60}$/i.test(slug) ? await watchlistBySlug(slug) : null;
  if (!id) notFound();
  redirect(`/companies?list=${id}`);
}
