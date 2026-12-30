/** Unified non-sticky inline page header shared across Study, Explore, Desk & Settings. */
import type { ComponentChildren } from 'preact';
import { Icon } from './Icon';

export function PageHead({
  kicker,
  title,
  themeKey,
  dark,
  extra,
  onOpenSupport,
  onToggleTheme
}: {
  kicker: string;
  title: string;
  themeKey: string;
  dark: boolean;
  extra?: ComponentChildren;
  onOpenSupport: () => void;
  onToggleTheme: () => void;
}) {
  return (
    <div class="page-head">
      <div style={{ minWidth: 0 }}>
        <p class="t-kicker">{kicker}</p>
        <h1 class="t-title trunc-1">{title}</h1>
      </div>
      <div class="row-actions">
        {extra}
        <button
          type="button"
          class="circle-btn head-heart mobile-only-ctrl"
          onClick={onOpenSupport}
          aria-label="Support SGOU Scholar"
        >
          <Icon name="heart" size="xs" filled />
        </button>
        <button
          type="button"
          class="circle-btn mobile-only-ctrl"
          onClick={onToggleTheme}
          aria-label={`Switch to ${dark ? 'Light' : 'Dark'} mode`}
        >
          <span key={themeKey} class="theme-spin" style={{ display: 'inline-flex' }}>
            <Icon name={dark ? 'moon' : 'sun'} size="xs" />
          </span>
        </button>
      </div>
    </div>
  );
}
