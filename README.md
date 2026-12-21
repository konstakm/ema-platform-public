# EMA Survey Studio

Open-source ecological momentary assessment (EMA) for research studies.
Participants answer short questionnaires on their phone, at fixed or random
times, before and after an event such as a treatment session. Researchers
design studies, follow participation and export the data from a web
dashboard.

- **Participant app** (`mobile-app/`): Expo / React Native, shipped as an
  installable web app (PWA) with push notifications. Finnish and English.
  Participants join anonymously with a study's clinic code and get a personal
  participant code. No name, email or phone number is ever asked.
- **Researcher dashboard** (`web-dashboard/`): Next.js. Studies, surveys,
  schedules (protocols relative to each participant's session date),
  participants, chat, research team and CSV export with a codebook.
- **Backend** (`supabase/`): Postgres with row level security, a scheduling
  function and a push notification function, on [Supabase](https://supabase.com).

Many studies and research groups can share one installation: researchers see
only the studies they belong to, and participants only their own answers.
Row level security in the database enforces this, and `supabase/tests/smoke.sql`
tests it.

## Running your own installation

You need a Supabase project (the free tier is enough to try it), two
Netlify sites (or any static/Next.js hosting), Node.js 20+ and the
[Supabase CLI](https://supabase.com/docs/guides/cli).

The quickest way is `scripts/setup.sh`: it links the project, applies the
schema, generates the web push keys, deploys the notification function and
schedules its jobs, then prints the settings for the two sites (run it with
`DRY_RUN=1` first to see every step). The manual steps below do the same.

### 1. Database

```bash
supabase link --project-ref <your-project-ref>
supabase db push                       # applies supabase/migrations
psql "<connection string>" -f supabase/seed.sql   # optional: the example study
```

In the Supabase dashboard:

- **Authentication → Sign In / Providers**: turn on **anonymous sign-ins**
  (participants) and keep **email** on (researchers).
  Also turn on **Confirm email** (a researcher can only be added to a study
  once their email is confirmed), and set the password rules to at least 12
  characters with lowercase, uppercase and a digit, as in
  `supabase/config.toml` (the local development settings).
- **Authentication → URL Configuration**: add your dashboard's address to the
  redirect URLs.
- **Database → Extensions**: enable `pg_cron` and `pg_net`.

### 2. Push notifications

Generate a key pair once (`npx web-push generate-vapid-keys`). Keep the
private key secret; changing it later stops existing participants'
notifications until they open the app again.

```bash
supabase secrets set VAPID_PUBLIC_KEY=... VAPID_PRIVATE_KEY=... VAPID_SUBJECT=mailto:you@your-institution.org
supabase functions deploy push-scheduler --no-verify-jwt
```

Optionally create a secret API key named `scheduler` (Settings → API Keys);
the function uses it, or the project's default secret key.

The function refuses public (publishable/anon) keys, so the cron job must
present a private caller secret. Generate one (`openssl rand -hex 32`), set it
as a function secret and store the same value in Supabase Vault:

```bash
supabase secrets set PUSH_SCHEDULER_SECRET=<random secret>
```

Then run the scheduler every five minutes (SQL editor):

```sql
select vault.create_secret('<same random secret>', 'push_scheduler_secret');

select cron.schedule('invoke-push-scheduler', '*/5 * * * *', $$
  select net.http_post(
    url := 'https://<your-project-ref>.supabase.co/functions/v1/push-scheduler',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'apikey', (select decrypted_secret from vault.decrypted_secrets
                 where name = 'push_scheduler_secret')),
    body := '{}'::jsonb)
$$);
```

**Upgrading an existing installation:** the scheduler no longer accepts the
publishable key. After deploying it, replace the old cron job with the one
above, or reminders stop (the function answers 401).

Delete the participant data of closed studies on their chosen date, daily:

```sql
select cron.schedule('purge-closed-studies', '17 3 * * *', $$ select public.purge_closed_studies() $$);
```

### 3. Apps

Create two Netlify sites from this repository:

| Site | Base directory | Environment variables |
|---|---|---|
| Participant app | `mobile-app` | see `mobile-app/.env.example` |
| Dashboard | `web-dashboard` | see `web-dashboard/.env.example` |

### 4. First researcher

Create an account on the dashboard's sign-in page, then allow it to create
studies (SQL editor):

```sql
insert into public.researchers (user_id)
select id from auth.users where email = 'you@your-institution.org';
```

From then on, everything happens in the dashboard: create a study (you become
its owner), add surveys and the protocol, write the participant texts
(consent, privacy notice) and add colleagues to the research team. Only
accounts on the `researchers` list can create studies; anyone else sees a
study only after its owner adds them.

## Billing for a hosted installation

An installation can charge research groups for access. Billing is off by
default: without it there are no plans or limits, and the researchers list
decides who can create studies. With billing on, an account with an active
plan creates studies itself. Each plan limits the number of studies and the
participants per study; test participants do not count. When a plan ends, the
account keeps its studies and data but takes no new participants and creates
no studies. Accounts on the researchers list stay unlimited.

Payments run on Stripe, which also handles card details, invoices, VAT and
cancellations. Everything can be tried in Stripe's test mode first.

1. **Stripe:** create a product with a recurring price for each plan, and a
   Payment Link for each price (after payment, redirect to your dashboard's
   `/account` page). Turn on the customer portal and copy its login link.
2. **Webhook:** add an endpoint for
   `https://<your-project-ref>.supabase.co/functions/v1/stripe-webhook` with the
   events `checkout.session.completed` and `customer.subscription.created`,
   `.updated` and `.deleted`. Copy its signing secret.
3. **Function:** create a restricted Stripe key that can only read
   subscriptions, then:
   ```bash
   supabase secrets set STRIPE_SECRET_KEY=<restricted key> STRIPE_WEBHOOK_SECRET=<signing secret>
   supabase functions deploy stripe-webhook --no-verify-jwt
   ```
4. **Plans and switch** (SQL editor):
   ```sql
   insert into public.plans (id, name, description, max_studies, max_participants, stripe_price_id, payment_link_url, sort_order)
   values ('group', 'Research group', 'For one research group', 3, 200, 'price_...', 'https://buy.stripe.com/...', 1);
   update public.billing_settings set enabled = true, customer_portal_url = 'https://billing.stripe.com/p/login/...';
   ```

Researchers then choose a plan under **Sign out → Plan and billing** in the
dashboard. The webhook checks every request's Stripe signature and reads the
subscription back from Stripe, so a forged or repeated event changes nothing.

## Documents for ethics review and data protection

`docs/legal/` has templates: a privacy notice for participants, a data
processing agreement and sub-processor list for a hosted installation, and a
security overview of how EMA Survey Studio protects data.

## A public demo on a free Supabase project

Free Supabase projects pause after a week without use. The workflow
`.github/workflows/keep-demo-awake.yml` keeps a demo running if you set the
repository variables it describes; without them it does nothing.

### Personal demo accounts

A public demo can give every visitor a demo account of their own instead of a
shared login. On the dashboard's sign-in page, "Start a demo" makes an account
with a copy of the example study and a week of made-up answers, shows its
sign-in details, and signs the visitor in. No email is needed. The account,
its studies, and the participants who joined them are deleted after 7 days.

Limits keep a free project healthy: at most 100 demo accounts at a time, 30
new ones an hour, 3 a day from one network, and none once the database is over
350 MB. A demo account can have 5 studies; a demo study 20 surveys, 60
questions a survey, 50 participants, 5000 scheduled surveys and 500 messages.
Only a salted hash of the visitor's network address is kept, for the daily
limit, and it is deleted with the account.

To switch it on (`scripts/setup.sh` does steps 1 and 2 with `DEMO_ACCOUNTS=1`):

1. Load the example study (`WITH_EXAMPLE=1`), deploy the function and switch it on:

   ```bash
   supabase functions deploy demo-start --no-verify-jwt
   ```

   ```sql
   update public.demo_settings set enabled = true;
   ```

   Optionally limit which dashboard may call it:

   ```bash
   supabase secrets set DEMO_ALLOWED_ORIGINS=https://demo.example.org
   ```

2. Schedule the hourly cleanup:

   ```sql
   select cron.schedule('cleanup-demo-accounts', '23 * * * *', $job$ select public.cleanup_demo_accounts() $job$);
   ```

3. In the dashboard's Netlify site, set `NEXT_PUBLIC_DEMO_MODE=true`, and
   optionally `NEXT_PUBLIC_DEMO_ACCOUNT_URL` (where people get a real account).

## Questionnaires and licences

The example study uses the PHQ-8 and GAD-7, which are free to use, and a
short daily check written for it. Many validated instruments are licensed:
add them to your own installation under your own licence, and do not commit
their wording to this repository.

## Notes for study designers

- On iPhones, web push works only after the participant adds the app to the
  home screen (Share → Add to Home Screen). Say so in your instructions.
- Answers are stored as given: slider values as numbers, choices as the
  option's text in the participant's language. The dashboard export maps
  choices to their option position and comes with a codebook.
- **Data protection tools for study owners.** Erase one participant's data
  on request (Participants → Erase data, confirmed by typing their code; the
  erasure is logged without identifying them). Close a study when data
  collection ends (Protocols → your study): no new participants, answers or
  notifications, and all participant data is deleted on the date you choose.
- The database refuses to delete a survey or question that has answers, a
  participant with answers (unless marked as a test participant), and any
  study. Deactivate surveys instead of deleting them.

## Development

```bash
cd mobile-app && npm ci && npx tsc --noEmit && npx expo start --web
cd web-dashboard && npm ci && npx tsc --noEmit && npm run dev
scripts/test-db.sh postgresql://postgres@localhost:5432/empty_db   # database tests on plain Postgres
```

GitHub Actions runs the type checks, both builds, the database and unit
tests, a type check of the notification function and a secret scan on every
pull request.

## Citing EMA Survey Studio

If you use EMA Survey Studio in a study, please cite it. GitHub's **Cite this
repository** button (from [`CITATION.cff`](CITATION.cff)) gives the reference
in APA and BibTeX. Each release also has a DOI on Zenodo.

## Licence

Copyright © 2026 Konsta Kallio-Mannila.

EMA Survey Studio is free software under the [GNU Affero General Public License v3.0](LICENSE).
If you run a modified version as a service for others, you must offer them
its source code. Commercial licences are available from the copyright holder
for uses the AGPL does not suit.

Contributions are welcome: see [CONTRIBUTING.md](CONTRIBUTING.md). Security
issues: see [SECURITY.md](SECURITY.md).
