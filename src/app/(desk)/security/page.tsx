import { recentActivity } from '@/lib/server/backup';
import { allowedEmails } from '@/auth';
import { requireUser } from '@/lib/server/session';
import { Panel } from '@/components/dash/bits';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Security · Desk' };

const LABEL: Record<string, string> = {
  'auth.signin': 'Signed in',
  'backup.download': 'Downloaded a backup',
  'backup.nightly': 'Nightly backup saved',
  'backup.failed': 'Nightly backup FAILED',
  'ledger.add': 'Added a transaction',
  'ledger.remove': 'Removed a transaction',
  'company.add': 'Added a company',
  'company.update': 'Edited a company',
  'company.remove': 'Removed a company',
  'assessment.create': 'Started an assessment',
  'assessment.archive': 'Archived an assessment',
  'version.save': 'Saved an assessment version',
  'signoff.record': 'Recorded a sign-off',
  'ai.draft': 'Ran an AI draft',
  'portfolio.save': 'Changed portfolio settings',
  'book.notes': 'Edited a holding’s notes',
  'book.rules': 'Changed the portfolio rules',
  'widget.code.create': 'Created a phone widget access code',
  'widget.code.revoke': 'Switched off a phone widget access code',
};

const CONTROLS: { area: string; control: string; owner: string }[] = [
  { area: 'Access', control: 'Sign-in with Google, for the one address on the allowlist (below), rechecked on every request.', owner: 'Site' },
  { area: 'Access', control: 'Sessions expire after 24 hours.', owner: 'Site' },
  { area: 'Access', control: 'Phone widget access codes open one read-only feed (portfolio return against the S&P 500; no holdings, values or account details). Stored only as a hash, tied to an allowlisted user, and can be switched off on the Phone widget page.', owner: 'Site' },
  { area: 'Access', control: '2-step verification on the Google account that signs in.', owner: 'Owner' },
  { area: 'Data', control: 'The Trading 212 API key has read permissions only and lives in Google Secret Manager: the site can read the account but cannot trade or move money. No bank details, logins or passwords stored.', owner: 'Site' },
  { area: 'Data', control: 'Database encrypted in transit and at rest; credentials held in Google Secret Manager, never in code.', owner: 'Site' },
  { area: 'Data', control: 'Removed transactions are kept and every change is written to an append-only audit log.', owner: 'Site' },
  { area: 'Data', control: 'Nightly backup to a private Google Cloud bucket that keeps previous versions; manual download below.', owner: 'Site' },
  { area: 'Infrastructure', control: 'HTTPS enforced (HSTS); strict browser security policy; pages hidden from search engines.', owner: 'Site' },
  { area: 'Infrastructure', control: 'Code is public, with no secrets or personal data in it; automatic alerts for vulnerable dependencies.', owner: 'Owner' },
  { area: 'Infrastructure', control: '2-step verification on the Google Cloud, GitHub and Neon accounts that run the site.', owner: 'Owner' },
  { area: 'Infrastructure', control: 'The public demo is a separate service with its own database and no access to this one.', owner: 'Site' },
];

export default async function SecurityPage() {
  await requireUser();
  const log = await recentActivity(80);
  const signins = log.filter((l) => l.action === 'auth.signin');
  const lastBackup = log.find((l) => l.action === 'backup.nightly' || l.action === 'backup.failed');
  const fmt = (d: string | Date) => new Date(d).toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
  return (
    <div className="px-4 sm:px-6 xl:px-10 py-8 space-y-6">
      <header>
        <h1 className="font-serif text-4xl text-ink">Security</h1>
        <p className="text-ink-2 mt-1">Who can get in, what’s recorded, and how the data is backed up.</p>
      </header>

      <div className="grid xl:grid-cols-3 gap-6">
        <Panel title="Who can sign in">
          <ul className="space-y-1.5 text-sm">
            {[...allowedEmails()].map((e) => (
              <li key={e} className="text-ink">{e}</li>
            ))}
          </ul>
          <p className="text-xs text-muted mt-3">Changing the allowlist takes effect on the next page load.</p>
        </Panel>
        <Panel title="Backups">
          <p className="text-sm text-ink-2">
            Last nightly backup:{' '}
            {lastBackup ? (
              <span className={lastBackup.action === 'backup.failed' ? 'text-bad' : 'text-ink'}>
                {lastBackup.action === 'backup.failed' ? 'failed ' : ''}
                {fmt(lastBackup.at)}
              </span>
            ) : (
              <span className="text-caution">none yet</span>
            )}
          </p>
          <a href="/api/backup" className="inline-block mt-4 px-4 py-2 rounded bg-ink text-paper text-sm font-medium">Download full backup</a>
          <p className="text-xs text-muted mt-3">Transactions, companies, watchlists, settings, assessments and the audit log, as one file.</p>
        </Panel>
        <Panel title="Recent sign-ins">
          {signins.length ? (
            <ul className="space-y-1.5 text-sm">
              {signins.slice(0, 8).map((s, i) => (
                <li key={i} className="flex justify-between gap-3">
                  <span className="text-ink">{s.actor}</span>
                  <span className="text-muted whitespace-nowrap">{fmt(s.at)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted">None recorded yet.</p>
          )}
          <p className="text-xs text-muted mt-3">A sign-in you don’t recognise: follow the steps at the bottom of this page.</p>
        </Panel>
      </div>

      <Panel title="Controls in place">
        <div className="overflow-x-auto -mx-5">
          <table className="w-full text-sm min-w-[700px]">
            <thead className="text-xs text-muted border-b border-rule">
              <tr>
                <th className="pl-5 px-3 py-2 text-left font-medium">Area</th>
                <th className="px-3 py-2 text-left font-medium">Control</th>
                <th className="pr-5 px-3 py-2 text-left font-medium">Responsible</th>
              </tr>
            </thead>
            <tbody>
              {CONTROLS.map((c) => (
                <tr key={c.control} className="border-t border-rule">
                  <td className="pl-5 px-3 py-2.5 text-ink-2 whitespace-nowrap">{c.area}</td>
                  <td className="px-3 py-2.5 text-ink">{c.control}</td>
                  <td className="pr-5 px-3 py-2.5 text-ink-2 whitespace-nowrap">{c.owner}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>

      <Panel title="Activity log" aside="Append-only: entries cannot be edited or deleted">
        <ul className="divide-y divide-rule text-sm">
          {log.map((l, i) => (
            <li key={i} className="py-2 grid grid-cols-[11rem_16rem_1fr] gap-3">
              <span className="text-muted whitespace-nowrap">{fmt(l.at)}</span>
              <span className="text-ink truncate">{l.actor}</span>
              <span className={l.action === 'backup.failed' ? 'text-bad' : 'text-ink-2'}>{LABEL[l.action] ?? l.action}</span>
            </li>
          ))}
        </ul>
      </Panel>

      <Panel title="If an account is compromised">
        <ol className="list-decimal pl-5 space-y-1.5 text-sm text-ink-2">
          <li>Change the Google account’s password and sign out its other sessions (Google Account › Security).</li>
          <li>Rotate AUTH_SECRET in Secret Manager and redeploy: every session on the Desk ends.</li>
          <li>Delete the Trading 212 API key in the Trading 212 app and make a new read-only one.</li>
          <li>Check the activity log here for anything changed; restore from a nightly backup if needed.</li>
        </ol>
      </Panel>
    </div>
  );
}
