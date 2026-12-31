/** Adaptive SGOU Scholar v3 shell: native floating liquid-glass QuickDock + detached Search orb. */
import type { ComponentChildren } from 'preact';
import { BrandMarkSvg, Icon, type IconName } from '../components/Icon';
import { ToastHost } from '../components/Toast';
import type { NavTab } from '../core/types';
import { t } from '../platform/i18n';
import type { V3Store } from '../state/store';

const NAV_ITEMS: Array<{ id: NavTab; icon: IconName; label: string; href: string }> = [
  { id: 'study', icon: 'home', label: 'Study', href: '/' },
  { id: 'explore', icon: 'grid', label: 'Explore', href: '/explore' },
  { id: 'desk', icon: 'folder', label: 'Desk', href: '/desk' },
  { id: 'settings', icon: 'user', label: 'Settings', href: '/settings' }
];

export interface ShellProps {
  store: V3Store;
  activeTab: NavTab;
  online: boolean;
  hideNav?: boolean;
  hideSearch?: boolean;
  minimalChrome?: boolean;
  backHref?: string;
  backLabel?: string;
  isStudioActive?: boolean;
  overlayOpen?: boolean;
  routeKey?: string;
  onNavigate: (href: string) => void;
  onOpenSearch: () => void;
  onOpenStudio: () => void;
  onOpenSupport: () => void;
  onOpenGuide?: () => void;
  onToggleTheme: () => void;
  children: ComponentChildren;
}

export function Shell({
  store,
  activeTab,
  online,
  hideNav,
  hideSearch,
  minimalChrome,
  backHref,
  backLabel,
  isStudioActive,
  overlayOpen,
  routeKey,
  onNavigate,
  onOpenSearch,
  onOpenStudio,
  onOpenSupport,
  onToggleTheme,
  children
}: ShellProps) {
  const lang = store.lang.value;
  const offlineCount = store.downloads.value.length;
  const themeKey = store.theme.value;
  const isLightTheme =
    themeKey === 'light' ||
    (themeKey === 'system' &&
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-color-scheme: light)').matches);
  const activeIdx = Math.max(0, NAV_ITEMS.findIndex((i) => i.id === activeTab));

  const navButtonProps = (href: string) => ({
    type: 'button' as const,
    onClick: () => onNavigate(href)
  });

  return (
    <div
      class="shell"
      data-hide-nav={hideNav ? '1' : '0'}
      data-overlay-open={overlayOpen ? '1' : '0'}
      aria-hidden={overlayOpen ? 'true' : undefined}
      ref={(el) => {
        if (el) {
          if (overlayOpen) el.setAttribute('inert', '');
          else el.removeAttribute('inert');
        }
      }}
    >
      <a class="skip-link" href="#mainContent">Skip to content</a>

      {/* Medium tablet left rail (600–1023px) */}
      <aside class="rail" aria-label="Primary navigation">
        <button {...navButtonProps('/')} class="brand-mark" style={{ marginBottom: '8px' }} aria-label="SGOU Scholar Study">
          <BrandMarkSvg />
        </button>
        {NAV_ITEMS.map((item) => {
          const active = activeTab === item.id;
          return (
            <button key={item.id} {...navButtonProps(item.href)} aria-current={active ? 'page' : undefined}>
              <span key={`${item.id}-${active ? '1' : '0'}`} class={active ? 'icon-pop' : undefined} style={{ display: 'inline-flex' }}>
                <Icon name={item.icon} filled={active} />
              </span>
              <span>{t(item.label, lang)}</span>
            </button>
          );
        })}
        <div class="rail-spacer" />
        <button type="button" class="icon-btn header-heart-btn" onClick={onOpenSupport} aria-label={t('Support', lang)}>
          <Icon name="heart" size="sm" filled />
        </button>
        <button type="button" class="icon-btn" onClick={onToggleTheme} aria-label={t('Appearance', lang)}>
          <span key={isLightTheme ? 'l' : 'd'} class="theme-spin" style={{ display: 'inline-flex' }}>
            <Icon name="moon" morphTo="sun" morphState={isLightTheme ? 'active' : null} size="sm" />
          </span>
        </button>
      </aside>

      {/* Desktop topbar (>=1024px ONLY) */}
      {minimalChrome ? (
        <div class="onb-theme-float">
          <button type="button" class="circle-btn" onClick={onToggleTheme} aria-label={t('Appearance', lang)}>
            <span key={isLightTheme ? 'l' : 'd'} class="theme-spin" style={{ display: 'inline-flex' }}>
              <Icon name="moon" morphTo="sun" morphState={isLightTheme ? 'active' : null} size="sm" />
            </span>
          </button>
        </div>
      ) : (
        <header class="topbar">
          <div class="topbar-inner">
          {backHref ? (
            <button {...navButtonProps(backHref)} class="topbar-back-pill" aria-label={`Back to ${t(backLabel || 'Back', lang)}`}>
              <Icon name="back" size="sm" />
              <span class="trunc-1">{t(backLabel || 'Back', lang)}</span>
            </button>
          ) : (
            <button {...navButtonProps('/')} class="brand-link" aria-label="SGOU Scholar Study">
              <span class="brand-mark"><BrandMarkSvg /></span>
              <span class="brand-meta">
                <span class="brand-name">SGOU Scholar</span>
                <span class="brand-credit">by Ahayas</span>
              </span>
            </button>
          )}

          <nav class="topbar-nav" aria-label="Primary navigation">
            {NAV_ITEMS.map((item) => {
              const active = activeTab === item.id;
              return (
                <button key={item.id} {...navButtonProps(item.href)} aria-current={active ? 'page' : undefined}>
                  <span key={`${item.id}-${active ? '1' : '0'}`} class={active ? 'icon-pop' : undefined} style={{ display: 'inline-flex' }}>
                    <Icon name={item.icon} size="xs" filled={active} />
                  </span>
                  <span>{t(item.label, lang)}</span>
                  {item.id === 'desk' && offlineCount > 0 && (
                    <span key={offlineCount} class="nav-count-dot num-pop">{offlineCount}</span>
                  )}
                </button>
              );
            })}
          </nav>

          <div class="topbar-spacer" />

          <div class="topbar-actions">
            {!hideSearch && (
              <button type="button" class="topbar-search-pill" onClick={onOpenSearch} aria-label={t('Search subjects, codes...', lang)}>
                <Icon name="search" size="xs" />
                <span>{t('Search', lang)}</span>
                <kbd>/</kbd>
              </button>
            )}
            <button type="button" class="support-pill" onClick={onOpenSupport}>
              <span class="support-pill-heart" style={{ display: 'inline-flex' }}>
                <Icon name="heart" size="xs" filled />
              </span>
              <span>{t('Support', lang)}</span>
            </button>
            <button type="button" class="icon-btn header-act-btn" onClick={onToggleTheme} aria-label={t('Appearance', lang)}>
              <span key={isLightTheme ? 'l' : 'd'} class="theme-spin" style={{ display: 'inline-flex' }}>
                <Icon name="moon" morphTo="sun" morphState={isLightTheme ? 'active' : null} size="sm" />
              </span>
            </button>
          </div>
          </div>
        </header>
      )}

      {!online && (
        <div class="offline-banner panel-swap" role="status">
          <Icon name="warn" size="xs" />
          <span>{t('You are offline. Saved materials remain available.', lang)}</span>
        </div>
      )}

      <main class="main-area" id="mainContent" tabIndex={-1}>
        {!minimalChrome && backHref && (
          <div class="mobile-detail-bar">
            <button {...navButtonProps(backHref)} class="topbar-back-pill" aria-label={`Back to ${t(backLabel || 'Back', lang)}`}>
              <Icon name="back" size="sm" />
              <span class="trunc-1">{t(backLabel || 'Back', lang)}</span>
            </button>
            <div class="row-actions">
              <button type="button" class="circle-btn head-heart" onClick={onOpenSupport} aria-label="Support SGOU Scholar">
                <Icon name="heart" size="xs" filled />
              </button>
              <button type="button" class="circle-btn" onClick={onToggleTheme} aria-label={t('Appearance', lang)}>
                <span key={isLightTheme ? 'l' : 'd'} class="theme-spin" style={{ display: 'inline-flex' }}>
                  <Icon name="moon" morphTo="sun" morphState={isLightTheme ? 'active' : null} size="xs" />
                </span>
              </button>
            </div>
          </div>
        )}
        <div key={routeKey || 'view'} class="view-enter">
          {children}
        </div>
      </main>

      {/* Native Mobile Liquid-Glass Dock + Detached 1-Tap Search Orb */}
      {!hideNav && (
        <div class="quickdock-wrap">
          <nav class="dock-pill" aria-label="Primary navigation">
            <span
              class="dock-liquid-pill"
              aria-hidden="true"
              style={{ transform: `translateX(${activeIdx * 100}%)` }}
            />
            {NAV_ITEMS.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  {...navButtonProps(item.href)}
                  class="dock-tab"
                  aria-current={active ? 'page' : undefined}
                >
                  <span key={`${item.id}-${active ? '1' : '0'}`} class={active ? 'icon-pop' : undefined} style={{ display: 'inline-flex' }}>
                    <Icon name={item.icon} size="sm" filled={active} />
                  </span>
                  <span class={lang === 'ml' ? 'nav-lbl-ml' : undefined}>
                    {item.id === 'settings' && lang === 'ml' ? t('SettingsNav', lang) : t(item.label, lang)}
                  </span>
                  {item.id === 'desk' && offlineCount > 0 && (
                    <span class="dock-dot" aria-hidden="true" />
                  )}
                </button>
              );
            })}
          </nav>
          <button
            type="button"
            class="dock-search-orb dock-studio-orb"
            aria-current={isStudioActive ? 'page' : undefined}
            aria-label="Assignment Studio"
            title="Assignment Studio"
            onClick={onOpenStudio}
          >
            <Icon name="studio" filled={isStudioActive} />
          </button>
        </div>
      )}

      <ToastHost />
    </div>
  );
}
