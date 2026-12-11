/** Typed persistence facade for preferences and study state; callers should use these bounded operations, not raw storage. */
import type { AiMode, ComfortMode, DownloadRecord, ReaderHighlight, ReadingProgress, StudentProfile, StudyProgress, ThemeMode, UiLang } from '../types/catalogue';

const PREFIX = 'sgou-st-';
const NUDGE_COOLDOWN_MS = 48 * 3600 * 1000;
const DAILY_FREE_AI_LIMIT = 5;

function localDayKey(timestamp: number): string {
  const d = new Date(timestamp);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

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
      if (key === 'mine' || key === 'lang' || key === 'examMode' || key === 'theme' || key === 'comfort' || key === 'reminderSchedule' || /^sem-\d+$/.test(key)) {
        persistStudentProfile();
      }
    } catch {
      // ignore storage full/private mode errors
    }
  }

  function buildStudentProfile(): StudentProfile {
    // Keep the versioned profile as a normalized snapshot of existing preference keys for backward compatibility.
    const programmeIndex = get<number | null>('mine', null);
    const semester = programmeIndex == null ? null : get<number | null>(`sem-${programmeIndex}`, null);
    const reminder = get<{ enabled?: boolean; days?: number[]; localTime?: string }>('reminderSchedule', {});
    return {
      schemaVersion: 1,
      programmeIndex: Number.isInteger(programmeIndex) && programmeIndex! >= 0 ? programmeIndex : null,
      semester: Number.isInteger(semester) && semester! > 0 ? semester : null,
      language: get<string>('lang', 'en') === 'ml' ? 'ml' : 'en',
      examMode: Boolean(get<boolean>('examMode', false)),
      theme: (['system', 'light', 'dark'].includes(get<string>('theme', 'system')) ? get<ThemeMode>('theme', 'system') : 'system'),
      comfort: (['normal', 'sepia', 'dark', 'contrast'].includes(get<string>('comfort', 'normal')) ? get<ComfortMode>('comfort', 'normal') : 'normal'),
      reminders: {
        enabled: Boolean(reminder.enabled),
        days: Array.isArray(reminder.days) ? reminder.days.filter((day) => Number.isInteger(day) && day >= 0 && day <= 6).slice(0, 7) : [],
        localTime: typeof reminder.localTime === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(reminder.localTime) ? reminder.localTime : ''
      }
    };
  }

  function persistStudentProfile(): void {
    try {
      localStorage.setItem(`${PREFIX}studentProfile.v1`, JSON.stringify(buildStudentProfile()));
      localStorage.setItem(`${PREFIX}studyStateVersion`, '1');
    } catch { /* keep legacy preferences usable if storage is unavailable */ }
  }

  // Idempotent upgrade: a missing/older profile snapshot is rebuilt from the legacy keys without deleting them.
  if (get<number>('studyStateVersion', 0) < 1) persistStudentProfile();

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
    setContinueReading: (cr: ReadingProgress | null) => set('cr', cr ? { ...cr, updatedAt: Date.now() } : null),
    getStudentProfile: () => buildStudentProfile(),
    setStudentProfile: (profile: StudentProfile) => {
      if (profile.schemaVersion !== 1) return;
      set('mine', profile.programmeIndex);
      if (profile.programmeIndex != null && profile.semester != null) set(`sem-${profile.programmeIndex}`, profile.semester);
      set('lang', profile.language === 'ml' ? 'ml' : 'en');
      set('examMode', Boolean(profile.examMode));
      set('theme', profile.theme);
      set('comfort', profile.comfort);
      set('reminderSchedule', profile.reminders);
      persistStudentProfile();
    },
    getStudyProgress: (docSpec: string): StudyProgress => {
      const pages = get<Record<string, number>>('progMap', {});
      const currentPage = Number.isInteger(pages[docSpec]) && pages[docSpec]! > 0 ? pages[docSpec]! : 1;
      const reading = get<ReadingProgress | null>('cr', null);
      const totalPages = reading?.spec === docSpec && Number.isInteger(reading.total) && reading.total > 0 ? reading.total : null;
      const highlights = get<Record<string, ReaderHighlight[]>>('highlights', {});
      const bookmarks = get<Record<string, number[]>>('bookmarks', {});
      const pageUpdated = get<Record<string, number>>('pageUpdatedAt', {});
      return {
        schemaVersion: 1,
        docSpec,
        currentPage,
        totalPages,
        lastUpdatedAt: Math.max(pageUpdated[docSpec] ?? 0, reading?.spec === docSpec ? reading.updatedAt ?? 0 : 0),
        completion: totalPages != null && currentPage >= totalPages ? 'complete' : 'in_progress',
        bookmarks: Array.isArray(bookmarks[docSpec]) ? bookmarks[docSpec]! : [],
        highlights: Array.isArray(highlights[docSpec]) ? highlights[docSpec]! : []
      };
    },
    getDocPage: (spec: string): number => {
      const map = get<Record<string, number>>('progMap', {});
      const p = map[spec];
      return typeof p === 'number' && p >= 1 ? p : 1;
    },
    setDocPage: (spec: string, page: number): void => {
      if (!spec || page < 1) return;
      const map = get<Record<string, number>>('progMap', {});
      delete map[spec];
      map[spec] = page;
      const updated = get<Record<string, number>>('pageUpdatedAt', {});
      delete updated[spec];
      updated[spec] = Date.now();
      const entries = Object.entries(map);
      const retained = entries.length > 60 ? entries.slice(-50) : entries;
      const retainedKeys = new Set(retained.map(([key]) => key));
      const trimmed = Object.fromEntries(retained);
      set('progMap', trimmed);
      set('pageUpdatedAt', Object.fromEntries(Object.entries(updated).filter(([key]) => retainedKeys.has(key))));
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
    setLeads: (l: LocalLead[]) => set('leads', l),
    getLang: (): UiLang => (get<string>('lang', 'en') === 'ml' ? 'ml' : 'en'),
    setLang: (lang: UiLang) => set('lang', lang),
    getExamMode: () => Boolean(get<boolean>('examMode', false)),
    setExamMode: (on: boolean) => set('examMode', Boolean(on)),
    getTelemetryOptOut: () => Boolean(get<boolean>('telemetryOptOut', false)),
    setTelemetryOptOut: (off: boolean) => set('telemetryOptOut', Boolean(off)),
    getGuideSeen: () => Boolean(get<boolean>('guideSeen', false)),
    setGuideSeen: (seen: boolean) => set('guideSeen', Boolean(seen)),
    getNextActionSnoozedUntil: () => {
      const until = get<number>('nextActionSnoozedUntil', 0);
      return Number.isFinite(until) && until > Date.now() ? until : 0;
    },
    setNextActionSnoozedUntil: (until: number) => set('nextActionSnoozedUntil', Math.max(0, Math.floor(until))),
    getWeeklyGoalMinutes: () => {
      const n = get<number>('weeklyGoalMinutes', 0);
      return [0, 60, 90, 150, 300].includes(n) ? n : 0;
    },
    setWeeklyGoalMinutes: (minutes: number) => set('weeklyGoalMinutes', [0, 60, 90, 150, 300].includes(minutes) ? minutes : 0),
    recordStudySeconds: (seconds: number, now = Date.now()): number => {
      if (!Number.isFinite(seconds) || seconds < 30) return 0;
      const key = localDayKey(now);
      const all = get<Record<string, number>>('studySecondsByDay', {});
      const current = Number.isFinite(all[key]) ? all[key]! : 0;
      const accepted = Math.min(Math.floor(seconds), Math.max(0, 8 * 3600 - current));
      if (!accepted) return current;
      all[key] = current + accepted;
      const keep = Object.entries(all).sort(([a], [b]) => b.localeCompare(a)).slice(0, 14);
      set('studySecondsByDay', Object.fromEntries(keep));
      return current + accepted;
    },
    getStudyWeekSeconds: (now = Date.now()): number => {
      const all = get<Record<string, number>>('studySecondsByDay', {});
      let total = 0;
      for (let offset = 0; offset < 7; offset++) {
        const d = new Date(now);
        d.setDate(d.getDate() - offset);
        total += Number(all[localDayKey(d.getTime())]) || 0;
      }
      return total;
    },
    getDocBookmarks: (spec: string): number[] => {
      const all = get<Record<string, number[]>>('bookmarks', {});
      return Array.isArray(all[spec]) ? all[spec]! : [];
    },
    toggleDocBookmark: (spec: string, page: number): { pages: number[]; added: boolean } => {
      const all = get<Record<string, number[]>>('bookmarks', {});
      const list = Array.isArray(all[spec]) ? [...all[spec]!] : [];
      const pos = list.indexOf(page);
      let added = false;
      if (pos > -1) {
        list.splice(pos, 1);
      } else {
        list.push(page);
        list.sort((a, b) => a - b);
        added = true;
      }
      if (list.length) all[spec] = list;
      else delete all[spec];
      set('bookmarks', all);
      return { pages: list, added };
    },
    getDocHighlights: (spec: string): ReaderHighlight[] => {
      const all = get<Record<string, ReaderHighlight[]>>('highlights', {});
      return Array.isArray(all[spec]) ? all[spec]! : [];
    },
    addDocHighlight: (spec: string, page: number, text: string): ReaderHighlight[] => {
      const clean = text.trim().slice(0, 500);
      if (!spec || !clean) return [];
      const all = get<Record<string, ReaderHighlight[]>>('highlights', {});
      const list = Array.isArray(all[spec]) ? [...all[spec]!] : [];
      if (!list.some((h) => h.page === page && h.text === clean)) {
        list.unshift({ id: `h_${Date.now().toString(36)}`, spec, page, text: clean, t: Date.now() });
      }
      all[spec] = list.slice(0, 40);
      set('highlights', all);
      return all[spec]!;
    },
    removeDocHighlight: (spec: string, id: string): ReaderHighlight[] => {
      const all = get<Record<string, ReaderHighlight[]>>('highlights', {});
      const next = (all[spec] ?? []).filter((h) => h.id !== id);
      if (next.length) all[spec] = next;
      else delete all[spec];
      set('highlights', all);
      return next;
    }
  };
}

export type AppStore = ReturnType<typeof createStore>;
