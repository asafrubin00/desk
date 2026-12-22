import { bookAttention } from '@/lib/books/attention';
import { listAlerts, syncAlerts } from '@/lib/server/alerts';
import { bookDashboard } from '@/lib/server/books';
import { listPriceAlerts, priceAlertsOn } from '@/lib/server/price-alerts';
import { listDevices, vapidKeys } from '@/lib/server/push';
import { requireUser } from '@/lib/server/session';
import { AlertsBrowser } from '@/components/dash/AlertsBrowser';
import { PriceAlerts } from '@/components/dash/PriceAlerts';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Alerts · Desk' };

export default async function AlertsPage() {
  const user = await requireUser();
  // Bring the record up to date before showing it.
  await syncAlerts('main', bookAttention(await bookDashboard()));
  // Price alerts to a phone: the owner's Desk only, never the demo.
  const phone = priceAlertsOn() ? await Promise.all([listPriceAlerts(user.email), listDevices(user.email), vapidKeys()]) : null;
  const alerts = await listAlerts();
  return (
    <div className="px-4 sm:px-6 xl:px-10 py-8 space-y-6">
      <header>
        <h1 className="font-serif text-4xl text-ink">Alerts</h1>
        <p className="text-ink-2 mt-1">{phone ? 'Price alerts to your phone, and every portfolio alert, current and past.' : 'Every alert, current and past. Select one for details.'}</p>
      </header>
      {phone && (
        <>
          <PriceAlerts initial={phone[0]} devices={phone[1]} publicKey={phone[2].publicKey} />
          <div className="pt-4">
            <h2 className="font-serif text-2xl text-ink">Portfolio alerts</h2>
            <p className="text-sm text-ink-2">Select one for details.</p>
          </div>
        </>
      )}
      <AlertsBrowser alerts={alerts} />
      <p className="text-xs text-muted">History starts on 10 Oct 2026, when this record began.</p>
    </div>
  );
}
