# SGOU Scholar Product and UX Charter

**Status:** maintained product reference  
**Updated:** 2026-12-11  
**Owner:** SGOU Scholar maintainers

This document is the working source of truth for product behavior, navigation, study continuity, privacy, quality and rollout. Older audits and screenshots are historical evidence only; verify every finding against the current app before acting on it.

## Product promise

**Find it. Study it. Pick up where you left off.**

Keep core study resources free, usable without an account and resilient offline. Prioritize students finding valid material, resuming study and preparing for exams only when they explicitly enable Exam Mode. Measure success through task completion, catalogue trust, accessibility and field performance—not app opens or time spent.

### Product boundaries

- No account requirement or cross-device sync in this roadmap.
- No inferred exam season, forced streaks, streak-loss prompts or blocking onboarding.
- No recommendation based on opaque personalization. Every suggested action has a visible reason and local controls.
- Expand quizzes only when question provenance and course coverage can be reviewed. AI assistance remains later, optional and source-linked.
- Use reminders only after a student schedules them; cap to one per selected study day.

## Information architecture

Keep five visible top-level destinations across phone, tablet and desktop:

1. Home
2. Programmes
3. Search
4. Library
5. Settings

Use bottom navigation on compact screens, a rail on medium layouts and a sidebar on expanded layouts. Preserve labels and route meanings when presentation changes. Programme and semester are study context, not additional top-level destinations.

## Study journey and recommendation rules

Onboarding may suggest a programme and semester, but browsing, search and reading remain available when onboarding is skipped. Home distinguishes first-use from returning study context. A pinned programme and semester personalize the page without hiding global discovery.

The next-action decision is deterministic and explainable:

1. Resume unfinished reading.
2. If Exam Mode is on, offer the newest available paper for the selected programme and semester.
3. Offer the newest recent or saved material.
4. Fall back to search/discovery.

Show the reason next to the action. Students can snooze it for a day and undo the snooze. Never infer that the student is in an exam period. Search state must survive opening a result and returning. Reader state should preserve page, bookmarks, highlights and offline availability per document.

Weekly goals are optional. Count meaningful study actions such as active reading, never app opens. Give a completion acknowledgement without streak pressure. A reminder is created only through a student-selected schedule and never exceeds one per selected day.

## Interaction and visual rules

Apply usability theories as concrete constraints:

- **Hick–Hyman and cognitive load:** keep primary choices few; reveal course/semester/material detail progressively.
- **Fitts’s Law:** keep primary touch actions easy to reach and at least 44 CSS px on coarse pointers.
- **Nielsen heuristics:** expose system status, use consistent labels, prevent errors and provide recovery such as undo.
- **Gestalt grouping:** visually bind programme, semester, course and its materials; separate unrelated community actions.
- **Self-determination theory:** preserve choice, show progress that reflects competence, and avoid controlling motivation.
- **Retrieval practice and spacing:** use only for learning tasks with reviewable source material; do not optimize time-in-app.

Treat the reader, offline failure, empty search, empty course, loading, error and recovery states as first-class screens. Respect reduced motion, contrast preferences, keyboard focus, screen readers, zoom and reflow. Use native-feeling transitions only when they improve orientation and remain interruptible.

## Local state and interfaces

Keep study state device-local and versioned. Small preferences belong in local storage; growing reading progress, bookmarks, highlights and goal history should move behind an IndexedDB-backed repository once the backward-compatible migration is implemented. No migration may discard existing keys; it must be repeatable and verified on existing-version fixtures.

Target internal contracts:

- `StudentProfile`: programme, semester, language, Exam Mode, accessibility and reminder preferences.
- `StudyProgress`: document key, current/total page, update time, completion, bookmarks and highlights.
- `NextAction`: action type, destination, reason and dismiss/snooze state.
- `TelemetryEvent`: allowlisted event, normalized route/resource category, coarse timestamp and bounded metadata.

Current store keys remain the compatibility layer until the versioned repository is complete. Do not remove local bookmarks, reading positions or downloads as part of a schema change.

## Analytics and data policy

Usage measurement is on by default with a visible Settings opt-out. The notice must accurately distinguish detailed short-lived flow events from unlinked aggregate counts. Opt-out stops session-linked events immediately and may retain only unlinked funnel-stage and service-health counts. Connection metadata may still be processed by infrastructure to deliver a request; do not describe that collection as fully anonymous.

- Never create or retain a cross-visit browser UID.
- Do not persist IP-derived city, postal code, coordinates or ISP.
- Never send raw search strings or full query URLs.
- Normalize route and resource categories; bound event types, metadata, request size and database batches.
- Retain raw flow events for 14 days and aggregate metrics for 13 months.
- Use UTC+05:30 day buckets for daily aggregates and retention boundaries.
- A privacy notice and lawful processing basis require qualified privacy review. This engineering policy is not a legal compliance claim.

The current implementation supports this policy in client code and both ingestion handlers. Cloudflare D1 behavior changes only after the updated Worker is deployed; verify the new table and scheduled cleanup in the target environment before describing production data as migrated.

## Catalogue trust and verified practice

Display material provenance and freshness only when the source and verification date are known. Clearly distinguish verified, unmatched and known-file-issue relationships. Do not imply assignment availability without source and academic-cycle verification. Keep practice topic navigation tied to the verified outline; publish questions only after provenance, answer quality and course coverage are reviewable.

Before increasing practice coverage, report per-course verified question counts and source status. Where coverage is absent, show the limitation plainly and route students to verified past papers.

## Quality bar and measurement

- Accessibility baseline: WCAG 2.2 AA. Validate keyboard operation, screen reader names/announcements, focus order/visibility, 200% zoom/reflow, contrast, reduced motion and offline/error states.
- Mobile target: 44 px minimum primary controls for coarse pointers.
- Field Core Web Vitals at the 75th percentile: LCP ≤ 2.5 s, INP < 200 ms, CLS < 0.1.
- Establish trustworthy baselines before setting product-growth targets. Segment only on data that survives the privacy policy.
- Acceptance covers first use, skipped onboarding, search/return, resume, Exam Mode, offline reading, sharing, recommendation priority/fallback, repeatable state migration, telemetry limits/opt-out, accessibility and catalogue integrity.

Automated checks supplement—not replace—real keyboard, screen reader, zoom, offline and device review. Run catalogue validation and production build after data or UI changes. Measure field performance before setting performance goals.

## Delivery sequence

### A. Trust and foundations

- This charter is the maintained product reference; mark old audits as historical.
- Make catalogue provenance and material status visible.
- Enforce telemetry notice, opt-out, payload allowlists, 14-day raw and 13-month aggregate retention.

### B. New-student and study journey

- Keep onboarding skippable; add new/returning Home states and visible next action.
- Preserve search return state and document-local reader progress.
- Keep Exam Mode explicit and reversible.

### C. Local continuity and growth

- Add optional goals and scheduled reminders with the limits above.
- Make relevant study material easy to share and routes discoverable by search engines.
- Invite installation contextually after successful reading or download.

### D. Verified practice and resilience

- Expand topic navigation and active recall from verified content only.
- Consider spaced review when course coverage is sufficient and the schedule remains inspectable.
- Add student-controlled local export/import after the state repository is stable.
- Consider AI only after source quality, privacy boundaries and operating cost are reviewed.

## Implementation ledger

The first implementation slice adds an explainable Home next action, recent-activity recognition, one-day snooze/undo, Settings navigation, optional local weekly reading goals, sanitized telemetry payloads, unlinked opt-out counters, bounded ingestion and scheduled retention source configuration. Opt-out also requests deletion of the current flow and any legacy UID-linked telemetry still present on the server. Route-specific metadata and post-read/download install invitations are implemented.

Remaining implementation and operational work: IndexedDB-backed study-state migration; per-material provenance/status UI; scheduled reminders; export/import; verified practice coverage; deployment of the Worker/D1 schema and scheduled trigger; privacy notice review; accessibility/device review; and field LCP/INP/CLS baselines. Do not mark these complete based only on this reference document.
