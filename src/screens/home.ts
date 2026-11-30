import { escHtml, LEVEL_INFO } from '../data/client';
import type { AppStore } from '../state/store';
import type { CatalogueIndex } from '../types/catalogue';
import { icon } from '../ui/icons';
import { subjectRow } from './shared';

export interface HomeRenderParams {
  index: CatalogueIndex;
  store: AppStore;
  installAvailable: boolean;
}

export function currentSemesterFor(index: CatalogueIndex, store: AppStore, pi: number): number {
  const prog = index.programmes[pi]!;
  const saved = store.get<number>(`sem-${pi}`, prog.semNums[0] ?? 1);
  return prog.semNums.includes(saved) ? saved : (prog.semNums[0] ?? 1);
}

export function renderHome({ index, store, installAvailable }: HomeRenderParams): string {
  const mine = store.getMine();
  const prog = mine != null ? index.programmes[mine] : undefined;
  let html = '';

  if (!prog) {
    html = `
      <div class="lt px"><div class="over">SGOU Study</div><h1>Find your study material</h1></div>
      <div class="px">
        <div class="card" style="margin-top:12px">
          <b>Set up your programme</b>
          <p class="sub" style="margin:4px 0 14px">Pick it once. Home then shows your semester textbooks and question papers ready to open.</p>
          <button class="btn" data-act="obopen">Choose programme</button>
        </div>
        <button class="li tap" style="margin-top:10px" data-nav="/browse">
          <span class="lead">${icon('grid')}</span>
          <span class="bd"><span class="t">Browse all programmes</span><span class="s">${index.counts.programmes} programmes</span></span>
          ${icon('chev')}
        </button>`;
  } else {
    const sem = currentSemesterFor(index, store, prog.index);
    const courses = prog.courses.filter((c) => c.sem === sem);
    const cr = store.getContinueReading();
    const crDismissed = store.getCrDismissedSpec();
    const showCr = Boolean(cr && cr.spec !== crDismissed);
    const installHide = store.get<boolean>('installHide', false);

    html = `
      <div class="lt px">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-right:-8px">
          <span class="over">Your programme</span>
          <span style="display:flex">
            <button class="ib" data-act="support" aria-label="Support the project">${icon('heart')}</button>
            <button class="ib" data-act="switch" aria-label="Change programme">${icon('swap')}</button>
          </span>
        </div>
        <h1>${escHtml(prog.s)}</h1>
        <div class="sub">${LEVEL_INFO[prog.l].full}</div>
      </div>
      <div class="px">`;

    if (showCr && cr) {
      const pct = Math.min(100, Math.round((cr.page / Math.max(1, cr.total)) * 100));
      html += `
        <div class="cont tap" role="button" tabindex="0" data-resume="1">
          <button class="ib x" data-act="crhide" aria-label="Dismiss" style="color:var(--sg-on-primary-c)">${icon('x')}</button>
          <span style="font-size:.78rem;font-weight:600;opacity:.85">Continue reading</span>
          <b>${escHtml(cr.title)}</b>
          <span style="font-size:.82rem;opacity:.88">${escHtml(cr.sub)} \u00b7 page ${cr.page} of ${cr.total}</span>
          <div class="prog"><i style="width:${pct}%"></i></div>
        </div>`;
    }

    if (!installHide) {
      html += `
        <div class="card" style="margin-top:14px;display:flex;gap:12px;align-items:center">
          <span style="color:var(--sg-primary)">${icon('phone')}</span>
          <span style="flex:1;min-width:0"><b>Install for offline study</b><br><span class="sub">Open downloaded files with no internet.</span></span>
          <button class="txt" data-act="${installAvailable ? 'installPrompt' : 'install'}">${installAvailable ? 'Install' : 'How'}</button>
          <button class="ib" data-act="installhide" aria-label="Dismiss" style="width:38px;height:38px">${icon('x')}</button>
        </div>`;
    }

    html += `
      <div class="chips" style="margin-top:14px" role="tablist" aria-label="Semester">
        ${prog.semNums.map((s) => `<button class="fc" role="tab" data-hsem="${s}"${s === sem ? ' aria-current="true"' : ''}>Sem ${s}</button>`).join('')}
      </div>
      <div class="sh">${courses.length} subjects</div>
      <div class="card-grid sep">${courses.map((c) => subjectRow(index, c)).join('')}</div>`;
  }

  const c = index.counts;
  html += `<p class="sub" style="font-size:.78rem;margin:24px 0 0">${c.programmes} programmes \u00b7 ${c.books.toLocaleString()} textbooks \u00b7 ${c.papers.toLocaleString()} question papers</p></div><div class="pad-b"></div>`;
  return html;
}
