# SlotIn

SlotIn is a sports discovery and community platform for players in Kerala. The landing page is at **/** and the staff console is at **/admin/login**. Both use one PostgreSQL data model and one server API.

## Run locally

Use Node.js 24 or newer.

```sh
npm ci
npm run dev
```

Open [the player website](http://localhost:5173) or [the admin console](http://localhost:5173/admin/login). The server creates and seeds its embedded PostgreSQL database in `.data/postgres` on first start. Changes persist across browser refreshes and restarts. A single local server process should use this database directory at a time.

If port 5173 is already in use, open [the player website](http://localhost:5173) to check for a running SlotIn instance. To restart it, press Ctrl+C in its terminal and run `npm run dev` again. The `.env` file is optional for local development.

Use **Sign in as demo player** at `/login` or **Sign in as demo admin** at `/admin/login`. These actions are available through loopback in demo mode. Create your own player account to try signup, onboarding, profile editing and password reset. The demo includes five Kerala cities, nine sports, fifteen fictional venues, thirty approved matches, one pending match, twenty fictional players, five newcomer pools and moderation examples. Dates are generated when the database is first seeded.

`npm run db:seed` provisions an empty local demo database or applies the current reference data to a configured production database. Demo accounts are created only in demo mode. Demo registration signs in immediately and demo password reset provides a local reset link.

## Project layout

- `src/` contains the React, TypeScript and Vite player website and staff console.
- `server/` contains Express routes, authorization, mail, seed data and the PostgreSQL adapters.
- `migrations/` contains versioned PostgreSQL migrations applied at startup.
- `01._admin_login/` through `11._settings/` contain the original HTML, screenshots and images. The live admin pages carry over the SlotIn Admin sidebar, workspace layouts and visual tokens and replace mock records with database-backed controls.
- `slotin_admin_design_system.md` is the supplied design reference.

## Phase 2 workflows

- Match discovery applies its filters, ordering and pagination in PostgreSQL. Public results include published approved matches that are upcoming or in progress. Recommendations score city, locality, favourite sports, skill, availability and open slots.
- Joining locks the match before checking capacity. Players confirm any schedule overlap, and leaving records their participation status, releases the slot, alerts the host and notifies the next eligible person on the waiting list. The host can opt to play. Existing offline confirmed seats are preserved as separate seat records.
- Staff can review, edit, approve, reject and cancel matches, inspect rosters, filter players and review participation, issue warnings, suspend or reactivate players, and upload venue and sports images. Metrics and their date ranges use stored data.
- Changes to notifications, public listings and administrative records propagate through PostgreSQL `LISTEN/NOTIFY` and server-sent events. The API sends refresh signals, then checks access when retrieving updated records. Saved items, preferences and reports remain in PostgreSQL.
- Email registration, verification, remembered sessions, password reset and logout use the existing authentication service. Google sign-in is optional. Existing accounts can connect Google from Settings by using the same verified email address.

## Schema and modified files

[001_initial.sql](migrations/001_initial.sql) contains the Phase 1 schema. [002_phase2.sql](migrations/002_phase2.sql) adds retained participation state, media, OAuth identities, notification metadata, moderation details and event triggers. [003_confirmed_slots.sql](migrations/003_confirmed_slots.sql) migrates offline seats and combines them with confirmed user participation for capacity calculations. Migrations apply in order at startup or during `npm run db:seed`. Back up a production database before upgrading.

| Area | Modified files |
| --- | --- |
| API and backend | `server/admin.mjs`, `app.mjs`, `auth.mjs`, `db.mjs`, `google.mjs`, `http.mjs`, `live.mjs`, `matches.mjs`, `media.mjs`, `metrics.mjs`, `player.mjs`, `seed.mjs`, `seed-cli.mjs` |
| Player and admin UI | `src/account.tsx`, `admin.tsx`, `admin-records.tsx`, `community.tsx`, `discovery.tsx`, `main.tsx`, `matches.tsx`, `model.ts`, `state.tsx`, `ui.tsx` |
| SQL and tests | `migrations/002_phase2.sql`, `migrations/003_confirmed_slots.sql`, `tests/auth-migrations.test.mjs`, `tests/browser.mjs`, `tests/workflows.test.mjs` |
| Configuration | `.env.example`, `package.json`, `package-lock.json`, `README.md` |

## Deploy with Supabase PostgreSQL

The working backend is retained. Local development uses embedded PostgreSQL through PGlite. A hosted deployment can use Supabase PostgreSQL with the existing SlotIn authentication, database-backed image storage and event stream.

1. Create a Supabase project and obtain a direct or **Session pooler** PostgreSQL connection string from **Connect**. Use TLS and credentials for a role that owns or can create the private `slotin` schema. Keep the schema outside the Data API and the connection string on your server. Use a session-capable connection for the realtime listener. [Supabase connection guide](https://supabase.com/docs/guides/database/connecting-to-postgres).
2. Set the production variables listed below. Serve the application behind HTTPS with responses streamed through the reverse proxy. If the deployment has one trusted proxy that sets forwarding headers, set `TRUST_PROXY=1` and keep the Express server inaccessible directly.
3. To create the first administrator, set `ADMIN_EMAIL` and your own unique `ADMIN_PASSWORD` of at least 12 characters. From the project directory run `npm ci`, then `npm run db:seed`. This applies migrations, sets up reference cities and sports, and provisions the administrator. The same provisioning runs on first startup with those variables present. Remove the admin password from the service environment once provisioning succeeds. Staff sign in at `/admin/login`.
4. Run `npm run build` and deploy the built `dist/` together with the Express service. Launch with `npm start`. Verify the live HTTPS URL, an email verification and reset, staff approval, and a second browser session receiving the match update.

### Environment variables

| Variable | When to set it |
| --- | --- |
| `SLOTIN_MODE=production` | Hosted deployment. Default is local demo. |
| `DATABASE_URL` | Production PostgreSQL connection string. |
| `APP_ORIGIN` | Production HTTPS origin. For optional Google login, use the exact browser origin. |
| `SMTP_URL`, `MAIL_FROM` | Production email delivery. |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | First production admin only. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Optional Google sign-in. Register `APP_ORIGIN/api/auth/google/callback` as the exact authorized redirect URI for the Web OAuth client. [Google OpenID Connect setup](https://developers.google.com/identity/openid-connect/openid-connect). |
| `HOST`, `PORT`, `TRUST_PROXY` | Service binding and reverse-proxy configuration. |
| `DATA_DIR` | Optional alternate local PostgreSQL storage directory. |

The [environment example](.env.example) lists placeholder values. The SQL schema is restricted to the backend connection, and row-level security is enabled for its tables. The server enforces user, staff, ownership and participation checks. Public listing photos must reference visible listings, profile pictures follow profile visibility, and report evidence stays staff-only. Uploads are validated and re-encoded as raster images.

## Verify

```sh
npm test
npm run build
npm run test:browser
```

The API tests use disposable PostgreSQL. They check schema upgrades, signup and email verification with a test mailer, remembered sessions, password reset, onboarding, profile edits, roles and suspension, approval and rejection, simultaneous joins, schedule warnings, leaving, uploads, moderation, notifications, pool assignment, and date-filtered statistics. Browser verification exercises the built application, live updates across separate browser sessions and a 320px mobile layout. The browser test uses Microsoft Edge on Windows if installed, otherwise Chromium. To install the Playwright browser, run `npx playwright install chromium`. Set `PLAYWRIGHT_CHANNEL` to use another installed supported browser.

### Live services and Phase 3

No live Supabase connection string, SMTP credentials or Google OAuth client credentials were available in this workspace. The local database and browser flows are verified, and the live provider paths need deployment verification. Google sign-in stays hidden until both client variables are set. Costs are displayed per player. SlotIn links to venue directions and keeps venue reservations and payments with their operators. Phase 3 scope has yet to be specified.

## Photography

The built-in image generation tool produced the two new project assets. Product photos for the venue and sports cards come from the supplied project images.

- [Hero photograph](public/media/hero.webp). Prompt **Premium editorial sports action photograph for the SlotIn web app. At an outdoor community football turf in Kerala at dusk, show three adult South Indian players competing for the ball, with the action anchored on the right, palms and floodlights in the distance, dark purple evening tones and room on the left for interface copy. No logos or text.**
- [Newcomer photograph](public/media/newcomers.webp). Prompt **Photorealistic editorial photograph of a small mixed-gender group of adult South Indian amateur players meeting beside a neighborhood football turf in Kerala. Warm late-afternoon light, natural expressions and a wide crop. No logos or text.**
