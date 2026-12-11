# SGOU Scholar Developer Guide

This guide is the maintainer-facing map of the repository. It explains how the application is assembled, where behavior belongs, how catalogue data reaches the UI, and which files are generated or third-party. Keep it aligned with the code when directories or responsibility boundaries change.

## What the project is

SGOU Scholar is an offline-first Progressive Web App for browsing Sree Narayana Guru Open University study materials. The frontend is TypeScript rendered into the DOM, bundled with Vite, and delivered as a static site. PDFs are read with PDF.js and may be cached for offline use. The catalogue is published as static JSON. Local study state is persisted in the browser. An optional Cloudflare Worker provides PDF proxying, telemetry, dashboard queries, and AI endpoints.

## Read this first

| If you need to… | Start here |
|---|---|
| Understand app startup and route rendering | `src/main.ts`, then `src/router/routes.ts` |
| Change catalogue parsing, search, or document matching | `src/data/client.ts`, `src/types/catalogue.ts` |
| Change user preferences or study state | `src/state/store.ts`; migration rules are in `src/state/migration.ts` |
| Change the Home next action | `src/state/recommendations.ts`, then `src/screens/home.ts` |
| Change a screen | The matching file in `src/screens/`; shared markup helpers are in `src/screens/shared.ts` |
| Change modal or bottom-sheet behavior | `src/ui/dialog.ts`; sheet content lives in `src/sheets/` |
| Change PDF rendering, navigation, or search | `src/reader/pdf-engine.ts` for engine behavior; `src/reader/reader-view.ts` for reader UI and controls |
| Change offline PDF downloads | `src/offline/downloads.ts`, then verify matching behavior in `sw.js` |
| Change telemetry collection | `src/telemetry/analytics.ts`; ingestion and persistence are in `cloudflare-worker/worker.js` |
| Change catalogue generation | `scripts/build_catalogue.py`; validation is in `scripts/validate_catalogue.py` |
| Change course-content outline extraction | `quiz-data/qd/`; published outlines are in `data/practice/outline/` |
| Change what goes into a production build | `vite.config.mts`, `sw.js`, and the static-file lists in the Vite plugin |
| Release to the production mirror | Follow `docs/GIT_SYNC_WORKFLOW.md` exactly |

## Runtime architecture

```mermaid
flowchart TD
  HTML[index.html] --> Main[src/main.ts]
  Main --> Router[src/router/routes.ts]
  Main --> Store[src/state/store.ts]
  Main --> Data[src/data/client.ts]
  Data --> Catalogue[data/data.json + data/manifest.json]
  Main --> Screens[src/screens/*]
  Screens --> Shell[src/ui/shell.ts]
  Screens --> Dialog[src/ui/dialog.ts]
  Main --> Reader[src/reader/reader-view.ts]
  Reader --> Engine[src/reader/pdf-engine.ts]
  Reader --> Offline[src/offline/downloads.ts]
  Offline --> SW[sw.js + Cache Storage]
  Main --> Telemetry[src/telemetry/analytics.ts]
  Telemetry --> Worker[Cloudflare Worker]
```

`main.ts` owns composition and browser event wiring. Route parsing and route serialization are pure functions in `router/routes.ts`. Screens return HTML strings and expose bind functions where they need interaction; the app entrypoint mounts the result and attaches event handlers. Shared state access should go through the store. Avoid direct localStorage access in screens because it bypasses migration, bounds, and consistent defaults.

The UI is intentionally code-split: the PDF reader and several sheets are dynamically imported. Keep heavy or rarely used features out of the initial import graph unless startup measurements show that eager loading is preferable.

## Main source map

### Frontend application (`src/`)

| File | Responsibility and key boundaries |
|---|---|
| `src/main.ts` | Application composition root: creates state, loads data, renders routes, wires screen actions, lazy modules, browser lifecycle, and global errors. Put cross-screen orchestration here only when it cannot live behind a domain boundary. |
| `src/router/routes.ts` | Defines the route union and pure parse/serialize/key/depth/tab helpers. Keep route parsing independent of DOM and browser history side effects. |
| `src/data/client.ts` | Normalizes raw catalogue records, constructs indexes, formats metadata, validates resource URLs, and performs deterministic text search and suggestions. |
| `src/types/catalogue.ts` | Shared domain types for catalogue records, routes' data, student preferences, reading progress, and offline records. Update producers and consumers together when a shape changes. |
| `src/state/store.ts` | Typed facade over local preferences and study data. This is the persistence boundary; preserve bounded writes, defaults, and stable keys. |
| `src/state/migration.ts` | Imports compatible state from the older app. Migrations should be safe to repeat and must preserve usable user data. |
| `src/state/recommendations.ts` | Pure next-action ranking and fallback policy. Keep ranking explainable and independent from rendering or telemetry. |
| `src/screens/home.ts` | Home screen presentation, including first-use/returning states and next action. |
| `src/screens/browse.ts` | Programme discovery, filters, and programme-level subject lists. |
| `src/screens/search.ts` | Search interface, query/result interactions, and material-list views. |
| `src/screens/subject.ts` | Subject detail, textbook and question-paper relationships, and course-outline presentation. |
| `src/screens/library.ts` | Saved materials, downloads, and storage status presentation. |
| `src/screens/me.ts` | Settings, preferences, installation state, privacy and study-goal controls. |
| `src/screens/onboarding.ts` | Optional first-use programme and semester selection. Do not make it a gate to browse or search. |
| `src/screens/error.ts` | Not-found and service-error screens with recovery routes. |
| `src/screens/shared.ts` | Reusable screen-level rows, document labels, and empty-state markup. Keep shared presentation helpers here rather than duplicating markup. |
| `src/ui/shell.ts` | Navigation item model, responsive window class, theme, snackbars, and common top-bar markup. |
| `src/ui/dialog.ts` | Native dialog and sheet lifecycle, focus/drag behavior, and dismissal wiring. Keep close and cleanup paths paired. |
| `src/ui/icons.ts` | Central icon names, SVG sprite, and icon markup helper. |
| `src/i18n/labels.ts` | UI language labels and active language lookup. |
| `src/styles/tokens.css` | Design tokens and theme-level CSS variables. Prefer tokens over one-off color values. |
| `src/styles/app.css` | Component, screen, responsive, state, and accessibility styling. Keep selectors aligned with screen markup and token use. |
| `src/reader/reader-view.ts` | Reader UI, toolbar, contents sheet, annotations, page controls, and orchestration of PDF engine calls. |
| `src/reader/pdf-engine.ts` | PDF.js loading, source fallback, virtualized page rendering, text search, and render scheduling. Resource limits here protect responsiveness and memory. |
| `src/practice/outline.ts` | Loads and normalizes local practice index and course outline data; provides shared PDF outline fallback. |
| `src/offline/downloads.ts` | Validates and stores PDFs, updates download metadata, checks quota, and manages semester packs. Coordinate URL/cache keys with `sw.js`. |
| `src/pwa/updates.ts` | Service-worker update state machine and user-visible update timing. Avoid replacing an active reader session without user action. |
| `src/telemetry/analytics.ts` | Client event allowlist, metadata sanitization, batching, opt-out behavior, and local diagnostics. Never send raw search text or full query URLs. |
| `src/sheets/utility.ts` | General-purpose document, download, storage, install-help, theme, shortcut, update, programme-switch, guide, and language sheets. |
| `src/sheets/ai-companion.ts` | Optional AI companion UI, request shaping, cache keys, and image compression. Keep user content and privacy boundaries explicit. |
| `src/sheets/report.ts` | Resource report and feedback form presentation/submission. |
| `src/sheets/support.ts` | Support sheet, UPI URI construction, and QR rendering. |
| `src/sheets/partner.ts` | Partner inquiry form and WhatsApp link construction. |

### Backend and data tooling

| Path | Responsibility |
|---|---|
| `scripts/build_catalogue.py` | Converts the scraper/curated raw catalogue into normalized public catalogue and manifest files. It enforces UTF-8 and version/count consistency. |
| `scripts/validate_catalogue.py` | Checks catalogue structure and optional remote links. Keep structural checks deterministic; network checks are opt-in. |
| `scripts/generate_sitemaps.py` | Derives route sitemaps from the published catalogue. |
| `scripts/audit_pyq_dataset.py` | Audits previous-year-paper metadata and PDF headers/availability. |
| `scripts/sgou_scrape.py` | Fetches programme/course source data into the raw catalogue workflow. Treat the university website as an external, changeable input. |
| `scripts/sgou_enhanced_pyq_scraper.py` | Scrapes, classifies, and normalizes question papers and assignments. Verify source provenance and academic cycle before publishing. |
| `scripts/generate_assets.py` | Generates icons and social preview imagery from project assets and a local app capture. |
| `scripts/ping_indexnow.py` | Sends an IndexNow notification for the site. It is an external side effect; run only when intentionally publishing. |
| `scripts/sync_to_github.py` | Whitelist-based copy from the root `main` checkout to the production mirror. It also prunes missing destination files; use only through the documented release workflow. |
| `quiz-data/qd/` | Python package for practice index and outline extraction. `cli.py` exposes commands, `catalogue.py` reads catalogue inputs, `fetch.py` obtains source PDFs, `outline.py` extracts/cleans contents, `build.py` assembles published outputs, and `validate.py` enforces schemas/data quality. |
| `quiz-data/schemas/` | JSON schemas for the practice index and individual outlines. Keep runtime types, schema validation, generated output, and UI consumers compatible. |
| `cloudflare-worker/worker.js` | Edge API: PDF proxy/streaming, telemetry ingest/query, optional AI endpoints, CORS, rate limits, and D1 setup. Route behavior and SQL schema must change together. |
| `cloudflare-worker/schema.sql` | D1 table/index definitions. |
| `cloudflare-worker/migrate.sql` | Forward migration for an existing D1 database; do not substitute it for initial schema setup. |
| `cloudflare-worker/reset.sql` | Destructive development/maintenance reset. Review before use and never run casually against production. |
| `cloudflare-worker/wrangler.toml` | Worker entry, compatibility, D1 binding, and scheduled trigger configuration. Secrets belong in the platform secret store, never in this file. |
| `admin/dashboard.html`, `admin/dashboard.js`, `admin/dashboard.css` | Static admin analytics UI. It authenticates/query-loads via the Worker; it is intentionally outside student navigation. |
| `js/config.js` | Small runtime configuration bridge for static deployment values (for example proxy endpoint). |
| `js/theme-init.js` | Early theme bootstrap to avoid flashing the wrong appearance before bundled TypeScript starts. |

### Root files and deployment configuration

| File or path | Why it exists |
|---|---|
| `index.html` | Static document shell, metadata, app mount point, and early-loading static scripts. |
| `sw.js` | Service-worker install/activate/fetch policy, versioned shell cache, offline document cache routing, and SPA fallback. |
| `manifest.json` | Browser install metadata: app identity, theme, icons, shortcuts, and launch behavior. |
| `offline.html`, `404.html`, `503.html` | Standalone offline, not-found, and service-unavailable fallbacks. Keep them dependency-light so they work when the app bundle cannot load. |
| `package.json`, `package-lock.json` | Tool scripts and pinned dependency graph. Update the lockfile through the package manager when dependencies intentionally change. |
| `tsconfig.json`, `vite.config.mts`, `vitest.config.mts`, `playwright.config.mts` | TypeScript, build, unit-test, and browser-test configuration respectively. |
| `dev_server.js` | Local static server used for security-sensitive development/preview behavior. |
| `.env.example` | Names and format hints for local environment variables; never put real secrets here. |
| `.github/workflows/ci-weekly.yml` | Scheduled CI workflow; inspect its triggers and scope before changing recurring work. |
| `robots.txt`, `sitemap.xml`, `sitemaps/` | Crawl policy and search-engine route discovery. Sitemap generation is maintained by `scripts/generate_sitemaps.py`. |
| `opensearch.xml`, `llms.txt`, `llms-full.txt` | Browser search-provider metadata and machine-readable site/product descriptions. |
| `assets/` | App icons and static brand imagery. Binary assets cannot carry source comments; document generation in `scripts/generate_assets.py`. |
| `pdfjs/` | Third-party PDF.js runtime and worker. Treat as vendored output; upgrade from the upstream distribution rather than editing minified files. |
| `.gitignore`, `.vercelignore`, `vercel.json`, `sync_to_github.cmd` | Repository exclusions, deployment exclusions/configuration, and release-script entry point. The authoritative release sequence is `GIT_SYNC_WORKFLOW.md`. |
| `docs/platform-specification/` | Product and design specifications with reference screenshots. Validate them against current source before treating a screenshot or old review as current UI behavior. |

### Data files and formats

| Path | Format/role |
|---|---|
| `data/data.json` | Generated compact catalogue consumed by `src/data/client.ts`; source records are nested by programme, semester, course, and paper. |
| `data/manifest.json` | Catalogue version, generated timestamp, and integrity/count metadata used for freshness and build wiring. |
| `data/practice/index.json` | Course-to-outline index used to avoid requesting nonexistent outline files. |
| `data/practice/outline/<course-code>.json` | Published per-course reader contents tree. JSON files are data-only and intentionally contain no comments. |
| `data/sgou_questions_cleaned.json`, `data/sgou_slm_data.json` | Scraper/curation inputs for papers and textbooks. Confirm provenance, academic year, and mapping quality before regenerating the public catalogue. |
| `data/pyq_audit_report.json`, `data/pyq_overrides.json` | Audit results and explicit paper metadata corrections. Overrides should explain and preserve authoritative source values. |
| `quiz-data/work/courses.json`, `quiz-data/work/outline/` | Practice pipeline working catalogue and extracted outline records. These are editable pipeline inputs/intermediates, not the frontend's direct runtime source. |
| `quiz-data/schemas/*.schema.json` | Machine-readable contracts for index and outline JSON. JSON syntax does not allow comments; use schema descriptions and this guide for explanations. |
| `sitemaps/*.xml` | Generated segmented public URL lists. Regenerate from the catalogue rather than hand-editing entries. |

Avoid adding comments to machine-readable JSON, XML, or generated output. Put the explanation in the generator, schema `description`, or this guide so documentation does not break parsing or get overwritten.

### Tests (`tests/` and `quiz-data/tests/`)

| Test file | Main contract covered |
|---|---|
| `tests/unit/core.test.ts` | Core data, search, URL, and store helpers. |
| `tests/unit/dark_theme_manifest.test.ts` | Theme bootstrap and manifest/build version contracts. |
| `tests/unit/legacy_upgrade.test.ts` | Older local-state migration and preservation. |
| `tests/unit/pwa_updates.test.ts` | Service-worker update lifecycle and recovery. |
| `tests/unit/reader_offline.test.ts` | Offline reader/cache integration contracts. |
| `tests/unit/recommendations.test.ts` | Next-action ranking and fallback behavior. |
| `tests/unit/screens.test.ts` | Screen rendering semantics and user-facing states. |
| `tests/unit/sheets.test.ts` | Sheet content and action markup. |
| `tests/unit/ui_chrome_fixes.test.ts` | Navigation/dialog/chrome regressions. |
| `tests/unit/v2_0_1_overhaul.test.ts` | Broader v2 architecture and feature regression coverage. |
| `tests/e2e/app.spec.ts` | Browser journeys across responsive viewports and accessibility checks. |
| `tests/csp_hardening.test.js` | Content Security Policy and resource hardening. |
| `tests/dev_server_security.test.js` | Local server path and response security. |
| `tests/telemetry.test.js` | Worker telemetry validation, privacy filtering, and authorized analytics behavior. |
| `tests/seo_schema.test.js` | SEO metadata and structured-data output. |
| `tests/test_build_catalogue.py` | Catalogue builder normalization and integrity behavior. |
| `quiz-data/tests/test_qd_pipeline.py` | Practice index/outline extraction, cleaning, and validation pipeline. |

Update tests when changing the contract they assert; test names are intended to describe behavior, not implementation details.

## Data and build flow

```mermaid
flowchart LR
  Scraper[University sources + curated inputs] --> Raw[Raw programme/catalogue JSON]
  Raw --> Build[scripts/build_catalogue.py]
  Build --> Public[data/data.json]
  Build --> Manifest[data/manifest.json]
  Public --> Client[src/data/client.ts]
  Client --> Screens[Browse / Search / Subject / Home]
  PDFs[Source PDF URLs] --> QD[quiz-data/qd outline pipeline]
  QD --> Practice[data/practice/index.json + outline/*.json]
  Practice --> Subject[src/screens/subject.ts]
  Practice --> Reader[src/reader/reader-view.ts]
```

`data/data.json` and `data/manifest.json` are generated publication inputs; edit the source/curation inputs and rebuild instead of hand-editing generated catalogue output. Course outlines have both working copies under `quiz-data/work/outline/` and published app copies under `data/practice/outline/`; the outline pipeline and validation schemas define how they are updated.

Vite compiles TypeScript/CSS and copies the explicitly listed static directories/files into `dist/`. Its close-bundle plugin also fingerprints assets, injects the app version and asset list into the service worker, and rewrites the built manifest reference. If a new static root asset is needed, add it to the static copy list in `vite.config.mts` and to service-worker caching only if offline startup requires it.

## State, offline behavior, and privacy rules

- Use `AppStore` for preferences and local study state. Keep migrations backward-compatible and repeatable.
- PDF content is stored in Cache Storage (`sgou-offline-docs`); metadata is stored separately in IndexedDB. The service worker must recognize the same cache name and URL keys.
- The service worker preserves offline documents while rotating versioned shell caches. Do not delete `sgou-offline-docs` during shell updates.
- The reader uses a bounded number of simultaneous PDF page renders. Preserve concurrency and cancellation controls when changing rendering.
- Telemetry metadata is allowlisted and payloads are bounded. A raw search query or full URL can contain sensitive material; do not add either to telemetry.
- Dashboard and AI endpoints have authentication, CORS, and rate-limit behavior in the Worker. Do not move secret values into client bundles or tracked configuration.
- Course outlines and catalogue labels are untrusted input. Escape text before HTML insertion and validate resource URLs before navigation/fetching.

## Code comment and documentation style

Write comments to explain **why**, invariants, non-obvious ordering, data provenance, browser constraints, or failure recovery. Let names and types explain straightforward operations. Prefer a short module header for a module's responsibility and TSDoc/docstrings for exported contracts or tricky algorithms. Keep comments near the behavior they describe, and remove/update comments when behavior changes. Avoid line-by-line narration and comments in JSON: JSON has no comment syntax and is machine-validated data.

For a state machine or multi-step lifecycle, document the states and transitions. For algorithms, document the policy and edge cases, then keep the implementation readable. For public helpers, document the input shape, output, side effects, and relevant preconditions. Do not duplicate this guide into every source file; link readers here for repository-wide context.

## Working and checking changes

```powershell
npm run build
python scripts/validate_catalogue.py
```

Run focused tests for changed behavior and the broader suite when release risk warrants it. For an authorized release, read and follow [`GIT_SYNC_WORKFLOW.md`](GIT_SYNC_WORKFLOW.md); its production sync prunes destination files absent from the whitelist/source tree.

