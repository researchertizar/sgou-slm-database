/** Lightweight theme application with GPU-composited View Transition cross-fade (zero permanent scroll cost). */
import type { ThemeMode } from '../core/types';

let animTimer: number | undefined;

export function applyThemeMode(mode: ThemeMode, animate = true): void {
  const root = document.documentElement;
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const commit = () => {
    if (mode === 'light' || mode === 'dark') root.setAttribute('data-theme', mode);
    else root.removeAttribute('data-theme');
  };

  if (!animate || reduced) {
    commit();
    return;
  }

  const docVt = document as Document & { startViewTransition?: (cb: () => void) => unknown };
  if (typeof docVt.startViewTransition === 'function') {
    try {
      docVt.startViewTransition(commit);
      return;
    } catch {
      // fall back to temporary CSS class
    }
  }

  root.classList.add('sg-theme-fade');
  commit();
  if (animTimer) window.clearTimeout(animTimer);
  animTimer = window.setTimeout(() => root.classList.remove('sg-theme-fade'), 260);
}

export function isDarkResolved(mode: ThemeMode): boolean {
  if (mode === 'dark') return true;
  if (mode === 'light') return false;
  return Boolean(window.matchMedia?.('(prefers-color-scheme: dark)').matches);
}
