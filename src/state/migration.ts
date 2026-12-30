/** Idempotent migration from legacy v1/v2 localStorage keys into v3 store without losing offline PDFs. */
import { safeFilename } from '../core/security';
import type { CatalogueIndex, ComfortMode, Doc, DownloadRecord } from '../core/types';
import type { V3Store } from './store';

const VALID_COMFORT: ReadonlySet<ComfortMode> = new Set(['normal', 'sepia', 'dark', 'contrast']);

function safeJson<T>(raw: string | null): T | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function findMatchingDoc(index: CatalogueIndex, url: string, code: string): Doc | null {
  if (url) {
    for (const s of index.subjects) {
      const match = index.docsOf(s).find((d) => d.url === url);
      if (match) return match;
    }
  }
  const cleanCode = code.trim().toUpperCase();
  if (cleanCode) {
    const subj = index.byCode.get(cleanCode);
    if (subj) return index.docsOf(subj)[0] ?? null;
  }
  return null;
}

export function migrateLegacyState(store: V3Store, index: CatalogueIndex): void {
  if (typeof localStorage === 'undefined' || store.get('v1mig', false)) return;

  try {
    const legacyTheme = localStorage.getItem('sgou-theme-v2');
    if ((legacyTheme === 'light' || legacyTheme === 'dark') && store.theme.value === 'system') {
      store.setTheme(legacyTheme);
    }

    const legacyFilter = localStorage.getItem('sgou-pdf-filter') as ComfortMode | null;
    if (legacyFilter && VALID_COMFORT.has(legacyFilter) && store.comfort.value === 'normal') {
      store.setComfort(legacyFilter);
    }

    const pinnedNames = safeJson<unknown>(localStorage.getItem('sgou-pinned-progs'));
    if (Array.isArray(pinnedNames) && pinnedNames.length > 0) {
      const byNorm = new Map<string, number>();
      for (const p of index.programmes) {
        byNorm.set(p.s.trim().toLowerCase(), p.index);
        byNorm.set(p.n.trim().toLowerCase(), p.index);
        byNorm.set(p.id.trim().toLowerCase(), p.index);
      }
      const nextStars = new Set(store.stars.value);
      let firstMatch: number | null = null;
      for (const item of pinnedNames) {
        if (typeof item !== 'string') continue;
        const pi = byNorm.get(item.trim().toLowerCase());
        if (pi != null) {
          nextStars.add(pi);
          if (firstMatch === null) firstMatch = pi;
        }
      }
      if (nextStars.size > 0) store.setStars(Array.from(nextStars));
      if (store.mine.value === null && firstMatch !== null) store.setMine(firstMatch);
    }

    if (localStorage.getItem('sgou-onboarded') === 'true') {
      store.setSkipOnboarding(true);
    }

    const legacyRecent = safeJson<unknown>(localStorage.getItem('sgou-recent'));
    if (Array.isArray(legacyRecent) && store.recentSearches.value.length === 0) {
      const cleaned = legacyRecent.filter((q): q is string => typeof q === 'string' && q.trim().length > 0).slice(0, 5);
      if (cleaned.length > 0) store.setRecentSearches(cleaned);
    }

    const legacyDl = safeJson<unknown>(localStorage.getItem('sgou-dl-history'));
    if (Array.isArray(legacyDl) && store.downloads.value.length === 0) {
      const migrated: DownloadRecord[] = [];
      for (const rawEntry of legacyDl) {
        if (!rawEntry || typeof rawEntry !== 'object') continue;
        const e = rawEntry as { code?: string; name?: string; prog?: string; filename?: string; url?: string; timestamp?: number };
        const url = typeof e.url === 'string' ? e.url.trim() : '';
        if (!url) continue;
        const matched = findMatchingDoc(index, url, e.code ?? '');
        const rawName = (e.filename || e.name || matched?.fname || 'Document').replace(/\.pdf$/i, '');
        migrated.push({
          url: matched?.url || url,
          fname: safeFilename(rawName) || 'Document',
          sizeBytes: 0,
          prog: e.prog || matched?.prog || 'SGOU',
          kind: matched?.kind ?? (/expreviousquestion|question/i.test(url) ? 'paper' : 'book'),
          spec: matched?.spec ?? '',
          t: typeof e.timestamp === 'number' && e.timestamp > 0 ? e.timestamp : Date.now()
        });
      }
      if (migrated.length > 0) store.setDownloads(migrated.slice(0, 25));
    }

    for (let i = localStorage.length - 1; i >= 0; i--) {
      const key = localStorage.key(i);
      if (key && key.startsWith('sgou_cache_')) localStorage.removeItem(key);
    }
  } catch {
    // ignore restricted storage errors
  }

  store.set('v1mig', true);
}
