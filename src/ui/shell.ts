/** Shared app chrome: responsive navigation, theme application, top bar, clipboard helper, and transient feedback. */
import { uiLabel } from '../i18n/labels';
import type { ThemeMode, UiLang, WindowClass } from '../types/catalogue';
import { icon, type IconName } from './icons';

export function computeWindowClass(width: number): WindowClass {
  if (width < 600) return 'compact';
  if (width < 1024) return 'medium';
  return 'expanded';
}

export function applyTheme(mode: ThemeMode): void {
  const root = document.documentElement;
  if (mode === 'light' || mode === 'dark') {
    root.setAttribute('data-theme', mode);
  } else {
    root.removeAttribute('data-theme');
  }
}

let snackTimer: number | undefined;
let updateToastTimer: number | undefined;

function computeBottomToastOffset(includeUpdateToast = false): number | null {
  const nav = document.getElementById('navBottom');
  const reader = document.getElementById('sgReader');
  let offset = nav && getComputedStyle(nav).display !== 'none' && !reader ? nav.offsetHeight + 12 : 16;
  if (reader && reader.dataset.fullscreen !== '1') {
    offset = 78;
  }
  const installBanner = document.getElementById('installBanner');
  if (installBanner && !installBanner.hidden && !reader) {
    offset = Math.max(offset, nav ? nav.offsetHeight + installBanner.offsetHeight + 18 : installBanner.offsetHeight + 24);
  }
  if (includeUpdateToast) {
    const upd = document.getElementById('sgUpdateToast');
    if (upd) offset += upd.offsetHeight + 10;
  }
  return offset > 16 ? offset : null;
}

export function showSnack(message: string): void {
  const prev = document.getElementById('sgSnack');
  if (prev) prev.remove();
  const el = document.createElement('div');
  el.id = 'sgSnack';
  el.className = 'snack';
  el.setAttribute('role', 'status');
  el.textContent = message;
  document.body.appendChild(el);

  const offset = computeBottomToastOffset(true);
  if (offset != null) el.style.bottom = `${offset}px`;

  window.clearTimeout(snackTimer);
  snackTimer = window.setTimeout(() => el.remove(), 2800);

  const announcer = document.getElementById('a11yAnnouncer');
  if (announcer) announcer.textContent = message;
}

export function dismissUpdateToast(): void {
  window.clearTimeout(updateToastTimer);
  document.getElementById('sgUpdateToast')?.remove();
}

export function showUpdateToast(onUpdate: () => void, onDismiss?: () => void): void {
  const existing = document.getElementById('sgUpdateToast');
  if (existing) existing.remove();

  const el = document.createElement('div');
  el.id = 'sgUpdateToast';
  el.className = 'snack snack-update';
  el.setAttribute('role', 'status');
  el.setAttribute('aria-live', 'polite');
  el.innerHTML = `
    <span class="snack-msg">New version available!</span>
    <button type="button" class="snack-upd-btn" data-upd-apply>Update Now</button>
    <button type="button" class="snack-dismiss" data-upd-dismiss aria-label="Dismiss update">${icon('x', 'xs')}</button>`;
  document.body.appendChild(el);

  const offset = computeBottomToastOffset(false);
  if (offset != null) el.style.bottom = `${offset}px`;

  const applyBtn = el.querySelector<HTMLButtonElement>('[data-upd-apply]');
  applyBtn?.addEventListener('click', () => {
    applyBtn.disabled = true;
    applyBtn.textContent = 'Updating\u2026';
    window.clearTimeout(updateToastTimer);
    onUpdate();
  });

  el.querySelector<HTMLButtonElement>('[data-upd-dismiss]')?.addEventListener('click', () => {
    dismissUpdateToast();
    onDismiss?.();
  });

  window.clearTimeout(updateToastTimer);
  updateToastTimer = window.setTimeout(() => dismissUpdateToast(), 30000);

  const announcer = document.getElementById('a11yAnnouncer');
  if (announcer) announcer.textContent = 'New version available. Activate Update Now to reload.';
}

export async function copyToClipboard(text: string, okMessage: string): Promise<void> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      showSnack(okMessage);
      return;
    }
  } catch {
    // fall through
  }
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.cssText = 'position:fixed;opacity:0';
  document.body.appendChild(ta);
  ta.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  ta.remove();
  showSnack(ok ? okMessage : 'Could not copy');
}

export type NavItemTuple = [tab: 'home' | 'browse' | 'search' | 'library' | 'me', icon: IconName, label: string, path: string];

export const PRIMARY_NAV_ITEMS: NavItemTuple[] = [
  ['home', 'home', 'Home', '/'],
  ['browse', 'grid', 'Programmes', '/browse'],
  ['search', 'search', 'Search', '/search'],
  ['library', 'mark', 'Library', '/library'],
  ['me', 'user', 'Settings', '/me']
];

export const MOBILE_NAV_ITEMS: NavItemTuple[] = PRIMARY_NAV_ITEMS;
export const RAIL_NAV_ITEMS: NavItemTuple[] = PRIMARY_NAV_ITEMS;

export function renderNavItems(activeTab: string, railMode = false, lang: UiLang = 'en'): string {
  const cls = railMode ? 'nav-item' : '';
  return PRIMARY_NAV_ITEMS
    .map(
      ([tab, ic, label, href]) =>
        `<a href="${href}" data-nav="${href}" class="${cls}"${tab === activeTab ? ' aria-current="page"' : ''}><span class="pill">${icon(ic)}</span><span>${uiLabel(label, lang)}</span></a>`
    )
    .join('');
}

export function topBarHtml(title: string, backPath: string | null, rightHtml = ''): string {
  return `<div class="bar px">${backPath ? `<button class="ib" data-back="${backPath}" aria-label="Back">${icon('back')}</button>` : ''}<div class="ttl">${title}</div>${rightHtml}</div>`;
}
