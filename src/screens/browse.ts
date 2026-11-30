import { escHtml, LEVEL_INFO, progMonogram } from '../data/client';
import type { AppStore } from '../state/store';
import type { CatalogueIndex, Level, Programme } from '../types/catalogue';
import { icon } from '../ui/icons';
import { topBarHtml } from '../ui/shell';
import { emptyState, extraPaperRow, subjectRow } from './shared';

export function renderBrowse(store: AppStore, activeLevel: Level | 'star' | '', query = ''): string {
  const stars = store.getStars();
  const tabs: [Level | 'star' | '', string][] = [
    ['', 'All'],
    ['FYUG', '4-year'],
    ['UG', '3-year'],
    ['PG', '2-year'],
    ['star', `Starred (${stars.length})`]
  ];

  return `
    <div class="lt px"><h1>Browse</h1></div>
    <div class="px">
      <div class="chips" role="group" aria-label="Level">
        ${tabs.map(([lv, label]) => `<button class="fc" data-blv="${lv}" aria-pressed="${activeLevel === lv}">${label}</button>`).join('')}
      </div>
      <label class="sbox" style="height:48px;margin-top:10px">${icon('search', 's')}<input id="bf" type="search" placeholder="Filter, e.g. commerce" aria-label="Filter programmes" autocomplete="off" value="${escHtml(query)}"></label>
      <div id="bl"></div>
    </div>
    <div class="pad-b"></div>`;
}

export function bindBrowse(el: HTMLElement, index: CatalogueIndex, store: AppStore, activeLevel: Level | 'star' | ''): void {
  const inp = el.querySelector('#bf') as HTMLInputElement | null;
  const list = el.querySelector('#bl') as HTMLElement | null;
  if (!inp || !list) return;

  const draw = () => {
    const q = inp.value.trim().toLowerCase();
    const stars = store.getStars();
    const mine = store.getMine();
    let html = '';

    (['FYUG', 'UG', 'PG'] as Level[]).forEach((lv) => {
      if (activeLevel && activeLevel !== 'star' && activeLevel !== lv) return;
      const items = index.programmes.filter((p) => {
        if (p.l !== lv) return false;
        if (activeLevel === 'star' && !stars.includes(p.index)) return false;
        if (!q) return true;
        return `${p.s} ${p.n}`.toLowerCase().includes(q);
      });
      if (!items.length) return;

      html += `<div class="sh">${LEVEL_INFO[lv].desc.toUpperCase()}</div><div class="card-grid sep">${items
        .map((p) => {
          const starred = stars.includes(p.index);
          const navPath = `/programme/${encodeURIComponent(p.id)}`;
          return `<div class="dr"><button class="li tap" data-nav="${navPath}"><span class="lead">${escHtml(progMonogram(p))}</span><span class="bd"><span class="t">${escHtml(p.s)}${mine === p.index ? ' <span class="chip ok" style="margin:0 0 0 4px">Current</span>' : ''}</span><span class="s">${p.courses.length} subjects \u00b7 ${p.papers.length} papers</span></span></button><button class="ib" data-act="star" data-pi="${p.index}" aria-pressed="${starred}" aria-label="${starred ? 'Remove star from ' : 'Star '}${escHtml(p.s)}">${icon('star')}</button></div>`;
        })
        .join('')}</div>`;
    });

    list.innerHTML =
      html ||
      emptyState(
        'search',
        activeLevel === 'star' && !q ? 'No starred programmes' : 'No programme found',
        activeLevel === 'star' && !q ? 'Tap the star on a programme to keep it here.' : 'Try a shorter word.'
      );
  };

  inp.addEventListener('input', draw);
  draw();
}

export function renderProgramme(params: { index: CatalogueIndex; store: AppStore; prog: Programme; sem?: number }): string {
  const { index, store, prog } = params;
  const savedSem = store.get<number>(`sem-${prog.index}`, prog.semNums[0] ?? 1);
  const sem = params.sem && prog.semNums.includes(params.sem)
    ? params.sem
    : prog.semNums.includes(savedSem)
      ? savedSem
      : (prog.semNums[0] ?? 1);

  store.set(`sem-${prog.index}`, sem);
  const starred = store.getStars().includes(prog.index);
  const mine = store.getMine();
  const courses = prog.courses.filter((c) => c.sem === sem);
  const extra = prog.extra[sem] ?? [];

  let body = `<div class="sh">${courses.length} subjects</div><div class="sep">${courses.map((c) => subjectRow(index, c)).join('')}</div>`;
  if (extra.length) {
    body += `<div class="sh">Other question papers (${extra.length})</div><div class="sep">${extra.map((p) => extraPaperRow(p)).join('')}</div>`;
  }

  return `
    ${topBarHtml(escHtml(prog.s), '/browse', `<button class="ib" data-act="star" data-pi="${prog.index}" aria-pressed="${starred}" aria-label="Star programme">${icon('star')}</button>`)}
    <div class="px">
      <div class="sub" style="margin-top:8px">${LEVEL_INFO[prog.l].desc} \u00b7 ${prog.courses.length} subjects${mine === prog.index ? '' : ` \u00b7 <button class="txt" style="min-height:28px;padding:0 6px" data-act="mine" data-pi="${prog.index}">Make current</button>`}</div>
      <div class="chips" style="margin-top:10px" role="tablist" aria-label="Semester">
        ${prog.semNums.map((s) => `<button class="fc" role="tab" data-nav="/programme/${encodeURIComponent(prog.id)}?sem=${s}"${s === sem ? ' aria-current="true"' : ''}>Sem ${s}</button>`).join('')}
      </div>
      ${body}
    </div>
    <div class="pad-b"></div>`;
}
