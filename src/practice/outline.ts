/** Loads the published practice index and turns course outlines into a reader-compatible fallback tree. */
import type { PdfOutlineItem } from '../reader/pdf-engine';
import { loadPracticeIndex } from './index-client';

export interface OutlineNode {
  id: string;
  parent: string | null;
  title: string;
  level: number;
  role: string;
  pdf: number;
  printed?: number | string | null;
}

interface OutlineDoc {
  schema?: string;
  course: string;
  source?: {
    font_legacy?: boolean;
  };
  nodes: OutlineNode[];
}

const outlineNodesCache = new Map<string, Promise<OutlineNode[]>>();

/**
 * Load verified Block/Unit/Topic outline nodes for a course code.
 * Returns `[]` when missing, malformed, or flagged as legacy-font garbled text.
 */
export async function loadCourseOutlineNodes(courseCode: string): Promise<OutlineNode[]> {
  const code = courseCode.trim().toUpperCase();
  if (!code) return [];
  const cached = outlineNodesCache.get(code);
  if (cached) return cached;

  const task = (async (): Promise<OutlineNode[]> => {
    const idx = await loadPracticeIndex();
    const entry = idx?.courses?.[code];
    if (!entry?.outline_sha) return [];
    try {
      const res = await fetch(`/data/practice/outline/${encodeURIComponent(code)}.json?h=${entry.outline_sha.slice(0, 12)}`);
      if (!res.ok) return [];
      const doc = (await res.json()) as OutlineDoc;
      if ((doc.schema && doc.schema !== 'outline/1') || doc.source?.font_legacy || !Array.isArray(doc.nodes)) {
        return [];
      }
      return doc.nodes
        .map((node) => ({
          ...node,
          title: node.title.includes('\ufffd') ? node.title.slice(0, node.title.indexOf('\ufffd')).trim() : node.title.trim()
        }))
        .filter((node) => node.title.length > 0 && Number.isFinite(node.pdf) && node.pdf > 0);
    } catch {
      return [];
    }
  })();

  outlineNodesCache.set(code, task);
  return task;
}

/**
 * Load verified course outline items formatted for the PDF Reader Contents drawer.
 */
export async function loadCourseOutline(courseCode: string): Promise<PdfOutlineItem[]> {
  const nodes = await loadCourseOutlineNodes(courseCode);
  return nodes.map((n) => ({
    title: n.title,
    page: n.pdf,
    level: n.level
  }));
}
