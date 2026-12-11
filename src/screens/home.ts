/** Home states for discovery and return visits, including the explainable next-study-action card. */
import { escHtml, fullUrl, LEVEL_INFO } from '../data/client';
import { uiLabel } from '../i18n/labels';
import type { AppStore } from '../state/store';
import { deriveNextAction, type StudyActionCandidate } from '../state/recommendations';
import type { CatalogueIndex } from '../types/catalogue';
import { icon } from '../ui/icons';
import { docRow, emptyState, programmeRow, subjectRow } from './shared';

export interface HomeRenderParams {
  index: CatalogueIndex;
  store: AppStore;
  installAvailable?: boolean;
}

export function currentSemesterFor(index: CatalogueIndex, store: AppStore, pi: number): number {
  const prog = index.programmes[pi]!;
  const saved = store.get<number>(`sem-${pi}`, prog.semNums[0] ?? 1);
  return prog.semNums.includes(saved) ? saved : (prog.semNums[0] ?? 1);
}

export function renderHome({ index, store }: HomeRenderParams): string {
  const c = index.counts;
  const lang = store.getLang();
  const examMode = store.getExamMode();
  const mine = store.getMine();
  const prog = mine != null ? index.programmes[mine] : undefined;
  const cr = store.getContinueReading();
  const crDismissed = store.getCrDismissedSpec();
  const showCr = Boolean(cr && cr.spec !== crDismissed);
  const recentSubjects = store.getRecent();
  const savedMaterials = store.getSaved();
  const isReturning = Boolean(prog || showCr || recentSubjects.length || savedMaterials.length);

  const readingCandidate: StudyActionCandidate | undefined = showCr && cr
    ? { spec: cr.spec, title: cr.title, href: '/reader', updatedAt: Date.now(), page: cr.page, total: cr.total }
    : undefined;
  const recentCandidates: StudyActionCandidate[] = recentSubjects
    .slice()
    .sort((a, b) => b.t - a.t)
    .flatMap(({ k, t }) => {
      const subject = index.byKey.get(k);
      const doc = subject ? index.docsOf(subject)[0] : null;
      if (!subject || !doc) return [];
      return [{ spec: doc.spec, title: doc.title, href: `/course/${encodeURIComponent(subject.code)}`, updatedAt: t }];
    });
  const savedCandidates: StudyActionCandidate[] = savedMaterials.flatMap((spec) => {
    const savedSubject = index.byKey.get(spec);
    const doc = index.docFromSpec(spec) ?? (savedSubject ? index.docsOf(savedSubject)[0] : null);
    if (!doc) return [];
    const subject = doc.code ? index.byCode.get(doc.code) : null;
    const href = subject ? `/course/${encodeURIComponent(subject.code)}` : '/library';
    return [{ spec: doc.spec, title: doc.title, href, updatedAt: 0 }];
  });
  const initialSem = prog ? currentSemesterFor(index, store, prog.index) : undefined;
  const examCandidates = prog && initialSem != null
    ? prog.courses.filter((s) => s.sem === initialSem).flatMap((s) => s.papers
      .map((paper, paperIndex) => ({ paper, doc: index.docsOf(s)[paperIndex + 1] }))
      .filter((item) => Boolean(item.doc) && !item.paper.bad)
      .map(({ paper, doc }) => ({ spec: doc!.spec, title: doc!.title, href: `/course/${encodeURIComponent(doc!.code)}`, updatedAt: paper.sortYm })))
    : [];
  const nextAction = deriveNextAction({
    reading: readingCandidate,
    examMode,
    examPapers: examCandidates,
    recent: recentCandidates,
    saved: savedCandidates
  });
  const nextActionReason = {
    'unfinished-reading': `Continue from page ${cr?.page ?? 1} of ${cr?.total ?? 1}.`,
    'exam-mode': 'Exam Mode is on: a recent paper from your selected semester.',
    'recent-activity': 'Based on a subject you opened recently.',
    'saved-material': 'A saved item from your Library.',
    discovery: 'Search by course name, title or code.'
  }[nextAction.reason];
  const nextActionSnoozed = store.getNextActionSnoozedUntil() > Date.now();
  const nextActionCard = nextActionSnoozed ? `
    <div class="next-action-card" role="status">Suggestion hidden for one day. <button class="text-link" data-act="nextaction-undo">Undo</button></div>` : `
    <section class="next-action-card" aria-labelledby="nextActionHeading">
      <div class="sec-head" style="margin:0 0 8px"><h2 id="nextActionHeading">Your next step</h2>
        <button class="text-link" data-act="nextaction-snooze" aria-label="Hide this suggestion for one day">Not now</button>
      </div>
      <p class="sub" style="margin:0 0 10px">${escHtml(nextActionReason)}</p>
      ${nextAction.type === 'discover'
        ? `<button class="btn-primary" data-nav="${escHtml(nextAction.href)}">${escHtml(nextAction.title)} →</button>`
        : `<button class="quick-tile home-next-resource" data-read="${escHtml(nextAction.spec)}"${nextAction.type === 'resume' ? ` data-read-page="${Math.max(1, cr?.page ?? 1)}"` : ''}>
            <span><b>${escHtml(nextAction.title)}</b><small>${escHtml(nextAction.type === 'resume' ? `Page ${cr?.page}/${cr?.total}` : 'Open material')}</small></span>
          </button>`}
    </section>`;
  const weeklyGoal = store.getWeeklyGoalMinutes();
  const weekSeconds = store.getStudyWeekSeconds();
  const weeklyGoalCard = weeklyGoal > 0 ? `
    <section class="next-action-card" aria-label="Optional weekly study goal">
      <div style="display:flex;justify-content:space-between;gap:12px;align-items:baseline">
        <b>Weekly study goal</b><span class="badge ${weekSeconds >= weeklyGoal * 60 ? 'ok' : 'soft'}">${weekSeconds >= weeklyGoal * 60 ? 'Goal met' : 'Optional'}</span>
      </div>
      <p class="sub" style="margin:6px 0">${Math.floor(weekSeconds / 60)} of ${weeklyGoal} study minutes this week</p>
      <progress max="${weeklyGoal * 60}" value="${Math.min(weekSeconds, weeklyGoal * 60)}" aria-label="Weekly study goal progress"></progress>
    </section>` : '';

  const featureHero = prog
    ? `
      <div class="feature-banner">
        <div class="feature-eyebrow">${LEVEL_INFO[prog.l].full}${examMode ? ` \u00b7 ${escHtml(uiLabel('Exam Mode', lang).toUpperCase())}` : ''}</div>
        <h1 class="feature-title">${escHtml(prog.s)}</h1>
        <p class="feature-sub">${prog.courses.length} subjects \u00b7 ${prog.semNums.length} semesters \u00b7 Official SLM &amp; PYQs.</p>
        <div class="feature-actions">
          <button class="btn-white" data-nav="/programme/${encodeURIComponent(prog.id)}">${escHtml(uiLabel('Open Programme', lang))} \u2192</button>
          <button class="btn-glass" data-act="exammode" aria-pressed="${examMode}">${escHtml(uiLabel('Exam Mode', lang))}: ${examMode ? 'On' : 'Off'}</button>
          <button class="btn-glass" data-act="switch">${escHtml(uiLabel('Switch', lang))}</button>
        </div>
      </div>`
    : `
      <div class="feature-banner">
        <div class="feature-eyebrow">STUDENT RESOURCE PORTAL</div>
        <h2 class="feature-title">Everything for your semester, in one place.</h2>
        <p class="feature-sub">${c.programmes} programmes \u00b7 ${c.books.toLocaleString()} textbooks &amp; ${c.papers.toLocaleString()} question papers.</p>
        <div class="feature-actions">
          <button class="btn-white" data-act="obopen">Choose Programme \u2192</button>
          <button class="btn-glass" data-act="guide">How to use</button>
        </div>
      </div>`;

  const quickTiles = !isReturning
    ? `
      <div class="sec-head" style="margin-top:0">
        <h2>Browse materials</h2>
        <button class="text-link" data-nav="/browse">Directory</button>
      </div>
      <div class="quick-grid">
        <button class="quick-tile" data-nav="/search/book">
          <span class="q-ico slm">${icon('book', 's')}</span>
          <span><b>${escHtml(uiLabel('SLM Books', lang))}</b><small>${c.books.toLocaleString()} books</small></span>
        </button>
        <button class="quick-tile" data-nav="/search/paper">
          <span class="q-ico pyq">${icon('paper', 's')}</span>
          <span><b>${escHtml(uiLabel('Past Papers', lang))}</b><small>${c.papers.toLocaleString()} PYQs</small></span>
        </button>
      </div>`
    : '';

  let pinnedSection = '';
  let examPapersPanel = '';
  if (prog) {
    const sem = currentSemesterFor(index, store, prog.index);
    const courses = prog.courses.filter((x) => x.sem === sem);
    pinnedSection = `
      <div class="sec-head">
        <h2>Semester ${sem} subjects</h2>
        <button class="text-link" data-nav="/programme/${encodeURIComponent(prog.id)}?sem=${sem}">All details</button>
      </div>
      <div class="chips" role="tablist" aria-label="Semester" style="margin-bottom:12px">
        ${prog.semNums.map((s) => `<button class="fc" role="tab" data-hsem="${s}" aria-selected="${s === sem}">${`Sem ${s}`}</button>`).join('')}
      </div>
      <div class="card-grid">${courses.map((s) => subjectRow(index, s, false)).join('')}</div>`;

    if (examMode) {
      const latestPapers = courses
        .flatMap((s) =>
          s.papers.map((p, idx) => ({
            doc: index.docsOf(s)[idx + 1]!,
            sortYm: p.sortYm
          }))
        )
        .sort((a, b) => b.sortYm - a.sortYm)
        .slice(0, 8);
      examPapersPanel = `
        <div class="sec-head">
          <h2>${escHtml(uiLabel('Latest Exam Papers', lang))} (Sem ${sem})</h2>
        </div>
        ${latestPapers.length
          ? `<div>${latestPapers.map((item) => docRow(store, item.doc)).join('')}</div>`
          : emptyState('paper', 'No question papers yet', `No past papers listed for Semester ${sem}.`, 18)}`;
    }
  }

  const degreeCounts = {
    FYUG: index.programmes.filter((p) => p.l === 'FYUG').length,
    UG: index.programmes.filter((p) => p.l === 'UG').length,
    PG: index.programmes.filter((p) => p.l === 'PG').length
  };
  const unpinnedDegreesSection = !prog
    ? `
      <div class="desk-unpinned-degrees">
        <div class="sec-head">
          <h2>Browse by degree</h2>
          <button class="text-link" data-nav="/browse">All ${c.programmes}</button>
        </div>
        <div class="card-grid">
          <button class="quick-tile" data-nav="/browse?level=FYUG">
            <span class="q-ico slm">${icon('grid', 's')}</span>
            <span><b>${LEVEL_INFO.FYUG.full}</b><small>${degreeCounts.FYUG} honours programmes</small></span>
          </button>
          <button class="quick-tile" data-nav="/browse?level=UG">
            <span class="q-ico pyq">${icon('grid', 's')}</span>
            <span><b>${LEVEL_INFO.UG.full}</b><small>${degreeCounts.UG} undergraduate programmes</small></span>
          </button>
          <button class="quick-tile" data-nav="/browse?level=PG">
            <span class="q-ico slm">${icon('book', 's')}</span>
            <span><b>${LEVEL_INFO.PG.full}</b><small>${degreeCounts.PG} postgraduate programmes</small></span>
          </button>
        </div>
      </div>`
    : '';

  const progsPreview = !isReturning
    ? `
      <div>
        <div class="sec-head"${!showCr ? ' style="margin-top:0"' : ''}>
          <h2>${escHtml(uiLabel('Programmes', lang))}</h2>
          <button class="text-link" data-nav="/browse">View all</button>
        </div>
        <div class="card-grid">
          ${index.programmes.slice(0, 4).map((p) => programmeRow(p, store)).join('')}
        </div>
      </div>`
    : '';

  const sideSlotHtml = isReturning
    ? `${weeklyGoalCard}${nextActionCard}${examPapersPanel}`
    : `${weeklyGoalCard}${nextActionCard}${progsPreview}`;

  return `
    <div class="px" style="padding-top:14px;padding-bottom:24px">
      <div class="mob-only-intro">
        ${prog
          ? ''
          : `<p class="over-kicker">Student Portal</p>
             <h1 class="hero-h1">Find your study material</h1>`}
        <button class="mob-search-btn" data-nav="/search"${prog ? ' style="margin-top:2px"' : ''}>
          ${icon('search', 's')}
          <span>Search course, title or code...</span>
        </button>
      </div>

      <div class="desk-home-grid" data-home-state="${isReturning ? 'returning' : 'new'}">
        <div class="home-hero-slot">
          ${featureHero}
        </div>
        ${quickTiles ? `<div class="home-browse-slot">${quickTiles}</div>` : ''}
        <div class="home-sem-slot">${pinnedSection || unpinnedDegreesSection}</div>
        ${sideSlotHtml ? `<div class="home-side-slot desk-home-side">${sideSlotHtml}</div>` : ''}
      </div>
    </div>
    <div class="pad-b"></div>`;
}
