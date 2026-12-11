import { bookAttention } from '@/lib/books/attention';
import { listAlerts, syncAlerts } from '@/lib/server/alerts';
import { bookDashboard } from '@/lib/server/books';
import { requireUser } from '@/lib/server/session';
import { AlertsBrowser } from '@/components/dash/AlertsBrowser';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Alerts · Desk' };

export default async function AlertsPage() {
  await requireUser();
  // Bring the record up to date before showing it.
  await syncAlerts('main', bookAttention(await bookDashboard()));
  const alerts = await listAlerts();
  return (
    <div className="px-4 sm:px-6 xl:px-10 py-8 space-y-6">
      <header>
        <h1 className="font-serif text-4xl text-ink">Alerts</h1>
        <p className="text-ink-2 mt-1">Every alert, current and past. Select one for details.</p>
      </header>
      <AlertsBrowser alerts={alerts} />
      <p className="text-xs text-muted">History starts on 10 Oct 2026, when this record began.</p>
    </div>
  );
}
