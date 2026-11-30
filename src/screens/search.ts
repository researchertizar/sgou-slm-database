import { escHtml, LEVEL_INFO, progMonogram, searchSubjects } from '../data/client';
import type { AppStore } from '../state/store';
import type { CatalogueIndex, Level } from '../types/catalogue';
import { icon } from '../ui/icons';
import { topBarHtml } from '../ui/shell';
import { emptyState, subjectRow } from './shared';

export function renderSearch(params: { query?: string }): string {
  return `
    <div class="lt px"><h1>Search</h1></div>
    <div class="px">
      <label class="sbox">${icon('search')}<input id="sq" type="search" placeholder="Subject name or code" aria-label="Search subjects and course codes" autocomplete="off" value="${escHtml(params.query ?? '')}"></label>
      <div id="sr"></div>
    </div>
    <div class="pad-b"></div>`;
}

export function bindSearch(
  el: HTMLElement,
  index: CatalogueIndex,
  store: AppStore,
  onQueryChange: (q: string) => void,
  onSelectHighlight: () => void
): void {
  const inp = el.querySelector('#sq') as HTMLInputElement | null;
  const out = el.querySelector('#sr') as HTMLElement | null;
  if (!inp || !out) return;

  const noteUnmet = (raw: string) => {
    const v = raw.trim();
    if (v.length < 3) return;
    const hits = searchSubjects(index, v);
    const toks = v.toLowerCase().split(/\s+/);
    const progHit = index.programmes.some((p) => {
      const s = `${p.s} ${p.n}`.toLowerCase();
      return toks.every((t) => s.includes(t));
    });
    if (!hits.length && !progHit) {
      const next = [{ q: v, t: Date.now() }, ...store.getUnmetSearches().filter((u) => u.q !== v)].slice(0, 30);
      store.setUnmetSearches(next);
    }
  };

  const draw = () => {
    const q = inp.value.trim();
    onQueryChange(inp.value);
    if (!q) {
      const recent = store.getRecentSearches();
      let html = `
        <div class="sh">Browse by material</div>
        <div class="sep">
          <button class="li tap" data-nav="/search/book"><span class="lead sq">${icon('book')}</span><span class="bd"><span class="t">All textbooks</span><span class="s">${index.counts.books.toLocaleString()} SLM books</span></span>${icon('chev')}</button>
          <button class="li tap" data-nav="/search/paper"><span class="lead sq paper">${icon('paper')}</span><span class="bd"><span class="t">All question papers</span><span class="s">${index.counts.papers.toLocaleString()} papers, newest first</span></span>${icon('chev')}</button>
        </div>
        <div class="sh">Try a course code</div>
        <div class="chips">
          <button class="fc" data-fill="B21EG01">B21EG01</button>
          <button class="fc" data-fill="B21CM">B21CM</button>
          <button class="fc" data-fill="accounting">accounting</button>
        </div>`;
      if (recent.length) {
        html += `<div class="sh">Recent searches<button class="txt" data-act="rsclear" style="min-height:28px">Clear</button></div><div class="chips" style="flex-wrap:wrap">${recent.map((s) => `<button class="fc" data-fill="${escHtml(s)}">${icon('search', 's')}${escHtml(s)}</button>`).join('')}</div>`;
      }
      out.innerHTML = html;
      return;
    }

    const hits = searchSubjects(index, q);
    const toks = q.toLowerCase().split(/\s+/);
    const progHits = index.programmes
      .filter((p) => {
        const s = `${p.s} ${p.n}`.toLowerCase();
        return toks.every((t) => s.includes(t));
      })
      .slice(0, 4);

    let html = '';
    if (progHits.length) {
      html += `<div class="sh">Programmes</div><div class="sep">${progHits
        .map(
          (p) =>
            `<button class="li tap" data-nav="/programme/${encodeURIComponent(p.id)}"><span class="lead">${escHtml(progMonogram(p))}</span><span class="bd"><span class="t">${escHtml(p.s)}</span><span class="s">${LEVEL_INFO[p.l].full}</span></span>${icon('chev')}</button>`
        )
        .join('')}</div>`;
    }
    if (hits.length) {
      html += `<div class="sh">${hits.length}${hits.length === 1 ? ' subject' : ' subjects'}${hits.length > 50 ? ' \u00b7 showing 50' : ''}</div><div class="sep">${hits.slice(0, 50).map((s) => subjectRow(index, s, true)).join('')}</div>`;
    }
    if (!html) {
      html = emptyState('search', 'Nothing found', 'Check the spelling or try the course code.');
    }
    out.innerHTML = html;
    onSelectHighlight();
  };

  inp.addEventListener('input', draw);
  inp.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      const v = inp.value.trim();
      if (v) {
        const next = [v, ...store.getRecentSearches().filter((x) => x !== v)].slice(0, 6);
        store.setRecentSearches(next);
        noteUnmet(v);
      }
      inp.blur();
    }
  });
  inp.addEventListener('change', () => noteUnmet(inp.value));
  draw();
}

export function renderMaterialList(kind: 'book' | 'paper'): string {
  const title = kind === 'book' ? 'Textbooks' : 'Question papers';
  const tabs: [Level | '', string][] = [['', 'All'], ['FYUG', '4-year'], ['UG', '3-year'], ['PG', '2-year']];
  return `
    ${topBarHtml(title, '/search')}
    <div class="px" style="padding-top:10px">
      <div class="chips" role="group" aria-label="Level">
        ${tabs.map(([lv, label]) => `<button class="fc" data-tlv="${lv}" aria-pressed="${lv === ''}">${label}</button>`).join('')}
      </div>
      <label class="sbox" style="height:48px;margin-top:10px">${icon('search', 's')}<input id="tf" type="search" placeholder="Filter by name, code or programme" aria-label="Filter list" autocomplete="off"></label>
      <div id="tl"></div>
    </div>
    <div class="pad-b"></div>`;
}

export function bindMaterialList(el: HTMLElement, index: CatalogueIndex, kind: 'book' | 'paper', onSelectHighlight: () => void): void {
  const inp = el.querySelector('#tf') as HTMLInputElement | null;
  const list = el.querySelector('#tl') as HTMLElement | null;
  if (!inp || !list) return;

  interface MaterialItem {
    searchKey: string;
    lv: Level;
    nav?: string;
    read?: string;
    t: string;
    s: string;
    ic: 'book' | 'paper';
    cls: string;
    sortOrder: number;
    bad: boolean;
  }

  const items: MaterialItem[] = [];
  if (kind === 'book') {
    index.subjects.forEach((s) => {
      const prog = index.programmes[s.pi]!;
      items.push({
        searchKey: `${s.name} ${s.code} ${prog.s}`.toLowerCase(),
        lv: prog.l,
        nav: `/course/${encodeURIComponent(s.code)}`,
        t: s.name,
        s: `${s.code} \u00b7 ${prog.s} \u00b7 Sem ${s.sem}`,
        ic: 'book',
        cls: '',
        sortOrder: 0,
        bad: false
      });
    });
  } else {
    index.programmes.forEach((p) => {
      p.papers.forEach((x) => {
        items.push({
          searchKey: `${x.title} ${x.code} ${p.s}`.toLowerCase(),
          lv: p.l,
          read: `x|${x.pi}|${x.xi}`,
          t: x.title || x.code || 'Question paper',
          s: `${p.s} \u00b7 ${x.session || 'Date not listed'}${x.batch ? ` \u00b7 ${x.batch}` : ''}`,
          ic: 'paper',
          cls: 'paper',
          sortOrder: -x.sortYm,
          bad: Boolean(x.bad)
        });
      });
    });
    items.sort((a, b) => a.sortOrder - b.sortOrder);
  }

  let activeLv: Level | '' = '';
  let limit = 60;

  const draw = () => {
    const toks = inp.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const filtered = items.filter((it) => (!activeLv || it.lv === activeLv) && toks.every((t) => it.searchKey.includes(t)));
    let html = `<div class="sh">${filtered.length.toLocaleString()} ${filtered.length === 1 ? 'item' : 'items'}</div><div class="sep">${filtered
      .slice(0, limit)
      .map(
        (it) =>
          `<button class="li tap" ${it.nav ? `data-nav="${it.nav}"` : `data-read="${escHtml(it.read)}"`}><span class="lead sq ${it.cls}">${icon(it.ic)}</span><span class="bd"><span class="t">${escHtml(it.t)}</span><span class="s">${escHtml(it.s)}</span>${it.bad ? `<span class="chip err">${icon('warn', 's')}Wrong file on university site</span>` : ''}</span>${icon('chev')}</button>`
      )
      .join('')}</div>`;
    if (filtered.length > limit) {
      html += '<button class="btn tonal block" style="margin-top:14px" id="moreMat">Show more</button>';
    }
    if (!filtered.length) {
      html = emptyState('search', 'Nothing matches', 'Clear the filter or choose All levels.');
    }
    list.innerHTML = html;
    list.querySelector('#moreMat')?.addEventListener('click', () => {
      limit += 60;
      draw();
    });
    onSelectHighlight();
  };

  el.querySelectorAll('[data-tlv]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeLv = ((btn as HTMLElement).dataset.tlv as Level | '') ?? '';
      limit = 60;
      el.querySelectorAll('[data-tlv]').forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));
      draw();
    });
  });

  inp.addEventListener('input', () => {
    limit = 60;
    draw();
  });
  draw();
}
