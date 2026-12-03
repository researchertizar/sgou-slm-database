import { escHtml, LEVEL_INFO } from '../data/client';
import type { AppStore } from '../state/store';
import type { CatalogueIndex, Subject } from '../types/catalogue';
import { icon } from '../ui/icons';
import { topBarHtml } from '../ui/shell';
import { docRow, emptyState, isDownloaded } from './shared';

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
  const bookDoc = docs[0]!;
  const bookDl = isDownloaded(store, bookDoc.url);

  const recent = store.getRecent().filter((r) => r.k !== subject.key);
  recent.unshift({ k: subject.key, t: Date.now() });
  store.setRecent(recent.slice(0, 15));

  let papersHtml = '';
  if (!subject.papers.length) {
    papersHtml = `<div class="doc-row" style="opacity:.82">${icon('paper', 's')}<span class="sub">No past question papers listed for Semester ${subject.sem}.</span></div>`;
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

  const saveBtn = `<button class="btn ${saved ? 'tonal' : 'out'} sm" data-act="save" data-k="${escHtml(subject.key)}" aria-pressed="${saved}">${saved ? 'Saved' : 'Save'}</button>`;

  return `
    <div class="mob-push-only">
      ${topBarHtml(escHtml(subject.code), backPath || `/programme/${encodeURIComponent(prog.id)}`, saveBtn)}
    </div>
    <div class="px" style="padding-top:14px">
      <div class="crumb desk-crumb">
        <button data-nav="/browse">Programmes</button> <span>/</span>
        <button data-nav="/programme/${encodeURIComponent(prog.id)}?sem=${subject.sem}">${escHtml(prog.s)}</button> <span>/</span>
        <span>Semester ${subject.sem}</span>
      </div>

      <div class="subj-grid">
        <div class="subj-card">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
            <span class="badge soft mono">${escHtml(subject.code)}</span>
            <span class="desk-crumb">${saveBtn}</span>
          </div>
          <h1 style="font-family:var(--sg-serif);font-weight:400;font-size:1.55rem;line-height:1.18;margin:10px 0 4px">${escHtml(subject.name)}</h1>
          <p class="sub">${escHtml(prog.s)} \u00b7 ${LEVEL_INFO[prog.l].label} \u00b7 Semester ${subject.sem}</p>

          <div class="slm-box">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px">
              <span class="badge slm">Textbook</span>
              ${bookDl ? '<span class="badge ok">Offline</span>' : ''}
            </div>
            <p style="margin:0 0 12px;font-weight:700;font-size:14px">Official SLM PDF</p>
            <div style="display:flex;gap:8px;flex-wrap:nowrap">
              <button class="btn" style="flex:1" data-read="${escHtml(bookDoc.spec)}">${icon('book', 's')}Read</button>
              <button class="btn out" data-dl="${escHtml(bookDoc.spec)}">${icon(bookDl ? 'ok' : 'dl', 's')}${bookDl ? 'Offline' : 'Download'}</button>
              <button class="circle-btn" data-rep-spec="${escHtml(bookDoc.spec)}" aria-label="Report textbook issue" title="Report issue">${icon('flag', 's')}</button>
            </div>
          </div>
        </div>

        <div>
          <div class="sec-head" style="margin-top:0">
            <h2>Question papers (${subject.papers.length})</h2>
          </div>
          ${papersHtml}
        </div>
      </div>
    </div>
    <div class="pad-b"></div>`;
}

export function renderEmptyDetail(): string {
  return emptyState('book', 'Pick a subject', 'Its textbook and question papers open here.', 120);
}
