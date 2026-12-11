/** Unit tests for core catalogue, URL, search, and persistence helpers. */
import { describe, it, expect, beforeEach } from 'vitest';
import {
  buildCatalogueIndex,
  LEVEL_INFO,
  normalizeBatch,
  parseAcademicQuery,
  progMonogram,
  searchSubjects,
  suggestSearchTerm,
  formatApa,
  formatMla
} from '../../src/data/client';

describe('v2 query parsing, typo suggestion & batch normalization', () => {
  it('normalizes N/A and blank paper batch labels', () => {
    expect(normalizeBatch('N/A')).toBe('Batch not listed');
    expect(normalizeBatch('')).toBe('Batch not listed');
    expect(normalizeBatch('  n/a ')).toBe('Batch not listed');
    expect(normalizeBatch('Jan 2024')).toBe('Jan 2024');
  });

  it('uses concise degree labels and distinctive programme monograms', () => {
    expect(LEVEL_INFO.FYUG.label).toBe('4yr');
    expect(LEVEL_INFO.FYUG.full).toBe('4yr FYUG');
    expect(progMonogram({ s: 'B.A. Arabic' })).toBe('AR');
    expect(progMonogram({ s: 'B.A. Economics' })).toBe('EC');
    expect(progMonogram({ s: 'B.A. Political Science' })).toBe('PS');
    expect(progMonogram({ s: 'BCA' })).toBe('BCA');
  });

  it('normalizes natural-language academic queries for search parity', () => {
    expect(parseAcademicQuery('Bcom first semister Question Papers')).toBe('commerce sem 1 pyq');
    expect(parseAcademicQuery('Second Semester Textbook')).toBe('sem 2 slm');
  });

  it('suggests spelling corrections when search finds zero hits', () => {
    const idx = buildCatalogueIndex([
      {
        id: 'ba-en',
        n: 'B.A. English',
        s: 'B.A. English',
        l: 'UG',
        sem: [[1, [['Environmental Studies', 'B21ES01AC', 'env.pdf']]]],
        p: []
      }
    ]);
    expect(searchSubjects(idx, 'enviornment')).toHaveLength(0);
    expect(suggestSearchTerm(idx, 'enviornment')).toBe('environmental');
  });
});
import { parseUrl, toPath } from '../../src/router/routes';
import { createStore } from '../../src/state/store';
import { computeWindowClass } from '../../src/ui/shell';
import type { RawProgramme } from '../../src/types/catalogue';

const SAMPLE_DATA: RawProgramme[] = [
  {
    id: 'ba-arabic',
    n: 'BACHELOR OF ARTS (ARABIC)',
    s: 'B.A. Arabic',
    l: 'UG',
    sem: [
      [10, [['Capstone Project', 'B21AR10DC', 'slm/cap.pdf']]],
      [1, [
        ['Reading and Writing English', 'B21EG01LC', 'slm/eng.pdf'],
        ['Basic Arabic', 'B21AR01DC', 'slm/ar1.pdf']
      ]],
      [2, [['English II', 'B21EG02LC', 'slm/eng2.pdf']]]
    ],
    p: [
      ['B21EG01LC', 'Reading and Writing English', 1, 202603, 'March 2026', '2024 admissions', 'expreviousquestion/p1.pdf', ''],
      ['B21EG01LC', 'Reading and Writing English', 1, 0, '', '', 'expreviousquestion/p2.pdf', 'Wrong upload on portal'],
      ['N/A', 'Third Semester Appreciation of Poetry', 3, 202508, 'August 2025', '', 'expreviousquestion/p3.pdf', '']
    ]
  }
];

describe('Catalogue client', () => {
  it('sorts semesters numerically and joins papers without assignments', () => {
    const idx = buildCatalogueIndex(SAMPLE_DATA);
    const prog = idx.programmes[0]!;
    expect(prog.semNums).toEqual([1, 2, 10]);
    expect(prog.extra[3]?.length).toBe(1);

    const eng = idx.byCode.get('B21EG01LC')!;
    expect(eng.papers.length).toBe(2);
    expect(eng.papers[0]?.session).toBe('March 2026');
    expect(eng.papers[1]?.bad).toBe('Wrong upload on portal');
    expect(idx.counts).toEqual({
      programmes: 1,
      books: 4,
      papers: 3,
      unmatchedPapers: 1,
      flaggedPapers: 1
    });
  });

  it('ranks exact course code before prefix and name contains', () => {
    const idx = buildCatalogueIndex(SAMPLE_DATA);
    const hits = searchSubjects(idx, 'B21EG01LC');
    expect(hits[0]?.code).toBe('B21EG01LC');
    const prefixHits = searchSubjects(idx, 'B21EG');
    expect(prefixHits.map(s => s.code)).toEqual(['B21EG01LC', 'B21EG02LC']);
  });

  it('formats APA and MLA citations cleanly', () => {
    const idx = buildCatalogueIndex(SAMPLE_DATA);
    const doc = idx.docsOf(idx.subjects[0]!)[0]!;
    expect(formatApa(doc)).toContain('Sree Narayana Guru Open University.');
    expect(formatMla(doc)).toContain('SGOU, https://');
  });
});

describe('History API & legacy route parser', () => {
  it('parses clean SPA paths and legacy query/hash links', () => {
    expect(parseUrl(new URL('https://sgou.test/browse?level=FYUG'))).toEqual({
      name: 'browse',
      level: 'FYUG'
    });
    expect(parseUrl(new URL('https://sgou.test/course/b21eg01lc'))).toEqual({
      name: 'subject',
      code: 'B21EG01LC'
    });
    expect(parseUrl(new URL('https://sgou.test/course/b21eg01lc?prog=ba-english'))).toEqual({
      name: 'subject',
      code: 'B21EG01LC',
      prog: 'ba-english'
    });
    expect(parseUrl(new URL('https://sgou.test/view/B21EG01LC'))).toEqual({
      name: 'subject',
      code: 'B21EG01LC'
    });
    expect(parseUrl(new URL('https://sgou.test/?course=B21EG01LC'))).toEqual({
      name: 'subject',
      code: 'B21EG01LC'
    });
    expect(parseUrl(new URL('https://sgou.test/?type=pyq'))).toEqual({
      name: 'materialList',
      kind: 'paper'
    });
    expect(parseUrl(new URL('https://sgou.test/?type=assignment'))).toEqual({
      name: 'search',
      query: '',
      assignmentRemovedNotice: true
    });
    expect(toPath({ name: 'subject', code: 'B21EG01LC' })).toBe('/course/B21EG01LC');
    expect(toPath({ name: 'subject', code: 'B21EG01LC', prog: 'ba-english' })).toBe('/course/B21EG01LC?prog=ba-english');
  });

  it('normalizes N/A batch on question papers instead of surfacing N/A', () => {
    const idx = buildCatalogueIndex([
      {
        id: 'ba-test',
        n: 'BA TEST',
        s: 'B.A. Test',
        l: 'UG',
        sem: [[1, [['Sample Subject', 'B21TS01', 'slm/test.pdf']]]],
        p: [['B21TS01', 'Sample Subject', 1, 202405, 'May 2024', 'N/A', 'expreviousquestion/na.pdf', '']]
      }
    ]);
    const doc = idx.docsOf(idx.subjects[0]!)[1]!;
    expect(doc.sub).toBe('Batch not listed');
  });
});

describe('Store & adaptive window classes', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('persists continue-reading dismissal and enforces 48h nudge + 5/day AI quota', () => {
    const s = createStore();
    s.set('crDismissedSpec', 'c|0-0|0');
    expect(createStore().get('crDismissedSpec', '')).toBe('c|0-0|0');

    const now = 1_700_000_000_000;
    expect(s.canShowSupportNudge(now)).toBe(true);
    s.markSupportNudgeShown(now);
    expect(s.canShowSupportNudge(now + 1000)).toBe(false);
    expect(s.canShowSupportNudge(now + 49 * 3600 * 1000)).toBe(true);

    expect(s.getAiQuota(new Date('2026-11-30T10:00:00Z')).remaining).toBe(5);
    s.incrementAiQuota(new Date('2026-11-30T10:00:00Z'));
    expect(s.getAiQuota(new Date('2026-11-30T11:00:00Z')).remaining).toBe(4);
    expect(s.getAiQuota(new Date('2026-12-01T01:00:00Z')).remaining).toBe(5);
  });

  it('computes compact, medium, and expanded breakpoints accurately', () => {
    expect(computeWindowClass(390)).toBe('compact');
    expect(computeWindowClass(768)).toBe('medium');
    expect(computeWindowClass(1024)).toBe('expanded');
    expect(computeWindowClass(1440)).toBe('expanded');
  });
});
