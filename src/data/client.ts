/** Catalogue boundary: normalize published data into domain indexes and provide safe lookup, search, and formatting helpers. */
import type {
  CatalogueIndex,
  CatalogueManifest,
  Doc,
  Level,
  PaperEntry,
  Programme,
  RawProgramme,
  Subject
} from '../types/catalogue';

export const CDN_PREFIX = 'https://d198y4z1gpgoxg.cloudfront.net/uploads/';

export const LEVEL_INFO: Record<Level, { label: string; full: string; desc: string; group: string }> = {
  FYUG: {
    label: '4yr',
    full: '4yr FYUG',
    desc: 'Four-year undergraduate (FYUG)',
    group: 'Undergraduate \u00b7 FYUG (4yr)'
  },
  UG: {
    label: '3yr',
    full: '3yr UG',
    desc: 'Three-year undergraduate',
    group: 'Undergraduate \u00b7 UG (3yr)'
  },
  PG: {
    label: '2yr',
    full: '2yr PG',
    desc: 'Two-year postgraduate',
    group: 'Postgraduate \u00b7 PG (2yr)'
  }
};

export function normalizeBatch(raw: unknown): string {
  const t = String(raw ?? '').trim();
  return !t || t.toUpperCase() === 'N/A' ? 'Batch not listed' : t;
}

export function fullUrl(pathOrUrl: string): string {
  return /^https?:\/\//i.test(pathOrUrl) ? pathOrUrl : `${CDN_PREFIX}${pathOrUrl}`;
}

export function safeFilename(name: string): string {
  return name.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim();
}

export function escHtml(s: unknown): string {
  return String(s ?? '').replace(/[&<>"']/g, (ch) => {
    switch (ch) {
      case '&': return '&amp;';
      case '<': return '&lt;';
      case '>': return '&gt;';
      case '"': return '&quot;';
      case "'": return '&#39;';
      default: return ch;
    }
  });
}

export function progMonogram(prog: Pick<Programme, 's'>): string {
  const clean = (prog.s || '').replace(/\([^)]*\)/g, '').trim();
  const compact = clean.replace(/\./g, ' ').trim();
  const words = compact.split(/[\s-]+/).filter(Boolean);
  if (!words.length) return 'SG';

  const joined2 = `${words[0] ?? ''}${words[1] ?? ''}`.toUpperCase();
  if (/^(BCOM|MCOM|BBA|BCA|MBA|MCA|MSW)$/.test(joined2)) return joined2;
  const firstUp = (words[0] ?? '').toUpperCase();
  if (/^(BCOM|MCOM|BBA|BCA|MBA|MCA|MSW)$/.test(firstUp)) return firstUp;

  const rest = /^(BA|MA|BSC|MSC)$/.test(joined2)
    ? words.slice(2)
    : /^(BA|MA|BSC|MSC)$/.test(firstUp)
      ? words.slice(1)
      : words;
  const sig = rest.filter((w) => !/^(and|of|in|for|the|ul|language|literature)$/i.test(w));
  if (sig.length >= 2) return `${sig[0]!.charAt(0)}${sig[1]!.charAt(0)}`.toUpperCase();
  if (sig.length === 1) return sig[0]!.slice(0, 2).toUpperCase();
  return firstUp.slice(0, 3) || 'SG';
}

export function extractYear(doc: Pick<Doc, 'session'>): string {
  const match = (doc.session || '').match(/\d{4}/);
  return match ? match[0] : 'n.d.';
}

export function formatApa(doc: Doc): string {
  const kindLabel = doc.kind === 'book' ? 'Textbook' : 'Question paper';
  return `Sree Narayana Guru Open University. (${extractYear(doc)}). ${doc.name}${doc.code ? ` (${doc.code})` : ''} [${kindLabel}]. SGOU. ${doc.url}`;
}

export function formatMla(doc: Doc): string {
  const kindLabel = doc.kind === 'book' ? 'Textbook' : 'Question paper';
  return `Sree Narayana Guru Open University. \u201c${doc.name}.\u201d ${kindLabel}${doc.session ? `, ${doc.session}` : ''}, SGOU, ${doc.url}.`;
}

export function subjectMeta(subject: Subject): string {
  const n = subject.papers.length;
  return n ? `Book \u00b7 ${n} ${n === 1 ? 'paper' : 'papers'}` : 'Book';
}

/** Build indexed lookup structures from raw compacted `data.json` records (assignments excluded). */
export function buildCatalogueIndex(raw: RawProgramme[], verifiedAt?: string): CatalogueIndex {
  const programmes: Programme[] = [];
  const subjects: Subject[] = [];
  const byKey = new Map<string, Subject>();
  const byCode = new Map<string, Subject>();
  const byProgId = new Map<string, Programme>();

  let totalBooks = 0;
  let totalPapers = 0;
  let unmatchedPapers = 0;
  let flaggedPapers = 0;

  raw.forEach((rp, pi) => {
    const codeMap = new Map<string, Subject[]>();
    const progCourses: Subject[] = [];
    const semNums: number[] = [];

    for (const [semNum, tupleList] of rp.sem) {
      semNums.push(semNum);
      for (const [cname, ccode, cpath] of tupleList) {
        const key = `${pi}-${progCourses.length}`;
        const subj: Subject = {
          key,
          pi,
          ci: progCourses.length,
          sem: semNum,
          name: cname,
          code: ccode,
          path: cpath,
          papers: []
        };
        progCourses.push(subj);
        subjects.push(subj);
        byKey.set(key, subj);
        const normCode = ccode.trim().toUpperCase();
        if (normCode) {
          if (!byCode.has(normCode)) byCode.set(normCode, subj);
          const list = codeMap.get(normCode) ?? [];
          list.push(subj);
          codeMap.set(normCode, list);
        }
        totalBooks++;
      }
    }

    semNums.sort((a, b) => a - b);

    const extra: Record<number, PaperEntry[]> = {};
    const progPapers: PaperEntry[] = [];
    let progUnmatched = 0;

    rp.p.forEach((pTuple, xi) => {
      totalPapers++;
      const [code, title, sem, sortYm, session, batch, path, bad] = pTuple;
      if (bad) flaggedPapers++;
      const entry: PaperEntry = {
        code,
        title,
        sem,
        sortYm,
        session,
        batch: normalizeBatch(batch),
        path,
        bad,
        pi,
        xi
      };
      progPapers.push(entry);

      const matches = code ? codeMap.get(code.trim().toUpperCase()) : undefined;
      if (matches && matches.length > 0) {
        for (const s of matches) s.papers.push(entry);
      } else {
        (extra[sem] ??= []).push(entry);
        progUnmatched++;
        unmatchedPapers++;
      }
    });

    for (const subj of progCourses) {
      subj.papers.sort((a, b) => b.sortYm - a.sortYm);
    }

    const prog: Programme = {
      index: pi,
      id: rp.id,
      n: rp.n,
      s: rp.s,
      l: rp.l,
      semNums,
      courses: progCourses,
      papers: progPapers,
      extra,
      unmatchedCount: progUnmatched
    };

    programmes.push(prog);
    byProgId.set(rp.id.toLowerCase(), prog);
  });

  const docsOf = (subject: Subject): Doc[] => {
    const prog = programmes[subject.pi]!;
    const docs: Doc[] = [
      {
        spec: `c|${subject.key}|0`,
        kind: 'book',
        title: 'Textbook',
        sub: 'Self-learning material',
        session: '',
        url: fullUrl(subject.path),
        bad: '',
        code: subject.code,
        name: subject.name,
        prog: prog.s,
        lv: prog.l,
        sem: subject.sem,
        fname: safeFilename(`${subject.code} ${subject.name} - Textbook`)
      }
    ];
    subject.papers.forEach((p, idx) => {
      docs.push({
        spec: `c|${subject.key}|${idx + 1}`,
        kind: 'paper',
        title: `Question paper${p.session ? ` \u00b7 ${p.session}` : ''}`,
        sub: normalizeBatch(p.batch),
        session: p.session,
        url: fullUrl(p.path),
        bad: p.bad,
        code: subject.code,
        name: subject.name,
        prog: prog.s,
        lv: prog.l,
        sem: subject.sem,
        fname: safeFilename(`${subject.code} ${subject.name} - Question paper ${p.session || 'undated'}`)
      });
    });
    return docs;
  };

  const docFromSpec = (spec: string): Doc | null => {
    const parts = spec.split('|');
    if (parts[0] === 'c') {
      const subj = byKey.get(parts[1] ?? '');
      const idx = Number(parts[2] ?? -1);
      if (!subj || !Number.isInteger(idx) || idx < 0) return null;
      return docsOf(subj)[idx] ?? null;
    }
    if (parts[0] === 'x') {
      const pi = Number(parts[1] ?? -1);
      const xi = Number(parts[2] ?? -1);
      const prog = programmes[pi];
      const p = prog?.papers[xi];
      if (!prog || !p) return null;
      return {
        spec,
        kind: 'paper',
        title: `Question paper${p.session ? ` \u00b7 ${p.session}` : ''}`,
        sub: normalizeBatch(p.batch),
        session: p.session,
        url: fullUrl(p.path),
        bad: p.bad,
        code: p.code,
        name: p.title || 'Question paper',
        prog: prog.s,
        lv: prog.l,
        sem: p.sem,
        fname: safeFilename(`${p.code || ''} ${p.title || 'Question paper'} - Question paper ${p.session || 'undated'}`)
      };
    }
    return null;
  };

  return {
    programmes,
    subjects,
    byKey,
    byCode,
    byProgId,
    verifiedAt,
    counts: {
      programmes: programmes.length,
      books: totalBooks,
      papers: totalPapers,
      unmatchedPapers,
      flaggedPapers
    },
    docsOf,
    docFromSpec
  };
}

/** Normalize common student wording and spelling before matching; keep this pure so search and suggestions agree. */
export function parseAcademicQuery(raw: string): string {
  return (raw || '')
    .toLowerCase()
    .trim()
    .replace(/semister/g, 'semester')
    .replace(/\btextbooks?\b/g, 'slm')
    .replace(/\bquestion papers?\b/g, 'pyq')
    .replace(/\bfirst\s+(?:sem|semester)\b/g, 'sem 1')
    .replace(/\bsecond\s+(?:sem|semester)\b/g, 'sem 2')
    .replace(/\bthird\s+(?:sem|semester)\b/g, 'sem 3')
    .replace(/\bfourth\s+(?:sem|semester)\b/g, 'sem 4')
    .replace(/\bfifth\s+(?:sem|semester)\b/g, 'sem 5')
    .replace(/\bsixth\s+(?:sem|semester)\b/g, 'sem 6')
    .replace(/\b(bcom)\b/g, 'commerce');
}

/** Edit distance used only for a zero-result suggestion, not for the primary result ranking. */
function levenshtein(a: string, b: string): number {
  const dp: number[][] = Array.from({ length: b.length + 1 }, (_, i) => [i]);
  for (let j = 0; j <= a.length; j++) dp[0]![j] = j;
  for (let i = 1; i <= b.length; i++) {
    for (let j = 1; j <= a.length; j++) {
      dp[i]![j] =
        b[i - 1] === a[j - 1]
          ? dp[i - 1]![j - 1]!
          : 1 + Math.min(dp[i - 1]![j - 1]!, dp[i]![j - 1]!, dp[i - 1]![j]!);
    }
  }
  return dp[b.length]![a.length]!;
}

/** Suggest a spelling correction from subject/programme vocabulary when zero matches occur. */
export function suggestSearchTerm(index: CatalogueIndex, rawQuery: string): string {
  const tokens = parseAcademicQuery(rawQuery).split(/\s+/).filter(Boolean);
  if (!tokens.length || rawQuery.trim().length < 3) return '';
  const vocab = new Set<string>();
  for (const s of index.subjects) {
    for (const w of s.name.toLowerCase().split(/[^a-z0-9]+/)) {
      if (w.length >= 4) vocab.add(w);
    }
  }
  const t0 = tokens[0]!;
  let minD = t0.length >= 8 ? 5 : 3;
  let best = '';
  for (const w of vocab) {
    const d = levenshtein(t0, w);
    if (d < minD) {
      minD = d;
      best = w;
    }
  }
  return best;
}

/** All normalized tokens must match; ordering then favors exact/prefix course-code and title matches. */
export function searchSubjects(index: CatalogueIndex, rawQuery: string): Subject[] {
  const q = parseAcademicQuery(rawQuery);
  if (!q) return [];
  const tokens = q.split(/\s+/).filter(Boolean);

  const hits = index.subjects.filter((s) => {
    const prog = index.programmes[s.pi]!;
    const hay = `${s.name} ${s.code} ${prog.s} ${prog.n} sem ${s.sem} ${s.papers.length ? 'pyq' : ''} slm`.toLowerCase();
    return tokens.every((tok) => hay.includes(tok));
  });

  const rank = (s: Subject): number => {
    const code = s.code.toLowerCase();
    const name = s.name.toLowerCase();
    if (code === q) return 0;
    if (code.startsWith(q)) return 1;
    if (name.startsWith(q)) return 2;
    return 3;
  };

  hits.sort((a, b) => {
    const ra = rank(a);
    const rb = rank(b);
    if (ra !== rb) return ra - rb;
    return ra <= 1 ? a.code.localeCompare(b.code) : a.name.localeCompare(b.name);
  });
  return hits;
}

/** Check whether the AI Study Companion feature is enabled via global config. */
export function isAiCompanionEnabled(): boolean {
  const cfg = (globalThis as unknown as { SGOU_CONFIG?: { FEATURES?: { AI_COMPANION?: boolean } } }).SGOU_CONFIG;
  return Boolean(cfg?.FEATURES?.AI_COMPANION);
}

/** Strict URL whitelist preventing javascript:/data: or arbitrary third-party links in ad-hoc /reader routes. */
export function isSafePdfUrl(rawUrl: string): boolean {
  const raw = (rawUrl || '').trim();
  if (!raw || raw.length > 2048) return false;
  if (raw.startsWith('/')) return !raw.startsWith('//');
  try {
    const u = new URL(raw);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
    const host = u.hostname.toLowerCase();
    return (
      host === 'd198y4z1gpgoxg.cloudfront.net' ||
      host.endsWith('.cloudfront.net') ||
      host.endsWith('.sgou.ac.in') ||
      host === 'sgou.ac.in' ||
      host.endsWith('.workers.dev') ||
      host === 'localhost' ||
      host === '127.0.0.1'
    );
  } catch {
    return false;
  }
}

/** Resolve configured Cloudflare Worker base URL for PDF proxy streaming. */
export function getWorkerBase(): string {
  const proxy = (globalThis as unknown as { SGOU_CONFIG?: { PDF_PROXY_URL?: string } }).SGOU_CONFIG?.PDF_PROXY_URL;
  return (proxy ?? '').replace(/\/+$/, '');
}

/** Find matching textbook Doc for any question paper (via spec or course code). */
export function findBookDocForPaper(index: CatalogueIndex, doc: Doc): Doc | null {
  if (doc.kind !== 'paper') return null;
  const parts = doc.spec.split('|');
  if (parts[0] === 'c') {
    const subj = index.byKey.get(parts[1] ?? '');
    if (subj) return index.docsOf(subj)[0] ?? null;
  }
  const normCode = (doc.code || '').trim().toUpperCase();
  if (normCode) {
    const subj = index.byCode.get(normCode);
    if (subj) return index.docsOf(subj)[0] ?? null;
  }
  return null;
}

export async function loadCatalogue(): Promise<{ index: CatalogueIndex; manifest: CatalogueManifest | null }> {
  const [dataResp, manResp] = await Promise.all([
    fetch('/data/data.json'),
    fetch('/data/manifest.json').catch(() => null)
  ]);
  if (!dataResp.ok) {
    throw new Error(`Failed to load catalogue (${dataResp.status})`);
  }
  const raw = (await dataResp.json()) as RawProgramme[];
  const manifest = manResp && manResp.ok ? ((await manResp.json()) as CatalogueManifest) : null;
  return { index: buildCatalogueIndex(raw, manifest?.generatedAt), manifest };
}
