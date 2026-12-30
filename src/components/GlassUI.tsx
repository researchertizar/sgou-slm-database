/** Custom zero-dependency Glass UI primitives engineered for low-RAM 60fps performance. */
import type { ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';
import { Icon, type IconName } from './Icon';

/** Custom liquid-glass Dark / Light pill toggle with moving specular bubble & rotating icon. */
export function GlassThemeToggle({
  dark,
  onToggle
}: {
  dark: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={dark}
      aria-label={`Switch to ${dark ? 'Light' : 'Dark'} mode`}
      class="glass-theme-toggle"
      data-dark={dark ? '1' : '0'}
      onClick={onToggle}
    >
      <span class="gtt-label gtt-light">Light</span>
      <span class="gtt-label gtt-dark">Dark</span>
      <span class="gtt-bubble" aria-hidden="true">
        <span key={dark ? 'd' : 'l'} class="gtt-ic-pop">
          <Icon name={dark ? 'moon' : 'sun'} size="xs" />
        </span>
      </span>
    </button>
  );
}

/** Smooth 0fr -> 1fr expandable panel reusable across Course TOC, Programme extras, and Settings. */
export function ExpandableSection({
  title,
  meta,
  defaultOpen = false,
  children
}: {
  title: string;
  meta?: string;
  defaultOpen?: boolean;
  children: ComponentChildren;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div class="exp-glass" data-open={open ? '1' : '0'}>
      <button
        type="button"
        class="exp-head"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <span class="exp-title-grp">
          <b class="trunc-1">{title}</b>
          {meta && <span class="exp-meta">{meta}</span>}
        </span>
        <span class="exp-chev" aria-hidden="true">
          <Icon name="chev" size="sm" />
        </span>
      </button>
      <div class="acc-panel" data-open={open ? '1' : '0'}>
        <div>
          <div class="exp-body">{children}</div>
        </div>
      </div>
    </div>
  );
}

export interface QuickHubAction {
  id: string;
  icon: IconName;
  label: string;
  filled?: boolean;
  tone: 'slm' | 'pyq' | 'asg' | 'ok' | 'neutral';
  onSelect: () => void;
}

/** Expandable quick-action glass grid anchored to the detached morphing +/× dock button. */
export function QuickHubPanel({
  open,
  actions,
  onClose
}: {
  open: boolean;
  actions: QuickHubAction[];
  onClose: () => void;
}) {
  return (
    <>
      <div
        class={`qhub-scrim${open ? ' is-open' : ''}`}
        aria-hidden="true"
        onClick={onClose}
      />
      <div
        class={`qhub-panel${open ? ' is-open' : ''}`}
        role="menu"
        aria-label="Quick actions"
        aria-hidden={!open}
      >
        <div class="qhub-grid">
          {actions.map((act, i) => (
            <button
              key={act.id}
              type="button"
              role="menuitem"
              tabIndex={open ? 0 : -1}
              class="qhub-tile"
              style={{ transitionDelay: open ? `${i * 18}ms` : '0ms' }}
              onClick={() => {
                onClose();
                act.onSelect();
              }}
            >
              <span class={`qhub-ic tone-${act.tone}`}>
                <Icon name={act.icon} size="sm" filled={act.filled} />
              </span>
              <span class="qhub-lbl">{act.label}</span>
            </button>
          ))}
        </div>
      </div>
    </>
  );
}
