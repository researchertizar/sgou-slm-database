/** Shared screen markup for subjects, programmes, documents, downloads, and empty states. */
import { escHtml, fullUrl, LEVEL_INFO, normalizeBatch, progMonogram } from '../data/client';
import type { AppStore } from '../state/store';
import type { CatalogueIndex, Doc, Programme, Subject } from '../types/catalogue';
import { icon, type IconName } from '../ui/icons';

export function isDownloaded(store: Pick<AppStore, 'getDownloads'>, url: string): boolean {
  return store.getDownloads().some((d) => d.url === url);
}

export function subjectRow(index: CatalogueIndex, subject: Subject, showProg = false): string {
  const prog = index.programmes[subject.pi]!;
  const path = `/course/${encodeURIComponent(subject.code)}?prog=${encodeURIComponent(prog.id)}`;
  const papers = subject.papers.length;
  const bookDl = isDownloaded(storeSafe(), fullUrl(subject.path));

  return `
    <button class="subj-row" data-nav="${path}" data-subj-key="${escHtml(subject.key)}">
      <span class="q-ico slm" style="width:40px;height:40px">${icon('book', 's')}</span>
      <span class="subj-info">
        <b>${escHtml(subject.name)}</b>
        <span class="subj-meta">
          <span class="badge mono-code">${escHtml(subject.code)}</span>
          ${showProg ? `<span>${escHtml(prog.s)} \u00b7 Sem ${subject.sem}</span>` : ''}
          <span class="badge slm">Textbook</span>
          ${papers ? `<span class="badge pyq">${papers} ${papers === 1 ? 'PYQ' : 'PYQs'}</span>` : ''}
          ${bookDl ? '<span class="badge ok">Offline</span>' : ''}
        </span>
      </span>
      <span style="color:var(--sg-ink-3);flex:none">${icon('chev', 's')}</span>
    </button>`;
}

/** Light wrapper keeping `subjectRow(index, subject, showProg)` 3-arg signature compatible across tests. */
function storeSafe(): Pick<AppStore, 'getDownloads'> {
  try {
    const raw = localStorage.getItem('sgou-st-dl');
    const parsed = raw ? (JSON.parse(raw) as { url: string }[]) : [];
    return { getDownloads: () => parsed as ReturnType<AppStore['getDownloads']> };
  } catch {
    return { getDownloads: () => [] };
  }
}

export function programmeRow(prog: Programme, store: AppStore): string {
  const stars = store.getStars();
  const mine = store.getMine();
  const starred = stars.includes(prog.index);
  const navPath = `/programme/${encodeURIComponent(prog.id)}`;
  return `
    <div class="prog-row">
      <button class="prog-main" data-nav="${navPath}">
        <span class="prog-mono">${escHtml(progMonogram(prog))}</span>
        <span>
          <b>${escHtml(prog.s)}${mine === prog.index ? ' <span class="badge ok" style="margin-left:4px">Pinned</span>' : ''}</b>
          <small>${LEVEL_INFO[prog.l].full} \u00b7 ${prog.courses.length} courses</small>
        </span>
      </button>
      <button class="star-btn" data-act="star" data-pi="${prog.index}" aria-pressed="${starred}" aria-label="${starred ? 'Remove star from ' : 'Star '}${escHtml(prog.s)}">
        ${icon('star', 's')}
      </button>
    </div>`;
}

export function downloadIconButton(store: AppStore, doc: Doc): string {
  const on = isDownloaded(store, doc.url);
  return `<button class="circle-btn dl${on ? ' done' : ''}" data-dl="${escHtml(doc.spec)}" aria-label="${on ? 'Downloaded. Manage ' : 'Download '}${escHtml(doc.title)}">${icon(on ? 'ok' : 'dl', 's')}</button>`;
}

export function docRow(store: AppStore, doc: Doc): string {
  const leadCls = doc.kind === 'book' ? 'slm' : 'pyq';
  const title = doc.kind === 'paper' ? normalizeBatch(doc.sub) : 'Self-learning material';
  const offline = isDownloaded(store, doc.url);
  const subtitle = doc.kind === 'book'
    ? `Official SGOU textbook${offline ? ' \u00b7 Offline' : ''}`
    : `Question paper${offline ? ' \u00b7 Offline' : ''}`;

  const rowCls = doc.kind === 'paper' ? ' pyq-row' : '';
  return `
    <div class="doc-row${rowCls}${doc.bad ? ' flagged' : ''}">
      <span class="doc-tag ${leadCls}">${doc.kind === 'book' ? 'SLM' : 'PYQ'}</span>
      <div class="doc-main">
        <b>${escHtml(title)}</b>
        <small>${escHtml(subtitle)}</small>
        ${doc.bad ? `<span class="badge err" style="margin-top:4px">Wrong file on university site</span>` : ''}
      </div>
      <div class="doc-acts">
        <button class="btn out sm" data-read="${escHtml(doc.spec)}">Read</button>
        ${downloadIconButton(store, doc)}
        <button class="circle-btn" data-rep-spec="${escHtml(doc.spec)}" aria-label="Report issue">${icon('flag', 's')}</button>
      </div>
    </div>
    ${doc.bad ? `<div class="warn-box">${icon('warn', 's')}<span><b>Upstream portal mismatch:</b> ${escHtml(doc.bad)} Check the other papers for this subject.</span></div>` : ''}`;
}

export function emptyState(ic: IconName, title: string, body: string, topPad = 40): string {
  return `<div class="empty" style="padding-top:${topPad}px">${icon(ic)}<b>${escHtml(title)}</b><p class="sub" style="margin-top:4px">${escHtml(body)}</p></div>`;
}

export function extraPaperRow(
  paper: { code: string; title: string; session: string; batch: string; path: string; bad: string; pi: number; xi: number },
  matchingBookSpec?: string
): string {
  const spec = `x|${paper.pi}|${paper.xi}`;
  const cleanBatch = normalizeBatch(paper.batch);
  const cleanTitle = paper.title && paper.title.trim().toUpperCase() !== 'N/A' ? paper.title.trim() : '';
  const cleanCode = paper.code && paper.code.trim().toUpperCase() !== 'N/A' ? paper.code.trim() : '';
  const sub = `${paper.session || 'Date not listed'} \u00b7 ${cleanBatch}`;
  return `
    <div class="doc-row${paper.bad ? ' flagged' : ''}">
      <span class="doc-tag pyq">PYQ</span>
      <div class="doc-main">
        <b>${escHtml(cleanTitle || cleanCode || 'Question paper')}</b>
        <small>${escHtml(sub)}</small>
        ${paper.bad ? `<span class="badge err" style="margin-top:4px">Wrong file on university site</span>` : ''}
      </div>
      <div class="doc-acts">
        ${matchingBookSpec ? `<button class="btn out sm" data-read="${escHtml(matchingBookSpec)}">Textbook</button>` : ''}
        <button class="btn out sm" data-read="${escHtml(spec)}">Read</button>
      </div>
    </div>`;
}

export function unmatchedPaperUrl(pathOrUrl: string): string {
  return fullUrl(pathOrUrl);
}
