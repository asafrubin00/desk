# Deployment

Two services from the same code, in one Google Cloud project, each with its own database:

| Service | What it is | Sign-in | Database |
|---|---|---|---|
| `desk` | The private Desk: the owner's Trading 212 account | Google, allowlisted addresses | Neon Postgres (own project) |
| `desk-demo` | The public demo: a made-up portfolio | None (`DEMO_MODE=1`) | A second Neon database |

To deploy a new version: `./deploy/deploy.sh private` or `./deploy/deploy.sh demo` (runs the tests,
then builds and deploys). Non-secret settings are in `deploy/*.env.yaml`; settings that identify
the owner come from `deploy/local.env` (git-ignored; copy `deploy/local.env.example`); secrets
are in Google Secret Manager.

## 1. Google Cloud project

1. Create a project and link a billing account. Set a budget alert of a few pounds.
2. Enable: Cloud Run, Cloud Build, Artifact Registry, Secret Manager, Cloud Scheduler.
3. Fill in `deploy/local.env`.

## 2. Databases

Create two Postgres databases (Neon's free tier is enough): one for the private Desk, one for
the demo. The schema is created on first use. Keep them separate: the demo must never be able to
reach the private data.

## 3. Google sign-in (private Desk only)

1. Google Auth Platform → Branding and Audience: **External**, publishing status **Testing**, and
   add the owner's address as a test user.
2. Clients → Create client → **Web application**. Authorised redirect URI:
   `https://<private host>/api/auth/callback/google`.

## 4. Trading 212 (private Desk only)

In the Trading 212 app: Settings → API → generate a key with **read** permissions only (account
data, history, portfolio; never orders). Works for Invest and Stocks ISA accounts. Copy the key
and the secret (the secret is shown once).

## 5. Secrets

Private Desk: `DATABASE_URL`, `AUTH_SECRET` (`openssl rand -base64 32`), `AUTH_GOOGLE_ID`,
`AUTH_GOOGLE_SECRET`, `ANTHROPIC_API_KEY`, `BACKUP_TOKEN` (`openssl rand -hex 24`),
`T212_API_KEY`, `T212_API_SECRET`.

Demo: `DEMO_DATABASE_URL`, `DEMO_AUTH_SECRET`, `DEMO_ANTHROPIC_API_KEY` (ideally a separate
Anthropic key with its own spend limit; the demo also caps itself at `DEMO_AI_PER_DAY` calls).

Give the Cloud Run runtime service account the Secret Accessor role on each.

## 6. Scheduled jobs (private Desk)

Cloud Scheduler, both `POST` with header `x-backup-token: <BACKUP_TOKEN>`:

- Hourly: `https://<private host>/api/portfolio/sync/scheduled`. The Desk also syncs when a page
  is opened and the last sync is over an hour old, and there is a "Sync now" button.
- Nightly: `https://<private host>/api/backup/nightly`, writing to the private bucket in
  `BACKUP_BUCKET` (versioned; the runtime account needs Storage Object Creator on it).

## Costs

- Cloud Run and Neon: within free allowances at this use; both scale to zero.
- SEC, prices, FX: free, unofficial sources except the SEC and the ECB.
- AI: pay as you go; cached per filing or headline. The demo's daily cap bounds its cost.
