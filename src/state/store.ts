/** Single reactive Signals store for SGOU Scholar v3. No component reads localStorage directly. */
import { signal } from '@preact/signals';
import type {
  ComfortMode,
  DownloadRecord,
  LocalLead,
  LocalReport,
  ReaderHighlight,
  ReadingProgress,
  ThemeMode,
  UiLang
} from '../core/types';

const PREFIX = 'sgou-st-';

function localDayKey(timestamp: number): string {
  const d = new Date(timestamp);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(`${PREFIX}${key}`);
    return raw !== null ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(`${PREFIX}${key}`, JSON.stringify(value));
  } catch {
    // private mode / storage quota full
  }
}

export interface UnmetSearch {
  q: string;
  t: number;
}

export function createReactiveStore() {
  const mine = signal<number | null>(readJson<number | null>('mine', null));
  const stars = signal<number[]>(readJson<number[]>('stars', []));
  const saved = signal<string[]>(readJson<string[]>('saved', []));
  const recent = signal<{ k: string; t: number }[]>(readJson<{ k: string; t: number }[]>('recent', []));
  const downloads = signal<DownloadRecord[]>(readJson<DownloadRecord[]>('dl', []));
  const continueReading = signal<ReadingProgress | null>(readJson<ReadingProgress | null>('cr', null));
  const crDismissedSpec = signal<string>(readJson<string>('crDismissedSpec', ''));
  const theme = signal<ThemeMode>(readJson<ThemeMode>('theme', 'system'));
  const comfort = signal<ComfortMode>(readJson<ComfortMode>('comfort', 'normal'));
  const lang = signal<UiLang>(readJson<string>('lang', 'en') === 'ml' ? 'ml' : 'en');
  const examMode = signal<boolean>(Boolean(readJson<boolean>('examMode', false)));
  const telemetryOptOut = signal<boolean>(Boolean(readJson<boolean>('telemetryOptOut', false)));
  const skipOnboarding = signal<boolean>(Boolean(readJson<boolean>('skip', false)));
  const guideSeen = signal<boolean>(Boolean(readJson<boolean>('guideSeen', false)));
  const recentSearches = signal<string[]>(readJson<string[]>('rs', []));
  const unmetSearches = signal<UnmetSearch[]>(readJson<UnmetSearch[]>('unmet', []));
  const reports = signal<LocalReport[]>(readJson<LocalReport[]>('reports', []));
  const leads = signal<LocalLead[]>(readJson<LocalLead[]>('leads', []));
  const weeklyGoalMinutes = signal<number>(
    [0, 60, 90, 150, 300].includes(readJson<number>('weeklyGoalMinutes', 0))
      ? readJson<number>('weeklyGoalMinutes', 0)
      : 0
  );
  const studySecondsByDay = signal<Record<string, number>>(readJson<Record<string, number>>('studySecondsByDay', {}));
  const bookmarks = signal<Record<string, number[]>>(readJson<Record<string, number[]>>('bookmarks', {}));
  const highlights = signal<Record<string, ReaderHighlight[]>>(readJson<Record<string, ReaderHighlight[]>>('highlights', {}));
  const progMap = signal<Record<string, number>>(readJson<Record<string, number>>('progMap', {}));
  const semMap = signal<Record<string, number>>({});
  const nextActionSnoozedUntil = signal<number>(readJson<number>('nextActionSnoozedUntil', 0));
  const hintsDismissed = signal<Record<string, boolean>>(readJson<Record<string, boolean>>('hintsDismissed', {}));
  const sessionCount = signal<number>(readJson<number>('sessionCount', 0));
  const lastSupportedAt = signal<number>(readJson<number>('lastSupportedAt', 0));
  const supportSnoozeUntil = signal<number>(readJson<number>('supportSnoozeUntil', 0));
  const assignmentDraftCount = signal<number>(readJson<number>('asgDraftCount', 0));
  const studentName = signal<string>(readJson<string>('studentName', ''));
  const dimWatermark = signal<boolean>(Boolean(readJson<boolean>('dimWatermark', false)));
  const installInviteEligible = signal<boolean>(Boolean(readJson<boolean>('installInviteEligible', false)));
  const installHide = signal<boolean>(Boolean(readJson<boolean>('installHide', false)));
  const supportNudgeLast = signal<number>(readJson<number>('nudge', 0));

  function getSemester(pi: number, fallback = 1): number {
    const key = `sem-${pi}`;
    const mem = semMap.value[key];
    if (typeof mem === 'number' && mem > 0) return mem;
    const disk = readJson<number>(key, fallback);
    return Number.isInteger(disk) && disk > 0 ? disk : fallback;
  }

  function setSemester(pi: number, sem: number): void {
    const key = `sem-${pi}`;
    writeJson(key, sem);
    semMap.value = { ...semMap.value, [key]: sem };
  }

  function recordStudySeconds(seconds: number, now = Date.now()): number {
    if (!Number.isFinite(seconds) || seconds < 30) return 0;
    const key = localDayKey(now);
    const cur = { ...studySecondsByDay.value };
    const existing = Number.isFinite(cur[key]) ? cur[key]! : 0;
    const accepted = Math.min(Math.floor(seconds), Math.max(0, 8 * 3600 - existing));
    if (!accepted) return existing;
    cur[key] = existing + accepted;
    const trimmed = Object.fromEntries(
      Object.entries(cur)
        .sort(([a], [b]) => b.localeCompare(a))
        .slice(0, 14)
    );
    studySecondsByDay.value = trimmed;
    writeJson('studySecondsByDay', trimmed);
    return trimmed[key]!;
  }

  function getStudyWeekSeconds(now = Date.now()): number {
    const all = studySecondsByDay.value;
    let total = 0;
    for (let i = 0; i < 7; i++) {
      const d = new Date(now);
      d.setDate(d.getDate() - i);
      total += Number(all[localDayKey(d.getTime())]) || 0;
    }
    return total;
  }

  return {
    // Signals (read directly inside Preact components for fine-grained reactivity)
    mine,
    stars,
    saved,
    recent,
    downloads,
    continueReading,
    crDismissedSpec,
    theme,
    comfort,
    lang,
    examMode,
    telemetryOptOut,
    skipOnboarding,
    guideSeen,
    recentSearches,
    unmetSearches,
    reports,
    leads,
    weeklyGoalMinutes,
    studySecondsByDay,
    bookmarks,
    highlights,
    progMap,
    nextActionSnoozedUntil,
    hintsDismissed,
    sessionCount,
    lastSupportedAt,
    supportSnoozeUntil,
    assignmentDraftCount,
    studentName,
    dimWatermark,
    installInviteEligible,
    installHide,
    supportNudgeLast,

    // Generic raw accessor (only for migrations/tests)
    get: readJson,
    set: writeJson,

    // Domain setters
    setMine(pi: number | null) {
      mine.value = pi;
      writeJson('mine', pi);
    },
    setStars(list: number[]) {
      stars.value = list;
      writeJson('stars', list);
    },
    toggleStar(pi: number): boolean {
      const cur = [...stars.value];
      const pos = cur.indexOf(pi);
      let added = false;
      if (pos > -1) {
        cur.splice(pos, 1);
        if (mine.value === pi) {
          mine.value = cur[0] ?? null;
          writeJson('mine', mine.value);
        }
      } else {
        cur.push(pi);
        added = true;
        if (mine.value === null) {
          mine.value = pi;
          writeJson('mine', pi);
        }
      }
      stars.value = cur;
      writeJson('stars', cur);
      return added;
    },
    setSaved(list: string[]) {
      saved.value = list;
      writeJson('saved', list);
    },
    toggleSaved(key: string): boolean {
      const cur = [...saved.value];
      const pos = cur.indexOf(key);
      let added = false;
      if (pos > -1) cur.splice(pos, 1);
      else {
        cur.unshift(key);
        added = true;
      }
      saved.value = cur;
      writeJson('saved', cur);
      return added;
    },
    pushRecent(key: string) {
      const next = [{ k: key, t: Date.now() }, ...recent.value.filter((r) => r.k !== key)].slice(0, 15);
      recent.value = next;
      writeJson('recent', next);
    },
    clearRecent() {
      recent.value = [];
      writeJson('recent', []);
    },
    setDownloads(list: DownloadRecord[]) {
      downloads.value = list;
      writeJson('dl', list);
    },
    isDownloaded(url: string): boolean {
      return downloads.value.some((d) => d.url === url);
    },
    setContinueReading(cr: ReadingProgress | null) {
      const next = cr ? { ...cr, updatedAt: Date.now() } : null;
      continueReading.value = next;
      writeJson('cr', next);
    },
    setCrDismissedSpec(spec: string) {
      crDismissedSpec.value = spec;
      writeJson('crDismissedSpec', spec);
    },
    getDocPage(spec: string): number {
      const p = progMap.value[spec];
      return typeof p === 'number' && p >= 1 ? p : 1;
    },
    setDocPage(spec: string, page: number) {
      if (!spec || page < 1) return;
      const copy = { ...progMap.value };
      delete copy[spec];
      copy[spec] = page;
      const entries = Object.entries(copy);
      const trimmed = Object.fromEntries(entries.length > 60 ? entries.slice(-50) : entries);
      progMap.value = trimmed;
      writeJson('progMap', trimmed);
    },
    getSemester,
    setSemester,
    setTheme(next: ThemeMode) {
      theme.value = next;
      writeJson('theme', next);
    },
    setComfort(next: ComfortMode) {
      comfort.value = next;
      writeJson('comfort', next);
    },
    setLang(next: UiLang) {
      lang.value = next;
      writeJson('lang', next);
    },
    setExamMode(on: boolean) {
      examMode.value = on;
      writeJson('examMode', on);
    },
    setTelemetryOptOut(off: boolean) {
      telemetryOptOut.value = off;
      writeJson('telemetryOptOut', off);
    },
    setSkipOnboarding(skip: boolean) {
      skipOnboarding.value = skip;
      writeJson('skip', skip);
    },
    setGuideSeen(seen: boolean) {
      guideSeen.value = seen;
      writeJson('guideSeen', seen);
    },
    setRecentSearches(list: string[]) {
      recentSearches.value = list;
      writeJson('rs', list);
    },
    addUnmetSearch(q: string) {
      const clean = q.trim();
      if (clean.length < 3) return;
      const next = [{ q: clean, t: Date.now() }, ...unmetSearches.value.filter((u) => u.q !== clean)].slice(0, 30);
      unmetSearches.value = next;
      writeJson('unmet', next);
    },
    addReport(r: LocalReport) {
      const next = [r, ...reports.value].slice(0, 30);
      reports.value = next;
      writeJson('reports', next);
    },
    addLead(l: LocalLead) {
      const next = [l, ...leads.value].slice(0, 20);
      leads.value = next;
      writeJson('leads', next);
    },
    setWeeklyGoalMinutes(m: number) {
      const valid = [0, 60, 90, 150, 300].includes(m) ? m : 0;
      weeklyGoalMinutes.value = valid;
      writeJson('weeklyGoalMinutes', valid);
    },
    recordStudySeconds,
    getStudyWeekSeconds,
    setNextActionSnoozedUntil(until: number) {
      const v = Math.max(0, Math.floor(until));
      nextActionSnoozedUntil.value = v;
      writeJson('nextActionSnoozedUntil', v);
    },
    getDocBookmarks(spec: string): number[] {
      return bookmarks.value[spec] ?? [];
    },
    toggleDocBookmark(spec: string, page: number): { pages: number[]; added: boolean } {
      const cur = [...(bookmarks.value[spec] ?? [])];
      const pos = cur.indexOf(page);
      let added = false;
      if (pos > -1) cur.splice(pos, 1);
      else {
        cur.push(page);
        cur.sort((a, b) => a - b);
        added = true;
      }
      const next = { ...bookmarks.value };
      if (cur.length) next[spec] = cur;
      else delete next[spec];
      bookmarks.value = next;
      writeJson('bookmarks', next);
      return { pages: cur, added };
    },
    getDocHighlights(spec: string): ReaderHighlight[] {
      return highlights.value[spec] ?? [];
    },
    addDocHighlight(spec: string, page: number, text: string): ReaderHighlight[] {
      const clean = text.trim().slice(0, 500);
      if (!spec || !clean) return [];
      const list = [...(highlights.value[spec] ?? [])];
      if (!list.some((h) => h.page === page && h.text === clean)) {
        list.unshift({ id: `h_${Date.now().toString(36)}`, spec, page, text: clean, t: Date.now() });
      }
      const trimmed = list.slice(0, 40);
      highlights.value = { ...highlights.value, [spec]: trimmed };
      writeJson('highlights', highlights.value);
      return trimmed;
    },
    removeDocHighlight(spec: string, id: string): void {
      const next = (highlights.value[spec] ?? []).filter((h) => h.id !== id);
      const copy = { ...highlights.value };
      if (next.length) copy[spec] = next;
      else delete copy[spec];
      highlights.value = copy;
      writeJson('highlights', copy);
    },
    dismissHint(hintId: string) {
      const next = { ...hintsDismissed.value, [hintId]: true };
      hintsDismissed.value = next;
      writeJson('hintsDismissed', next);
    },
    incrementSession() {
      const next = sessionCount.value + 1;
      sessionCount.value = next;
      writeJson('sessionCount', next);
    },
    setLastSupportedAt(ts: number) {
      lastSupportedAt.value = ts;
      writeJson('lastSupportedAt', ts);
    },
    setSupportSnoozeUntil(ts: number) {
      supportSnoozeUntil.value = ts;
      writeJson('supportSnoozeUntil', ts);
    },
    setSupportNudgeLast(ts: number) {
      supportNudgeLast.value = ts;
      writeJson('nudge', ts);
    },
    setAssignmentDraftCount(n: number) {
      assignmentDraftCount.value = Math.max(0, n);
      writeJson('asgDraftCount', assignmentDraftCount.value);
    },
    setStudentName(name: string) {
      const clean = name.trim().slice(0, 64);
      studentName.value = clean;
      writeJson('studentName', clean);
    },
    setDimWatermark(on: boolean) {
      dimWatermark.value = Boolean(on);
      writeJson('dimWatermark', dimWatermark.value);
    },
    setInstallInviteEligible(on: boolean) {
      installInviteEligible.value = on;
      writeJson('installInviteEligible', on);
    },
    setInstallHide(on: boolean) {
      installHide.value = on;
      writeJson('installHide', on);
    }
  };
}

export type V3Store = ReturnType<typeof createReactiveStore>;
