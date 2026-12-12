import 'server-only';
import { requireUser } from '@/lib/server/session';
import { newsFeed } from '@/lib/server/news';
import { aiConfigured } from '@/lib/server/ai';
import { NewsFeedView } from '@/components/news/NewsFeed';

/** The news feed. In the demo the front door is the portfolio and this lives at /news. */
export async function NewsFeedPage() {
  await requireUser();
  const feed = await newsFeed();
  return (
    <div className="px-4 sm:px-6 xl:px-10 py-5">
      <NewsFeedView
        items={feed.items}
        asOf={feed.asOf}
        aiReady={aiConfigured()}
        sources={`${feed.sources.slice(0, -1).join(', ')} and ${feed.sources.at(-1)}, plus newswires on our companies. Last three days.`}
      />
    </div>
  );
}

