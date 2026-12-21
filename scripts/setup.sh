#!/usr/bin/env bash
# Sets up a new EMA Survey Studio installation on a Supabase project, step by step.
#
# You need: the Supabase CLI (logged in: `supabase login`), psql, Node.js, and
# from the Supabase dashboard of a new, empty project:
#   SUPABASE_PROJECT_REF      the project's reference id (Settings → General)
#   DATABASE_URL              Settings → Database → Connection string (URI)
#   SUPABASE_PUBLISHABLE_KEY  Settings → API Keys → Publishable key
#   VAPID_SUBJECT             mailto:you@your-institution.org (contact for push services)
# Optional:
#   VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY   an existing web push key pair (else one is generated)
#   PUSH_SCHEDULER_SECRET  the private secret the cron job calls the scheduler with (else generated)
#   WITH_EXAMPLE=1            also load the example study
#   DEMO_ACCOUNTS=1           a public demo: visitors start personal demo accounts (needs WITH_EXAMPLE=1)
#   DRY_RUN=1                 print the commands instead of running them
#
# Before running: Authentication → enable anonymous sign-ins; Database →
# Extensions → enable pg_cron and pg_net.
set -euo pipefail
cd "$(dirname "$0")/.."

: "${SUPABASE_PROJECT_REF:?set SUPABASE_PROJECT_REF}"
: "${DATABASE_URL:?set DATABASE_URL}"
: "${SUPABASE_PUBLISHABLE_KEY:?set SUPABASE_PUBLISHABLE_KEY}"
: "${VAPID_SUBJECT:?set VAPID_SUBJECT, e.g. mailto:you@your-institution.org}"

run() {
  if [ "${DRY_RUN:-}" = 1 ]; then printf '+ %s\n' "$*"; else "$@"; fi
}
sql() {
  if [ "${DRY_RUN:-}" = 1 ]; then printf '+ psql <<SQL\n%s\nSQL\n' "$1"; else psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q -c "$1"; fi
}

echo "1/6 Linking the project"
run supabase link --project-ref "$SUPABASE_PROJECT_REF"

echo "2/6 Database schema"
run supabase db push --db-url "$DATABASE_URL"
if [ "${WITH_EXAMPLE:-}" = 1 ]; then
  run psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q -f supabase/seed.sql
fi

echo "3/6 Web push keys"
if [ -z "${VAPID_PUBLIC_KEY:-}" ] || [ -z "${VAPID_PRIVATE_KEY:-}" ]; then
  if [ "${DRY_RUN:-}" = 1 ]; then
    VAPID_PUBLIC_KEY=generated-public-key; VAPID_PRIVATE_KEY=generated-private-key
  else
    keys=$(npx -y web-push generate-vapid-keys --json)
    VAPID_PUBLIC_KEY=$(node -e 'console.log(JSON.parse(process.argv[1]).publicKey)' "$keys")
    VAPID_PRIVATE_KEY=$(node -e 'console.log(JSON.parse(process.argv[1]).privateKey)' "$keys")
  fi
  echo "   Generated a new key pair. Store the private key safely (a password manager):"
  echo "   changing it later stops existing participants' notifications."
fi
run supabase secrets set --project-ref "$SUPABASE_PROJECT_REF" \
  "VAPID_PUBLIC_KEY=$VAPID_PUBLIC_KEY" "VAPID_PRIVATE_KEY=$VAPID_PRIVATE_KEY" "VAPID_SUBJECT=$VAPID_SUBJECT"

echo "4/6 Push scheduler"
if [ "${DRY_RUN:-}" = 1 ]; then
  PUSH_SCHEDULER_SECRET=generated-scheduler-secret
else
  PUSH_SCHEDULER_SECRET=${PUSH_SCHEDULER_SECRET:-$(openssl rand -hex 32)}
fi
run supabase secrets set --project-ref "$SUPABASE_PROJECT_REF" "PUSH_SCHEDULER_SECRET=$PUSH_SCHEDULER_SECRET"
run supabase functions deploy push-scheduler --project-ref "$SUPABASE_PROJECT_REF" --no-verify-jwt
sql "delete from vault.secrets where name = 'push_scheduler_secret';
select vault.create_secret('${PUSH_SCHEDULER_SECRET}', 'push_scheduler_secret');"

echo "5/6 Scheduled jobs (every 5 minutes: notifications; daily: data of closed studies)"
url="https://${SUPABASE_PROJECT_REF}.supabase.co/functions/v1/push-scheduler"
sql "select cron.unschedule(jobname) from cron.job where jobname in ('invoke-push-scheduler', 'purge-closed-studies');
select cron.schedule('invoke-push-scheduler', '*/5 * * * *', \$job\$
  select net.http_post(
    url := '${url}',
    headers := jsonb_build_object('Content-Type', 'application/json', 'apikey',
      (select decrypted_secret from vault.decrypted_secrets where name = 'push_scheduler_secret')),
    body := '{}'::jsonb)
\$job\$);
select cron.schedule('purge-closed-studies', '17 3 * * *', \$job\$ select public.purge_closed_studies() \$job\$);"
if [ "${DEMO_ACCOUNTS:-}" = 1 ]; then
  echo "   Personal demo accounts (deleted after 7 days)"
  run supabase functions deploy demo-start --project-ref "$SUPABASE_PROJECT_REF" --no-verify-jwt
  run supabase secrets set --project-ref "$SUPABASE_PROJECT_REF" DEMO_ACCOUNTS=on
  sql "select cron.unschedule(jobname) from cron.job where jobname = 'cleanup-demo-accounts';
select cron.schedule('cleanup-demo-accounts', '23 * * * *', \$job\$ select public.cleanup_demo_accounts() \$job\$);"
fi

echo "6/6 Done. Set these in your two Netlify sites (Site configuration → Environment variables):"
cat <<OUT

  Participant app (base directory mobile-app):
    EXPO_PUBLIC_SUPABASE_URL=https://${SUPABASE_PROJECT_REF}.supabase.co
    EXPO_PUBLIC_SUPABASE_ANON_KEY=${SUPABASE_PUBLISHABLE_KEY}
    EXPO_PUBLIC_VAPID_PUBLIC_KEY=${VAPID_PUBLIC_KEY}

  Dashboard (base directory web-dashboard):
    NEXT_PUBLIC_SUPABASE_URL=https://${SUPABASE_PROJECT_REF}.supabase.co
    NEXT_PUBLIC_SUPABASE_ANON_KEY=${SUPABASE_PUBLISHABLE_KEY}
    NEXT_PUBLIC_STUDY_TIMEZONE=Europe/Helsinki
${DEMO_ACCOUNTS:+    NEXT_PUBLIC_DEMO_MODE=true
}
Then: Authentication → URL Configuration → add the dashboard's address; create
your account on the dashboard and allow it to create studies:

  psql "\$DATABASE_URL" -c "insert into public.researchers (user_id) select id from auth.users where email = 'you@your-institution.org'"
OUT
