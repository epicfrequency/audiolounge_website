# Audio Lounge 2.0 Beta operations

The existing Worker serves static assets and `/api/beta/*`. No build or new application dependencies are required. HALO analytics and FeedbackBoard migration history are retained. Production deploys automatically from Git-connected main. The production binding commit was deployed successfully through Workers Builds; runtime configuration was saved through the Cloudflare dashboard.

## Production configuration completed

On November 30, 2026 (America/Los_Angeles), the production D1 database `audio-lounge-beta` was created and initialized using the dashboard SQL console. The `0001_beta.sql` migration was also registered in `d1_migrations`, so future Wrangler migration runs will not reapply it. Its real database binding is tracked in `wrangler.jsonc`.

The managed Turnstile widget **Audio Lounge Beta** is limited to `audiolounge.app`. `TURNSTILE_SITE_KEY` was added as a runtime Text variable, and `TURNSTILE_SECRET_KEY` / `BETA_RATE_LIMIT_SECRET` were added as encrypted Secrets. Existing Resend and TestFlight variables were retained. No secret values are stored in Git.

## Setup reference for a fresh environment

Use the existing Cloudflare account and Worker **winter-shape-6612**. Do not recreate the already configured `RESEND_API_KEY`, `TESTFLIGHT_MAC_URL`, or `TESTFLIGHT_IOS_URL`.

1. In Cloudflare → Storage & databases → D1 → Create database, create **audio-lounge-beta**. Copy its Database ID. Set the `d1_databases` block in `wrangler.jsonc` to the database ID for the intended environment. Alternatively run `npx wrangler d1 create audio-lounge-beta`. The production binding is already configured in the repository. Beta POST requests fail closed with HTTP 503 until all bindings and secrets are ready.
2. Apply the schema to the remote database **before deploying the new Worker**:
   ```sh
   npx wrangler d1 migrations apply audio-lounge-beta --remote
   ```
   In Workers & Pages → winter-shape-6612 → Bindings, confirm the D1 binding is named **BETA_DB** and points to that database. Wrangler declares the same binding in source; keep the real ID in the repository so later deployments retain it.
3. Cloudflare → Turnstile → Add widget → name **Audio Lounge Beta** → add `audiolounge.app` (and `www.audiolounge.app` only if used), choose **Managed**, create. Copy its site key and secret. In Worker Settings → Variables and Secrets add **TURNSTILE_SITE_KEY** as Text and **TURNSTILE_SECRET_KEY** as Secret. If using CLI: `npx wrangler secret put TURNSTILE_SECRET_KEY`. Never put the Turnstile secret in browser JavaScript or Git. The public site key is served by `/api/beta/config`.
4. Generate a random secret with `openssl rand -hex 32`, then enter it with `npx wrangler secret put BETA_RATE_LIMIT_SECRET` (or add it as Secret in the same dashboard). This is used to HMAC short-lived abuse identifiers; it is not sent to clients. Do not commit its value.
5. Verify the existing runtime URL variables are public TestFlight URLs in the form `https://testflight.apple.com/join/XXXXXXXX`, with no query or fragment. The API validates these and never returns them to the browser.
6. Keep Dashboard runtime variables during Wrangler deploys: `keep_vars: true` is set in `wrangler.jsonc`; use `npx wrangler deploy --keep-vars` or the configured equivalent in Workers Builds as well. This preserves the existing TestFlight URLs and public site key, which are intentionally not committed. Secrets are retained by Cloudflare. If using Workers Builds, set its deploy command accordingly. The binding update was successfully deployed by Workers Builds.
7. Confirm Settings → Triggers → Cron Triggers includes `*/5 * * * *` after deployment. It is declared in `wrangler.jsonc`. Cloudflare Cron changes can take several minutes to propagate.
8. On the deployed `/beta/`, submit with an address you control, complete real Turnstile, and confirm receipt. Repeat for each platform with distinct addresses. A user-authorized both-platform live submission has passed: Resend accepted it and D1 persisted its sent status. Automated platform-specific tests use provider stubs. Inbox receipt must be confirmed by the recipient.

## Local validation

Node 22.13+ (or Node 24+) supports the built-in SQLite used by tests. No package install is required:

```sh
node --test tests/beta.test.mjs
npx wrangler d1 migrations apply audio-lounge-beta --local
npx wrangler dev
```

Wrangler local development uses local storage for the configured database, without changing the remote database. For local API testing put runtime variables in `.dev.vars` (excluded from assets and ignored by Git). Use Cloudflare's official development Turnstile site/secret keys in local development only. Add localhost to your development widget if using a real development widget. The backend checks hostname and `beta-apply` action. Never use dummy always-pass keys in production. Provider-stub tests cover validation without depending on live keys.

## Persistence and retry

`migrations/0001_beta.sql` is the canonical D1 schema. Each normalized email has one application; later submissions preserve the original platform and answers. Consent version and application timestamp are stored. No name, raw IP, user agent, challenge token or marketing opt-in is stored. Abuse HMAC counters expire after at most 24 hours and are deleted by Cron.

The API saves the application first, atomically leases email delivery, and stores the provider message ID only after Resend returns a successful result with an ID. UI status `sent` / `already_sent` means provider acceptance, not inbox delivery. `pending` explicitly reports unconfirmed sending. Failed delivery and crashes retain the row. Cron retries at most six total attempts with exponential cooldown, within 23 hours of application creation. A stable `beta-v1-<application id>` Resend idempotency key prevents duplicate delivery after ambiguous errors; no retry is allowed outside the provider's 24-hour retention window.

Check queue state without retrieving applicant details:

```sh
npx wrangler d1 execute audio-lounge-beta --remote --command "SELECT email_status, COUNT(*) FROM beta_applications GROUP BY email_status;"
```

To retry a failed application after fixing configuration, leave Cron enabled; it will pick up eligible rows. Do not reset `created_at`, change IDs or clear sent status. For an exhausted application, first inspect Resend's delivery logs using its application idempotency key / stored provider ID to establish whether it already sent. Contact support for unresolved recipients; do not blindly reset exhausted records or create a new idempotency key, which could cause a duplicate email. No public resend/admin endpoint exists.

Limits: ten valid-format attempts per IP-derived identifier per hour, three per normalized address per day, unique email and atomic mail lease, same-origin JSON only, 12KB request cap, honeypot, strict enum/length/consent validation, mandatory server-verified Turnstile hostname and action, and atomic HMAC token replay protection. A duplicate never sends again once accepted. There is no account or review workflow. Feedback goes only to support@audiolounge.app.

Production operational policy: restrict D1 access to maintainers, avoid request body logs, and delete application data when no longer needed for the beta or when a verified deletion request is received. To honor a verified deletion request, use a parameterized D1 query via a trusted operator; do not copy applicant details into Git or public issues.

## References

- Resend idempotency: https://resend.com/docs/dashboard/emails/idempotency-keys
- Turnstile server validation: https://developers.cloudflare.com/turnstile/get-started/server-side-validation/
- Worker static asset exclusions: https://developers.cloudflare.com/workers/static-assets/binding/

## Private statistics dashboard

Open `https://audiolounge.app/beta/stats/`. The public page is an empty login shell; all aggregate data comes from the password-protected `/api/beta/stats` endpoint. Configure **BETA_DASHBOARD_TOKEN** as a Production runtime Secret, using a unique random ASCII password of at least 24 characters (maximum 512). The password must not be committed, put in a URL, or reused from Resend / rate-limit secrets. Only give it to maintainers permitted to read aggregate beta statistics.

The dashboard refreshes once per hour while visible, with a manual Refresh now button. Returning to the tab does not refresh before the interval has elapsed. Dates use America/Los_Angeles, including daylight saving transitions. Passwords stay in the current tab's memory only; Lock or reload clears access. Data is not stored in localStorage or sessionStorage. Protected API responses use no-store, noindex and no CORS allowance. Requests are limited to 90 per IP-derived identifier per 15 minutes, including unsuccessful passwords.

Run `npx wrangler d1 migrations apply audio-lounge-beta --remote` before deploying dashboard code to another environment. In production, `0002_beta_stats.sql` has already been applied through the dashboard, with its migration tracking record registered. It adds the server-owned `is_test` flag and marks the explicitly labelled deployment smoke test. It does not delete or change the original survey answers. Public application submissions cannot set this flag. Stats exclude test applications and return only counts of whitelisted survey options, platform and email delivery status; no emails, DAC descriptions, other-player text or feedback text leave this endpoint.

The dashboard is deliberately absent from the public homepage navigation and sitemap and marked noindex. Knowing the URL does not authorize reading statistics. If the dashboard Secret is missing or shorter than 24 characters, the statistics API fails closed with 503. To rotate it, replace the runtime Secret and redeploy; open tabs must use the new password.

## Two-day support email summary

The existing Cloudflare scheduled handler now also checks a persisted 48-hour digest deadline. No desktop app, open dashboard, Codex reminder or additional Secret is required. The first check is scheduled approximately 48 hours after the migration; each five-minute Cron tick can deliver an eligible summary within roughly five minutes of its deadline. Skipped periods advance by another 48 hours. Application invitation retries still run on their existing five-minute cadence; dashboard refresh stays hourly.

Apply `0003_beta_digest.sql` before deploying this code in another environment. Production tables and the migration bookkeeping record were initialized through D1 Console on November 30, 2026 (Pacific time). The initial production deadline is December 2, 2026, approximately 7:50 PM Pacific. Do not reset this state during redeploys.

Recipient: `support@audiolounge.app`. Sender and reply-to reuse the Beta Program identity and the existing Resend Secret. Each report includes new/cumulative application counts, new/cumulative platform distribution, current invitation delivery counts and the most selected reasons / test interests among new applicants. It does not include applicant addresses, DAC descriptions, free-text feedback or TestFlight links. Test applications are excluded. With no new applications and no delivery issues, no email is sent. Delivery issues include failed/exhausted invites and pending/sending invites older than 15 minutes.

The first summary includes all genuine applications since launch; later summaries count new applications since the last completed or empty reporting period. Reports snapshot immutable email payloads in `beta_digest_reports`, with a state-row lease preventing concurrent sends. A stable Resend idempotency key is retained across retries, with at most six attempts inside 23 hours. After exhaustion, the next reporting cycle keeps the last successful period boundary so unreported signups are included. Persistent invitation issues continue appearing in subsequent two-day summaries until resolved. Email-provider acceptance is stored and does not guarantee inbox delivery.

Read-only operational checks:

```sql
SELECT next_due_at, last_period_end, active_report_id FROM beta_digest_state;
SELECT period_end, status, attempts, sent_at, last_error
FROM beta_digest_reports ORDER BY period_end DESC LIMIT 10;
```

No public route can trigger summaries, change their recipient, or modify the deadline. To pause support summaries independently of applicant invitations, temporarily return early from `runBetaDigest` and deploy; do not disable the shared Cron trigger. No immediate support test email was sent during implementation; automated tests cover the exact payload, suppression and provider-failure behavior, and the already-verified production Resend integration is reused.
