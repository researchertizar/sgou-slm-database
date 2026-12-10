# SGOU Scholar v2: Critical Review

Dec 9, 2026 · @Ahayas

## Verdict

SGOU Scholar v2.0.1 is a solid, tested phone-first PWA: it builds in under a second, passes 46 of 46 unit tests, and renders without overflow at 390, 720 and 1180 px in both themes. The weak points are navigation (a hidden More tab), unused desktop width, a deleted feature (assignments) and missing contrast and transparency modes. Scope: I built commit f58fb5f locally and drove it with a headless browser. The live Vercel page returned only its no-JavaScript shell to my fetch, so deployed behaviour is untested.

| # | Finding | Impact | Evidence |
| --- | --- | --- | --- |
| 1 | 77 assignment booklets removed from the product ("unreliable university updates") | High: breaks the no-feature-lost rule | `src/router/routes.ts` 76-114, `src/main.ts` 590 |
| 2 | Phone bottom bar has 4 tabs; settings, install, storage, updates, support and partner sit under a header sliders icon | High: hidden navigation | Screenshots at 390 px |
| 3 | Desktop uses a top bar with no Search tab and a different label set (Programmes, More) than phone | Medium: two navigation models | Screenshots at 1180 px |
| 4 | At 1180 px the home screen leaves a \~550 px empty block under the hero; the subject page leaves its right pane near empty | Medium: width wasted | `d-home`, `d-subj` |
| 5 | No `prefers-contrast` or `prefers-reduced-transparency` handling; glass bars stay translucent | Medium: accessibility gap | `tokens.css`, `app.css` |
| 6 | Brass accent #B0771E on ivory is 3.57:1, below the 4.5:1 text bar | Low if decorative, High if used for text | Computed from `tokens.css` |
| 7 | Analytics took the last four commits; no student-facing feature landed in them | Medium: roadmap balance | `git log` |

What is already strong: native `dialog` with `showModal()`, Esc close, drag with rubber band, the `--sg-` token system, text-wrap on headings, lazy range-streamed PDF loading, and a migration path from v1.

## Test results

Build and unit tests are green; rendering is clean at four viewports. Run on 9 Dec 2026 from a fresh clone of `researchertizar/sgou-slm-database`, commit f58fb5f.

| Check | Result |
| --- | --- |
| `npm run build` | 883 ms, `dist` 4.0 MB |
| Main JavaScript | 99 kB raw, 32 kB gzip |
| CSS | 50 kB raw, 10 kB gzip |
| Lazy chunks | reader 25 kB, utility 15 kB, AI 8 kB, support 5 kB, report 5 kB, partner 3 kB |
| Unit tests (vitest) | 9 files, 46 of 46 pass |
| Horizontal overflow | None at 390, 720, 1180 px; light and dark |
| Page errors | None across onboarding, home, search, subject, download sheet, More |
| Touch targets under 40 px | 1 control on the home screen (not yet identified) |
| Download sheet | Opens as modal `dialog` (`:modal` true), Esc closes it |
| Skip onboarding | Works; lands on home |

Contrast of repo tokens (light theme, WCAG ratio):

| Pair | Ratio | Verdict |
| --- | --- | --- |
| Ink on background | 16.4 | AAA |
| Secondary text on background | 8.4 | AAA |
| Tertiary text on background | 5.6 | AA |
| Tertiary on surface 2 | 5.1 | AA |
| Paper blue on its container | 7.3 | AAA |
| Brass on background | 3.6 | Fails for text |
| Control line on background | 4.3 | Passes (3:1 needed for UI edges) |

Not tested: the deployed site, real-device scrolling, offline reload, the PDF reader with a real file, dark-theme contrast numbers, TalkBack and VoiceOver. Network calls to the analytics worker failed in my sandbox, which is expected.

## Code and architecture

The codebase moved from a 33,000-line single-file era to about 6,000 lines of TypeScript in clear modules; the remaining risks sit in the worker and in data trust. Source: `src/` and `cloudflare-worker/` at f58fb5f.

**Structure (good).** Vite and TypeScript with `screens`, `sheets`, `router`, `state`, `reader`, `offline`, `pwa`, `telemetry`, `styles` and `ui` folders. Each sheet is a lazy chunk. Legacy hash and path routes are mapped to the new router, so old shared links keep working.

**Dialogs (good).** `src/ui/dialog.ts` creates a native `dialog`, calls `showModal()`, adds a Safari fallback for backdrop dismissal, and drags sheets with a rubber band. Release logic uses `velocity * 0.25` as the projection; Apple's exponential form `(v/1000)*d/(1-d)` with d = 0.998 carries more throw on a flick. The reader sets `role="dialog"` by hand in `reader-view.ts` line 67, which a native dialog would not need.

**Offline (adequate).** PDFs go to Cache Storage (`OFFLINE_CACHE_NAME`) in `downloads.ts` and `pdf-engine.ts`. Cache Storage has no per-file size, rename or quota reporting, so a "Free up space" screen needs an index in IndexedDB.

**Layout engine (mixed).** Only one width media query exists in `app.css`; the shell relies on a JavaScript `data-wsc` attribute. There are no container queries and no view transitions. Result: sheets and cards cannot adapt to their own pane width, and tab changes cut instead of morph.

**Worker (needs review).**

- AI quota: the worker returns "Daily AI generation quota reached" (`worker.js` \~212), so it is enforced server-side; confirm the key is the device or pass, not a client string.
- CORS: an allow-list of origins exists (`worker.js` 15, 263); keep it strict for the PDF proxy.
- Analytics: `schema.sql`, `migrate.sql` and `reset.sql` all ship; a reset endpoint needs an admin secret and rate limit.
- `wrangler.toml` lists the D1 database id; that is an identifier, not a secret, but keep tokens out of the repo.

**Data trust.** 1,308 courses and 1,044 papers match the numbers in the UI and `llms.txt`. In an earlier audit 39 papers failed to join by course code and 62 had an exam date of N/A; confirm the validator rejects both before each release. One programme card read "B.A. Afzal-ul-Ulama (3 subjects)" with "47 subjects" beneath it; I did not trace the count, so treat it as unverified.

## Gaps against our prototype and design system

v2 already adopted much of the prototype; seven gaps remain. "Prototype" is the artifact at version 4; "Repo" is commit f58fb5f.

| Area | Prototype | Repo | Gap |
| --- | --- | --- | --- |
| Tabs | Home, Browse, Search, Library, Me (5, all visible) | Home, Programmes, Search, Library (4); More behind header icon | Add Me as the fifth tab; drop the header icon |
| Desktop shell | Rail, list pane, detail pane at 840 px and up | Top bar; single column of content | Build the expanded layout |
| Subject page | Textbook, papers by session, assignment on one scroll | Textbook card, papers list; no assignment | Restore assignment section |
| Assignments | 77 booklets, semesters 1-4 | Removed by decision | Owner to confirm (see plan) |
| Sheets | Native dialog, drag, spring, inert background | Native dialog, drag, rubber band | Match; add Apple projection formula |
| Materials | Glass bars with reduced-transparency and more-contrast fallbacks | Glass bars, no fallbacks | Add two media queries |
| Motion | View transitions on tab change, reduced-motion safe | None | Add with a feature check |
| Touch targets | 44 px on touch, 32 px with a mouse | One control under 40 px | Find and fix; add `--sg-hit` token |
| Palette | Green with blue and amber content hues | Ivory, spruce, brass ("Malabar Archival") | Keep the repo palette; port only the contrast fixes |

The repo palette is a legitimate identity choice and reads well; I recommend keeping it. The design system specimen should then be regenerated from the repo's `tokens.css` so there is one source of truth, not two.

## Fix plan

Do the navigation and accessibility fixes first: they are small and affect every student. Effort: S under a day, M 2-4 days, L about a week.

| Priority | Action | Effort | Done when |
| --- | --- | --- | --- |
| Now | Decide on assignments: restore with a "may be outdated" flag, or keep removed and say so on the subject page | S | Decision recorded; 77 booklets reachable or a clear note shown |
| Now | Make Me the fifth tab and remove the hidden More entry | S | Every screen reachable from the visible bar |
| Now | Fix the one touch target under 40 px; add 44 px on `pointer: coarse` | S | Zero controls under 44 px on touch |
| Now | Add `prefers-reduced-transparency` and `prefers-contrast: more` blocks | S | Bars solid under both settings |
| Now | Check brass #B0771E is never body text; use `--sg-brass-ink` | S | Contrast test added to vitest |
| Next | Expanded layout: rail, list pane, detail pane at 840 px and up | L | No empty regions at 1180 px |
| Next | One navigation label set on phone and desktop | S | Same five names everywhere |
| Next | Apple projection in `dialog.ts`; view transitions with feature check | M | Flick closes a sheet by velocity; reduced motion fades |
| Next | Version label: one source for Me, `package.json` and the cache-bust query | S | A single version string on screen |
| Later | Downloads index in IndexedDB for sizes, rename, free space | M | Library shows MB per file and total |
| Later | Container queries for cards and sheets | M | Components adapt to pane width |
| Later | Pause new analytics features until two student-facing items ship | S | Next four commits touch student screens |

**Open questions for the owner**

- Were assignments removed because the files were wrong, or because they changed too often? A per-file "unverified" badge keeps the feature without the risk.
- Is the plan to keep the ivory and brass palette? I recommend yes.
- Should I port items marked Now as a patch against `src/`?

Sources: repository `researchertizar/sgou-slm-database` at commit f58fb5f, built and run locally on 9 Dec 2026; design artifacts from this session (prototype v4, design system specimen).
# Historical audit — superseded by the [Product and UX Charter](platform-specification/sgou-scholar-product-charter.md)

This review records a previous product state. Its screenshots, scores and findings are not current acceptance criteria; re-check the code and deployed experience before relying on them.
