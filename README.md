# SlotIn

SlotIn is a sports discovery and community platform for players in Kerala. The landing page is at **/** and the staff console is at **/admin/login**. Both use one PostgreSQL data model and one server API. See the [production launch runbook](PRODUCTION.md) for deployment and the legacy data inventory.

## Run locally

Use Node.js 24 LTS and install with `npm ci`. Run `npm run dev:local` to start Vite with a loopback server and the embedded local database. This command ignores the PostgreSQL URL and external sign-in settings in `.env` and applies pending migrations to the local database automatically. It defaults to `http://localhost:5173`.

To use a separately configured development or staging database, start Vite with the normal development command and set both mode flags.

```powershell
$env:NODE_ENV = 'development'
$env:SLOTIN_MODE = 'development'
npm run dev
```

Open [the local website](http://localhost:5173). With no database URL, development uses `.data/slotin` and adds supported cities, sports and platform defaults. Players register with an email address as their sign-in ID, set a password and continue directly to onboarding. The address remains unverified until ownership is verified. Booking confirmations and cancellations appear in the in-app inbox. Verification and email-based password recovery controls are hidden by default.

## Administrator setup and password reset

[Migration 011](migrations/011_admin_password_login.sql) adds an administrator username and preserves existing accounts, sessions, and bookings. Provisioning creates one super administrator on a fresh database. Running it again preserves the existing administrator. Public registration creates player accounts.

1. Set `ADMIN_USERNAME` and `ADMIN_PASSWORD` in the command's environment. Use a username with 3–40 letters, digits, dots, underscores or hyphens, beginning with a letter or digit. Use a unique password with 10–16 characters for provisioning and resets.
2. For the same embedded database as `npm run dev:local`, run `npm run db:provision-admin -- --local`. For the deployed database, set its `DATABASE_URL` and run `npm run db:provision-admin` from a trusted shell with access to that database.
3. Remove the setup variables from the command environment. Use the username and password to sign in at `/admin/login` and open `/admin/dashboard`. Booking management is under **Bookings** on that dashboard.

To rotate the password, set the same `ADMIN_USERNAME` and the new `ADMIN_PASSWORD`, then run `npm run db:reset-admin-password -- --local` for the embedded database or `npm run db:reset-admin-password` for the configured PostgreSQL database. This stores the new password hash, revokes the administrator's existing sessions and invalidates any old recovery links. Clear the setup variables afterward.

Existing staff can use their previous email identifier. To convert an existing email-based super administrator to a username, set `ADMIN_LEGACY_EMAIL` to that account's current address and run the reset command with the new username and password. The command preserves the existing profile and its records.

## Project layout

- `src/` contains the React, TypeScript and Vite player website and staff console.
- `server/` contains Express routes, authorization, mail, seed data and the PostgreSQL adapters.
- `migrations/` contains versioned PostgreSQL migrations applied at startup.
- `slotin_admin_design_system.md` is the supplied design reference.

## Phase 2 workflows

- Match discovery applies its filters, ordering and pagination in PostgreSQL. Public results include published approved matches that are upcoming or in progress. Recommendations score city, locality, favourite sports, skill, availability and open slots.
- Joining locks the match before checking capacity. Players confirm any schedule overlap, and leaving records their participation status, releases the slot, alerts the host and notifies the next eligible person on the waiting list. The host can opt to play. Existing offline confirmed seats are preserved as separate seat records.
- Staff can review, edit, approve, reject and cancel matches, inspect rosters, filter players and review participation, issue warnings, suspend or reactivate players, and upload venue and sports images. Metrics and their date ranges use stored data.
- Changes to notifications, public listings and administrative records propagate through PostgreSQL `LISTEN/NOTIFY` and server-sent events. The API sends refresh signals, then checks access when retrieving updated records. Saved items, preferences and reports remain in PostgreSQL.
- SlotIn manages password registration, remembered sessions and logout in development and production. Google sign-in and account email delivery are optional.

## Schema and modified files

[001_initial.sql](migrations/001_initial.sql) contains the Phase 1 schema. [002_phase2.sql](migrations/002_phase2.sql) adds retained participation state, media, OAuth identities, notification metadata, moderation details and event triggers. [003_confirmed_slots.sql](migrations/003_confirmed_slots.sql) migrates offline seats and combines them with confirmed user participation for capacity calculations. [004_email_outbox.sql](migrations/004_email_outbox.sql) adds the private email queue and authentication email request cooldown. Migrations apply in order at startup or during `npm run db:seed`. Back up a production database before upgrading.

| Area | Modified files |
| --- | --- |
| API and backend | `server/admin.mjs`, `app.mjs`, `auth.mjs`, `db.mjs`, `google.mjs`, `http.mjs`, `live.mjs`, `matches.mjs`, `media.mjs`, `metrics.mjs`, `player.mjs`, `seed.mjs`, `seed-cli.mjs` |
| Player and admin UI | `src/account.tsx`, `admin.tsx`, `admin-records.tsx`, `community.tsx`, `discovery.tsx`, `main.tsx`, `matches.tsx`, `model.ts`, `state.tsx`, `ui.tsx` |
| SQL and tests | `migrations/002_phase2.sql`, `migrations/003_confirmed_slots.sql`, `tests/auth-migrations.test.mjs`, `tests/browser.mjs`, `tests/workflows.test.mjs` |
| Configuration | `.env.example`, `package.json`, `package-lock.json`, `README.md` |

## Optional Supabase Auth and Mailercloud

The [production runbook](PRODUCTION.md) covers the default password-only deployment on Supabase PostgreSQL or standalone PostgreSQL. The following steps restore optional email delivery on deployments that need it. Set `ENABLE_EMAIL_DELIVERY=1` to activate application SMTP, and configure Supabase Auth to enable player verification and email recovery. Username administrators continue to use the local reset command.

1. Create a Supabase project and obtain a direct or **Session pooler** PostgreSQL connection string from **Connect**. Use TLS and credentials for a role that owns or can create the private `slotin` schema. Keep the schema outside the Data API and the connection string on your server. Use a session-capable connection for the realtime listener. [Supabase connection guide](https://supabase.com/docs/guides/database/connecting-to-postgres).
2. In Mailercloud's Transactional Email platform, verify the sender domain, publish the DNS records Mailercloud specifies, and confirm the From address and relay credentials. Use `smtp-prod.mailrcld.com` on port `587` with STARTTLS if it is the host assigned to your account. If Mailercloud lists a different relay host, use that host in both the server and Supabase. Turn off **Open Tracking** and **Click Tracking** for the authentication sending domain before testing. Supabase sends these messages through its own SMTP client, so the domain settings apply to its messages. [Mailercloud SMTP settings](https://apidoc.mailercloud.com/guides/smtp-relay), [open tracking](https://help.mailercloud.com/en/articles/136-how-mailercloud-tracks-transactional-email-opens), [click tracking](https://apidoc.mailercloud.com/guides/click-tracking).
3. In the SlotIn Supabase project's **Authentication → Email** settings, enable **Custom SMTP**. Enter the Mailercloud host, port `587`, SMTP username/password, verified sender address and sender name `SlotIn`. Enable the Email provider and email confirmation. Under Authentication settings, turn off **Allow new users to sign up** so SlotIn provisions the identities through the server-only Admin API. Use the project's **Authentication → URL Configuration** to set **Site URL** to the exact HTTPS `APP_ORIGIN` with no trailing slash. Keep the Send Email Auth Hook disabled for this project so Supabase uses its SMTP settings. Review the **Authentication → Rate Limits** email quota for your expected traffic. [Supabase custom SMTP](https://supabase.com/docs/guides/auth/auth-smtp), [Auth configuration](https://supabase.com/docs/guides/auth/general-configuration), [URL configuration](https://supabase.com/docs/guides/auth/redirect-urls).
4. In Supabase **Authentication → Email Templates**, paste [confirm-signup.html](supabase/email-templates/confirm-signup.html) into **Confirm signup** and set the subject to **Verify your SlotIn email**. Paste [reset-password.html](supabase/email-templates/reset-password.html) into **Reset password** and set the subject to **Reset your SlotIn password**. These templates link to SlotIn's confirmation form so an email scanner opening the URL does not redeem the token. [Supabase email templates](https://supabase.com/docs/guides/auth/auth-email-templates).
5. Set the production values from [.env.example](.env.example) in your server's secret store. Serve the app behind HTTPS with responses streamed through the reverse proxy. If the deployment has one trusted proxy that sets forwarding headers, set `TRUST_PROXY=1` and keep the Express server inaccessible directly. [Supabase secret keys](https://supabase.com/docs/guides/getting-started/api-keys).
6. Preserve the existing administrator. If the database has no super administrator, follow the one-time provisioning steps in [the launch runbook](PRODUCTION.md).
7. Run `npm run build` and launch with `npm start`. A super admin whose account has a verified address can send a test message from **Settings → Email delivery**. Register a test player, verify the email, and redeem a password reset to check Supabase SMTP.

### Environment variables

| Variable | When to set it |
| --- | --- |
| `NODE_ENV=production`, `SLOTIN_MODE=production` | Both are required by `npm start`. |
| `DATABASE_URL` | Production PostgreSQL connection string. |
| `APP_ORIGIN` | Exact production HTTPS origin, with no trailing slash. Match the Supabase Auth Site URL when using account email. |
| `ENABLE_EMAIL_DELIVERY` | Defaults to disabled. Set to `1` to enable optional email delivery. |
| `SUPABASE_URL`, `SUPABASE_SECRET_KEY` | Optional Supabase Auth settings for verification and recovery. |
| `SMTP_HOST`, `SMTP_PORT` | Mailercloud SMTP host and port `587`. The server requires STARTTLS. |
| `SMTP_USER`, `SMTP_PASS` | Mailercloud SMTP credentials, stored on the server and in Supabase Custom SMTP. |
| `SMTP_FROM_NAME`, `SMTP_FROM_EMAIL` | SlotIn display name and Mailercloud-verified sender address. |
| `SUPPORT_EMAIL` | Official support inbox. Set `supportstolin@gmail.com` in production. This overrides the admin Support Contact setting when present. |
| `ADMIN_USERNAME`, `ADMIN_PASSWORD` | Temporary inputs to the administrator setup and reset commands. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Optional Google sign-in. Register `APP_ORIGIN/api/auth/google/callback` as the exact authorized redirect URI for the Web OAuth client. [Google OpenID Connect setup](https://developers.google.com/identity/openid-connect/openid-connect). |
| `HOST`, `PORT`, `TRUST_PROXY` | Service binding and reverse-proxy configuration. |
| `DATA_DIR` | Optional alternate local PostgreSQL storage directory. |

The [environment example](.env.example) lists placeholder values. The SQL schema is restricted to the backend connection, and row-level security is enabled for its tables. The server enforces user, staff, ownership and participation checks. Public listing photos must reference visible listings, profile pictures follow profile visibility, and report evidence stays staff-only. Uploads are validated and re-encoded as raster images.

### Email delivery and troubleshooting

Nodemailer sends welcome, hosting, joining, approval, rejection, cancellation, reminder and newcomer pool emails. A welcome email is queued after verification or when a new Google sign-in creates a verified SlotIn account. Match reminders run once a minute and are queued once per recipient and scheduled start time as the match enters its 24-hour window. The worker rechecks match status and participation before sending a reminder. The existing notification preference applies to the in-app inbox.

The PostgreSQL outbox records status, attempt count and a short error code. Application logs use the outbox ID and omit passwords, links and recipient addresses. `sent` means the SMTP relay accepted the message. Check Mailercloud Activity for delivery and bounces, and Supabase Auth logs for verification and recovery requests. The worker retries explicit temporary SMTP rejections up to three total attempts. For `uncertain` sends, use the relay activity log to rule out acceptance before any manual resend. This avoids resending messages whose SMTP reply was lost.

The admin test is limited to the current super admin's own verified account address, with a one-minute cooldown. For auth mail, use a dedicated sending domain if you need tracking enabled for other mail. If the relay classifies Supabase's SMTP messages as promotional by default, ask Mailercloud how it handles untagged transactional traffic for your account and check suppression behavior during rollout. [Mailercloud message classification](https://help.mailercloud.com/en/articles/241-transactional-vs-promotional-how-mailercloud-classifies-your-api-and-smtp-sends).

## Phase 2.1 support and footer pages

Migration [005_support.sql](migrations/005_support.sql) records the terms version and acknowledgement time on new accounts, adds the private `support_requests` and `support_replies` tables and extends the existing outbox to handle support email. Startup applies the migration automatically. Existing accounts keep their current access, and their acknowledgement history is left blank unless it was recorded by this implementation.

1. Run `npm run dev` and open `/contact` in a signed-out browser. Try submitting empty fields, then send a complete enquiry with a test address. Copy the ticket reference and confirm you get the same reference if you resubmit an identical enquiry within the deduplication window.
2. Open `/admin/login`, then select **Support Inbox**. Find the reference, open the enquiry, change its priority or status, assign it to yourself and save a reply. With email disabled, signed-in players can read replies in **Settings → Help → My support tickets**.
3. Use `npm test` for SMTP acceptance and failure cases with a mock transport, and `npm run test:browser` for the public pages, contact form and support inbox. Local development stores enquiries without starting application mail delivery. Use a separate staging database and test inbox for live mail checks. Staff can refresh a ticket to see each message's delivery status. Direct email replies received by the support mailbox are handled there. The ticket history shows the original web form enquiry and replies written in SlotIn.

### Owner and legal review before publication

The Privacy Policy and Terms are drafts dated 25 December 2026. Confirm the operator's legal identity, privacy or grievance contact, applicable jurisdiction and dispute process, and the eligibility and guardian-consent policy for children. Review the required product changes before admitting children where verifiable parental consent applies. Set a retention and deletion schedule for support requests, account history, provider logs and backups. Confirm provider contracts, processing locations, rights-request procedures and any future marketing opt-in before publication. Review those decisions against the current Indian DPDP framework and its phased commencement. [Digital Personal Data Protection Act, 2023](https://www.indiacode.nic.in/indiacode/handle/123456789/22037?view_type=browse), [DPDP Rules and enforcement timeline](https://www.meity.gov.in/documents/act-and-policies/digital-personal-data-protection-rules-2025-gDOxUjMtQWa), [commencement notification](https://www.meity.gov.in/static/uploads/2025/11/c56ceae6c383460ca69577428d36828b.pdf).

## Verify

```sh
npm test
npm run build
npm run test:browser
```

The API tests use disposable PostgreSQL and simulated Supabase Auth and SMTP responses. They cover verification, recovery and session revocation, mail deduplication, access to the admin email test, and existing player and admin workflows. Browser verification exercises the built application, live updates across separate browser sessions and a 320px mobile layout. The browser test uses Microsoft Edge on Windows if installed, otherwise Chromium. To install the Playwright browser, run `npx playwright install chromium`. Set `PLAYWRIGHT_CHANNEL` to use another installed supported browser.

### Live services and Phase 3

Optional providers need live deployment verification when enabled. Google sign-in stays hidden until both client variables are set. Match costs are displayed per player. Facility reservations use hourly INR rates and payment at the venue.

## Photography

The built-in image generation tool produced the two new project assets. Product photos for the venue and sports cards come from the supplied project images.

- [Hero photograph](public/media/hero.webp). Prompt **Premium editorial sports action photograph for the SlotIn web app. At an outdoor community football turf in Kerala at dusk, show three adult South Indian players competing for the ball, with the action anchored on the right, palms and floodlights in the distance, dark purple evening tones and room on the left for interface copy. No logos or text.**
- [Newcomer photograph](public/media/newcomers.webp). Prompt **Photorealistic editorial photograph of a small mixed-gender group of adult South Indian amateur players meeting beside a neighborhood football turf in Kerala. Warm late-afternoon light, natural expressions and a wide crop. No logos or text.**

## Branding and Google Maps

SlotIn uses the supplied SVG for navigation and the favicon and the supplied PNG for the full brand, Apple touch icon, social previews and email logo. The site uses `APP_ORIGIN` for the absolute social image URL. Deployments that enable Supabase Auth can use the [confirmation](supabase/email-templates/confirm-signup.html) and [reset](supabase/email-templates/reset-password.html) templates to update email branding.

1. In Google Cloud, attach billing and enable **Maps JavaScript API** and **Places API (New)**. Create a separate browser API key and put it in `VITE_GOOGLE_MAPS_API_KEY` before building or starting Vite. Apply **Websites** application restrictions for the exact production and development origins you will use, and API restrictions for those two APIs only. Browser keys are visible to the browser, so restrict the key in Google Cloud before deploying. For production, create a JavaScript map ID, set `VITE_GOOGLE_MAPS_MAP_ID`, and rebuild. Use a custom map ID for hosted interactive map styling. [Load the Maps JavaScript API](https://developers.google.com/maps/documentation/javascript/load-maps-js-api), [advanced markers](https://developers.google.com/maps/documentation/javascript/advanced-markers/add-marker), [Places Autocomplete](https://developers.google.com/maps/documentation/javascript/place-autocomplete-new).
2. `GOOGLE_MAPS_API_KEY` enables player venue search and Place ID validation on the server. Use a separate private key restricted to Places API (New) and the hosting service’s outbound IP ranges. Standard Google Maps direction links work without credentials. [Google Maps API security](https://developers.google.com/maps/api-security-best-practices), [Maps URLs](https://developers.google.com/maps/documentation/urls/get-started).
3. In **Admin → Venues**, enter coordinates from the venue or use Places and verify the suggested listing information against the venue’s own records. Click or drag the map pin to adjust the location. Migration `006_venue_places.sql` adds the Place ID and a timestamp for temporary Google coordinates. Those coordinates expire after 29 days and the app clears them. At that point the listing still has an address, directions and its Place ID. Select the place again or enter independent venue coordinates to restore the pin. Existing manual coordinates are retained. [Google Maps Platform service terms](https://cloud.google.com/maps-platform/terms/maps-service-terms).

Users can switch between venue lists and maps, filter by city, sport or address, and request location explicitly. Distance is straight-line distance calculated in the browser. Venues without stored coordinates remain searchable with address-based directions. Maps load on demand, and directions remain available after a key, permission, network or quota failure.

## Venue booking

Players can browse and filter facilities at `/booking`, choose a time at `/booking/:facilityId`, and manage reservations at `/booking/mine`. Venue details link to Booking once an active facility has a schedule and the venue accepts SlotIn reservations. The existing venue directory also shows the venue's phone or website when supplied.

[Migration 010](migrations/010_bookings.sql) runs at startup or with `npm run db:seed`. It adds booking opt-in and contact information to venues, plus tables for facilities, supported sports, weekly hours, blocked times and reservations. Existing venues keep their current listings and start with online booking disabled.

To enable the first bookable turf, sign in as a super administrator and open `/admin/dashboard?section=bookings`.

1. Open **Bookings → Venue setup**, choose an active venue and add its public phone number if available.
2. Select **Add facility**. Enter a name such as **Turf 1**, choose **Football turf** and **Football**, and set an hourly INR rate and cancellation cutoff. Add a photo or leave it blank to use the venue photo. Mark the facility active and select its opening hours in IST for each open day.
3. Turn on **Accept SlotIn bookings** and save the venue settings. Open **View public times** or follow **Book this venue** from its venue listing.
4. Use **Blocked times** to take a facility out of service temporarily. Use **Reservations** to look up bookings, record a guest or SlotIn player's offline reservation, cancel with a reason, or record payment at the venue.

The public API is `GET /api/bookings/facilities` and `GET /api/bookings/facilities/:id`. Signed-in players use `GET /api/bookings/mine`, `POST /api/bookings/reservations` and `POST /api/bookings/reservations/:id/cancel`. The staff API is under `/api/admin/bookings`. Confirmation and cancellation use the existing in-app notification preferences.

Bookings use half-hour increments within one opening window per weekday, up to 90 days ahead. Payments are collected at the venue and optionally marked paid in SlotIn. Match hosting and joining remain separate from court reservations. Staff should record any external reservation or match that occupies a facility as an offline reservation or block.

Run `npm test`, `npm run test:browser` and `npm run build`. To repeat the concurrency tests against PostgreSQL, point `SLOTIN_BOOKINGS_TEST_DATABASE_URL` at an empty disposable database and run `node --test tests/bookings.test.mjs`.

## Venue requests and match drafts

In **Host a Match → Location**, search listed venues by name or address, choose one from the map, or search Google Maps using the selected sport, city and locality. If the venue is unlisted, enter its public details to send it for review and save the match draft. Manual entry works when Google Maps is unavailable. Google results are displayed on demand. The request stores the Place ID and the independently supplied venue information.

Review requests in **Admin → Venues → Pending Requests** using the existing Super Admin account. Approval makes the venue available immediately. If there is already a matching active listing, the approval links to it once it supports all requested sports. For an inactive match by name, address or Place ID, review and reactivate the existing listing through **Inactive Venues** before approving the request. Players can see status and feedback, resubmit changes, and resume their match from **My Matches → My Venue Requests**. Resumed matches go through the existing match review.

[Migration 009](migrations/009_venue_requests.sql) adds venue requests, supported sports, and private match drafts, plus duplicate protection. It runs at startup or through the existing database setup command. Existing hourly rates and hours are preserved. New listings can leave them unconfirmed. See [Production deployment](PRODUCTION.md#venue-request-release) for staging and release.

| API | Purpose |
| --- | --- |
| `GET /api/venue-search` | Search Google Maps and match current venue listings by Place ID |
| `GET /api/venue-requests`, `POST /api/venue-requests` | List own requests and drafts, or submit a venue and save the match draft together |
| `PUT /api/venue-requests/:id` | Resubmit a request after changes were requested |
| `GET /api/venue-match-drafts/:id` | Load an owned match draft |
| `GET /api/admin/venue-requests`, `GET /api/admin/venue-requests/notices` | Load the review queue and pending notification count |
| `PATCH /api/admin/venue-requests/:id` | Edit, approve, reject, or request changes |

The existing match submission endpoints also accept `draft_id` and consume the owned draft in the same transaction as the match submission. Review outcomes appear in SlotIn. Mailercloud delivery uses the existing background outbox when application email is supported.

## Color theme

Choose **Light Mode**, **Dark Mode**, or **System Default** in the desktop navbar, mobile menu, or appearance settings. The browser applies the last choice before rendering and synchronizes local changes across tabs. On sign-in, an existing account preference is restored. A new account can start with the browser choice. The browser keeps the current theme on sign-out. System Default follows live changes to the device setting.

[Migration 007](migrations/007_theme_preference.sql) stores the preference on player and staff profiles and runs automatically at startup. Google Maps receives the active color scheme when creating the map. When the theme changes, SlotIn keeps the map viewport and recreates the map using the already-loaded SDK. Live map styling depends on the configured Google map ID. [Google Maps color schemes](https://developers.google.com/maps/documentation/javascript/mapcolorscheme).

## Player settings

Open **Settings** in the profile menu or mobile navigation. Each section has a direct URL under `/settings`. Search links to the relevant panel. Profile, sports, location and scheduling forms have separate save and discard controls.

[Migration 008](migrations/008_user_settings.sql) runs at startup. It adds per-account preferences, session metadata, login activity, pending verified email changes and saved city/locality entries. It also adds support screenshots, block dates and queued in-app delivery fields. Existing profile, sports, session, block, report, email outbox and support records are reused. Login history and block dates start being recorded after migration. Earlier records with unavailable dates or device details show that explicitly.

| API | Purpose |
| --- | --- |
| `GET /api/settings`, `PATCH /api/settings/preferences/:section` | Read and update validated settings for the current account |
| `PUT /api/settings/profile`, `PUT /api/settings/sports`, `PUT /api/settings/location` | Save profile, playing preferences or location details |
| `GET/POST /api/settings/locations`, `DELETE /api/settings/locations/:id` | Manage saved playing locations |
| `POST /api/settings/email`, `POST /api/settings/email/confirm`, `DELETE /api/settings/google` | Verify a new email before switching addresses and manage the linked Google login |
| `GET /api/settings/sessions`, `DELETE /api/settings/sessions/:id` or `/others` | Read session and login history and revoke other player sessions |
| `GET /api/settings/blocks`, `GET /api/matches/:id/players/:player` | Read the block list or the details a confirmed teammate chooses to share |
| `GET /api/contact/mine`, updated `POST /api/contact` | Read your own tickets and replies, or submit a ticket, screenshot and feedback |
| `GET /api/settings/export`, `POST /api/settings/deactivate`, updated `DELETE /api/profile` | Export account data, deactivate or confirm permanent deletion |

The application checks notification settings at queueing and again before sending deferred in-app or Mailercloud messages. Match reminders use the existing scheduler and email worker. Profile details beyond the display name and avatar are opt-in and visible only within a shared match. Match history shared through that view is summarized by sport. Blocks apply in both directions to match chat and group notifications.

**Production setup.** Use the existing PostgreSQL, Mailercloud, Supabase Auth, Google OAuth and Maps configuration described above. New-address verification uses the application’s Mailercloud relay. After the recipient confirms the link, SlotIn updates the associated Supabase identity through its server-side Admin API if one exists. This flow ends the account’s active sessions. Verify a new-address change and a quiet-hours alert using the deployment’s relay. Test live Google sign-in and map tiles with the deployment credentials. [Supabase Admin email updates](https://supabase.com/docs/reference/javascript/auth-admin-updateuserbyid).

**Additional work.** Authenticator 2FA and recovery codes require a second-factor flow in SlotIn sign-in. Browser push requires subscription storage, a service worker and delivery configuration. Standalone direct messages, match invitations and group invitation controls depend on their respective product workflows. Marketing, promotional or digest emails, optional analytics and translated interfaces require their own delivery, consent or translation work. The published retention and child-account policies remain subject to the owner review described on the legal pages. Deletion follows the existing application rules for hosted matches and retained support correspondence.

Run `npm test` for API, database and mocked mail tests. Run `npm run test:browser` for the production build and desktop/mobile browser checks.

<details>
<summary>Settings implementation files</summary>

- Settings screens and styles in `src/settings.tsx`, `src/settings-account.tsx`, `src/settings-controls.tsx`, `src/settings-experience.tsx`, `src/settings-help.tsx`, `src/settings-preferences.ts` and `src/settings.css`.
- Routing, profile, discovery, match, maps and UI integration in `src/main.tsx`, `src/state.tsx`, `src/model.ts`, `src/account.tsx`, `src/discovery.tsx`, `src/matches.tsx`, `src/community.tsx`, `src/maps.tsx`, `src/maps.css`, `src/style.css`, `src/theme.tsx`, `src/theme.css`, `src/ui.tsx`, `src/support-pages.tsx` and `src/admin-support.tsx`.
- Settings API and preference policies in `server/settings.mjs`, `server/settings-defaults.json` and `server/settings-policy.mjs`. Existing flows updated in `server/app.mjs`, `server/auth.mjs`, `server/http.mjs`, `server/google.mjs`, `server/supabase-auth.mjs`, `server/player.mjs`, `server/matches.mjs`, `server/email.mjs`, `server/email-templates.mjs`, `server/support.mjs` and `server/admin.mjs`.
- Database and verification in `migrations/008_user_settings.sql`, `tests/settings.test.mjs`, `tests/email-auth.test.mjs` and `tests/browser.mjs`.

</details>
