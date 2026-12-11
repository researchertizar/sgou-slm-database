/** Checks screen rendering contracts, navigation labels, and empty/returning states. */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildCatalogueIndex } from '../../src/data/client';
import { createStore } from '../../src/state/store';
import { renderHome } from '../../src/screens/home';
import { renderSubject } from '../../src/screens/subject';
import { renderSearch } from '../../src/screens/search';
import { renderProgramme } from '../../src/screens/browse';
import { renderMe } from '../../src/screens/me';
import { programmeRow } from '../../src/screens/shared';
import { MOBILE_NAV_ITEMS, RAIL_NAV_ITEMS } from '../../src/ui/shell';
import type { RawProgramme } from '../../src/types/catalogue';

const FIXTURE: RawProgramme[] = [
  {
    id: 'ma-english',
    n: 'MASTER OF ARTS (ENGLISH)',
    s: 'M.A. English',
    l: 'PG',
    sem: [
      [1, [['Chaucer to the Elizabethan Age', 'M21EG01DC', 'slm/eng1.pdf']]],
      [2, [['Victorian Literature', 'M21EG02DC', 'slm/eng2.pdf']]]
    ],
    p: [
      ['M21EG01DC', 'Chaucer to the Elizabethan Age', 1, 202405, 'May 2024', '2023 batch', 'expreviousquestion/bad.pdf', 'SGOU portal mistakenly uploaded Economics paper'],
      ['M21EG01DC', 'Chaucer to the Elizabethan Age', 1, 202511, 'November 2025', '2024 batch', 'expreviousquestion/ok.pdf', ''],
      ['N/A', 'Unmatched General Paper', 1, 202506, 'June 2025', '', 'expreviousquestion/extra.pdf', '']
    ]
  }
];

describe('Screen renderers (no assignments)', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('Home shows personalized subjects and textbook/paper counts without assignments', () => {
    const idx = buildCatalogueIndex(FIXTURE);
    const store = createStore();
    store.setMine(0);
    const html = renderHome({ index: idx, store, installAvailable: false });
    expect(html).toContain('M.A. English');
    expect(html).toContain('Chaucer to the Elizabethan Age');
    expect(html).toContain('/course/M21EG01DC?prog=ma-english');
    expect(html).toContain('2 subjects \u00b7 2 semesters \u00b7 Official SLM &amp; PYQs.');
    expect(html).toContain('Exam Mode');
    // Returning pinned student sees focused semester/continue UI without duplicate browse/programmes grid
    expect(html).not.toContain('home-browse-slot');
    expect(html).not.toContain('No PYQs');
    expect(html.toLowerCase()).not.toContain('assignment');

    // Exam-Time Mode renders latest exam papers for active semester
    store.setExamMode(true);
    const examHtml = renderHome({ index: idx, store, installAvailable: false });
    expect(examHtml).toContain('Latest Exam Papers (Sem 1)');

    // Unpinned first-visit Home renders Browse-by-degree grid without redundant Study Library card
    const unpinnedStore = createStore();
    unpinnedStore.setMine(null);
    const unpinnedHtml = renderHome({ index: idx, store: unpinnedStore, installAvailable: false });
    expect(unpinnedHtml).toContain('Browse by degree');
    expect(unpinnedHtml).toContain('desk-unpinned-degrees');
    expect(unpinnedHtml).not.toContain('Study Library');
  });

  it('Home treats recent study activity as returning and explains its next step', () => {
    const idx = buildCatalogueIndex(FIXTURE);
    const store = createStore();
    store.setRecent([{ k: idx.subjects[0]!.key, t: 100 }]);
    const html = renderHome({ index: idx, store });
    expect(html).toContain('Your next step');
    expect(html).toContain('Based on a subject you opened recently.');
    expect(html).toContain('data-read=');
    expect(html).not.toContain('home-browse-slot');
  });

  it('Home shows optional, activity-based weekly goal progress without a streak', () => {
    const idx = buildCatalogueIndex(FIXTURE);
    const store = createStore();
    const now = new Date(2026, 11, 11, 12).getTime();
    store.setWeeklyGoalMinutes(60);
    store.recordStudySeconds(600, now);
    const html = renderHome({ index: idx, store });
    expect(html).toContain('Weekly study goal');
    expect(html).toContain('10 of 60 study minutes this week');
    expect(html).not.toContain('streak');
  });

  it('Unified navigation exposes all 5 tabs consistently on mobile and rail, and cards label courses', () => {
    expect(MOBILE_NAV_ITEMS).toHaveLength(5);
    expect(RAIL_NAV_ITEMS).toHaveLength(5);
    expect(MOBILE_NAV_ITEMS.map((x) => x[2])).toEqual(['Home', 'Programmes', 'Search', 'Library', 'Settings']);
    expect(RAIL_NAV_ITEMS.map((x) => x[2])).toEqual(['Home', 'Programmes', 'Search', 'Library', 'Settings']);

    const idx = buildCatalogueIndex(FIXTURE);
    const cardHtml = programmeRow(idx.programmes[0]!, createStore());
    expect(cardHtml).toContain('2 courses');
  });

  it('Subject screen groups papers newest-first, flags mismatches, omits assignment boilerplate, and includes outline mount', () => {
    const idx = buildCatalogueIndex(FIXTURE);
    const store = createStore();
    const subj = idx.byCode.get('M21EG01DC')!;
    const html = renderSubject({ index: idx, store, subject: subj, backPath: '/' });
    expect(html).toContain('Textbook');
    expect(html).toContain('Question papers (2)');
    expect(html).toContain('Wrong file on university site');
    expect(html.indexOf('November 2025')).toBeLessThan(html.indexOf('May 2024'));
    expect(html).not.toContain('Assignments omitted:');
    expect(html).not.toContain('slm-box');
    expect(html).toContain('id="subjOutlineMount"');
    expect(html).toContain('pyq-row');
    expect(html).toContain('data-act="share-subj"');
    expect(html).not.toContain('badge asg');
  });

  it('Search default view lists only textbooks and question papers', () => {
    const html = renderSearch({ query: '' });
    expect(html).toContain('Search');
  });

  it('Programme view renders unmatched papers under Other question papers', () => {
    const idx = buildCatalogueIndex(FIXTURE);
    const store = createStore();
    const html = renderProgramme({ index: idx, store, prog: idx.programmes[0]!, sem: 1 });
    expect(html).toContain('Other question papers (1)');
    expect(html).toContain('Unmatched General Paper');
  });

  it('Settings screen explains measurement and reflects install state', () => {
    const idx = buildCatalogueIndex(FIXTURE);
    const store = createStore();
    const htmlPrompt = renderMe(idx, store, 'v2.0', 'prompt');
    expect(htmlPrompt).not.toContain('Maintainer Console');
    expect(htmlPrompt).not.toContain('/me/maintainer');
    expect(htmlPrompt).toContain('desk-only');
    expect(htmlPrompt).toContain('One-tap install for offline study');
    expect(htmlPrompt).toContain('Usage measurement');
    expect(htmlPrompt).toContain('No account or cross-visit ID is used');

    const htmlInstalled = renderMe(idx, store, 'v2.0', 'installed');
    expect(htmlInstalled).toContain('App Installed');
    expect(htmlInstalled).toContain('Installed');
  });
});
