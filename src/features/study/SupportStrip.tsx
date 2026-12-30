/** Minimal 1-row frosted Support strip with smooth exit-collapse on dismiss. */
import { useState } from 'preact/hooks';
import { Icon } from '../../components/Icon';
import type { V3Store } from '../../state/store';
import {
  DEFAULT_SUPPORT_AMOUNT,
  isActivePatron,
  recordSupportSnooze,
  shouldShowStudySupportStrip
} from '../../state/support-state';

export function SupportStrip({
  store,
  onOpenSupport
}: {
  store: V3Store;
  onOpenSupport: () => void;
}) {
  const [exiting, setExiting] = useState(false);
  if (!shouldShowStudySupportStrip(store)) return null;

  if (isActivePatron(store)) {
    return (
      <aside class="support-row panel-swap" aria-label="Patron status">
        <span class="stat-ic tone-ok"><Icon name="heart" size="xs" filled /></span>
        <span class="support-row-txt"><b>Patron</b> · Thanks for keeping us ad-free</span>
      </aside>
    );
  }

  return (
    <aside class={`support-row panel-swap${exiting ? ' exit-collapse' : ''}`} aria-label="Voluntary student support">
      <span class="stat-ic tone-slm"><Icon name="heart" size="xs" filled /></span>
      <span class="support-row-txt">Ad-free · student-supported</span>
      <button type="button" class="btn primary sm" style={{ minHeight: '32px', padding: '0 12px' }} onClick={onOpenSupport}>
        ₹{DEFAULT_SUPPORT_AMOUNT}
      </button>
      <button
        type="button"
        class="continue-dismiss"
        onClick={() => {
          setExiting(true);
          window.setTimeout(() => recordSupportSnooze(store), 190);
        }}
        aria-label="Dismiss support reminder"
      >
        <Icon name="x" size="xs" />
      </button>
    </aside>
  );
}
