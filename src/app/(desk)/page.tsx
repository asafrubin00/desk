import { redirect } from 'next/navigation';
import { demoMode } from '@/lib/server/demo';
import { NewsFeedPage } from '@/components/news/NewsFeedPage';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'News · Desk' };

export default async function NewsPage() {
  if (demoMode()) redirect('/portfolio');
  return NewsFeedPage();
}
