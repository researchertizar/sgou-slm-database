/** Subject detail composition for official textbooks, related papers, and navigable course contents. */
import { escHtml, LEVEL_INFO } from '../data/client';
import { uiLabel } from '../i18n/labels';
import { loadCourseOutlineNodes, type OutlineNode } from '../practice/outline';
import { loadCoursePapersSummary, type CoursePapersSummary, type UnitWeight } from '../practice/papers';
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
          <h1 class="subj-title" dir="auto">${escHtml(subject.name)}</h1>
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

function formatUnitWeightTag(weight: UnitWeight | undefined, tier: number): string {
  if (!weight || weight.total_marks <= 0) return '';
  if (tier <= 1) {
    return `<span class="toc-pyq" title="Single-paper mark allocation">~${weight.total_marks}m</span>`;
  }
  const rep = weight.repeat_count > 0 ? '<span class="toc-pyq repeat">Repeat</span>' : '';
  return `${rep}<span class="toc-pyq" title="${escHtml(weight.sec_types.join(', '))}">${Math.round(weight.mark_share_pct)}% · ${weight.sessions_hit}/${weight.sessions_total}</span>`;
}

function renderExamBlueprintBox(summary: CoursePapersSummary, courseCode: string): string {
  const isSingle = summary.tier <= 1;
  const heading = isSingle
    ? `Exam Blueprint · 1 paper`
    : `Exam Blueprint · ${summary.unique_sessions} unique sessions`;
  const note = isSingle
    ? 'Single-paper mark allocation (not a frequency trend).'
    : `Mark-weighted across ${summary.unique_sessions} unique SGOU exam papers for ${escHtml(courseCode)}.`;

  const topUnits = summary.unit_weights.slice(0, 4);
  const topRepeats = !isSingle ? summary.families.slice(0, 4) : [];

  return `<details class="exam-blueprint">
    <summary>
      <span><b>${heading}</b><small>${note}</small></span>
      <span class="toc-chev" aria-hidden="true">${icon('chev', 's')}</span>
    </summary>
    <div class="exam-blueprint-body">
      ${topUnits.length ? `<div class="bp-list">${topUnits.map((u) => `<div class="bp-row"><span dir="auto">${escHtml(u.title || u.node_id)}</span><b>${isSingle ? `${u.total_marks}m` : `${Math.round(u.mark_share_pct)}% (${u.sessions_hit}/${u.sessions_total})`}</b></div>`).join('')}</div>` : ''}
      ${topRepeats.length ? `<div class="bp-repeats"><small>Verified multi-session topics:</small>${topRepeats.map((f) => `<div class="bp-rep-chip" dir="auto">${escHtml(f.topic_hint)} · ${f.sessions_count}× (${f.avg_marks}m)</div>`).join('')}</div>` : ''}
    </div>
  </details>`;
}

function renderOutlineTree(nodes: OutlineNode[], bookSpec: string, papersSummary: CoursePapersSummary | null): string {
  const weightByNode = new Map<string, UnitWeight>();
  for (const w of papersSummary?.unit_weights ?? []) {
    weightByNode.set(w.node_id, w);
  }
  const tier = papersSummary?.tier ?? 0;

  const roots = nodes.filter((n) => n.level === 0 || !n.parent);
  if (!roots.length) {
    return `<div class="toc-list">${nodes
      .filter((n) => n.level <= 1)
      .map(
        (n) => `<button class="toc-jump" data-read="${escHtml(bookSpec)}" data-read-page="${n.pdf}">
          <span class="toc-jump-title" dir="auto">${escHtml(n.title)}</span>
          ${formatUnitWeightTag(weightByNode.get(n.id), tier)}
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
          <span class="toc-jump-title" dir="auto">${escHtml(rootNode.title)}</span>
          ${formatUnitWeightTag(weightByNode.get(rootNode.id), tier)}
          <span class="toc-pg" aria-label="Page ${rootNode.pdf}">p. ${rootNode.pdf}</span>
        </button>`;
      }
      const panelId = `toc-blk-${escHtml(rootNode.id)}`;
      return `<div class="toc-block">
        <button class="toc-block-btn" type="button" aria-expanded="false" aria-controls="${panelId}">
          <span class="toc-block-main">
            <b dir="auto">${escHtml(rootNode.title)}</b>
            <small>${children.length} ${children.length === 1 ? 'unit' : 'units'} \u00b7 p. ${rootNode.pdf}</small>
          </span>
          <span class="toc-chev" aria-hidden="true">${icon('chev', 's')}</span>
        </button>
        <div class="toc-units" id="${panelId}" hidden>
          ${children
            .map(
              (u) => `<button class="toc-jump" data-read="${escHtml(bookSpec)}" data-read-page="${u.pdf}">
                <span class="toc-jump-title" dir="auto">${escHtml(u.title)}</span>
                ${formatUnitWeightTag(weightByNode.get(u.id), tier)}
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
  void Promise.all([loadCourseOutlineNodes(courseCode), loadCoursePapersSummary(courseCode)]).then(
    ([nodes, papersSummary]) => {
      if (!rootEl.isConnected) return;
      const blueprintHtml = papersSummary && papersSummary.tier >= 1 ? renderExamBlueprintBox(papersSummary, courseCode) : '';
      if (!nodes.length && !blueprintHtml) return;
      mount.innerHTML = `
        ${nodes.length ? `<div class="sec-head" style="margin-top:var(--sg-sp-5)"><h2>Contents (${nodes.length})</h2></div>` : ''}
        ${blueprintHtml}
        ${nodes.length ? `<div class="toc-accordion">${renderOutlineTree(nodes, bookSpec, papersSummary)}</div>` : ''}`;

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
    }
  );
}

export function renderEmptyDetail(): string {
  return emptyState('book', 'Pick a subject', 'Its textbook and question papers open here.', 120);
}
