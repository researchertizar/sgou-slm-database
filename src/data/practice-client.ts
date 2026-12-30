/** Lazy loaders for published course outlines (703) and mark-weighted PYQ packs (477). */

export interface PracticeIndexCourse {
  outline_sha?: string;
  papers_sha?: string;
  papers_parsed?: number;
}

export interface PracticeIndexDoc {
  courses?: Record<string, PracticeIndexCourse>;
}

export interface OutlineNode {
  id: string;
  parent: string | null;
  title: string;
  level: number;
  role: string;
  pdf: number;
  printed?: number | string | null;
}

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

let indexPromise: Promise<PracticeIndexDoc | null> | null = null;
const outlineCache = new Map<string, Promise<OutlineNode[]>>();
const papersCache = new Map<string, Promise<CoursePapersSummary | null>>();

export function loadPracticeIndex(): Promise<PracticeIndexDoc | null> {
  if (indexPromise) return indexPromise;
  indexPromise = fetch('/data/practice/index.json')
    .then((r) => (r.ok ? (r.json() as Promise<PracticeIndexDoc>) : null))
    .catch(() => null);
  return indexPromise;
}

export function loadCourseOutlineNodes(courseCode: string): Promise<OutlineNode[]> {
  const code = courseCode.trim().toUpperCase();
  if (!code) return Promise.resolve([]);
  const cached = outlineCache.get(code);
  if (cached) return cached;

  const task = (async (): Promise<OutlineNode[]> => {
    const idx = await loadPracticeIndex();
    const entry = idx?.courses?.[code];
    if (!entry?.outline_sha) return [];
    try {
      const res = await fetch(`/data/practice/outline/${encodeURIComponent(code)}.json?h=${entry.outline_sha.slice(0, 12)}`);
      if (!res.ok) return [];
      const doc = (await res.json()) as { schema?: string; source?: { font_legacy?: boolean }; nodes?: OutlineNode[] };
      if ((doc.schema && doc.schema !== 'outline/1') || doc.source?.font_legacy || !Array.isArray(doc.nodes)) return [];
      const cleaned = doc.nodes
        .map((n) => ({
          ...n,
          title: n.title.includes('\ufffd') ? n.title.slice(0, n.title.indexOf('\ufffd')).trim() : n.title.trim()
        }))
        .filter((n) => n.title.length > 0 && Number.isFinite(n.pdf) && n.pdf > 0);

      // Clean scraper-fused "Block N <title> [N] Unit 1 <unitTitle>" entries into separate Block + Unit 1 nodes
      const normalized: OutlineNode[] = [];
      for (const node of cleaned) {
        const fused = node.role === 'block'
          ? node.title.match(/^(Block\s+\d+\s+.+?)(?:\s+\d+)?\s+(Unit\s+1\b.+)$/i)
          : null;
        if (fused?.[1] && fused[2]) {
          normalized.push({ ...node, title: fused[1].trim() });
          const hasUnit1 = cleaned.some((c) => c.parent === node.id && /^Unit\s+1\b/i.test(c.title));
          if (!hasUnit1) {
            normalized.push({
              id: `${node.id}-u1`,
              parent: node.id,
              title: fused[2].trim(),
              level: node.level + 1,
              role: 'unit',
              pdf: node.pdf,
              printed: node.printed
            });
          }
        } else {
          normalized.push(node);
        }
      }
      return normalized;
    } catch {
      return [];
    }
  })();

  outlineCache.set(code, task);
  return task;
}

export function loadCoursePapersSummary(courseCode: string): Promise<CoursePapersSummary | null> {
  const code = courseCode.trim().toUpperCase();
  if (!code) return Promise.resolve(null);
  const cached = papersCache.get(code);
  if (cached) return cached;

  const task = (async (): Promise<CoursePapersSummary | null> => {
    const idx = await loadPracticeIndex();
    const entry = idx?.courses?.[code];
    if (!entry?.papers_sha || !entry.papers_parsed || entry.papers_parsed <= 0) return null;
    try {
      const res = await fetch(`/data/practice/papers/${encodeURIComponent(code)}.json?h=${entry.papers_sha.slice(0, 12)}`);
      if (!res.ok) return null;
      const doc = (await res.json()) as CoursePapersSummary;
      if (doc.schema !== 'papers/1' || doc.tier === 0 || !Array.isArray(doc.unit_weights)) return null;
      return doc;
    } catch {
      return null;
    }
  })();

  papersCache.set(code, task);
  return task;
}
