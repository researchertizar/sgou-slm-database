/** Ethical, psychology-grounded Support & Patron state machine.
 *  Uses Peak-End timing, honest mental accounting, default anchoring, and escalating cooldowns.
 *  Zero fake urgency, zero fabricated donor counts, zero Exam Mode interruptions. */
import type { V3Store } from './store';

export const UPI_ID = 'ahayas.info@oksbi';
export const DEFAULT_SUPPORT_AMOUNT = 49;

export interface SupportTier {
  amount: number;
  label: string;
  tag?: string;
}

export const SUPPORT_TIERS: SupportTier[] = [
  { amount: 19, label: 'Chai' },
  { amount: 49, label: 'Semester', tag: 'Popular' },
  { amount: 99, label: 'Patron' },
  { amount: 199, label: 'Hero' }
];

export const COOLDOWN_PASSIVE_MS = 72 * 3600 * 1000;      // 72h after closing without action
export const COOLDOWN_SNOOZE_MS = 14 * 24 * 3600 * 1000;  // 14d after tapping "Later"
export const COOLDOWN_PATRON_MS = 30 * 24 * 3600 * 1000;  // 30d after UPI click / "I supported"

export type SupportContext = 'header' | 'study' | 'download' | 'pack' | 'assignment' | 'reading' | 'desk' | 'settings';

export function buildUpiUri(amount: number | null): string {
  const base = `upi://pay?pa=${UPI_ID}&pn=Ahayas`;
  if (amount != null && Number.isFinite(amount) && amount >= 1) {
    return `${base}&am=${Math.round(amount)}&cu=INR&tn=${encodeURIComponent('SGOU Scholar support')}`;
  }
  return `${base}&cu=INR&tn=${encodeURIComponent('SGOU Scholar support')}`;
}

export function isActivePatron(store: V3Store, now = Date.now()): boolean {
  const last = store.lastSupportedAt.value;
  return last > 0 && now - last < COOLDOWN_PATRON_MS;
}

export function canShowSupportNudge(store: V3Store, now = Date.now()): boolean {
  if (store.examMode.value) return false;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;
  if (isActivePatron(store, now)) return false;
  if (now < store.supportSnoozeUntil.value) return false;
  if (now - store.supportNudgeLast.value < COOLDOWN_PASSIVE_MS) return false;
  return true;
}

export function shouldShowStudySupportStrip(store: V3Store, now = Date.now()): boolean {
  if (isActivePatron(store, now)) return true; // renders calm Thank-You patron note
  if (store.sessionCount.value < 2) return false;
  if (store.examMode.value) return false;
  return now >= store.supportSnoozeUntil.value;
}

export function recordSupportPassiveDismiss(store: V3Store, now = Date.now()): void {
  store.setSupportNudgeLast(now);
}

export function recordSupportSnooze(store: V3Store, now = Date.now()): void {
  store.setSupportSnoozeUntil(now + COOLDOWN_SNOOZE_MS);
  store.setSupportNudgeLast(now);
}

export function recordSupportEngaged(store: V3Store, now = Date.now()): void {
  store.setLastSupportedAt(now);
  store.setSupportNudgeLast(now);
}

/** Honest, locally computed impact copy based on real student actions (never fabricated numbers). */
export function buildImpactCopy(store: V3Store, context: SupportContext): string {
  const dlCount = store.downloads.value.length;
  const readMins = Math.floor(store.getStudyWeekSeconds() / 60);

  if (context === 'assignment') {
    return 'Your A4 assignment PDF stayed private on your device. A small ₹49 tip keeps these tools free & ad-free for every SGOU student.';
  }
  if (context === 'pack') {
    return 'Semester textbooks saved offline. One print/xerox set costs ₹150–₹300 — ₹49 helps keep hosting & updates running all semester.';
  }
  if (context === 'download' && dlCount >= 3) {
    return `You have ${dlCount} PDFs saved offline — zero ads, zero logins. Voluntary UPI support keeps servers fast for everyone.`;
  }
  if (readMins >= 15) {
    return `${readMins} minutes of distraction-free study this week. Keep SGOU Scholar independent and ad-free.`;
  }
  return 'Free across all 37 SGOU programmes with zero ads and zero logins. Maintained by Ahayas through voluntary student support.';
}
