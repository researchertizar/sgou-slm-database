# SGOU Scholar — Assignment Studio (Feature & UI/UX Specification)

> **Purpose:** Complete, build-ready product, UI/UX, and technical specification for adding **Assignment Studio** as a **100% offline-first, lazy-loaded add-on** inside **SGOU Scholar** (`sgou-database`).
>
> **Target audience:** Developer / AI coding agent implementing the feature inside `sgou-database`. Every screen, button label, microcopy string, state, interaction, and TypeScript contract is explicitly defined so no UI/UX guesswork is needed.

---

## Table of Contents

1. [Product Principles & UX Philosophy](#1-product-principles--ux-philosophy)
2. [Information Architecture & Entry Points](#2-information-architecture--entry-points)
3. [Complete Screen-by-Screen UI/UX Blueprint](#3-complete-screen-by-screen-uiux-blueprint)
   - [Screen A: Assignment Studio Home (`/assignments`)](#screen-a-assignment-studio-home-assignments)
   - [Screen B: Student Profile & Signature Sheet (Reusable Modal/Bottom Sheet)](#screen-b-student-profile--signature-sheet)
   - [Screen C: Assignment Editor (`/assignments/:id`) — 3-Step Flow](#screen-c-assignment-editor-assignmentsid--3-step-flow)
     - [Step 1: Details (Facing Sheet + Topic Cover)](#step-1-details-facing-sheet--topic-cover)
     - [Step 2: Pages (Import, Camera, Reorder, Rotate, One-Tap Enhance)](#step-2-pages-import-camera-reorder-rotate-one-tap-enhance)
     - [Step 3: Review & Export (Upload-Ready A4 PDF)](#step-3-review--export-upload-ready-a4-pdf)
   - [Sub-Modal D: In-App Camera Scanner Sheet](#sub-modal-d-in-app-camera-scanner-sheet)
   - [Sub-Modal E: Single-Page Full-Screen Preview & Compare Sheet](#sub-modal-e-single-page-full-screen-preview--compare-sheet)
4. [Exact Button, Label & Microcopy Inventory](#4-exact-button-label--microcopy-inventory)
5. [Responsive Layout Rules (Mobile, Tablet, Desktop)](#5-responsive-layout-rules-mobile-tablet-desktop)
6. [Accessibility, Touch & Keyboard Standards](#6-accessibility-touch--keyboard-standards)
7. [Error, Empty, Loading & Offline States](#7-error-empty-loading--offline-states)
8. [Technical Architecture (SGOU Scholar Integration)](#8-technical-architecture-sgou-scholar-integration)
9. [Data Models & TypeScript Interfaces](#9-data-models--typescript-interfaces)
10. [Facing Sheet Template Registry (4 Variants: 3 Theory + 1 Practical)](#10-facing-sheet-template-registry-4-variants-3-theory--1-practical)
11. [Opt-In One-Tap Scan Enhancement Spec](#11-opt-in-one-tap-scan-enhancement-spec)
12. [A4 PDF Generation & Naming Spec](#12-a4-pdf-generation--naming-spec)
13. [Security, CSP, Service Worker & Permissions Updates](#13-security-csp-service-worker--permissions-updates)
14. [Testing & Acceptance Checklist](#14-testing--acceptance-checklist)
15. [Recommended Implementation Order](#15-recommended-implementation-order)

---

## 1. Product Principles & UX Philosophy

Every UI decision in Assignment Studio follows **6 strict rules**:

1. **One primary action per screen.** Each step has **exactly one** prominent filled CTA button (e.g., `Next: Add Pages →`, `Next: Review & Export →`, `Download PDF`). Everything else is secondary/outlined or ghost/icon-only.
2. **Never make students retype what SGOU Scholar already knows.** Course code, course title, programme, and semester auto-fill from the SGOU Scholar catalogue (`src/data/client.ts`) and saved onboarding state (`src/state/store.ts`). Student profile + signature are entered **once** and reused across every assignment.
3. **Enhancement is opt-in & non-destructive.** Uploaded photos and PDFs stay untouched by default (`useEnhanced: false`). One tap toggles **Enhance Scan**; another tap reverts to **Original**. The original blob is never overwritten.
4. **Progressive disclosure — hide complexity until needed.**
   - Don't dump all settings on one giant scrolling form.
   - Use a clear 3-step stepper: **`1. Details`** → **`2. Pages`** → **`3. Export`**.
   - Keep rare controls (delete draft, manual custom course, duplicate page) tucked inside overflow menus (`⋮`) or contextual sheets.
5. **100% offline-first & private by design.** Zero server uploads. Communicate this calmly with a small inline trust badge: *"Offline & private — stays on your device."*
6. **Match SGOU Scholar's existing design system.** Reuse CSS variables from `src/styles/tokens.css`, native `<dialog>` sheets from `src/ui/dialog.ts`, SVG icons from `src/ui/icons.ts`, `showSnack()` toasts from `src/ui/shell.ts`, and Light / Dark / Sepia themes automatically.

---

## 2. Information Architecture & Entry Points

Keep SGOU Scholar's **5-tab bottom navigation bar untouched** (`Home`, `Programmes`, `Search`, `Library`, `Settings`). Crowding a mobile bottom bar with 6 tabs hurts usability.

### Where Users Discover Assignment Studio
| Location | UI Element | Action |
|---|---|---|
| **Home screen** (`/`) | Compact bento card: **Assignment Studio** — *"Turn handwritten pages into upload-ready PDFs"* + `Open →` | Navigates to `/assignments` |
| **Subject screen** (`/subject/...`) | Secondary pill button in hero actions: **`Create Assignment PDF`** | Creates/opens a draft pre-filled with that subject's `courseCode`, `courseTitle`, `programme`, and `semester` |
| **Library screen** (`/library`) | Quick-access banner / row at top: **Assignments** *(shows draft count, e.g., `3 drafts`)* | Navigates to `/assignments` |
| **Settings screen** (`/me`) | Row under *Study Tools*: **Assignment Profile & Signature** | Opens Screen B (Student Profile & Signature Sheet) |

### Routes to Add (`src/router/routes.ts`)
- `/assignments` → `{ name: 'assignments' }` (Screen A: Studio Home)
- `/assignments/:id` → `{ name: 'assignmentEditor', id: string }` (Screen C: 3-step Editor)

---

## 3. Complete Screen-by-Screen UI/UX Blueprint

### Screen A: Assignment Studio Home (`/assignments`)

**Goal:** Let returning students jump straight back into their drafts or start a new assignment in 1 tap. Let first-time students immediately understand what the tool does.

#### Mobile Layout (`< 600px`)
```text
┌────────────────────────────────────┐
│ ←  Assignment Studio        [👤]   │  Top bar (Profile icon opens Sheet B)
├────────────────────────────────────┤
│ ┌────────────────────────────────┐ │
│ │ Profile ready                  │ │  Compact status card (amber if missing
│ │ AHAMMED YASEEN S · 24XBCA00012 │ │  signature/name; green dot when ready)
│ │ Signature saved ✓    [Edit]    │ │
│ └────────────────────────────────┘ │
│                                    │
│ YOUR ASSIGNMENTS (3)               │
│ ┌────────────────────────────────┐ │
│ │ Digital Marketing              │ │
│ │ B21CA22DE · Set 1 · Form I     │ │
│ │ 8 pages · Updated 2m ago   [⋮] │ │  Tap card → opens Editor
│ └────────────────────────────────┘ │  ⋮ menu: Rename, Duplicate, Delete
│ ┌────────────────────────────────┐ │
│ │ Introduction to Info Security  │ │
│ │ B21CA11DE · Set 2 · Form II    │ │
│ │ 9 pages · Ready to export  [⋮] │ │
│ └────────────────────────────────┘ │
│                                    │
│   Offline & private · On device    │
├────────────────────────────────────┤
│       [ + New Assignment ]         │  Sticky bottom Primary CTA (52px height)
└────────────────────────────────────┘
```

#### Desktop Layout (`>= 1024px`)
- Two-column header row: left = title + subtitle + offline trust badge; right = **`[Edit Profile]`** (secondary) + **`[+ New Assignment]`** (primary).
- Drafts displayed as a **2–3 column card grid** (`gap: 16px`, max container `1120px`).

#### Draft Card Anatomy (Maximum 3 lines of text!)
1. **Line 1:** Course Title (bold, 1 line truncated with ellipsis) + `⋮` overflow button (`44×44px` tap target).
2. **Line 2:** `Course Code · Set / Form Label` (muted secondary text).
3. **Line 3:** Status pill (`Needs details` / `No pages` / `Ready`) + `X pages` + relative timestamp (`Just now`, `2h ago`, `Dec 29`).

---

### Screen B: Student Profile & Signature Sheet

Uses SGOU Scholar's native `<dialog>` bottom sheet on mobile (`max-height: 90dvh`) and centered modal on tablet/desktop (`max-width: 520px`).

**Goal:** Fill once, auto-apply to **every** assignment facing sheet.

```text
┌────────────────────────────────────┐
│ Student Profile & Signature   [✕]  │
├────────────────────────────────────┤
│ Name of the Candidate *            │
│ [ AHAMMED YASEEN S               ] │  Auto-uppercases on blur (optional toggle)
│                                    │
│ Enrollment Number *                │
│ [ 24XBCA00012                    ] │
│                                    │
│ Programme *                        │
│ [ Bachelor of Computer Applic... ] │  Pre-filled from SGOU Scholar onboarding
│                                    │
│ Semester *                         │
│ [ Fifth Semester              ▾  ] │
│                                    │
│ Learner Support Centre *           │
│ [ JDT Islam College of Arts &... ] │
│                                    │
│ Signature *                        │
│ ┌────────────────────────────────┐ │
│ │   ( [Upload Photo] | [Draw] )  │ │  Segmented control (2 tabs)
│ │                                │ │
│ │     ┌────────────────────┐     │ │  Preview on crisp white card with
│ │     │    ~~signature~~   │     │ │  background automatically removed
│ │     └────────────────────┘     │ │
│ │   [Remove]     [Re-clean]      │ │
│ └────────────────────────────────┘ │
│                                    │
│ Default Submission Date            │
│ [ 22/12/2026 ]  (Defaults to today)│
├────────────────────────────────────┤
│           [ Save Profile ]         │  Full-width Primary CTA
└────────────────────────────────────┘
```

#### UX Details for Signature
- **Tab 1 — `Upload Photo`:** Accepts `image/*`. Automatically runs background-removal alpha matting (`scan-enhance.ts`) so the signature appears as clean dark ink with transparent background — **no gray paper box**. Show a simple slider *"Cleanup strength"* (`Light` / `Normal` / `Strong`) only after an image is uploaded.
- **Tab 2 — `Draw`:** Smooth pressure-friendly HTML5 canvas (`height: 160px`, dashed baseline guide, **`Clear`** button, **`Use Black`** / **`Use Blue Ink`** dot selector).
- **Never block saving a draft** if the profile is incomplete — only gently warn on Step 3 (`Export`) with a one-tap **`Complete Profile`** button that opens this sheet.

---

### Screen C: Assignment Editor (`/assignments/:id`) — 3-Step Flow

#### Persistent Top Header + Stepper (All 3 Steps)
```text
┌────────────────────────────────────┐
│ ←  B21CA22DE · Set 1    [Saved ✓]  │  Auto-saves silently to IndexedDB
├────────────────────────────────────┤
│  (1) Details ─── (2) Pages ─── (3) Export  │  Tappable stepper bar
└────────────────────────────────────┘
```
- **Users can tap any step at any time** (non-blocking navigation) — no annoying forced wizard locks.
- Auto-save indicator shows `Saving…` → `Saved ✓` subtly in top-right; zero "Save Draft" button clutter.

---

#### Step 1: Details (Facing Sheet + Topic Cover)

**Goal:** Choose the right official facing sheet, pick the course, and configure Page 2 (Topic Cover).

```text
┌────────────────────────────────────┐
│ 1. FACING SHEET TYPE               │
│ ┌──────────────┐ ┌──────────────┐  │
│ │ Theory       │ │ Theory       │  │  2×2 visual card selector
│ │ Form I       │ │ Form II      │  │  Selected card: accent border + ✓
│ │ (Descriptive)│ │ (Analytical) │  │
│ └──────────────┘ └──────────────┘  │
│ ┌──────────────┐ ┌──────────────┐  │
│ │ Theory       │ │ Practical    │  │
│ │ Form III     │ │ Paper / Lab  │  │
│ │ (Variant 3)  │ │ (BCA/MCA...) │  │
│ └──────────────┘ └──────────────┘  │
│                                    │
│ 2. COURSE DETAILS                  │
│ [ 🔍 Search course code or title ] │  Pulls from SGOU Scholar catalogue
│                                    │
│ Course Code *                      │
│ [ B21CA22DE                      ] │
│ Course Title *                     │
│ [ DIGITAL MARKETING              ] │
│ Set / Part Label                   │
│ [ SET 1 – Descriptive         ▾  ] │  Presets change based on template!
│ Submission Date                    │
│ [ 22/12/2026 ]                     │
│                                    │
│ 3. TOPIC COVER PAGE (Page 2)       │
│ Include Topic Cover Page    [ON ◉] │  Toggle switch (ON by default)
│ Question / Topic Prompt            │
│ ┌────────────────────────────────┐ │
│ │ 1. Define Digital Marketing... │ │  Auto-wraps cleanly on Page 2
│ │                                │ │
│ └────────────────────────────────┘ │
│                                    │
│ ▸ Student info overrides (optional)│  Collapsed accordion (uses Profile)
├────────────────────────────────────┤
│       [ Next: Add Pages → ]        │  Sticky bottom Primary CTA
└────────────────────────────────────┘
```

#### UX Smart Defaults
- Choosing **Theory Form I** automatically sets Set Label to `SET 1 – Descriptive`.
- Choosing **Theory Form II** automatically sets Set Label to `SET 2 – Analytical`.
- Choosing **Theory Form III** automatically sets the corresponding Set 3 label (configured once the Form III PDF is supplied).
- Choosing **Practical Paper** changes Set Label presets to `Part A`, `Part B`, `Lab Record`, or custom, and displays only any extra fields required by the practical facing sheet PDF (e.g., `Batch` / `Record Title`).
- **Tapping a course** from search fills both `Course Code` and `Course Title` cleanly. Users can also type manually if a course isn't in the catalogue yet.

---

#### Step 2: Pages (Import, Camera, Reorder, Rotate, One-Tap Enhance)

**Goal:** The heart of the app. Make adding, ordering, fixing, and optionally enhancing handwritten pages feel effortless — like a modern native mobile scanner.

```text
┌────────────────────────────────────┐
│  [📷 Camera]  [🖼 Photos]  [📄 PDF] │  3 equal-width Add buttons (48px tall)
├────────────────────────────────────┤
│  8 pages              [✨ Enhance All] │  Secondary toggle button (opt-in!)
│  Tip: Drag to reorder · Tap to zoom│  Muted helper line (dismissible)
│                                    │
│  ┌──────────────┐ ┌──────────────┐ │
│  │ ①  [Orig]    │ │ ②  [✨ Enh]  │ │  2-col grid (mobile) / 4-col (desktop)
│  │              │ │              │ │  Page badge in top-left (PDF page #:
│  │  (thumbnail) │ │  (thumbnail) │ │  e.g. shows "p.3", "p.4" counting
│  │              │ │              │ │  facing sheet + cover!)
│  │ [↻] [✨] [⋮] │ │ [↻] [↩] [⋮]  │ │  3 clean icon actions per card
│  └──────────────┘ └──────────────┘ │
│  ┌──────────────┐ ┌──────────────┐ │
│  │ ③            │ │ ④            │ │
│  │  (thumbnail) │ │  (thumbnail) │ │
│  │ [↻] [✨] [⋮] │ │ [↻] [↩] [⋮]  │ │
│  └──────────────┘ └──────────────┘ │
├────────────────────────────────────┤
│ [← Details] [Next: Review & Export →] │ Sticky bottom bar (Secondary + Primary)
└────────────────────────────────────┘
```

#### Critical UX Decisions on Step 2 (Why This Works So Well)
1. **Only 3 buttons per page card** (no cluttered toolbar!):
   - **`[↻]` Rotate 90° CW** — instant visual feedback (cycles `0 → 90 → 180 → 270`).
   - **`[✨]` Enhance / `[↩]` Revert** — **one-tap toggle!** Off by default. When tapped the first time, runs the scan-enhancement worker and shows a subtle spinner right on the card (`Enhancing…`). Tapping again instantly swaps back to Original with zero delay (both blobs stay cached in IndexedDB).
   - **`[⋮]` More menu** — contains:
     - `Preview / Compare` *(opens Sub-Modal E)*
     - `Move earlier (←)` *(keyboard/accessibility alternative to drag)*
     - `Move later (→)`
     - `Rotate left (↺)`
     - `Duplicate page`
     - `Delete page` *(destructive red text, triggers **Undo snackbar** for 5 seconds instead of an annoying confirmation dialog!)*
2. **Real-time PDF Page Numbering:** Show small badge `p.3`, `p.4`, ... on handwritten pages when Facing Sheet (p.1) and Topic Cover (p.2) are enabled, so the student immediately sees the exact final PDF sequence!
3. **Drag-and-drop that actually works on phones:**
   - Use pointer-based drag-and-drop with a long-press trigger (`~180ms`) on touch devices so normal vertical scrolling **never accidentally drags a page**.
   - While dragging, lift the card slightly (`scale(1.04)`, elevated shadow) and show a clear drop indicator gap.
   - Always keep `Move earlier` / `Move later` in `⋮` for keyboard & screen-reader users.
4. **Opt-in `Enhance All` button:**
   - Located cleanly above the grid.
   - Runs enhancement sequentially in a Web Worker with a compact progress bar (`Enhancing 3 of 8…` + `Cancel`).
   - If all pages are already enhanced, button label flips to **`Revert All to Original`**.
   - **Important:** Do NOT auto-enhance on import — respect the user's original photo/PDF by default.
5. **Importing Existing PDFs:**
   - Automatically splits multi-page PDFs into individual editable page cards using SGOU Scholar's bundled `pdfjs/`.
   - Shows inline progress snackbar: `Importing PDF (4/8 pages)…`.
   - Each extracted page behaves identically to a photo: reorderable, rotatable, deletable, and enhanceable.

---

#### Step 3: Review & Export (Upload-Ready A4 PDF)

**Goal:** Give the student 100% confidence before they hit Download/Upload. Zero surprises.

```text
┌────────────────────────────────────┐
│  READY CHECKLIST                   │
│  ✅ Facing Sheet: Theory Form I    │  Green check when valid
│  ✅ Student Profile & Signature    │  Or amber ⚠️ with [Fix] link
│  ✅ Topic Cover Page (Page 2)      │  Or muted "Skipped"
│  ✅ 8 Handwritten Pages (2 enhanced)│
├────────────────────────────────────┤
│  MINI PAGE STRIP (10 pages total)  │  Horizontal scrollable thumbnails:
│  [Form] [Topic] [p.3] [p.4] [p.5]… │  Tap any thumbnail → preview
│                                    │
│  PDF Filename                      │
│  [ B21CA22DE - Digital Marketing   │
│    - Set 1.pdf                  ]  │  Editable; auto-formatted formally
│                                    │
│  Quality / File Size               │
│  (•) Balanced (recommended · ~3MB) │  Radio selector for JPEG quality
│  ( ) Small (for <5MB portals)      │  (72% / 55% / 90%)
│  ( ) High (best for printing)      │
├────────────────────────────────────┤
│  [ Preview PDF ]   [ Share ]       │  2 secondary buttons
│        [ ⬇ Download PDF ]          │  Full-width Primary CTA
└────────────────────────────────────┘
```

#### Post-Export Feedback
- On success, show a clean snackbar: `Downloaded B21CA22DE - Digital Marketing - Set 1.pdf (2.8 MB)`.
- Keep **`Preview PDF`** wired directly into **SGOU Scholar's existing PDF.js reader** (`src/reader/reader-view.ts`) using an in-memory `blob:` URL so students can scroll through the exact finished PDF inside the app!
- **`Share`** uses the native **Web Share API** (`navigator.share({ files: [file] })`) on mobile so they can send straight to WhatsApp, Google Drive, or Files. Hide the `Share` button automatically on browsers that don't support sharing files.

---

### Sub-Modal D: In-App Camera Scanner Sheet

Full-screen dark viewfinder modal (`background: #000`, safe-area padding for notched phones).

```text
┌────────────────────────────────────┐
│ [✕]          Camera        [⚡Auto] │  Close + Flash toggle (if supported)
│                                    │
│   ┌────────────────────────────┐   │
│   │                            │   │  Live video stream
│   │   Subtle A4 guide frame    │   │  (thin dashed white border)
│   │   (helps align notebook)   │   │
│   │                            │   │
│   └────────────────────────────┘   │
│                                    │
│  [thumb 3]     ( ● )     [Done (3)]│  Last shot preview · Shutter · Finish
└────────────────────────────────────┘
```
- **Multi-shot rapid capture:** Taking a photo does **NOT** close the camera! Students can snap all 8 notebook pages smoothly, see the counter climb (`Done (1)` → `Done (8)`), and tap `Done` once.
- **Fallback:** If `navigator.mediaDevices.getUserMedia` is denied or unavailable, automatically trigger `<input type="file" accept="image/*" capture="environment">` with a calm snackbar: *"Using your phone camera app."*

---

### Sub-Modal E: Single-Page Full-Screen Preview & Compare Sheet

Opens when tapping a page thumbnail on Step 2 or Step 3.

```text
┌────────────────────────────────────┐
│ ←  Page 3 of 10            [Done]  │
├────────────────────────────────────┤
│                                    │
│      (Full-resolution zoomable     │  Pinch/double-tap zoom
│       image preview of page)       │
│                                    │
│       ( Original | Enhanced )      │  Segmented toggle (instant A/B compare!)
├────────────────────────────────────┤
│ [↺ Left] [↻ Right] [✨ Enhance] [🗑]│  4 icon-with-label actions
└────────────────────────────────────┘
```
- If the page isn't enhanced yet, tapping **`Enhanced`** in the segmented toggle triggers the one-tap enhance automatically and displays the result right there so the student can visually inspect *before* deciding to keep it.

---

## 4. Exact Button, Label & Microcopy Inventory

Use these exact strings consistently across the UI (avoid synonym drift like "Export" vs "Build" vs "Compile"):

| Context | Exact Label | Style |
|---|---|---|
| Primary CTA (Studio Home) | `+ New Assignment` | Filled primary, sticky bottom on mobile |
| Primary CTA (Profile Sheet) | `Save Profile` | Filled primary |
| Primary CTA (Step 1) | `Next: Add Pages →` | Filled primary |
| Primary CTA (Step 2) | `Next: Review & Export →` | Filled primary |
| Primary CTA (Step 3) | `Download PDF` | Filled primary |
| Secondary CTA (Step 3) | `Preview PDF` | Outlined secondary |
| Secondary CTA (Step 3, mobile) | `Share` | Outlined secondary |
| Add source buttons (Step 2) | `Camera`, `Photos`, `PDF` | Tonal icon+label buttons |
| Bulk enhance button (Step 2) | `Enhance All` / `Revert All` | Tonal secondary |
| Per-page enhance toggle | `Enhance` (`✨`) / `Original` (`↩`) | Icon button / pill badge |
| Delete undo toast | `Page removed.` + **`Undo`** | Snackbar (`5000ms`) |
| Auto-save indicator | `Saving…` / `Saved ✓` | Muted caption |
| Offline trust line | `Offline & private — stays on your device.` | Muted caption |

---

## 5. Responsive Layout Rules (Mobile, Tablet, Desktop)

Reuse SGOU Scholar's exact breakpoints from `computeWindowClass()` in `src/ui/shell.ts`:

| Breakpoint | Window Class | Studio Home Grid | Step 2 Pages Grid | Navigation / Action Bar |
|---|---|---|---|---|
| `< 600px` | `compact` (Mobile) | 1 column list | **2 columns** | Sticky bottom bar (`padding-bottom: env(safe-area-inset-bottom)`) |
| `600–1023px` | `medium` (Tablet) | 2 columns | **3 columns** | Persistent `76px` left rail + sticky bottom action bar |
| `>= 1024px` | `expanded` (Desktop) | 3 columns | **4 columns** | Standard top navbar + inline bottom action bar (`max-width: 1120px`) |

---

## 6. Accessibility, Touch & Keyboard Standards

Target **WCAG 2.2 AA** (matching SGOU Scholar's Playwright `@axe-core/playwright` checks):

- **Minimum touch target:** Every button, icon button, and `⋮` menu trigger must be at least **`44×44px`**.
- **Color contrast:** ≥ `4.5:1` for text, ≥ `3:1` for active borders and UI icons in Light, Dark, and Sepia themes.
- **No drag-only actions:** Every drag-and-drop reorder must also be reachable via `⋮` → `Move earlier` / `Move later` (and keyboard `ArrowLeft` / `ArrowRight` while card is focused).
- **Screen reader labels:**
  - Icon-only page buttons must have descriptive `aria-label`s, e.g., `aria-label="Rotate page 3 clockwise"`, `aria-label="Enhance scan quality for page 3"`.
  - Announce page reorders, imports, enhancements, and export completion via SGOU Scholar's existing `#a11yAnnouncer` live region.
- **Focus management:** When opening/closing `<dialog>` sheets, trap focus inside and restore focus to the trigger button on close (already handled by `src/ui/dialog.ts`).

---

## 7. Error, Empty, Loading & Offline States

| State | What the User Sees | Recovery Action |
|---|---|---|
| **No drafts yet** (Studio Home) | Friendly illustration icon + `"No assignments yet"` + `"Create your first upload-ready SGOU assignment PDF in under 2 minutes."` | `[+ New Assignment]` |
| **No pages added yet** (Step 2) | Dashed dropzone card: `"Add your handwritten pages"` + `"Snap photos now, pick from gallery, or import an existing PDF."` | `[Camera]` `[Photos]` `[PDF]` |
| **Missing profile on Step 3** | Amber warning row in checklist: `⚠️ Add your Name, Enrollment No. & Signature` | `[Fix]` (opens Profile Sheet) |
| **Camera permission denied** | Calm snackbar: `"Camera access blocked — opening phone camera instead."` | Auto-falls back to `<input capture="environment">` |
| **Corrupt / password-protected PDF** | Inline snackbar: `"Couldn't read this PDF (it may be password-protected or damaged)."` | Keep existing pages intact |
| **Unsupported image (e.g. HEIC on older Android)** | `"This image format isn't supported here. Try JPEG or PNG."` | Skip bad file, import the rest |
| **Low IndexedDB storage quota** | Banner warning: `"Device storage is almost full. Delete old exported drafts to free space."` | Link to delete old drafts |
| **App goes offline** | Everything continues to work seamlessly (templates, `pdf-lib`, `pdfjs`, IndexedDB, camera, export). **Zero network error popups.** | None needed! |

---

## 8. Technical Architecture (SGOU Scholar Integration)

### Zero Impact on Existing Startup
All code lives under a new lazy-loaded folder **`src/assignment/`** inside `sgou-database`:

```text
sgou-database/
├── assets/
│   └── assignments/                  # Official facing-sheet vector PDFs (precached by sw.js)
│       ├── theory-form-1.pdf         # Form I (Descriptive)
│       ├── theory-form-2.pdf         # Form II (Analytical)
│       ├── theory-form-3.pdf         # Theory Variant 3 (to be supplied)
│       └── practical-paper.pdf       # Practical / Lab facing sheet (BCA/MCA, to be supplied)
├── src/
│   ├── assignment/                   # LAZY-LOADED CHUNK (only fetched on /assignments*)
│   │   ├── types.ts                  # Data models & interfaces
│   │   ├── facing-templates.ts       # Declarative coordinate map for all 4 templates
│   │   ├── drafts-db.ts              # IndexedDB wrapper (sgou-assignments-v1)
│   │   ├── capture.ts                # File picker, PDF.js splitter, camera capture
│   │   ├── scan-enhance.ts           # Main-thread API + signature alpha-matting
│   │   ├── scan-enhance.worker.ts    # OffscreenCanvas illumination normalization worker
│   │   ├── pdf-builder.ts            # pdf-lib A4 PDF assembly + download + Web Share
│   │   └── studio-view.ts            # Screens A/B/C + sub-modals D/E + event bindings
│   ├── router/routes.ts              # +2 routes: assignments, assignmentEditor
│   ├── screens/home.ts               # +compact Assignment Studio entry card
│   ├── screens/library.ts            # +Assignments quick row
│   ├── screens/subject.ts            # +"Create Assignment PDF" button
│   ├── screens/me.ts                 # +"Assignment Profile & Signature" row
│   └── main.ts                       # Dynamic import wiring for /assignments*
└── tests/
    ├── unit/assignment/              # Vitest unit tests
    └── e2e/assignment-studio.spec.ts # Playwright offline + a11y E2E tests
```

---

## 9. Data Models & TypeScript Interfaces

```ts
export type FacingTemplateId =
  | 'theory-form-1'
  | 'theory-form-2'
  | 'theory-form-3'
  | 'practical';

export type PageRotation = 0 | 90 | 180 | 270;

export type ExportQuality = 'small' | 'balanced' | 'high';

export interface StudentAssignmentProfile {
  name: string;
  enrollmentNo: string;
  programme: string;
  semester: string;
  centre: string;
  defaultSubmissionDate: string; // DD/MM/YYYY
  signatureMimeType?: 'image/png';
  updatedAt: number;
}

export interface AssignmentPage {
  id: string;
  kind: 'image' | 'pdf-page';
  sourceFileName: string;
  rotation: PageRotation;
  width: number;
  height: number;
  useEnhanced: boolean;          // ALWAYS defaults to false (opt-in!)
  hasEnhancedBlob: boolean;      // Blob stored in IndexedDB under key `${id}:enhanced`
  createdAt: number;
}

export interface AssignmentDraft {
  id: string;
  templateId: FacingTemplateId;
  courseCode: string;
  courseTitle: string;
  setLabel: string;              // e.g. "SET 1 – Descriptive"
  submissionDate: string;        // DD/MM/YYYY
  includeTopicCover: boolean;    // default true
  topicPrompt: string;           // rendered on Page 2
  extraFields?: Record<string, string>; // e.g. practical-only fields (batch, recordTitle)
  profileOverride?: Partial<StudentAssignmentProfile>;
  exportQuality: ExportQuality;  // default 'balanced'
  pageOrder: string[];           // ordered array of AssignmentPage.id
  updatedAt: number;
}
```

### IndexedDB Schema (`sgou-assignments-v1`)
| Object Store | Key | Value |
|---|---|---|
| `profile` | `'default'` | `StudentAssignmentProfile` |
| `profileAssets` | `'signature'` | Transparent PNG `Blob` |
| `drafts` | `draft.id` | `AssignmentDraft` |
| `pages` | `page.id` | `AssignmentPage` metadata |
| `pageBlobs` | `${page.id}:original` / `${page.id}:enhanced` / `${page.id}:thumb` | `Blob` |

> **Why separate `pageBlobs` from `pages`?** So rendering lists and saving reorders/rotations never reads or rewrites megabytes of image data.

---

## 10. Facing Sheet Template Registry (4 Variants: 3 Theory + 1 Practical)

All 4 facing sheets are driven by **one declarative config file** (`src/assignment/facing-templates.ts`). Adding or updating a university form never requires rewriting UI or PDF code.

```ts
export interface FieldPlacement {
  x: number;          // PDF points from left edge
  y: number;          // PDF points from bottom edge (pdf-lib coordinate system)
  maxWidth: number;   // Auto-shrinks font size if text exceeds this width
  fontSize: number;   // Default 10 pt
  bold?: boolean;
}

export interface FacingTemplateConfig {
  id: FacingTemplateId;
  label: string;                // Card title on Step 1
  subtitle: string;             // Card subtitle
  pdfAssetPath: string;         // e.g. '/assets/assignments/theory-form-1.pdf'
  sourcePageIndex: number;      // 0-based page inside multi-page template PDF
  defaultSetLabel: string;      // Auto-filled when selected
  setLabelPresets: string[];
  fields: {
    name: FieldPlacement;
    enrollmentNo: FieldPlacement;
    programme: FieldPlacement;
    semester: FieldPlacement;
    courseCode: FieldPlacement;
    courseTitle: FieldPlacement;
    centre: FieldPlacement;
  };
  extraFields?: Array<{
    key: string;
    label: string;
    placeholder: string;
    placement: FieldPlacement;
  }>;
  signatureRect: { x: number; y: number; width: number; height: number };
  dateOrigin: { x: number; y: number; fontSize: number };
}
```

> **Note on `y` coordinate alignment:** In `pdf-lib`, `y = 0` is the **bottom** of the page (whereas PyMuPDF uses top-down). When measuring coordinates from new facing-sheet PDFs (`theory-form-3.pdf`, `practical-paper.pdf`), always convert with `y_pdflib = pageHeight - y_baseline_from_top`. Align every text field to `colon_x0 + 10.0 pt` for a razor-straight vertical left edge.

---

## 11. Opt-In One-Tap Scan Enhancement Spec

Runs inside `scan-enhance.worker.ts` using pure TypeScript + `OffscreenCanvas` (**zero OpenCV.js WASM bloat**).

### Mode A: Document Scan Enhance (for shadowed/dim notebook pages)
1. **Downscale** to `25%` width/height for fast background estimation (~25ms on mobile).
2. **Morphological Close** (ellipse kernel `~15px` at 25% scale) to erase handwriting strokes and isolate the paper/shadow surface.
3. **Edge-preserving smooth** (median filter + bilateral pass or separable blur) so sharp diagonal shadows are modeled accurately without halos.
4. **Upscale background & divide:** `norm = min(1.2, pixelGray / localBg)` — flattens shadows to uniform bright paper.
5. **Levels stretch & gamma:**
   - `whitePt = min(0.92, p50 * 0.94)`
   - `blackPt = 0.50`
   - `out = pow(clamp((norm - blackPt) / (whitePt - blackPt), 0, 1), 1.45)`
6. **Light 3×3 unsharp mask** (`amount = 0.45`) for crisp pen edges.
7. **Snap near-white grain** (`>= 235 → 255`) so the output prints/views cleanly like CamScanner / OKEN Scanner without watermarks.
8. Save as `Blob` under `${page.id}:enhanced` and set `useEnhanced = true`.

### Mode B: Signature Background Removal
1. Same local background normalization on RGB channels.
2. Compute ink strength `max(1 - min(normR, normG, normB), 1 - normGray)`.
3. Smooth alpha ramp: `< 0.36 → alpha 0` (transparent), `> 0.58 → alpha 255` (solid dark blue-black ink).
4. Filter small paper-grain noise blobs.
5. Auto-crop tightly to non-transparent bounding box with `12px` transparent padding.

---

## 12. A4 PDF Generation & Naming Spec

Implemented with `pdf-lib` (`src/assignment/pdf-builder.ts`).

1. **Page Dimensions:** Every output page is strictly **A4 Portrait** (`595.276 × 841.890 pt`, `rotation = 0`).
2. **Page 1 — Facing Sheet:** Load official vector PDF bytes from `/assets/assignments/*.pdf`, copy `sourcePageIndex`, draw student & course fields (`Helvetica`, auto-shrunk if wider than `maxWidth`), draw transparent signature PNG (`signatureRect`, aspect-preserved), draw bold submission date (`HelveticaBold`, `10.5 pt`).
3. **Page 2 — Topic Cover (when `includeTopicCover === true`):** Crisp vector A4 page:
   - `ASSIGNMENT` (`HelveticaBold`, `36 pt`, centered, `155 pt` from top)
   - Course Title (`TimesRomanBold`, `14.5 pt`, uppercase, centered, `235 pt` from top)
   - Set Label (`TimesRomanBold`, `13.5 pt`, centered, `280 pt` from top)
   - `TOPIC` (`HelveticaBold`, `13.5 pt`, centered, `335 pt` from top)
   - Wrapped question prompt (`TimesRomanBold`, `12.5 pt`, line-height `20 pt`, centered inside `455 pt` width, starting `365 pt` from top; supports multiple paragraphs separated by blank lines).
4. **Pages 3–N — Content Pages:** For each page ID in `draft.pageOrder`:
   - Pick `enhancedBlob` **only if** `useEnhanced === true && hasEnhancedBlob`, otherwise `originalBlob`.
   - Apply `rotation` (`0 | 90 | 180 | 270`) cleanly via canvas normalization before embedding as JPEG using selected `exportQuality`:
     - `small`: max edge `1600px`, JPEG quality `0.58` (ideal for strict portal upload limits like `< 5 MB`)
     - `balanced` *(default)*: max edge `2000px`, JPEG quality `0.76`
     - `high`: max edge `2480px`, JPEG quality `0.90`
   - Center proportionally inside the A4 portrait page (`fit: contain`) with crisp white background.
5. **Default Export Filename:**
   - Sanitize illegal filesystem chars (`\/:*?"<>|`) and format as:
     `${courseCode} - ${titleCase(courseTitle)} - ${shortSetLabel}.pdf`
   - Example: `B21CA22DE - Digital Marketing - Set 1.pdf`

---

## 13. Security, CSP, Service Worker & Permissions Updates

| File in `sgou-database` | Required Change | Why |
|---|---|---|
| `package.json` | Add `"pdf-lib": "^1.17.1"` | Only new runtime dependency; pure JS, zero WASM, lazy-loaded |
| `vercel.json` | Change `Permissions-Policy` from `camera=()` → `camera=(self)` | Allows live in-app camera scanning (CSP remains strict — no `unsafe-eval`, no external calls) |
| `vite.config.mts` | Ensure `assets/assignments/` is copied to `dist/assets/assignments/` | Already covered if inside `STATIC_DIRS = ['assets', ...]` — verify during build |
| `sw.js` | Add `/assets/assignments/*.pdf` to precache list | Ensures all 4 facing sheets work 100% offline immediately after first load |

---

## 14. Testing & Acceptance Checklist

### Automated Tests
- **Unit (`tests/unit/assignment/`):**
  - `facing-templates.test.ts` — all 4 templates have valid bounds and auto-shrink protects long names/centres.
  - `pdf-builder.test.ts` — produces valid multi-page A4 PDFs with exact page counts, upright `595×842 pt` pages, rotation baked in, formal filename sanitization.
  - `scan-enhance.test.ts` — verifies shadowed pixels brighten toward white, dark ink stays readable, and original blobs remain untouched.
  - `routes.test.ts` — `/assignments` and `/assignments/:id` parse/serialize cleanly alongside all existing routes.
- **Regression (`sgou-database`):**
  - `npm run build` (TypeScript strict check + Vite code-split verification)
  - `npm test` (including `tests/csp_hardening.test.js`)
- **E2E (`tests/e2e/assignment-studio.spec.ts`):**
  - Offline airplane-mode test: load → go offline → create draft → fill profile & drawn signature → import photos → reorder → enhance 1 page → revert/re-enhance → export valid PDF.
  - Mobile (`390×844`) & desktop (`1280×800`) Axe accessibility audit (WCAG 2.2 AA, 0 critical violations).

### Manual QA (Before Release)
- [ ] All 4 facing-sheet PDFs checked visually at 100% zoom — zero text clipping, razor-straight colon alignment, crisp transparent signature + date.
- [ ] Tested on a real Android phone installed as PWA with **Airplane Mode ON**.
- [ ] Touch drag-and-drop feels natural without fighting vertical page scrolling.
- [ ] Exported PDF opens cleanly inside SGOU Scholar's own PDF.js reader and uploads without errors to the SGOU portal.

---

## 15. Recommended Implementation Order

Build in **6 clean, independently testable milestones**:

1. **Milestone 1 — Assets & Facing Sheet Registry:** Collect the remaining 2 facing-sheet PDFs (Theory Form III + Practical Paper), measure coordinates, create `assets/assignments/*.pdf` and `src/assignment/facing-templates.ts`.
2. **Milestone 2 — Data Layer & Routing:** Add `types.ts`, `drafts-db.ts` (IndexedDB), routes in `src/router/routes.ts`, and lazy-load hook in `src/main.ts`.
3. **Milestone 3 — Student Profile & Signature Sheet:** Build Screen B (Profile form + Upload auto-clean + Draw pad).
4. **Milestone 4 — Assignment Editor (Steps 1 & 2) + Camera/PDF Capture:** Build Details step (course picker + topic cover), Pages grid, drag-reorder, rotate, PDF splitting via `pdfjs/`, and live Camera sheet.
5. **Milestone 5 — Opt-In Scan Enhancement Worker & PDF Export (Step 3):** Build `scan-enhance.worker.ts`, A/B Compare sheet, `pdf-builder.ts` (`pdf-lib`), Preview in existing reader, Download + Web Share API.
6. **Milestone 6 — Entry Points, Offline SW & QA:** Wire Home/Library/Subject/Settings links, update `sw.js` & `vercel.json`, add Vitest + Playwright offline/a11y tests.
