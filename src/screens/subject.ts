import { escHtml, LEVEL_INFO } from '../data/client';
import type { AppStore } from '../state/store';
import type { CatalogueIndex, Subject } from '../types/catalogue';
import { icon } from '../ui/icons';
import { topBarHtml } from '../ui/shell';
import { docRow, emptyState } from './shared';

export interface SubjectRenderParams {
  index: CatalogueIndex;
  store: AppStore;
  subject: Subject;
  backPath: string | null;
}

export function renderSubject({ index, store, subject, backPath }: SubjectRenderParams): string {
  const prog = index.programmes[subject.pi]!;
  const docs = index.docsOf(subject);
  const saved = store.getSaved().includes(subject.key);

  const recent = store.getRecent().filter((r) => r.k !== subject.key);
  recent.unshift({ k: subject.key, t: Date.now() });
  store.setRecent(recent.slice(0, 15));

  const bookDoc = docs[0]!;
  let papersHtml = '';
  if (!subject.papers.length) {
    papersHtml = emptyState(
      'paper',
      'No past papers listed',
      `Check \u201cOther question papers\u201d on the ${prog.s} programme screen for semester ${subject.sem}.`,
      20
    );
  } else {
    const seenSessions = new Set<string>();
    subject.papers.forEach((paper, idx) => {
      const session = paper.session || 'Date not listed';
      if (!seenSessions.has(session)) {
        seenSessions.add(session);
        papersHtml += `<div class="sess">${escHtml(session)}</div>`;
      }
      papersHtml += docRow(store, docs[idx + 1]!);
    });
  }

  return `
    ${topBarHtml('', backPath, `<button class="ib" data-act="save" data-k="${escHtml(subject.key)}" aria-pressed="${saved}" aria-label="${saved ? 'Remove from Library' : 'Save to Library'}">${icon('mark')}</button>`)}
    <div class="px" style="padding-top:12px;padding-bottom:6px">
      <span class="cbadge">${escHtml(subject.code)}</span>
      <h1 class="t2">${escHtml(subject.name)}</h1>
      <div class="sub">${escHtml(prog.s)} \u00b7 ${LEVEL_INFO[prog.l].label} \u00b7 Semester ${subject.sem}</div>
    </div>
    <div class="px">
      <div class="sh">Textbook</div>
      ${docRow(store, bookDoc)}
      <div class="sh">Question papers (${subject.papers.length})</div>
      ${papersHtml}
    </div>
    <div class="pad-b"></div>`;
}

export function renderEmptyDetail(): string {
  return emptyState('book', 'Pick a subject', 'Its textbook and question papers open here.', 120);
}
