/** Verifies next-action ranking, explanation text, and safe fallback cases. */
import { describe, expect, it } from 'vitest';
import { deriveNextAction } from '../../src/state/recommendations';
import { sanitizeTelemetryEvent } from '../../src/telemetry/analytics';
import { createStore } from '../../src/state/store';

const reading = { spec: 'slm/a.pdf', title: 'Continue chapter 4', href: '/course/ABC', updatedAt: 300, page: 4, total: 20 };
const exam = { spec: 'pyq/a.pdf', title: 'March 2026 paper', href: '/course/ABC', updatedAt: 400 };
const recent = { spec: 'slm/b.pdf', title: 'Recent textbook', href: '/course/DEF', updatedAt: 500 };
const saved = { spec: 'pyq/b.pdf', title: 'Saved paper', href: '/course/GHI', updatedAt: 200 };

describe('deriveNextAction', () => {
  it('prioritizes unfinished reading over exam papers and saved materials', () => {
    expect(deriveNextAction({ reading, examMode: true, examPapers: [exam], recent: [recent], saved: [saved] }))
      .toMatchObject({ type: 'resume', spec: reading.spec, reason: 'unfinished-reading' });
  });

  it('uses the newest relevant exam paper only when Exam Mode is enabled', () => {
    expect(deriveNextAction({ examMode: true, examPapers: [exam], recent: [recent], saved: [saved] }))
      .toMatchObject({ type: 'exam-paper', spec: exam.spec, reason: 'exam-mode' });
    expect(deriveNextAction({ examMode: false, examPapers: [exam], recent: [recent], saved: [saved] }))
      .toMatchObject({ type: 'recent', spec: recent.spec });
  });

  it('chooses newest recent or saved material and then falls back to discovery', () => {
    expect(deriveNextAction({ recent: [recent], saved: [saved] })).toMatchObject({ type: 'recent', spec: recent.spec });
    expect(deriveNextAction({ saved: [saved] })).toMatchObject({ type: 'saved', spec: saved.spec });
    expect(deriveNextAction({})).toMatchObject({ type: 'discover', href: '/search', reason: 'discovery' });
  });

  it('ignores completed or malformed reading progress', () => {
    expect(deriveNextAction({ reading: { ...reading, page: 20 } })).toMatchObject({ type: 'discover' });
    expect(deriveNextAction({ reading: { ...reading, page: 0 } })).toMatchObject({ type: 'discover' });
  });
});

describe('telemetry privacy boundary', () => {
  it('drops raw searches, query URLs, identifiers and unbounded metadata', () => {
    const event = sanitizeTelemetryEvent({
      t: 'search', ts: 123456, url: '/search?q=student+query&session=secret',
      d: { q: 'student query', uid: 'user-123', email: 'student@example.com', hits: 4, selector: 'button.search', text: 'private text' }
    });
    expect(event.url).toBe('/search');
    expect(event.d).toEqual({ route_category: 'search', hits: 4, selector: 'button.search' });
    expect(JSON.stringify(event)).not.toMatch(/student query|user-123|student@example.com|private text/);
  });
});

describe('optional weekly study goal', () => {
  it('counts meaningful reading time only, bounds daily totals, and stays off by default', () => {
    localStorage.clear();
    const store = createStore();
    const now = new Date(2026, 11, 11, 12).getTime();
    expect(store.getWeeklyGoalMinutes()).toBe(0);
    expect(store.recordStudySeconds(29, now)).toBe(0);
    expect(store.recordStudySeconds(300, now)).toBe(300);
    expect(store.recordStudySeconds(36000, now)).toBe(8 * 3600);
    expect(store.getStudyWeekSeconds(now)).toBe(8 * 3600);
    store.setWeeklyGoalMinutes(90);
    expect(store.getWeeklyGoalMinutes()).toBe(90);
    store.setWeeklyGoalMinutes(91);
    expect(store.getWeeklyGoalMinutes()).toBe(0);
  });
});

describe('versioned local study profile and progress compatibility', () => {
  it('lifts current preference keys into v1 without deleting or changing old state', () => {
    localStorage.clear();
    localStorage.setItem('sgou-st-mine', JSON.stringify(0));
    localStorage.setItem('sgou-st-sem-0', JSON.stringify(2));
    localStorage.setItem('sgou-st-lang', JSON.stringify('ml'));
    localStorage.setItem('sgou-st-examMode', JSON.stringify(true));
    const store = createStore();
    expect(store.getStudentProfile()).toMatchObject({ schemaVersion: 1, programmeIndex: 0, semester: 2, language: 'ml', examMode: true });
    expect(localStorage.getItem('sgou-st-mine')).toBe('0');
    expect(localStorage.getItem('sgou-st-studyStateVersion')).toBe('1');
    store.setDocPage('slm/example.pdf', 4);
    store.toggleDocBookmark('slm/example.pdf', 4);
    store.addDocHighlight('slm/example.pdf', 4, 'Important passage');
    expect(store.getStudyProgress('slm/example.pdf')).toMatchObject({ currentPage: 4, bookmarks: [4], completion: 'in_progress' });
    expect(store.getStudyProgress('slm/example.pdf').highlights).toHaveLength(1);
    for (let index = 0; index < 61; index++) store.setDocPage(`slm/doc-${index}.pdf`, index + 1);
    const pageMap = store.get<Record<string, number>>('progMap', {});
    const timestampMap = store.get<Record<string, number>>('pageUpdatedAt', {});
    expect(Object.keys(pageMap).length).toBeLessThanOrEqual(60);
    expect(Object.keys(timestampMap).sort()).toEqual(Object.keys(pageMap).sort());
    store.setDocPage('slm/doc-10.pdf', 99);
    for (let index = 61; index <= 70; index++) store.setDocPage(`slm/doc-${index}.pdf`, index + 1);
    expect(store.getDocPage('slm/doc-10.pdf')).toBe(99);
    expect(store.get<Record<string, number>>('progMap', {})['slm/doc-10.pdf']).toBe(99);
  });
});
