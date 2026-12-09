import { escHtml, LEVEL_INFO } from '../data/client';
import { uiLabel } from '../i18n/labels';
import type { AppStore } from '../state/store';
import type { CatalogueIndex, Subject } from '../types/catalogue';
import { icon } from '../ui/icons';
import { topBarHtml } from '../ui/shell';
import { docRow, emptyState, isDownloaded } from './shared';

function formatVerifiedLabel(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-IN', { year: 'numeric', month: 'short', day: 'numeric' });
}

export interface SubjectRenderParams {
  index: CatalogueIndex;
  store: AppStore;
  subject: Subject;
  backPath: string | null;
}

export function renderSubject({ index, store, subject, backPath }: SubjectRenderParams): string {
  const lang = store.getLang();
  const prog = index.programmes[subject.pi]!;
  const docs = index.docsOf(subject);
  const saved = store.getSaved().includes(subject.key);
  const bookDoc = docs[0]!;
  const bookDl = isDownloaded(store, bookDoc.url);
  const verifiedLabel = formatVerifiedLabel(index.verifiedAt);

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

  const shareBtn = `<button class="circle-btn sm" data-act="share-subj" data-k="${escHtml(subject.key)}" aria-label="${escHtml(uiLabel('Share', lang))} ${escHtml(subject.code)}" title="${escHtml(uiLabel('Share', lang))}">${icon('share', 's')}</button>`;
  const saveLabel = saved ? uiLabel('Saved', lang) : uiLabel('Save', lang);
  const saveBtn = `<button class="btn ${saved ? 'tonal' : 'out'} sm" data-act="save" data-k="${escHtml(subject.key)}" aria-pressed="${saved}">${saveLabel}</button>`;
  const splitCloseBtn = `<button class="circle-btn sm split-close-btn" data-act="splitclose" aria-label="Close detail pane" title="Close detail pane">${icon('x', 's')}</button>`;

  return `
    <div class="mob-push-only">
      ${topBarHtml(escHtml(subject.code), backPath || `/programme/${encodeURIComponent(prog.id)}`, `<div style="display:flex;align-items:center;gap:6px">${shareBtn}${saveBtn}</div>`)}
    </div>
    <div class="px" style="padding-top:14px">
      <div class="crumb desk-crumb">
        <button data-nav="/browse">${escHtml(uiLabel('Programmes', lang))}</button> <span>/</span>
        <button data-nav="/programme/${encodeURIComponent(prog.id)}?sem=${subject.sem}">${escHtml(prog.s)}</button> <span>/</span>
        <span>Semester ${subject.sem}</span>
      </div>

      <div class="subj-grid">
        <div class="subj-card">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
            <span class="badge soft mono">${escHtml(subject.code)}</span>
            <span class="desk-crumb" style="display:inline-flex;align-items:center;gap:6px">${shareBtn}${saveBtn}${splitCloseBtn}</span>
          </div>
          <h1 style="font-family:var(--sg-serif);font-weight:400;font-size:1.55rem;line-height:1.18;margin:10px 0 4px">${escHtml(subject.name)}</h1>
          <p class="sub">${escHtml(prog.s)} \u00b7 ${LEVEL_INFO[prog.l].label} \u00b7 Semester ${subject.sem}${verifiedLabel ? ` \u00b7 Verified ${escHtml(verifiedLabel)}` : ''}</p>

          <div class="slm-box">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px">
              <span class="badge slm">${escHtml(uiLabel('Textbook', lang))}</span>
              ${bookDl ? `<span class="badge ok">${escHtml(uiLabel('Offline', lang))}</span>` : ''}
            </div>
            <p style="margin:0 0 12px;font-weight:700;font-size:14px">Official SLM PDF</p>
            <div style="display:flex;gap:8px;flex-wrap:nowrap">
              <button class="btn" style="flex:1" data-read="${escHtml(bookDoc.spec)}">${icon('book', 's')}${escHtml(uiLabel('Read', lang))}</button>
              <button class="btn out" data-dl="${escHtml(bookDoc.spec)}">${icon(bookDl ? 'ok' : 'dl', 's')}${bookDl ? escHtml(uiLabel('Offline', lang)) : escHtml(uiLabel('Download', lang))}</button>
              <button class="circle-btn" data-rep-spec="${escHtml(bookDoc.spec)}" aria-label="Report textbook issue" title="Report issue">${icon('flag', 's')}</button>
            </div>
          </div>
        </div>

        <div>
          <div class="sec-head" style="margin-top:0">
            <h2>${escHtml(uiLabel('Question papers', lang))} (${subject.papers.length})</h2>
          </div>
          ${papersHtml}
          <div class="doc-note">
            ${icon('info', 's')}
            <span><strong>Assignments omitted:</strong> SGOU revises coursework booklets each academic cycle. Get current assignments on the <a href="https://sgou.ac.in" target="_blank" rel="noopener" class="text-link">Official SGOU Portal (${escHtml(prog.s)})</a>.</span>
          </div>
          ${subject.papers.length <= 1
            ? (() => {
                const peers = prog.courses.filter((c) => c.sem === subject.sem && c.code !== subject.code).slice(0, 4);
                if (!peers.length) return '';
                return `
                  <div class="subj-related-card">
                    <div class="sec-head" style="margin-top:0">
                      <h2>More in Semester ${subject.sem}</h2>
                      <button class="text-link" data-nav="/programme/${encodeURIComponent(prog.id)}?sem=${subject.sem}">All courses</button>
                    </div>
                    <div class="card-grid">${peers.map((p) => `<button class="prog-row" data-nav="/course/${encodeURIComponent(p.code)}?prog=${encodeURIComponent(prog.id)}"><span class="prog-mono">${escHtml(p.code.slice(-4))}</span><span class="prog-main"><span><b>${escHtml(p.name)}</b><small>${escHtml(p.code)}</small></span></span><span style="color:var(--sg-ink-3)">${icon('chev', 's')}</span></button>`).join('')}</div>
                  </div>`;
              })()
            : ''}
        </div>
      </div>
    </div>
    <div class="pad-b"></div>`;
}

export function renderEmptyDetail(): string {
  return emptyState('book', 'Pick a subject', 'Its textbook and question papers open here.', 120);
}
