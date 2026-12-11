/** Ensures legacy browser state upgrades without losing valid student preferences and progress. */
import { describe, it, expect, beforeEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { buildCatalogueIndex } from '../../src/data/client';
import { parseUrl } from '../../src/router/routes';
import { createStore } from '../../src/state/store';
import { migrateLegacyV1State } from '../../src/state/migration';
import type { RawProgramme } from '../../src/types/catalogue';

const FIXTURE: RawProgramme[] = [
  {
    id: 'ba-arabic',
    n: 'BACHELOR OF ARTS (ARABIC)',
    s: 'B.A. Arabic',
    l: 'UG',
    sem: [[1, [['Reading and Writing English', 'B21EG01LC', 'slm/eng.pdf']]]],
    p: []
  },
  {
    id: 'mcom',
    n: 'MASTER OF COMMERCE',
    s: 'M.Com',
    l: 'PG',
    sem: [[1, [['Financial Management', 'M21CM01DC', 'slm/fin.pdf']]]],
    p: []
  }
];

describe('Legacy v1 -> v2 seamless upgrade compatibility', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('routes legacy /view.html, /view, and /reader.html URLs without dead ends', () => {
    expect(parseUrl(new URL('https://example.com/view.html?code=B21EG01LC'))).toEqual({
      name: 'subject',
      code: 'B21EG01LC'
    });
    expect(parseUrl(new URL('https://example.com/view?course=m21cm01dc&prog=mcom'))).toEqual({
      name: 'subject',
      code: 'M21CM01DC',
      prog: 'mcom'
    });
    expect(
      parseUrl(
        new URL(
          'https://example.com/reader.html?file=https%3A%2F%2Fd198y4z1gpgoxg.cloudfront.net%2Fuploads%2Fslm%2Feng.pdf&title=English&page=7'
        )
      )
    ).toEqual({
      name: 'reader',
      url: 'https://d198y4z1gpgoxg.cloudfront.net/uploads/slm/eng.pdf',
      title: 'English',
      page: 7
    });
  });

  it('migrates v1 preferences, pinned programmes, history, and purges stale v1 data blobs once', () => {
    const index = buildCatalogueIndex(FIXTURE);
    localStorage.setItem('sgou-theme-v2', 'dark');
    localStorage.setItem('sgou-pdf-filter', 'sepia');
    localStorage.setItem('sgou-pinned-progs', JSON.stringify(['BACHELOR OF ARTS (ARABIC)', 'M.Com']));
    localStorage.setItem('sgou-onboarded', 'true');
    localStorage.setItem('sgou-recent', JSON.stringify(['arabic', 'english']));
    localStorage.setItem(
      'sgou-dl-history',
      JSON.stringify([
        {
          code: 'B21EG01LC',
          name: 'Reading and Writing English',
          prog: 'B.A. Arabic',
          filename: 'B21EG01LC Reading and Writing English - Textbook',
          url: 'https://d198y4z1gpgoxg.cloudfront.net/uploads/slm/eng.pdf',
          timestamp: 1700000000000
        }
      ])
    );
    localStorage.setItem('sgou_cache_slm', '{"huge":true}');
    localStorage.setItem('sgou_cache_questions', '{"huge":true}');

    const store = createStore();
    migrateLegacyV1State(store, index);

    expect(store.getTheme()).toBe('dark');
    expect(store.getComfort()).toBe('sepia');
    expect(store.getStars()).toEqual([0, 1]);
    expect(store.getMine()).toBe(0);
    expect(store.get('skip', false)).toBe(true);
    expect(store.getRecentSearches()).toEqual(['arabic', 'english']);
    expect(store.getDownloads()).toHaveLength(1);
    expect(store.getDownloads()[0]?.spec).toBe('c|0-0|0');
    expect(localStorage.getItem('sgou_cache_slm')).toBeNull();
    expect(localStorage.getItem('sgou_cache_questions')).toBeNull();

    // Idempotent: later user choices in v2 are never overwritten by v1 leftovers
    store.setTheme('light');
    store.setMine(1);
    migrateLegacyV1State(store, index);
    expect(store.getTheme()).toBe('light');
    expect(store.getMine()).toBe(1);
  });

  it('vercel.json rewrites legacy .html routes without cleanUrls .html destination conflict and sw.js caches Google Fonts + proxy offline PDFs', () => {
    const root = path.resolve(__dirname, '../..');
    const vercel = JSON.parse(fs.readFileSync(path.join(root, 'vercel.json'), 'utf8')) as {
      cleanUrls?: boolean;
      rewrites: { source: string; destination: string }[];
    };
    const sources = vercel.rewrites.map((r) => r.source);
    expect(sources).toContain('/view.html');
    expect(sources).toContain('/reader.html');
    if (vercel.cleanUrls) {
      for (const r of vercel.rewrites) {
        expect(r.destination.endsWith('.html')).toBe(false);
      }
    }

    const sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
    expect(sw).toContain('fonts.googleapis.com');
    expect(sw).toContain('/api/download');
  });
});
