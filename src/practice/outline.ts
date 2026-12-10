import type { PdfOutlineItem } from '../reader/pdf-engine';

interface PracticeIndexCourse {
  title: string;
  outline_sha: string;
  outline_nodes: number;
}

interface PracticeIndex {
  schema: string;
  courses: Record<string, PracticeIndexCourse>;
}

interface OutlineNode {
  id: string;
  title: string;
  level: number;
  role: string;
  pdf: number;
  printed?: number | string | null;
}

interface OutlineDoc {
  schema: string;
  course: string;
  nodes: OutlineNode[];
}

let indexPromise: Promise<PracticeIndex | null> | null = null;
const outlineCache = new Map<string, Promise<PdfOutlineItem[]>>();

async function loadPracticeIndex(): Promise<PracticeIndex | null> {
  if (!indexPromise) {
    indexPromise = fetch('/data/practice/index.json')
      .then((res) => (res.ok ? (res.json() as Promise<PracticeIndex>) : null))
      .catch(() => null);
  }
  return indexPromise;
}

/**
 * Load verified course outline nodes from `/data/practice/outline/<code>.json`
 * as a fallback when a textbook PDF has no embedded bookmarks.
 */
export async function loadCourseOutline(courseCode: string): Promise<PdfOutlineItem[]> {
  const code = courseCode.trim().toUpperCase();
  if (!code) return [];
  const cached = outlineCache.get(code);
  if (cached) return cached;

  const task = (async (): Promise<PdfOutlineItem[]> => {
    const idx = await loadPracticeIndex();
    const entry = idx?.courses?.[code];
    if (!entry?.outline_sha) return [];
    try {
      const res = await fetch(`/data/practice/outline/${encodeURIComponent(code)}.json?h=${entry.outline_sha.slice(0, 12)}`);
      if (!res.ok) return [];
      const doc = (await res.json()) as OutlineDoc;
      if (doc.schema !== 'outline/1' || !Array.isArray(doc.nodes)) return [];
      return doc.nodes.map((n) => ({
        title: n.title,
        page: n.pdf,
        level: n.level
      }));
    } catch {
      return [];
    }
  })();

  outlineCache.set(code, task);
  return task;
}
