import { loadPracticeIndex } from './index-client';

export interface UnitWeight {
  node_id: string;
  title?: string;
  sessions_hit: number;
  sessions_total: number;
  total_marks: number;
  avg_marks?: number;
  mark_share_pct: number;
  sec_types: string[];
  repeat_count: number;
}

export interface PaperFamily {
  family: string;
  sessions_count: number;
  avg_marks: number;
  topic_hint: string;
  nodes: string[];
}

export interface CoursePapersSummary {
  schema: string;
  course: string;
  mode: 'reference' | 'full';
  unique_sessions: number;
  tier: 0 | 1 | 2 | 3;
  total_marks_observed?: number;
  unit_weights: UnitWeight[];
  families: PaperFamily[];
}

const papersCache = new Map<string, Promise<CoursePapersSummary | null>>();

/**
 * Lazily fetch mark-weighted PYQ intelligence for the active course only.
 * Skips network fetch entirely when index.json reports 0 parsed sessions.
 */
export async function loadCoursePapersSummary(courseCode: string): Promise<CoursePapersSummary | null> {
  const code = courseCode.trim().toUpperCase();
  if (!code) return null;
  const cached = papersCache.get(code);
  if (cached) return cached;

  const task = (async (): Promise<CoursePapersSummary | null> => {
    const idx = await loadPracticeIndex();
    const entry = idx?.courses?.[code];
    if (!entry?.papers_sha || !entry.papers_parsed || entry.papers_parsed <= 0) {
      return null;
    }
    try {
      const res = await fetch(
        `/data/practice/papers/${encodeURIComponent(code)}.json?h=${entry.papers_sha.slice(0, 12)}`
      );
      if (!res.ok) return null;
      const doc = (await res.json()) as CoursePapersSummary;
      if (doc.schema !== 'papers/1' || doc.tier === 0 || !Array.isArray(doc.unit_weights)) {
        return null;
      }
      return doc;
    } catch {
      return null;
    }
  })();

  papersCache.set(code, task);
  return task;
}

export function resetCoursePapersCache(): void {
  papersCache.clear();
}
