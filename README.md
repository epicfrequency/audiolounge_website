# Audio Lounge website

Static website for https://audiolounge.app.

## Local preview

Double-click `index.html`, or run:

```bash
python3 -m http.server 8000
```

Then open http://localhost:8000.

## Production routes

- `/`
- `/blog/`
- `/blog/why-i-built-audio-lounge/`
- `/support/`
- `/privacy/`

Root-level HTML copies are included for convenient local preview.

## Blog

The first post is **Why I Built Audio Lounge**. To add another post:

1. Create a root HTML page for local preview.
2. Create a matching clean-route folder under `/blog/`.
3. Add the post to `blog.html`, `/blog/index.html`, `feed.xml`, and `sitemap.xml`.
4. Add `BlogPosting` JSON-LD and a canonical URL.

## Images

All product screenshots and the app icon are the original PNG assets. They are copied byte-for-byte and are not converted or recompressed.

## Cloudflare

Deploy the repository root as static assets. No build command is required.

```bash
npx wrangler deploy
```

## 2.0 launch content and screenshots

Homepage: `index.html`. Download copy has matching local-preview and production
copies in `download.html` and `download/index.html`; update both together.
SEO facts also appear in the homepage JSON-LD, `llms.txt` and `sitemap.xml`.

The `#screenshots` section and the following galleries use original 1.1.x assets,
labeled as earlier-release previews. For 2.0.1 replace the image paths, dimensions,
alt text and matching Open Graph/Twitter image metadata with approved captures.
Do not render or invent product UI. The hero previews also use existing assets.

Feature verification for the 2.0 launch (2026-12-07): Apple's live US lookup API
for app IDs 6767935421 and 6797962758 reports version 2.0.0 for both apps. Release
notes confirm universal remote roles, Ambient Display, Stay Awake, Auto DJ,
Library Explore, DoP improvements, and Mac Output Device Lock.
Read-only source checks in the adjacent Audio-Lounge project confirmed remote
hosting across platforms (`RemoteSession.swift`), direct USB folders
(`LibraryScanSource.swift`), Explore mosaics (`LibraryBrowserViews.swift`), DoP
settings and Mac-only output lock (`PlaybackDevelopmentSection.swift`), and
foreground-only iOS host wake behavior (`SleepPreventionCoordinator.swift`).
Existing HALO guides document the Linux endpoint → USB DAC path and conditional
DSD512 support. Native applications are unchanged.

Validation: `node --test tests/*.test.mjs`, `git diff --check`, and
`npx wrangler deploy --dry-run`. No static build or lint configuration is present.
Production deploy uses the Git-connected `main` branch (see `BETA_DEPLOY.md`).
`npx wrangler deploy` is an alternative only with Cloudflare CLI authentication.
Retain all existing bindings,
cron configuration, secrets, HALO assets and beta routes. Do not trigger beta
signups or send promotional mail during release verification.

## Feature tutorials

Current 2.0 how-to articles live under `guides/`: `use-auto-dj`,
`universal-host-remote-control`, `library-explore`, `dop-playback`,
`ambient-display-stay-awake`, `local-usb-music`, `output-device-lock` and
`playback-details`. Homepage cards link directly to each tutorial; `guides/index.html`,
`sitemap.xml` and `llms.txt` expose them for discovery. Earlier Auto DJ and Remote
articles retain their URLs and point readers to the current instructions.

Tutorial instructions were checked against the current native UI and behavior:
`AutoDJMenuControl` and the Auto DJ coordinator (captured scope and stopping),
`ContentView` and `RemoteControlView` (role switching and host settings),
`LibraryBrowserViews` (Explore analysis and context), `LibrarySettingsView`
(screen saver settings), `PlaybackDevelopmentSection` (DoP, local output lock),
`LibraryScanSource` (USB folder access), and `SleepPreventionCoordinator`.
Homepage and tutorial CTAs use direct Download messaging with one-time purchase
terms. Exact preview limitations remain on the download page and in structured
offer data. Avoid free-trial promotional copy on the homepage and tutorials.
