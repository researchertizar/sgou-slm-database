/** Quiet empty state and one-time self-retiring contextual hint components. */
import type { ComponentChildren } from 'preact';
import { Icon, type IconName } from './Icon';

export function EmptyState({
  icon,
  title,
  body,
  action
}: {
  icon: IconName;
  title: string;
  body: string;
  action?: ComponentChildren;
}) {
  return (
    <div class="empty-state">
      <Icon name={icon} size="lg" />
      <b>{title}</b>
      <p>{body}</p>
      {action && <div style={{ marginTop: '8px' }}>{action}</div>}
    </div>
  );
}

export function HintCue({ message, onDismiss }: { message: string; onDismiss: () => void }) {
  return (
    <div class="hint-cue" role="note">
      <Icon name="info" size="xs" />
      <span>{message}</span>
      <button type="button" class="icon-btn" style={{ width: '28px', height: '28px', color: 'inherit' }} onClick={onDismiss} aria-label="Dismiss tip">
        <Icon name="x" size="xs" />
      </button>
    </div>
  );
}
