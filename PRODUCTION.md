# SlotIn launch runbook

## Hosting

Use a paid Render Node Web Service, or an equivalent always-on service with Express, outbound SMTP port 587, and a PostgreSQL connection that supports `LISTEN/NOTIFY`. Run one instance initially. The Express process serves the site and also polls the reminder and email outboxes. Set the service's health check path to `/healthz` and keep automatic deployment disabled until the staging checks below pass. [Render Express setup](https://render.com/docs/deploy-node-express-app), [health checks](https://render.com/docs/health-checks), [SMTP connectivity](https://render.com/docs/outbound-connections).

- Node.js 24 LTS. Set `NODE_VERSION=24` on Render and keep a current 24.x patch release.
- Install with `npm ci --include=dev`. Build with `npm run build`. On Render, enter `npm ci --include=dev && npm run build && npm prune --omit=dev` as the build command so the deployed service keeps only runtime dependencies.
- Start with `npm start`. Run from the repository root with `dist/`, `server/` and `migrations/` available.
- Set `NODE_ENV=production`, `SLOTIN_MODE=production`, and `HOST=0.0.0.0`. Use the host-provided `PORT`. Set `TRUST_PROXY=1` only behind a single trusted proxy that replaces forwarded headers and prevents direct public access to Express.
- Set `APP_ORIGIN` to the site's exact public HTTPS origin, without a trailing slash. Add the domain in the hosting dashboard and apply the assigned DNS records. Wait for the certificate, verify HTTP redirects to HTTPS, and then make this the sole public origin. Set the same URL in Supabase Auth and use it in Google key and OAuth restrictions. [Render domains and TLS](https://render.com/docs/custom-domains).

| Environment | Purpose |
| --- | --- |
| `DATABASE_URL` | Required PostgreSQL URI with verified TLS. Omit SSL options or use `sslmode=verify-full`. Use the provider's trusted CA through `NODE_EXTRA_CA_CERTS` if required. |
| `SUPABASE_URL`, `SUPABASE_SECRET_KEY` | Required Supabase Auth project URL and server-side key. |
| `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM_EMAIL` | Required Mailercloud relay credentials and verified sender. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_FROM_NAME`, `SUPPORT_EMAIL` | Relay host and port 587 with STARTTLS, sender name SlotIn, and support inbox `supportstolin@gmail.com`. |
| `VITE_GOOGLE_MAPS_API_KEY`, `VITE_GOOGLE_MAPS_MAP_ID` | Website-restricted public browser key and map ID. Set before building. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Optional Google OAuth pair. Authorize the exact HTTPS `/api/auth/google/callback` URL. |
| `GOOGLE_MAPS_API_KEY` | Optional private Places API (New) key for venue search and Place ID validation. Restrict it to the Places API and the service’s outbound IP ranges. |

Keep application secrets in the hosting secret store. The build scans its public outputs for configured private values and retired sign-in shortcuts. API requests use the same origin. The two public email font files allow cross-origin loading by mail previews and webmail.

The current local configuration uses the same value for the public and private Maps keys. The build disables interactive Maps for that configuration and keeps directions available. Issue a separate website-restricted browser key, verify its restrictions on the intended domain, and rotate the shared key if it appeared in an earlier bundle.

## Database and administrator

1. Use a direct PostgreSQL connection or the Supabase Session pooler. Keep the `slotin` schema out of the Supabase Data API. The backend role needs to own its schema objects and have permission to apply migrations, create indexes and triggers, and maintain a persistent listener. Use a dedicated role with access limited to the application database and schema. [Supabase PostgreSQL connections](https://supabase.com/docs/guides/database/connecting-to-postgres).
2. Run `npm run db:check` against the intended target. The command uses a read-only transaction and reports TLS, migrations, permissions, legacy fixture markers and administrator readiness. A fresh database reports pending migrations. Check the target and restore a backup into a separate database before applying changes to existing data. Keep backups encrypted and review retention and restore access. [Supabase backup and restore](https://supabase.com/docs/guides/platform/backups).
3. Run `npm run db:seed` against the confirmed target. It applies migrations and inserts reference data where missing. Startup also applies pending migrations. Rehearse [migration 009](migrations/009_venue_requests.sql) against a staging copy of the target. Rerun `npm run db:check` after migrations and administrator verification.
4. Use the existing verified staff account. If the target has no super administrator, set a dedicated `ADMIN_EMAIL` and unique `ADMIN_PASSWORD` of 16–128 characters in a one-time command environment. Run `npm run db:provision-admin`, then remove both temporary variables from that environment. Request a verification email at `/verify-email`, confirm it, and sign in at `/admin/login`. The command preserves existing administrators and rejects an email that belongs to an existing account. Startup never provisions accounts.

## Live service checks

- Use [the existing Supabase and Mailercloud setup instructions](README.md#deploy-with-supabase-auth-and-mailercloud). Set Custom SMTP in Supabase, enable confirmation, and keep direct Supabase signup disabled. Install the repository's confirmation and recovery templates and verify the Site URL. Verify the sender domain and outbound relay on the Express host. Send a test only to an authorized staging inbox.
- In staging, register and confirm a player, redeem a reset link, and check the welcome, joining, approval, cancellation, reminder, support enquiry, and staff reply messages. Inspect Mailercloud acceptance and inbox delivery separately. Confirm links target the HTTPS origin.
- For Maps, enable Maps JavaScript API and Places API (New), supply the browser-restricted key and map ID at build time, and check light and dark maps, marker interaction and venue autocomplete on the exact staging and eventual production origins. Exercise optional Google sign-in with the configured callback. [Google Maps launch checklist](https://developers.google.com/maps/prelaunch-checklist).
- Run `npm test`, `npm run test:browser`, and `npm audit --omit=dev --audit-level=high`. Check HTTPS redirects, secure cookies, admin authorization, `/healthz`, `/robots.txt`, `/sitemap.xml`, public canonical URLs, private-page `noindex`, and a real HTTP 404. Run a restart and verify settings, sessions and stored data.
- Obtain owner approval of the Privacy Policy, Terms, retention and child-account procedures before public launch. The legal pages still carry their draft status.

## Venue request release

1. Configure the existing Maps variables in staging. The browser key and map ID are build inputs. The server key enables Text Search (New) and ID-only Place Details (New). Set Google Cloud quotas appropriate for the expected traffic and verify that the server key works from Render. [Google Maps usage and billing](https://developers.google.com/maps/documentation/places/web-service/usage-and-billing).
2. Point the PowerShell session’s `DATABASE_URL` at the staging Supabase direct connection or Session pooler through your secret store before running database commands. The first read-only check can report a pending migration and exit nonzero.

   ```powershell
   npm.cmd ci --include=dev
   npm.cmd test
   npm.cmd run test:browser
   npm.cmd run build
   npm.cmd run db:check
   npm.cmd run db:seed
   npm.cmd run db:check
   ```

3. On staging, submit a request from an empty venue selection. Exercise manual entry and a real Google Maps lookup. Confirm the request is absent from public venues, approve it with the existing Super Admin account, then resume and submit the saved match as the requester. Verify rejection and change-request feedback in My Venue Requests.
4. After release approval, deploy the tested commit from the linked repository. The existing Render start command `npm start` applies migration 009 against the configured database. Use the Render dashboard or the authenticated Render CLI. [Render deploy commands](https://render.com/docs/cli-reference#deploys).

   ```powershell
   $slotinRenderService = Read-Host 'SlotIn Render service ID'
   $slotinReleaseCommit = Read-Host 'Tested commit SHA from the linked repository'
   render deploys create $slotinRenderService --commit $slotinReleaseCommit --wait
   Invoke-RestMethod 'https://slotin.onrender.com/healthz'
   ```

Venue review works with in-app notifications on Render free web services. Render blocks their direct SMTP relay traffic. Venue emails are queued when the existing email service is configured, and delivery can be verified on an SMTP-capable host. [Render outbound connection limits](https://render.com/docs/outbound-connections).

## Legacy fixture inventory

The old seed created fictional profiles, an administrator shortcut account, venues, matches, pools and example activity. A disposable copy of the old local `.data/postgres` database had both legacy seed markers, one administrator matching the old passwordless fixture, 20 passwordless profiles on the reserved test domain, 31 matches and 15 venues matching the seed signatures, and five candidate pool IDs. The old seed also inserted five announcements, a welcome notification and a venue report. Related participation, messages, sessions and notifications may include material entered after the seed. Those records require ownership review.

This inventory covered the local snapshot. The production database has not been inventoried. A target with legacy seed markers fails startup so it can be reviewed before launch. The inventory uses exact seed signatures where possible. Reserved-domain profiles and pool IDs are candidates. Keep reference cities, sports and skill levels. Reconcile edited records and dependencies against a backup before proposing any deletion. No cleanup SQL or record deletion ran.

## Release and rollback

Stage the checked build on a separate target, complete the service checks, and confirm recovery from a backup. Then use the hosting dashboard to release the specific tested commit and verify the health endpoint and live configuration. Keep the last known-good build and its configuration together.

If the app fails after release, roll back to a known-good commit that supports the current schema and has the retired routes removed. Confirm health, login, database access and the queue after rollback. Database migrations and provider changes are separate from application rollback. Before any data recovery, restore into a separate database and review the recovery point and changes made since it. Obtain approval before switching traffic or attempting a destructive recovery. [Render rollbacks](https://render.com/docs/rollbacks).
