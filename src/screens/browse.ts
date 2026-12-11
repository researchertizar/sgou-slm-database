/** Programme discovery and programme detail rendering, including filters and navigation bindings. */
import { escHtml, LEVEL_INFO, parseAcademicQuery } from '../data/client';
import type { AppStore } from '../state/store';
import type { CatalogueIndex, Level, Programme } from '../types/catalogue';
import { icon } from '../ui/icons';
import { topBarHtml } from '../ui/shell';
import { emptyState, extraPaperRow, programmeRow, subjectRow } from './shared';

export function renderBrowse(store: AppStore, activeLevel: Level | 'star' | '', query = ''): string {
  const stars = store.getStars();
  const tabs: [Level | 'star' | '', string][] = [
    ['', 'All'],
    ['FYUG', 'FYUG'],
    ['UG', 'UG'],
    ['PG', 'PG'],
    ['star', `Starred (${stars.length})`]
  ];

  return `
    <div class="px" style="padding-top:18px">
      <p class="over-kicker">Directory</p>
      <h1 class="hero-h1">Programmes</h1>
      <div class="chips" role="group" aria-label="Level" style="margin:10px 0 12px">
        ${tabs.map(([lv, label]) => `<button class="fc" data-blv="${lv}" aria-pressed="${activeLevel === lv}">${label}</button>`).join('')}
      </div>
      <label class="search-pill" style="max-width:480px;margin-bottom:14px">
        ${icon('search', 's')}
        <input id="bf" type="search" placeholder="Filter programmes..." aria-label="Filter programmes" autocomplete="off" value="${escHtml(query)}">
      </label>
      <div id="bl"></div>
    </div>
    <div class="pad-b"></div>`;
}

export function bindBrowse(el: HTMLElement, index: CatalogueIndex, store: AppStore, activeLevel: Level | 'star' | ''): void {
  const inp = el.querySelector('#bf') as HTMLInputElement | null;
  const list = el.querySelector('#bl') as HTMLElement | null;
  if (!inp || !list) return;

  const draw = () => {
    const q = parseAcademicQuery(inp.value);
    const stars = store.getStars();
    let html = '';

    (['FYUG', 'UG', 'PG'] as Level[]).forEach((lv) => {
      if (activeLevel && activeLevel !== 'star' && activeLevel !== lv) return;
      const items = index.programmes.filter((p) => {
        if (p.l !== lv) return false;
        if (activeLevel === 'star' && !stars.includes(p.index)) return false;
        if (!q) return true;
        return `${p.s} ${p.n} ${p.l}`.toLowerCase().includes(q);
      });
      if (!items.length) return;

      html += `
        <div class="sec-head" style="margin-top:14px">
          <h2>${LEVEL_INFO[lv].group}</h2>
          <span class="sub">${items.length} programmes</span>
        </div>
        <div class="card-grid cols-3">${items.map((p) => programmeRow(p, store)).join('')}</div>`;
    });

    list.innerHTML =
      html ||
      emptyState(
        'search',
        activeLevel === 'star' && !q ? 'No starred programmes' : 'No programme found',
        activeLevel === 'star' && !q ? 'Tap the star icon on any programme to pin it here.' : 'Try a shorter word.'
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

  const starBtn = `<button class="ib" data-act="star" data-pi="${prog.index}" aria-pressed="${starred}" aria-label="Star programme">${icon('star', 's')}</button>`;

  return `
    <div class="mob-push-only">
      ${topBarHtml(escHtml(prog.s), '/browse', starBtn)}
    </div>
    <div class="px" style="padding-top:14px">
      <div class="crumb desk-crumb">
        <button data-nav="/browse">Programmes</button> <span>/</span> <span>${escHtml(prog.s)}</span>
      </div>
      <div class="prog-hero">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap">
          <div>
            <span class="over-kicker">${LEVEL_INFO[prog.l].desc}</span>
            <h2>${escHtml(prog.s)}</h2>
            <p class="sub">${prog.courses.length} subjects \u00b7 ${prog.semNums.length} semesters</p>
          </div>
          <div style="display:flex;align-items:center;gap:8px">
            <button class="btn ${mine === prog.index ? 'tonal' : ''} sm" data-act="mine" data-pi="${prog.index}">
              ${mine === prog.index ? 'Pinned to Home' : 'Pin to Home'}
            </button>
          </div>
        </div>
      </div>

      <div class="chips" style="margin-bottom:14px" role="tablist" aria-label="Semester">
        ${prog.semNums.map((s) => `<button class="fc" role="tab" data-nav="/programme/${encodeURIComponent(prog.id)}?sem=${s}" data-nav-replace="1"${s === sem ? ' aria-current="true"' : ''}>Semester ${s}</button>`).join('')}
      </div>

      <div class="sec-head" style="margin-top:6px">
        <h2>Semester ${sem} subjects (${courses.length})</h2>
        <button class="btn out sm" data-act="dlpack" data-pi="${prog.index}" data-sem="${sem}">${icon('dl', 's')}Save Sem ${sem}</button>
      </div>
      <div class="card-grid">${courses.map((c) => subjectRow(index, c)).join('')}</div>

      ${extra.length ? `
        <div class="sec-head"><h2>Other question papers (${extra.length})</h2></div>
        <div>${extra.map((p) => {
          const matchSubj = p.code ? index.byCode.get(p.code.trim().toUpperCase()) : undefined;
          const bookSpec = matchSubj ? `c|${matchSubj.key}|0` : undefined;
          return extraPaperRow(p, bookSpec);
        }).join('')}</div>` : ''}
    </div>
    <div class="pad-b"></div>`;
}
