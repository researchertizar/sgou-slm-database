/** Lazy-loaded official SGOU Syllabus & Digital Guidelines registry (/data/syllabi.json). */

export interface SyllabusDocLink {
  label: string;
  url: string;
  kind: 'syllabus' | 'guideline';
  scheme?: string;
}

export interface ProgrammeSyllabusEntry {
  id: string;
  progId: string | null;
  name: string;
  level: 'FYUG' | 'UG' | 'PG';
  scheme: string;
  syllabus: SyllabusDocLink[];
  guidelines: SyllabusDocLink[];
}

export interface SyllabiPayload {
  source: string;
  updatedAt: string;
  count: number;
  totalPdfs: number;
  entries: ProgrammeSyllabusEntry[];
}

let cachedPromise: Promise<SyllabiPayload | null> | null = null;

export function loadSyllabi(): Promise<SyllabiPayload | null> {
  if (!cachedPromise) {
    cachedPromise = fetch('/data/syllabi.json', { cache: 'default' })
      .then((res) => (res.ok ? (res.json() as Promise<SyllabiPayload>) : null))
      .catch(() => null);
  }
  return cachedPromise;
}

export function findSyllabusForProg(payload: SyllabiPayload | null, progId: string): ProgrammeSyllabusEntry | null {
  if (!payload) return null;
  const target = progId.toLowerCase();
  return payload.entries.find((e) => e.progId?.toLowerCase() === target) ?? null;
}
