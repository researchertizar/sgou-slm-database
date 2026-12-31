/** Unified non-sticky inline page header shared across Study, Explore, Desk & Settings.
 *  Compact bare brand utility row on mobile Study (no floating pill, zero wasted right void). */
import type { ComponentChildren } from 'preact';
import { BrandMarkSvg, Icon } from './Icon';

export function PageHead({
  kicker,
  title,
  themeKey,
  dark,
  showBrandOnMobile,
  extra,
  onOpenSupport,
  onToggleTheme
}: {
  kicker: string;
  title: string;
  themeKey: string;
  dark: boolean;
  showBrandOnMobile?: boolean;
  extra?: ComponentChildren;
  onOpenSupport: () => void;
  onToggleTheme: () => void;
}) {
  const utilityButtons = (
    <>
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
    </>
  );

  return (
    <div class={`page-head-wrap${showBrandOnMobile ? ' has-mobile-brand' : ''}`}>
      {showBrandOnMobile && (
        <div class="mobile-brand-bar mobile-only-ctrl">
          <span class="mobile-brand-id" aria-label="SGOU Scholar">
            <span class="mobile-brand-mark"><BrandMarkSvg /></span>
            <span class="mobile-brand-name">SGOU Scholar</span>
          </span>
          <div class="row-actions">{utilityButtons}</div>
        </div>
      )}
      <div class="page-head">
        <div class="page-head-text">
          <p class="t-kicker page-head-kicker">{kicker}</p>
          <h1 class="t-title trunc-1">{title}</h1>
        </div>
        <div class="row-actions">
          {extra}
          {!showBrandOnMobile && utilityButtons}
        </div>
      </div>
    </div>
  );
}
