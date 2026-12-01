import { escHtml, LEVEL_INFO } from '../data/client';
import type { AppStore } from '../state/store';
import type { CatalogueIndex } from '../types/catalogue';
import { icon } from '../ui/icons';
import { programmeRow, subjectRow } from './shared';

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
  const c = index.counts;
  const mine = store.getMine();
  const prog = mine != null ? index.programmes[mine] : undefined;
  const cr = store.getContinueReading();
  const crDismissed = store.getCrDismissedSpec();
  const showCr = Boolean(cr && cr.spec !== crDismissed);
  const installHide = store.get<boolean>('installHide', false);

  const featureHero = prog
    ? `
      <div class="feature-banner">
        <div class="feature-eyebrow">${LEVEL_INFO[prog.l].full}</div>
        <h2 class="feature-title">${escHtml(prog.s)}</h2>
        <p class="feature-sub">${c.programmes} programmes \u00b7 ${c.books.toLocaleString()} textbooks &amp; ${c.papers.toLocaleString()} question papers.</p>
        <div class="feature-actions">
          <button class="btn-white" data-nav="/programme/${encodeURIComponent(prog.id)}">Open Programme \u2192</button>
          <button class="btn-glass" data-act="switch">Switch</button>
        </div>
      </div>`
    : `
      <div class="feature-banner">
        <div class="feature-eyebrow">STUDENT RESOURCE PORTAL</div>
        <h2 class="feature-title">Everything for your semester, in one place.</h2>
        <p class="feature-sub">${c.programmes} programmes \u00b7 ${c.books.toLocaleString()} textbooks &amp; ${c.papers.toLocaleString()} question papers.</p>
        <div class="feature-actions">
          <button class="btn-white" data-act="obopen">Choose Programme \u2192</button>
          <button class="btn-glass" data-nav="/browse">Browse All</button>
        </div>
      </div>`;

  const quickTiles = `
    <div class="sec-head" style="margin-top:0">
      <h2>Browse materials</h2>
      <button class="text-link" data-nav="/browse">Directory</button>
    </div>
    <div class="quick-grid">
      <button class="quick-tile" data-nav="/search/book">
        <span class="q-ico slm">${icon('book', 's')}</span>
        <span><b>SLM Books</b><small>${c.books.toLocaleString()} books</small></span>
      </button>
      <button class="quick-tile" data-nav="/search/paper">
        <span class="q-ico pyq">${icon('paper', 's')}</span>
        <span><b>Past Papers</b><small>${c.papers.toLocaleString()} PYQs</small></span>
      </button>
    </div>`;

  const jumpCard = showCr && cr
    ? `
      <div class="sec-head">
        <h2>Jump back in</h2>
        <button class="text-link" data-nav="/library">Library</button>
      </div>
      <div class="resume-card" role="button" tabindex="0" data-resume="1" style="cursor:pointer">
        <div style="flex:1;min-width:0">
          <span class="badge soft mono">${escHtml(cr.sub)}</span>
          <b>${escHtml(cr.title)}</b>
          <div class="prog"><i style="width:${Math.min(100, Math.round((cr.page / Math.max(1, cr.total)) * 100))}%"></i></div>
        </div>
        <div style="display:flex;align-items:center;gap:6px">
          <span class="sub" style="white-space:nowrap">p. ${cr.page}/${cr.total}</span>
          <button class="ib ghost" data-act="crhide" aria-label="Dismiss">${icon('x', 's')}</button>
        </div>
      </div>`
    : '';

  const installCard = !installHide && installAvailable
    ? `
      <div class="card" style="margin-top:16px;display:flex;gap:12px;align-items:center">
        <span style="color:var(--sg-primary)">${icon('phone')}</span>
        <span style="flex:1;min-width:0"><b>Install SGOU Academic</b><small class="sub" style="display:block">Fast offline access from your home screen</small></span>
        <button class="btn sm tonal" data-act="installPrompt">Install</button>
        <button class="ib ghost" data-act="installhide" aria-label="Dismiss">${icon('x', 's')}</button>
      </div>`
    : '';

  let pinnedSection = '';
  if (prog) {
    const sem = currentSemesterFor(index, store, prog.index);
    const courses = prog.courses.filter((x) => x.sem === sem);
    pinnedSection = `
      <div class="sec-head">
        <h2>${escHtml(prog.s)} \u00b7 Semester ${sem}</h2>
        <button class="text-link" data-act="switch">Switch</button>
      </div>
      <div class="chips" role="tablist" aria-label="Semester" style="margin-bottom:12px">
        ${prog.semNums.map((s) => `<button class="fc" role="tab" data-hsem="${s}" aria-pressed="${s === sem}">Sem ${s}</button>`).join('')}
      </div>
      <div class="card-grid">${courses.map((s) => subjectRow(index, s, false)).join('')}</div>`;
  }

  const progsPreview = `
    <div class="sec-head">
      <h2>Programmes</h2>
      <button class="text-link" data-nav="/browse">View all</button>
    </div>
    <div class="card-grid">
      ${index.programmes.slice(0, 4).map((p) => programmeRow(p, store)).join('')}
    </div>`;

  return `
    <div class="px" style="padding-top:18px;padding-bottom:24px">
      <div class="mob-only-intro">
        <p class="over-kicker">Student Portal</p>
        <h1 class="hero-h1">${prog ? escHtml(prog.s) : 'Find your study material'}</h1>
        <button class="mob-search-btn" data-nav="/search">
          ${icon('search', 's')}
          <span>Search subject or course code</span>
        </button>
      </div>

      <div class="desk-home-grid">
        <div>
          ${featureHero}
          ${installCard}
          ${pinnedSection}
        </div>
        <div class="desk-home-side">
          ${quickTiles}
          ${jumpCard}
          ${progsPreview}
        </div>
      </div>

      <p class="sub" style="font-size:12px;margin:24px 0 0">${c.programmes} programmes \u00b7 ${c.books.toLocaleString()} textbooks \u00b7 ${c.papers.toLocaleString()} question papers</p>
    </div>
    <div class="pad-b"></div>`;
}
