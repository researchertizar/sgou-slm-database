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
    label: '4-year',
    full: '4-year degree',
    desc: 'Four-year undergraduate (FYUG)',
    group: 'Undergraduate (FYUG)'
  },
  UG: {
    label: '3-year',
    full: '3-year degree',
    desc: 'Three-year undergraduate',
    group: 'Undergraduate'
  },
  PG: {
    label: '2-year',
    full: "2-year master's",
    desc: 'Two-year postgraduate',
    group: 'Postgraduate'
  }
};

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
  const words = prog.s.replace(/[().]/g, ' ').split(/\s+/).filter(Boolean);
  const first = words[0] ?? 'SG';
  const second = words[1] ?? '';
  const head = first.length <= 4 ? first.replace(/\./g, '') : first.charAt(0);
  return `${head}${second ? second.charAt(0) : ''}`.toUpperCase();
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
export function buildCatalogueIndex(raw: RawProgramme[]): CatalogueIndex {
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
        batch,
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
      const rawBatch = p.batch?.trim() || '';
      const cleanBatch = rawBatch && rawBatch.toUpperCase() !== 'N/A' ? rawBatch : '';
      docs.push({
        spec: `c|${subject.key}|${idx + 1}`,
        kind: 'paper',
        title: `Question paper${p.session ? ` \u00b7 ${p.session}` : ''}`,
        sub: cleanBatch || 'Batch not listed',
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
        sub: p.batch || 'Batch not listed',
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

/** Rank search hits: exact code -> code prefix -> name prefix -> token contains. */
export function searchSubjects(index: CatalogueIndex, rawQuery: string): Subject[] {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return [];
  const tokens = q.split(/\s+/);

  const hits = index.subjects.filter((s) => {
    const prog = index.programmes[s.pi]!;
    const hay = `${s.name} ${s.code} ${prog.s} ${prog.n}`.toLowerCase();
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
  return { index: buildCatalogueIndex(raw), manifest };
}
