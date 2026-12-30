import { beforeEach, describe, expect, it } from 'vitest';
import { buildCatalogueIndex, findBookDocForPaper, searchSubjects, suggestSearchTerm } from '../../src/core/catalogue';
import { deriveNextAction } from '../../src/core/recommendations';
import { isSafePdfUrl, isWinAnsiEncodable } from '../../src/core/security';
import type { RawProgramme } from '../../src/core/types';
import { migrateLegacyState } from '../../src/state/migration';
import { createReactiveStore } from '../../src/state/store';

const FIXTURE: RawProgramme[] = [
  {
    id: 'bca',
    n: 'Bachelor of Computer Applications',
    s: 'BCA',
    l: 'UG',
    sem: [
      [1, [['Programming Basics', 'B21CA01DC', 'slm/bca1.pdf']]],
      [4, [['Programming with Python', 'B21CA07DC', 'slm/bca4.pdf']]]
    ],
    p: [['B21CA07DC', 'Python Exam', 4, 202602, 'February 2026', '2024 Admissions', 'pyq/bca4.pdf', '']]
  }
];

describe('v3 core catalogue, security, recommendations & migration', () => {
  beforeEach(() => localStorage.clear());

  it('indexes programmes, joins papers, finds matching textbook & supports search/typo recovery', () => {
    const idx = buildCatalogueIndex(FIXTURE, '2026-12-09T00:00:00Z');
    expect(idx.counts.programmes).toBe(1);
    expect(idx.counts.books).toBe(2);
    expect(idx.counts.papers).toBe(1);
    expect(searchSubjects(idx, 'b21ca07dc')[0]?.code).toBe('B21CA07DC');
    expect(suggestSearchTerm(idx, 'pythn')).toBe('python');
    const paperDoc = idx.docFromSpec('c|0-1|1')!;
    expect(findBookDocForPaper(idx, paperDoc)?.kind).toBe('book');
  });

  it('enforces safe PDF URL whitelist and WinAnsi check for Indic/Arabic scripts', () => {
    expect(isSafePdfUrl('https://d198y4z1gpgoxg.cloudfront.net/uploads/a.pdf')).toBe(true);
    expect(isSafePdfUrl('javascript:alert(1)')).toBe(false);
    expect(isSafePdfUrl('https://evil.example.com/a.pdf')).toBe(false);
    expect(isWinAnsiEncodable('AHAMMED YASEEN S - B21CA07DC')).toBe(true);
    expect(isWinAnsiEncodable('മലയാളം')).toBe(false);
    expect(isWinAnsiEncodable('हिन्दी')).toBe(false);
    expect(isWinAnsiEncodable('العربية')).toBe(false);
  });

  it('derives explainable next action', () => {
    const res = deriveNextAction({
      reading: { spec: 'c|0-1|0', title: 'Python', href: '/reader', page: 12, total: 100 }
    });
    expect(res.type).toBe('resume');
    expect(res.reason).toBe('unfinished-reading');
  });

  it('migrates legacy v1 pinned programmes & clears stale cache blobs', () => {
    localStorage.setItem('sgou-pinned-progs', JSON.stringify(['BCA']));
    localStorage.setItem('sgou_cache_old', '{"huge":true}');
    const store = createReactiveStore();
    const idx = buildCatalogueIndex(FIXTURE);
    migrateLegacyState(store, idx);
    expect(store.mine.value).toBe(0);
    expect(localStorage.getItem('sgou_cache_old')).toBeNull();
  });
});
