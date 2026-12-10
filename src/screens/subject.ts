import { escHtml, LEVEL_INFO } from '../data/client';
import { uiLabel } from '../i18n/labels';
import { loadCourseOutlineNodes, type OutlineNode } from '../practice/outline';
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
    <div class="px subj-wrap">
      <div class="crumb desk-crumb">
        <button data-nav="/browse">${escHtml(uiLabel('Programmes', lang))}</button> <span>/</span>
        <button data-nav="/programme/${encodeURIComponent(prog.id)}?sem=${subject.sem}">${escHtml(prog.s)}</button> <span>/</span>
        <span>Semester ${subject.sem}</span>
      </div>

      <div class="subj-grid">
        <div class="subj-card">
          <div class="subj-desk-head desk-crumb">
            <span class="badge soft mono">${escHtml(subject.code)}</span>
            <span class="subj-desk-acts">${shareBtn}${saveBtn}${splitCloseBtn}</span>
          </div>
          <h1 class="subj-title">${escHtml(subject.name)}</h1>
          <p class="sub">${escHtml(prog.s)} \u00b7 ${LEVEL_INFO[prog.l].label} \u00b7 Semester ${subject.sem}${verifiedLabel ? ` \u00b7 Verified ${escHtml(verifiedLabel)}` : ''}</p>

          <div class="subj-slm-actions">
            <div class="subj-slm-meta">
              <span class="badge slm">${escHtml(uiLabel('Textbook', lang))}</span>
              ${bookDl ? `<span class="badge ok">${escHtml(uiLabel('Offline', lang))}</span>` : ''}
            </div>
            <div class="subj-slm-btns">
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
          <div id="subjOutlineMount" class="subj-outline-wrap"></div>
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

function renderOutlineTree(nodes: OutlineNode[], bookSpec: string): string {
  const roots = nodes.filter((n) => n.level === 0 || !n.parent);
  if (!roots.length) {
    return `<div class="toc-list">${nodes
      .filter((n) => n.level <= 1)
      .map(
        (n) => `<button class="toc-jump" data-read="${escHtml(bookSpec)}" data-read-page="${n.pdf}">
          <span class="toc-jump-title">${escHtml(n.title)}</span>
          <span class="toc-pg" aria-label="Page ${n.pdf}">p. ${n.pdf}</span>
        </button>`
      )
      .join('')}</div>`;
  }

  return roots
    .map((rootNode) => {
      const children = nodes.filter((n) => n.parent === rootNode.id || (n.level === 1 && n.parent === rootNode.id));
      if (!children.length) {
        return `<button class="toc-jump root" data-read="${escHtml(bookSpec)}" data-read-page="${rootNode.pdf}">
          <span class="toc-jump-title">${escHtml(rootNode.title)}</span>
          <span class="toc-pg" aria-label="Page ${rootNode.pdf}">p. ${rootNode.pdf}</span>
        </button>`;
      }
      const panelId = `toc-blk-${escHtml(rootNode.id)}`;
      return `<div class="toc-block">
        <button class="toc-block-btn" type="button" aria-expanded="false" aria-controls="${panelId}">
          <span class="toc-block-main">
            <b>${escHtml(rootNode.title)}</b>
            <small>${children.length} ${children.length === 1 ? 'unit' : 'units'} \u00b7 p. ${rootNode.pdf}</small>
          </span>
          <span class="toc-chev" aria-hidden="true">${icon('chev', 's')}</span>
        </button>
        <div class="toc-units" id="${panelId}" hidden>
          ${children
            .map(
              (u) => `<button class="toc-jump" data-read="${escHtml(bookSpec)}" data-read-page="${u.pdf}">
                <span class="toc-jump-title">${escHtml(u.title)}</span>
                <span class="toc-pg" aria-label="Page ${u.pdf}">p. ${u.pdf}</span>
              </button>`
            )
            .join('')}
        </div>
      </div>`;
    })
    .join('');
}

export function bindSubject(rootEl: HTMLElement, courseCode: string, bookSpec: string): void {
  const mount = rootEl.querySelector('#subjOutlineMount') as HTMLElement | null;
  if (!mount) return;
  void loadCourseOutlineNodes(courseCode).then((nodes) => {
    if (!rootEl.isConnected || !nodes.length) return;
    mount.innerHTML = `
      <div class="sec-head" style="margin-top:var(--sg-sp-5)">
        <h2>Contents (${nodes.length})</h2>
      </div>
      <div class="toc-accordion">${renderOutlineTree(nodes, bookSpec)}</div>`;

    mount.querySelectorAll<HTMLButtonElement>('.toc-block-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const panelId = btn.getAttribute('aria-controls');
        const panel = panelId ? mount.querySelector(`#${CSS.escape(panelId)}`) as HTMLElement | null : null;
        if (!panel) return;
        const expanded = btn.getAttribute('aria-expanded') === 'true';
        btn.setAttribute('aria-expanded', String(!expanded));
        panel.hidden = expanded;
      });
    });
  });
}

export function renderEmptyDetail(): string {
  return emptyState('book', 'Pick a subject', 'Its textbook and question papers open here.', 120);
}
