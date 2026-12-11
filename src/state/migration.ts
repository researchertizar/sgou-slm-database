/** Backward-compatible importer for legacy local state; migration should be safe to retry and preserve recoverable data. */
import { safeFilename } from '../data/client';
import type { AppStore } from '../state/store';
import type { CatalogueIndex, ComfortMode, Doc, DownloadRecord } from '../types/catalogue';

interface LegacyDownloadEntry {
  code?: string;
  name?: string;
  prog?: string;
  filename?: string;
  url?: string;
  timestamp?: number;
}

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

/**
 * One-time idempotent migration from `legacy/v1` localStorage keys to v2 `sgou-st-*` state,
 * freeing obsolete multi-hundred-KB v1 catalogue JSON blobs from synchronous localStorage.
 */
export function migrateLegacyV1State(store: AppStore, index: CatalogueIndex): void {
  if (typeof localStorage === 'undefined' || store.get('v1mig', false)) return;

  try {
    const legacyTheme = localStorage.getItem('sgou-theme-v2');
    if ((legacyTheme === 'light' || legacyTheme === 'dark') && store.getTheme() === 'system') {
      store.setTheme(legacyTheme);
    }

    const legacyFilter = localStorage.getItem('sgou-pdf-filter') as ComfortMode | null;
    if (legacyFilter && VALID_COMFORT.has(legacyFilter) && store.getComfort() === 'normal') {
      store.setComfort(legacyFilter);
    }

    const pinnedNames = safeJson<unknown>(localStorage.getItem('sgou-pinned-progs'));
    if (Array.isArray(pinnedNames) && pinnedNames.length > 0) {
      const byNormName = new Map<string, number>();
      for (const p of index.programmes) {
        byNormName.set(p.s.trim().toLowerCase(), p.index);
        byNormName.set(p.n.trim().toLowerCase(), p.index);
        byNormName.set(p.id.trim().toLowerCase(), p.index);
      }

      const stars = new Set(store.getStars());
      let firstMatch: number | null = null;
      for (const item of pinnedNames) {
        if (typeof item !== 'string') continue;
        const pi = byNormName.get(item.trim().toLowerCase());
        if (pi != null) {
          stars.add(pi);
          if (firstMatch === null) firstMatch = pi;
        }
      }
      if (stars.size > 0) store.setStars(Array.from(stars));
      if (store.getMine() === null && firstMatch !== null) store.setMine(firstMatch);
    }

    if (localStorage.getItem('sgou-onboarded') === 'true') {
      store.set('skip', true);
    }

    const legacyRecent = safeJson<unknown>(localStorage.getItem('sgou-recent'));
    if (Array.isArray(legacyRecent) && store.getRecentSearches().length === 0) {
      const cleaned = legacyRecent.filter((q): q is string => typeof q === 'string' && q.trim().length > 0).slice(0, 5);
      if (cleaned.length > 0) store.setRecentSearches(cleaned);
    }

    const legacyDl = safeJson<unknown>(localStorage.getItem('sgou-dl-history'));
    if (Array.isArray(legacyDl) && store.getDownloads().length === 0) {
      const migrated: DownloadRecord[] = [];
      for (const rawEntry of legacyDl) {
        if (!rawEntry || typeof rawEntry !== 'object') continue;
        const entry = rawEntry as LegacyDownloadEntry;
        const url = typeof entry.url === 'string' ? entry.url.trim() : '';
        if (!url) continue;
        const matched = findMatchingDoc(index, url, entry.code ?? '');
        const rawName = (entry.filename || entry.name || matched?.fname || 'Document').replace(/\.pdf$/i, '');
        migrated.push({
          url: matched?.url || url,
          fname: safeFilename(rawName) || 'Document',
          sizeBytes: 0,
          prog: entry.prog || matched?.prog || 'SGOU',
          kind: matched?.kind ?? (/expreviousquestion|question/i.test(url) ? 'paper' : 'book'),
          spec: matched?.spec ?? '',
          t: typeof entry.timestamp === 'number' && entry.timestamp > 0 ? entry.timestamp : Date.now()
        });
      }
      if (migrated.length > 0) store.setDownloads(migrated.slice(0, 25));
    }

    // Reclaim synchronous localStorage quota previously consumed by v1 JSON catalogue mirrors
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const key = localStorage.key(i);
      if (key && key.startsWith('sgou_cache_')) {
        localStorage.removeItem(key);
      }
    }
  } catch {
    // Ignore storage access or malformed data errors in restricted environments
  }

  store.set('v1mig', true);
}
