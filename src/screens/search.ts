/** Search and material-list UI; query parsing and ranking stay in the catalogue client for reuse and testing. */
import { escHtml, normalizeBatch, parseAcademicQuery, searchSubjects, suggestSearchTerm } from '../data/client';
import type { AppStore } from '../state/store';
import { trackEvent } from '../telemetry/analytics';
import type { CatalogueIndex, Level } from '../types/catalogue';
import { icon } from '../ui/icons';
import { topBarHtml } from '../ui/shell';
import { emptyState, programmeRow, subjectRow } from './shared';

export function renderSearch(params: { query?: string }): string {
  return `
    <div class="px" style="padding-top:18px">
      <p class="over-kicker">Search</p>
      <h1 class="hero-h1">Find courses &amp; codes</h1>
      <label class="search-pill" style="height:46px;max-width:560px;margin:10px 0 12px">
        ${icon('search', 's')}
        <input id="sq" type="search" placeholder="Search course, title or code..." aria-label="Search subjects and course codes" autocomplete="off" value="${escHtml(params.query ?? '')}">
      </label>
      <div id="sr"></div>
    </div>
    <div class="pad-b"></div>`;
}

export function bindSearch(
  el: HTMLElement,
  index: CatalogueIndex,
  store: AppStore,
  onQueryChange: (q: string) => void,
  onSelectHighlight: () => void,
  onZeroSearch?: (q: string) => void
): void {
  const inp = el.querySelector('#sq') as HTMLInputElement | null;
  const out = el.querySelector('#sr') as HTMLElement | null;
  if (!inp || !out) return;

  const noteUnmet = (raw: string) => {
    const v = raw.trim();
    if (v.length < 3) return;
    const hits = searchSubjects(index, v);
    const toks = parseAcademicQuery(v).split(/\s+/).filter(Boolean);
    const progHit = index.programmes.some((p) => {
      const s = `${p.s} ${p.n} ${p.l}`.toLowerCase();
      return toks.every((t) => s.includes(t));
    });
    if (!hits.length && !progHit) {
      const next = [{ q: v, t: Date.now() }, ...store.getUnmetSearches().filter((u) => u.q !== v)].slice(0, 30);
      store.setUnmetSearches(next);
      onZeroSearch?.(v);
    }
  };

  let searchLogTimer: number | undefined;
  let lastLoggedQ = '';

  const draw = () => {
    const q = inp.value.trim();
    onQueryChange(inp.value);
    if (!q) {
      const recent = store.getRecentSearches();
      let html = `
        <div class="quick-grid" style="margin-bottom:18px">
          <button class="quick-tile" data-nav="/search/book">
            <span class="q-ico slm">${icon('book', 's')}</span>
            <span><b>SLM Textbooks</b><small>${index.counts.books.toLocaleString()} books</small></span>
          </button>
          <button class="quick-tile" data-nav="/search/paper">
            <span class="q-ico pyq">${icon('paper', 's')}</span>
            <span><b>Question Papers</b><small>${index.counts.papers.toLocaleString()} PYQs</small></span>
          </button>
        </div>
        <div class="sec-head" style="margin-top:0"><h2>Popular queries</h2></div>
        <div class="chips chips-wrap">
          <button class="fc" data-fill="B21EG01LC">B21EG01LC</button>
          <button class="fc" data-fill="first sem">first sem</button>
          <button class="fc" data-fill="bcom">bcom</button>
          <button class="fc" data-fill="accounting">accounting</button>
        </div>`;
      if (recent.length) {
        html += `
          <div class="sec-head">
            <h2>Recent searches</h2>
            <button class="text-link" data-act="rsclear">Clear</button>
          </div>
          <div class="chips chips-wrap">${recent.map((s) => `<button class="fc" data-fill="${escHtml(s)}">${icon('search', 's')}${escHtml(s)}</button>`).join('')}</div>`;
      }
      out.innerHTML = html;
      return;
    }

    const hits = searchSubjects(index, q);
    const toks = parseAcademicQuery(q).split(/\s+/).filter(Boolean);
    const progHits = index.programmes
      .filter((p) => {
        const s = `${p.s} ${p.n} ${p.l}`.toLowerCase();
        return toks.every((t) => s.includes(t));
      })
      .slice(0, 6);

    let html = '';
    if (progHits.length) {
      html += `<div class="sec-head"><h2>Programmes (${progHits.length})</h2></div><div class="card-grid cols-3">${progHits.map((p) => programmeRow(p, store)).join('')}</div>`;
    }
    if (hits.length) {
      html += `<div class="sec-head"><h2>${hits.length} ${hits.length === 1 ? 'subject' : 'subjects'}${hits.length > 50 ? ' \u00b7 showing 50' : ''}</h2></div><div class="card-grid">${hits.slice(0, 50).map((s) => subjectRow(index, s, true)).join('')}</div>`;
    }
    if (!html) {
      const suggestion = suggestSearchTerm(index, q);
      html = `
        <div class="subj-card" style="text-align:center;padding:28px">
          <b>Nothing matched \u201c${escHtml(q)}\u201d</b>
          ${suggestion
            ? `<p class="sub" style="margin-top:8px">Did you mean <button class="text-link" data-fill="${escHtml(suggestion)}">${escHtml(suggestion)}</button>?</p>`
            : '<p class="sub" style="margin-top:6px">Check the spelling or try a course code.</p>'}
        </div>`;
    }
    out.innerHTML = html;
    onSelectHighlight();

    window.clearTimeout(searchLogTimer);
    if (q.length >= 2 && q !== lastLoggedQ) {
      searchLogTimer = window.setTimeout(() => {
        lastLoggedQ = q;
        trackEvent('search', { q: q.slice(0, 80), hits: hits.length + progHits.length });
      }, 850);
    }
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
  const title = kind === 'book' ? 'SLM Textbooks' : 'Question Papers';
  const tabs: [Level | '', string][] = [['', 'All'], ['FYUG', 'FYUG'], ['UG', 'UG'], ['PG', 'PG']];
  return `
    <div class="mob-push-only">${topBarHtml(title, '/search')}</div>
    <div class="px" style="padding-top:14px">
      <div class="crumb desk-crumb"><button data-nav="/search">Search</button> <span>/</span> <span>${title}</span></div>
      <h1 class="hero-h1 desk-crumb">${title}</h1>
      <div class="chips" role="group" aria-label="Level" style="margin:8px 0 12px">
        ${tabs.map(([lv, label]) => `<button class="fc" data-tlv="${lv}" aria-pressed="${lv === ''}">${label}</button>`).join('')}
      </div>
      <label class="search-pill" style="max-width:480px;margin-bottom:12px">${icon('search', 's')}<input id="tf" type="search" placeholder="Filter by name, code or programme" aria-label="Filter list" autocomplete="off"></label>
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
    tag: 'SLM' | 'PYQ';
    cls: 'slm' | 'pyq';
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
        nav: `/course/${encodeURIComponent(s.code)}?prog=${encodeURIComponent(prog.id)}`,
        t: s.name,
        s: `${s.code} \u00b7 ${prog.s} \u00b7 Sem ${s.sem}`,
        tag: 'SLM',
        cls: 'slm',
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
          s: `${p.s} \u00b7 ${x.session || 'Date not listed'} \u00b7 ${normalizeBatch(x.batch)}`,
          tag: 'PYQ',
          cls: 'pyq',
          sortOrder: -x.sortYm,
          bad: Boolean(x.bad)
        });
      });
    });
    items.sort((a, b) => a.sortOrder - b.sortOrder);
  }

  let activeLv: Level | '' = '';
  const BATCH_SIZE = 40;
  let limit = BATCH_SIZE;
  let io: IntersectionObserver | null = null;

  const draw = (appendOnly = false) => {
    io?.disconnect();
    const toks = parseAcademicQuery(inp.value).split(/\s+/).filter(Boolean);
    const filtered = items.filter((it) => (!activeLv || it.lv === activeLv) && toks.every((t) => it.searchKey.includes(t)));
    const slice = filtered.slice(0, limit);

    if (!appendOnly || !list.querySelector('.card-grid')) {
      let html = `<div class="sec-head" style="margin-top:4px"><span class="sub">${filtered.length.toLocaleString()} ${filtered.length === 1 ? 'item' : 'items'}</span></div><div class="card-grid" id="tlGrid">${slice
        .map(
          (it) =>
            `<button class="doc-row" style="text-align:left;width:100%" ${it.nav ? `data-nav="${it.nav}"` : `data-read="${escHtml(it.read)}"`}><span class="doc-tag ${it.cls}">${it.tag}</span><span class="doc-main"><b>${escHtml(it.t)}</b><small>${escHtml(it.s)}</small>${it.bad ? '<span class="badge err" style="margin-top:4px">Wrong file on university site</span>' : ''}</span><span style="color:var(--sg-ink-3)">${icon('chev', 's')}</span></button>`
        )
        .join('')}</div>`;
      if (filtered.length > limit) {
        html += '<div id="tlSentinel" style="padding:12px 0"><button class="btn tonal block" id="moreMat">Load more items</button></div>';
      }
      if (!filtered.length) {
        html = emptyState('search', 'Nothing matches', 'Clear the filter or choose All levels.');
      }
      list.innerHTML = html;
    } else {
      const grid = list.querySelector('#tlGrid');
      const prevLen = Math.max(0, limit - BATCH_SIZE);
      const nextChunk = slice.slice(prevLen);
      if (grid && nextChunk.length) {
        grid.insertAdjacentHTML(
          'beforeend',
          nextChunk
            .map(
              (it) =>
                `<button class="doc-row" style="text-align:left;width:100%" ${it.nav ? `data-nav="${it.nav}"` : `data-read="${escHtml(it.read)}"`}><span class="doc-tag ${it.cls}">${it.tag}</span><span class="doc-main"><b>${escHtml(it.t)}</b><small>${escHtml(it.s)}</small>${it.bad ? '<span class="badge err" style="margin-top:4px">Wrong file on university site</span>' : ''}</span><span style="color:var(--sg-ink-3)">${icon('chev', 's')}</span></button>`
            )
            .join('')
        );
      }
      if (filtered.length <= limit) list.querySelector('#tlSentinel')?.remove();
    }

    const moreBtn = list.querySelector('#moreMat');
    moreBtn?.addEventListener('click', () => {
      limit += BATCH_SIZE;
      draw(true);
    });
    const sentinel = list.querySelector('#tlSentinel');
    if (sentinel && 'IntersectionObserver' in window) {
      io = new IntersectionObserver((entries) => {
        if (entries.some((e) => e.isIntersecting) && filtered.length > limit) {
          limit += BATCH_SIZE;
          draw(true);
        }
      });
      io.observe(sentinel);
    }
    onSelectHighlight();
  };

  el.querySelectorAll('[data-tlv]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeLv = ((btn as HTMLElement).dataset.tlv as Level | '') ?? '';
      limit = BATCH_SIZE;
      el.querySelectorAll('[data-tlv]').forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));
      draw(false);
    });
  });

  inp.addEventListener('input', () => {
    limit = BATCH_SIZE;
    draw(false);
  });
  draw(false);
}
