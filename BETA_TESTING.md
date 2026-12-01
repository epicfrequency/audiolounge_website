# Beta Program verification

## Desktop / Mobile responsive layout

Checked in local Cloudflare Worker preview using the in-app browser at 1440px and 390px. The application has no horizontal overflow at either width. The home promotion has two feature columns on desktop and one on mobile. Mobile home promotion and application screenshots were visually inspected. Desktop DOM geometry was checked; the in-app screenshot surface clipped the larger viewport, so a full desktop visual screenshot could not be inspected reliably.

## Dark / Light compatibility

The existing website has a fixed light theme, with some intentionally dark content sections; it does not implement system dark-mode switching. The new UI reuses its theme variables and light design. No global theme changes were introduced.

## Required fields and selection limits

Browser checked: all five survey select values are initially empty, no checkbox is initially checked, required email validation is active, two selected reasons disable the remaining options, removing a selection enables the remaining options, and selecting Other reveals its optional text field. Backend tests reject missing required values, invalid enums, missing/false agreement, invalid email, overlong text and duplicate/over-two/empty reasons.

## Duplicate submissions

SQLite-backed API tests verify case-normalized email uniqueness, concurrent submissions, original answer preservation and a single invitation send. Repeat submissions return the existing status without exposing TestFlight URLs.

## Platform invitations

Separate automated tests verify macOS-only, iOS-only and both-platform emails, including sender, reply-to, subject, free unlock explanation and App Store distinction. Only the selected platform's URL is included for single-platform applicants.

## Email failure and retry

Tests simulate provider failure, ambiguous timeout, cooldown, concurrent delivery leases, stale lease recovery, attempt exhaustion and refusal to send outside the 23-hour safety window. Retry uses the same Resend idempotency key. After production configuration, a user-authorized both-platform application was submitted through the live form with survey answers explicitly marked as smoke-test data. Turnstile completed automatically, the API returned the confirmed-sending success state, and D1 showed platform=both, agreed=1, email_status=sent, email_attempts=1, a stored provider ID and a stored sent timestamp. Actual inbox receipt remains for the recipient to confirm; provider acceptance does not guarantee inbox placement.

## Database persistence

Tests run the actual migration against Node's built-in SQLite and inspect persisted email, answers, platform, timestamp, consent version, delivery status and provider ID. The migration also passed in actual local Cloudflare D1 via `wrangler d1 migrations apply audio-lounge-beta --local`. Production D1 was subsequently created and initialized through its dashboard console, including the migration tracking record.

## Spam protection

Tests cover server-side Turnstile failure, hostname/action mismatch, token replay across addresses, IP and email rate limits, cross-origin requests, wrong HTTP method/content type, malformed and oversized JSON, honeypot and input bounds. Only HMAC identifiers are stored for IP/token abuse checks. Production Turnstile was subsequently configured for audiolounge.app and validated by the successful live form submission.

## Secret protection

The public API exposes site key and survey choices only. No Resend key, Turnstile secret, or TestFlight URL is present in client assets/API results. Local HTTP requests for `/src/beta.mjs`, `/migrations/0001_beta.sql` and `/tests/beta.test.mjs` returned 404. `.assetsignore` excludes server code, migrations, tests, local state and environment files.

## Existing website regression

The homepage's existing metadata, structured data, download buttons and App Store URLs are retained; the new promotion and stylesheet are additive. API tests confirm static asset pass-through and HALO download analytics including Range request handling. Original feedback storage class and migrations are retained. Existing routes/redirects are unchanged. Privacy pages received the narrowly scoped Beta disclosure and the sitemap gained the Beta route.

## Executable checks

- `node --test tests/beta.test.mjs`: 15 tests passed.
- `wrangler deploy --dry-run`: Worker bundling and configuration passed; no deployment occurred.
- `wrangler d1 migrations apply audio-lounge-beta --local`: schema applied successfully (with the local D1 binding temporarily enabled).
- `git diff --check`: passed.

See BETA_DEPLOY.md for the exact remaining configuration and live smoke test steps. The production D1 declaration now contains the real database ID; production database tables and migration bookkeeping were initialized on November 30, 2026 (America/Los_Angeles). Turnstile and the additional runtime secrets were also configured.

## Private hourly dashboard

Added tests for correct/incorrect/missing dashboard credentials, same-origin protection, no-store/noindex headers, rate limiting, empty data, exact questionnaire aggregation, filtering all personal/free-text fields, test exclusion and Pacific daylight saving daily counts. Browser checks passed for incorrect-password feedback, successful local login, the empty dashboard at desktop/mobile widths (390px mobile has no horizontal overflow), and Lock returning to a cleared login field. The local D1 statistics migration passed; production migration and its bookkeeping were also applied successfully through the D1 console before dashboard deployment. Existing applicant data was retained.

Dashboard verification: `node --test tests/*.test.mjs` passes 21 tests, including a simulated clock test of the actual dashboard script: one-hour intervals, no polling while hidden, no premature fetch on tab return, immediate manual refresh, and cleared access on lock. Worker dry-run bundling also passed.

## Two-day support summaries

`node --test tests/*.test.mjs`: 28 tests passed. New tests cover the 48-hour deadline, no-activity suppression, exclusion of test applications, new/cumulative platform and invitation counts, choice aggregation without personal/free-text answers, unresolved-issue summaries, immutable retry payloads and idempotency keys, concurrent lease protection, stale lease recovery, provider timeouts, maximum attempts and the 23-hour retry cutoff. Production digest tables, initial deadline and migration bookkeeping were verified through D1 Console. No real summary was forced before its deadline.
