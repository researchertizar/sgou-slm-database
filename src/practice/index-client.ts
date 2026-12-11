export interface PracticeIndexCourse {
  title: string;
  outline_sha?: string;
  outline_nodes?: number;
  papers_sha?: string;
  papers_count?: number;
  papers_parsed?: number;
  papers_tier?: 0 | 1 | 2 | 3;
  papers_status?: string;
}

export interface PracticeIndex {
  schema: string;
  courses: Record<string, PracticeIndexCourse>;
}

let indexPromise: Promise<PracticeIndex | null> | null = null;

/**
 * Lazily fetch and cache `/data/practice/index.json` once per session.
 * Never called on Home/Browse/Library boot — only when Subject or Reader needs it.
 */
export async function loadPracticeIndex(): Promise<PracticeIndex | null> {
  if (!indexPromise) {
    indexPromise = fetch('/data/practice/index.json')
      .then((res) => (res.ok ? (res.json() as Promise<PracticeIndex>) : null))
      .catch(() => null);
  }
  return indexPromise;
}

/** Reset cached index promise (for unit tests). */
export function resetPracticeIndexCache(): void {
  indexPromise = null;
}
