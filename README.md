# SGOU Scholar (v2)

Offline-first, adaptive Progressive Web App (PWA) for **Sree Narayana Guru Open University (SGOU)** students, providing fast access to **1,308 SLM textbooks** and **1,044 previous year question papers** across **37 programmes** (4yr FYUG, 3yr UG, and 2yr PG).

> **Branch Architecture:**
> - `main` — Live production release branch
> - `legacy/v1` — Archived v1 multi-page site
> - `develop` (`.worktrees/v2/`) — Active v2 TypeScript + Vite PWA branch

## Key Capabilities

- **Adaptive Multi-Device Experience:**
  - **Mobile (`< 600px`):** Native-feeling bottom navigation bar, push/pop transitions, swipe-to-dismiss `<dialog>` sheets, and `44px` touch targets.
  - **Tablet (`600px–1023px`):** Persistent `76px` navigation rail, 2-column grids, and centered modal dialogs.
  - **Desktop (`>= 1024px`):** Single-row navbar, asymmetric 2-column Home bento, multi-column card grids, keyboard shortcuts (`/`, `Ctrl/Cmd+K`, `T`, `D`, `J/K`, `?`, `Esc`), and a **Desktop Reading Studio** with a docked right-hand AI Study Companion panel.
- **Subject-First Architecture:** Each subject combines its official textbook and session-grouped question papers (newest first) on one screen, while unmatched papers remain accessible under each programme's *"Other question papers"* section.
- **PDF.js Reader & Offline Cache Storage:** Virtualized PDF rendering with crisp text selection (`Copy`, `Cite`, `Search`, `Explain`), pinch/trackpad zoom, eye-comfort modes (`Normal`, `Sepia`, `Dark`, `High contrast`), and real offline downloads stored in `sgou-offline-docs`.
- **Single-Source Catalogue Pipeline:** `scripts/build_catalogue.py` generates `data/data.json` and `data/manifest.json` with validated UTF-8 and synchronized counts/versions injected into `sw.js` at build time.

## Development & Verification

For the source map, runtime/data flows, state and privacy invariants, and per-module responsibilities, see the [Developer Guide](docs/DEVELOPER_GUIDE.md).

```bash
# Build unified catalogue & sitemaps
npm run data:build

# Start local dev server
npm run dev

# Typecheck + production build (dist/)
npm run build

# Run unit, Python pipeline, and security/SEO tests
npm test

# Run Playwright cross-viewport & WCAG 2.2 AA E2E tests
npm run test:e2e
```
