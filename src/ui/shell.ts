import type { ThemeMode, WindowClass } from '../types/catalogue';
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

export function showSnack(message: string): void {
  const prev = document.getElementById('sgSnack');
  if (prev) prev.remove();
  const el = document.createElement('div');
  el.id = 'sgSnack';
  el.className = 'snack';
  el.setAttribute('role', 'status');
  el.textContent = message;
  document.body.appendChild(el);

  const nav = document.getElementById('navBottom');
  const reader = document.getElementById('sgReader');
  if (nav && getComputedStyle(nav).display !== 'none' && !reader) {
    el.style.bottom = `${nav.offsetHeight + 12}px`;
  }

  window.clearTimeout(snackTimer);
  snackTimer = window.setTimeout(() => el.remove(), 2800);

  const announcer = document.getElementById('a11yAnnouncer');
  if (announcer) announcer.textContent = message;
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

export const MOBILE_NAV_ITEMS: [tab: 'home' | 'browse' | 'search' | 'library', icon: IconName, label: string, path: string][] = [
  ['home', 'home', 'Home', '/'],
  ['browse', 'grid', 'Programmes', '/browse'],
  ['search', 'search', 'Search', '/search'],
  ['library', 'mark', 'Library', '/library']
];

export const RAIL_NAV_ITEMS: [tab: 'home' | 'browse' | 'search' | 'library' | 'me', icon: IconName, label: string, path: string][] = [
  ['home', 'home', 'Home', '/'],
  ['browse', 'grid', 'Programmes', '/browse'],
  ['search', 'search', 'Search', '/search'],
  ['library', 'mark', 'Library', '/library'],
  ['me', 'user', 'More', '/me']
];

export function renderNavItems(activeTab: string, railMode = false): string {
  const items = railMode ? RAIL_NAV_ITEMS : MOBILE_NAV_ITEMS;
  const cls = railMode ? 'nav-item' : '';
  return items
    .map(
      ([tab, ic, label, href]) =>
        `<a href="${href}" data-nav="${href}" class="${cls}"${tab === activeTab ? ' aria-current="page"' : ''}><span class="pill">${icon(ic)}</span><span>${label}</span></a>`
    )
    .join('');
}

export function topBarHtml(title: string, backPath: string | null, rightHtml = ''): string {
  return `<div class="bar px">${backPath ? `<button class="ib" data-back="${backPath}" aria-label="Back">${icon('back')}</button>` : ''}<div class="ttl">${title}</div>${rightHtml}</div>`;
}
