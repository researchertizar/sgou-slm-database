import { beforeEach, describe, expect, it } from 'vitest';
import { createReactiveStore } from '../../src/state/store';
import {
  buildImpactCopy,
  buildUpiUri,
  canShowSupportNudge,
  COOLDOWN_PASSIVE_MS,
  COOLDOWN_PATRON_MS,
  COOLDOWN_SNOOZE_MS,
  DEFAULT_SUPPORT_AMOUNT,
  isActivePatron,
  recordSupportEngaged,
  recordSupportPassiveDismiss,
  recordSupportSnooze,
  shouldShowStudySupportStrip
} from '../../src/state/support-state';

describe('ethical support & monetization state machine', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('uses standard middle-tier anchor ₹49 in UPI URI', () => {
    expect(DEFAULT_SUPPORT_AMOUNT).toBe(49);
    const uri = buildUpiUri(49);
    expect(uri).toContain('pa=ahayas.info@oksbi');
    expect(uri).toContain('am=49');
    expect(uri).toContain('cu=INR');
  });

  it('suppresses nudges during Exam Mode', () => {
    const store = createReactiveStore();
    store.setExamMode(true);
    expect(canShowSupportNudge(store)).toBe(false);
    expect(shouldShowStudySupportStrip(store)).toBe(false);
  });

  it('applies escalating cooldowns (72h passive, 14d snooze, 30d patron)', () => {
    const store = createReactiveStore();
    const now = 1_700_000_000_000;
    expect(canShowSupportNudge(store, now)).toBe(true);

    recordSupportPassiveDismiss(store, now);
    expect(canShowSupportNudge(store, now + COOLDOWN_PASSIVE_MS - 1000)).toBe(false);
    expect(canShowSupportNudge(store, now + COOLDOWN_PASSIVE_MS + 1000)).toBe(true);

    recordSupportSnooze(store, now);
    expect(canShowSupportNudge(store, now + COOLDOWN_SNOOZE_MS - 1000)).toBe(false);
    expect(canShowSupportNudge(store, now + COOLDOWN_SNOOZE_MS + 1000)).toBe(true);

    recordSupportEngaged(store, now);
    expect(isActivePatron(store, now + 1000)).toBe(true);
    expect(canShowSupportNudge(store, now + COOLDOWN_PATRON_MS - 1000)).toBe(false);
    expect(isActivePatron(store, now + COOLDOWN_PATRON_MS + 1000)).toBe(false);
  });

  it('shows study support strip only after 2+ sessions (or active Patron thank-you)', () => {
    const store = createReactiveStore();
    expect(shouldShowStudySupportStrip(store)).toBe(false);
    store.incrementSession();
    store.incrementSession();
    expect(shouldShowStudySupportStrip(store)).toBe(true);
    expect(buildImpactCopy(store, 'assignment')).toContain('private on your device');
  });
});
