#!/usr/bin/env bash
# Build from source and deploy to Cloud Run.
#   ./deploy/deploy.sh private   the private Desk (service "desk")
#   ./deploy/deploy.sh demo      the public demo (service "desk-demo")
# Requires: gcloud signed in, and deploy/local.env filled in (see deploy/local.env.example).
set -euo pipefail
cd "$(dirname "$0")/.."
# shellcheck disable=SC1091
source deploy/local.env
which="${1:-}"
case "$which" in
  private | demo) ;;
  *) echo "Usage: ./deploy/deploy.sh private|demo" >&2; exit 1 ;;
esac
npm test
# One env file per deploy: the checked-in settings plus the owner's, from local.env.
envfile="$(mktemp)"
trap 'rm -f "$envfile"' EXIT
cat "deploy/$which.env.yaml" > "$envfile"
q() { printf '%s: "%s"\n' "$1" "$2" >> "$envfile"; }
if [ "$which" = private ]; then
  q ALLOWED_EMAILS "$OWNER_EMAIL"; q WATCHLIST_TRANSFER_EMAILS "$OWNER_EMAIL"; q AUTH_URL "$PRIVATE_URL"; q BACKUP_BUCKET "$BACKUP_BUCKET"; q SEC_USER_AGENT "Desk research ($OWNER_EMAIL)"
else
  q SEC_USER_AGENT "Desk demo ($OWNER_EMAIL)"
fi
common=(--project "$PROJECT" --region "$REGION" --source . --allow-unauthenticated
  --memory 1Gi --cpu 1 --min-instances 0 --timeout 300 --concurrency 20 --quiet)
if [ "$which" = private ]; then
  gcloud run deploy desk "${common[@]}" --max-instances 2 \
    --env-vars-file "$envfile" \
    --set-secrets "DATABASE_URL=DATABASE_URL:latest,AUTH_SECRET=AUTH_SECRET:latest,AUTH_GOOGLE_ID=AUTH_GOOGLE_ID:latest,AUTH_GOOGLE_SECRET=AUTH_GOOGLE_SECRET:latest,ANTHROPIC_API_KEY=ANTHROPIC_API_KEY:latest,BACKUP_TOKEN=BACKUP_TOKEN:latest,T212_API_KEY=T212_API_KEY:latest,T212_API_SECRET=T212_API_SECRET:latest"
else
  gcloud run deploy desk-demo "${common[@]}" --max-instances 3 \
    --env-vars-file "$envfile" \
    --set-secrets "DATABASE_URL=DEMO_DATABASE_URL:latest,AUTH_SECRET=DEMO_AUTH_SECRET:latest,ANTHROPIC_API_KEY=DEMO_ANTHROPIC_API_KEY:latest"
fi
