import type { AiMode, ComfortMode, DownloadRecord, ReadingProgress, ThemeMode } from '../types/catalogue';

const PREFIX = 'sgou-st-';
const NUDGE_COOLDOWN_MS = 48 * 3600 * 1000;
const DAILY_FREE_AI_LIMIT = 5;

export interface AiQuotaState {
  used: number;
  limit: number;
  remaining: number;
  dateKey: string;
}

export interface UnmetSearch {
  q: string;
  t: number;
}

export interface LocalReport {
  kind?: 'feedback' | 'doc_issue';
  category?: string;
  sentiment?: string;
  issue: string;
  note?: string;
  doc: string;
  t: number;
}

export interface LocalLead {
  org: string;
  who: string;
  contact: string;
  tier: string;
  dist?: string;
  note?: string;
  t: number;
}

export interface SupporterPlan {
  tier: string;
  passkey: string;
  expiresAt?: number;
}

export function createStore() {
  function get<T>(key: string, fallback: T): T {
    try {
      const raw = localStorage.getItem(`${PREFIX}${key}`);
      return raw !== null ? (JSON.parse(raw) as T) : fallback;
    } catch {
      return fallback;
    }
  }

  function set<T>(key: string, value: T): void {
    try {
      localStorage.setItem(`${PREFIX}${key}`, JSON.stringify(value));
    } catch {
      // ignore storage full/private mode errors
    }
  }

  function canShowSupportNudge(now = Date.now()): boolean {
    const last = get<number>('nudge', 0);
    return now - last > NUDGE_COOLDOWN_MS;
  }

  function markSupportNudgeShown(now = Date.now()): void {
    set('nudge', now);
  }

  function getAiQuota(now = new Date()): AiQuotaState {
    const today = now.toDateString();
    const saved = get<{ d: string; n: number }>('aiq', { d: today, n: 0 });
    const used = saved.d === today ? saved.n : 0;
    return {
      used,
      limit: DAILY_FREE_AI_LIMIT,
      remaining: Math.max(0, DAILY_FREE_AI_LIMIT - used),
      dateKey: today
    };
  }

  function incrementAiQuota(now = new Date()): AiQuotaState {
    const current = getAiQuota(now);
    const nextUsed = current.used + 1;
    set('aiq', { d: current.dateKey, n: nextUsed });
    return {
      used: nextUsed,
      limit: DAILY_FREE_AI_LIMIT,
      remaining: Math.max(0, DAILY_FREE_AI_LIMIT - nextUsed),
      dateKey: current.dateKey
    };
  }

  return {
    get,
    set,
    canShowSupportNudge,
    markSupportNudgeShown,
    getAiQuota,
    incrementAiQuota,
    getMine: () => get<number | null>('mine', null),
    setMine: (pi: number | null) => set('mine', pi),
    getStars: () => get<number[]>('stars', []),
    setStars: (stars: number[]) => set('stars', stars),
    getSaved: () => get<string[]>('saved', []),
    setSaved: (saved: string[]) => set('saved', saved),
    getRecent: () => get<{ k: string; t: number }[]>('recent', []),
    setRecent: (recent: { k: string; t: number }[]) => set('recent', recent),
    getDownloads: () => get<DownloadRecord[]>('dl', []),
    setDownloads: (dl: DownloadRecord[]) => set('dl', dl),
    getContinueReading: () => get<ReadingProgress | null>('cr', null),
    setContinueReading: (cr: ReadingProgress | null) => set('cr', cr),
    getDocPage: (spec: string): number => {
      const map = get<Record<string, number>>('progMap', {});
      const p = map[spec];
      return typeof p === 'number' && p >= 1 ? p : 1;
    },
    setDocPage: (spec: string, page: number): void => {
      if (!spec || page < 1) return;
      const map = get<Record<string, number>>('progMap', {});
      map[spec] = page;
      const entries = Object.entries(map);
      if (entries.length > 60) {
        const trimmed = Object.fromEntries(entries.slice(-50));
        set('progMap', trimmed);
      } else {
        set('progMap', map);
      }
    },
    getCrDismissedSpec: () => get<string>('crDismissedSpec', ''),
    setCrDismissedSpec: (spec: string) => set('crDismissedSpec', spec),
    getTheme: () => get<ThemeMode>('theme', 'system'),
    setTheme: (theme: ThemeMode) => set('theme', theme),
    getComfort: () => get<ComfortMode>('comfort', 'normal'),
    setComfort: (comfort: ComfortMode) => set('comfort', comfort),
    getAiMode: () => get<AiMode>('aiMode', 'english'),
    setAiMode: (mode: AiMode) => set('aiMode', mode),
    getSupporterPlan: () => get<SupporterPlan | null>('supporter', null),
    setSupporterPlan: (plan: SupporterPlan | null) => set('supporter', plan),
    getRecentSearches: () => get<string[]>('rs', []),
    setRecentSearches: (rs: string[]) => set('rs', rs),
    getUnmetSearches: () => get<UnmetSearch[]>('unmet', []),
    setUnmetSearches: (u: UnmetSearch[]) => set('unmet', u),
    getReports: () => get<LocalReport[]>('reports', []),
    setReports: (r: LocalReport[]) => set('reports', r),
    getLeads: () => get<LocalLead[]>('leads', []),
    setLeads: (l: LocalLead[]) => set('leads', l)
  };
}

export type AppStore = ReturnType<typeof createStore>;
