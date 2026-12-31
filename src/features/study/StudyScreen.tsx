/** Study screen (/): calm frosted glass, animated SlidingTabs, smooth dismissal, exact Desk-synced math. */
import { useMemo, useState } from 'preact/hooks';
import { Icon } from '../../components/Icon';
import { PageHead } from '../../components/PageHead';
import { SlidingTabs } from '../../components/SlidingTabs';
import { Stamp } from '../../components/Stamp';
import { LEVEL_INFO } from '../../core/catalogue';
import type { CatalogueIndex, Level, Subject } from '../../core/types';
import { t } from '../../platform/i18n';
import { isDarkResolved } from '../../platform/theme';
import type { V3Store } from '../../state/store';
import { SupportStrip } from './SupportStrip';

function greetingForHour(): string {
  const h = new Date().getHours();
  if (h < 5) return 'Late night';
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
}

export function StudyScreen({
  index,
  store,
  onNavigate,
  onOpenReader,
  onOpenSwitchProgramme,
  onOpenSupport,
  onToggleTheme
}: {
  index: CatalogueIndex;
  store: V3Store;
  onNavigate: (href: string) => void;
  onOpenReader: (spec: string, page?: number) => void;
  onOpenSwitchProgramme: () => void;
  onOpenSupport: () => void;
  onToggleTheme?: () => void;
}) {
  const lang = store.lang.value;
  const mine = store.mine.value;
  const prog = mine != null ? index.programmes[mine] : undefined;
  const examMode = store.examMode.value;
  const cr = store.continueReading.value;
  const showCr = Boolean(cr && cr.spec !== store.crDismissedSpec.value);
  const [crExiting, setCrExiting] = useState(false);
  const c = index.counts;
  const activeSem = prog ? store.getSemester(prog.index, prog.semNums[0] ?? 1) : 1;

  const latestGlobalPapers = useMemo(
    () =>
      index.programmes
        .flatMap((p) =>
          p.papers.map((x) => ({
            spec: `x|${x.pi}|${x.xi}`,
            title: x.title || x.code || 'Question paper',
            code: x.code || '',
            progName: p.s,
            session: x.session || 'Undated',
            sortYm: x.sortYm
          }))
        )
        .sort((a, b) => b.sortYm - a.sortYm)
        .slice(0, 6),
    [index]
  );

  // First-time visitor
  if (!prog && !showCr && store.recent.value.length === 0 && store.saved.value.length === 0) {
    const levelStats = (['FYUG', 'UG', 'PG'] as Level[]).map((lv) => {
      const progs = index.programmes.filter((p) => p.l === lv);
      return {
        lv,
        progs: progs.length,
        papers: progs.reduce((sum, p) => sum + p.papers.length, 0)
      };
    });

    return (
      <div class="stack-md list-stagger">
        <section class="soft-card stack-sm">
          <p class="t-kicker" style={{ color: 'var(--accent-text)' }}>SGOU</p>
          <h1 class="t-display">Textbooks &amp; papers, offline.</h1>
          <div class="hero-actions">
            <button type="button" class="btn primary" onClick={() => onNavigate('/setup')}>
              <span>{t('Choose my programme', lang)}</span>
              <Icon name="arrow" size="sm" />
            </button>
            <button type="button" class="btn secondary" onClick={() => onNavigate('/explore')}>
              {t('Explore', lang)}
            </button>
          </div>
          <div class="overview-row flat-divider" style={{ marginTop: '4px' }}>
            <div class="ov-cell"><b class="ov-num">{c.programmes}</b><span class="ov-lbl">Degrees</span></div>
            <div class="ov-cell"><b class="ov-num">{c.books.toLocaleString()}</b><span class="ov-lbl">SLMs</span></div>
            <div class="ov-cell"><b class="ov-num">{c.papers.toLocaleString()}</b><span class="ov-lbl">Papers</span></div>
          </div>
        </section>

        <nav class="quick-strip" aria-label="Quick access">
          <a href="/search" class="qa-flat" onClick={(e) => { e.preventDefault(); onNavigate('/search'); }}>
            <span class="qa-circle tone-neutral"><Icon name="search" size="sm" /></span>
            <span class="qa-lbl">Search</span>
          </a>
          <a href="/search/book" class="qa-flat" onClick={(e) => { e.preventDefault(); onNavigate('/search/book'); }}>
            <span class="qa-circle tone-slm"><Icon name="book" size="sm" filled /></span>
            <span class="qa-lbl">SLMs</span>
          </a>
          <a href="/search/paper" class="qa-flat" onClick={(e) => { e.preventDefault(); onNavigate('/search/paper'); }}>
            <span class="qa-circle tone-pyq"><Icon name="paper" size="sm" filled /></span>
            <span class="qa-lbl">Papers</span>
          </a>
          <a href="/desk?tab=offline" class="qa-flat" onClick={(e) => { e.preventDefault(); onNavigate('/desk?tab=offline'); }}>
            <span class="qa-circle tone-ok"><Icon name="dl" size="sm" /></span>
            <span class="qa-lbl">Offline</span>
          </a>
        </nav>

        <section>
          <div class="sec-head" style={{ marginTop: 0, marginBottom: '8px' }}>
            <h2 class="t-head">Degree tracks</h2>
          </div>
          <div class="degree-bento list-stagger">
            {levelStats.map((st) => (
              <a
                key={st.lv}
                href={`/explore?level=${st.lv}`}
                class="bento-card"
                onClick={(e) => { e.preventDefault(); onNavigate(`/explore?level=${st.lv}`); }}
              >
                <div class="bento-top">
                  <Stamp variant={st.lv === 'PG' ? 'pyq' : 'slm'}>{LEVEL_INFO[st.lv].label}</Stamp>
                  <span class="circle-arrow" aria-hidden="true"><Icon name="arrow" size="xs" /></span>
                </div>
                <b class="bento-title trunc-1">{LEVEL_INFO[st.lv].group}</b>
                <span class="bento-meta">{st.progs} degrees · {st.papers} papers</span>
              </a>
            ))}
          </div>
        </section>

        {latestGlobalPapers.length > 0 && (
          <section>
            <div class="sec-head" style={{ marginTop: 0, marginBottom: '6px' }}>
              <h2 class="t-head">Latest papers</h2>
              <button type="button" class="text-link" onClick={() => onNavigate('/search/paper')}>
                All <Icon name="chev" size="xs" />
              </button>
            </div>
            <div class="hairline-list list-stagger">
              {latestGlobalPapers.slice(0, 4).map((p) => (
                <button key={p.spec} type="button" class="list-row" onClick={() => onOpenReader(p.spec)}>
                  <span class="stat-ic tone-pyq"><Icon name="paper" size="xs" filled /></span>
                  <div class="list-row-main">
                    <span class="list-row-title trunc-1" dir="auto">{p.title}</span>
                    <span class="list-row-meta trunc-1">{p.progName} · {p.session}</span>
                  </div>
                  <span class="row-chev"><Icon name="chev" size="sm" /></span>
                </button>
              ))}
            </div>
          </section>
        )}
      </div>
    );
  }

  // Exact shared math with DeskScreen (filters orphaned keys so Study & Desk NEVER disagree!)
  const semCourses: Subject[] = prog ? prog.courses.filter((s) => s.sem === activeSem) : [];
  const semPyqCount = semCourses.reduce((sum, s) => sum + s.papers.length, 0);
  const offlineCount = store.downloads.value.length;
  const validSavedCount = store.saved.value.filter((k) => index.byKey.has(k)).length;
  const bookmarkCount = Object.entries(store.bookmarks.value).reduce((sum, [spec, pgs]) => sum + (index.docFromSpec(spec) ? pgs.length : 0), 0);
  const highlightCount = Object.entries(store.highlights.value).reduce((sum, [spec, hs]) => sum + (index.docFromSpec(spec) ? hs.length : 0), 0);
  const totalSavedItems = validSavedCount + bookmarkCount + highlightCount;
  const progressPct = cr && cr.total > 0 ? Math.min(100, Math.round((cr.page / cr.total) * 100)) : 0;

  const latestExamPapers = prog
    ? (examMode ? semCourses : prog.courses)
        .flatMap((s) => s.papers.map((p, idx) => ({ doc: index.docsOf(s)[idx + 1]!, code: s.code, sortYm: p.sortYm })))
        .sort((a, b) => b.sortYm - a.sortYm)
        .slice(0, examMode ? 6 : 4)
    : [];

  const dismissCr = () => {
    if (!cr || crExiting) return;
    setCrExiting(true);
    window.setTimeout(() => {
      store.setCrDismissedSpec(cr.spec);
      setCrExiting(false);
    }, 200);
  };

  const firstName = store.studentName.value.trim().split(/\s+/)[0] || '';
  const heroTitle = firstName || t('Study', lang);

  return (
    <div class="stack-md">
      <PageHead
        showBrandOnMobile
        kicker={t(greetingForHour(), lang)}
        title={heroTitle}
        themeKey={store.theme.value}
        dark={isDarkResolved(store.theme.value)}
        onOpenSupport={onOpenSupport}
        onToggleTheme={() => onToggleTheme?.()}
        extra={
          <>
            <button
              type="button"
              class={examMode ? 'pill-toggle active' : 'pill-toggle'}
              aria-pressed={examMode}
              aria-label={`${t('Exam Mode', lang)} ${examMode ? 'On' : 'Off'}`}
              onClick={() => store.setExamMode(!examMode)}
            >
              <span key={examMode ? 'e1' : 'e0'} class="icon-pop" style={{ display: 'inline-flex' }}>
                <Icon name="bolt" size="xs" filled={examMode} />
              </span>
              <span>{t('Exam', lang)}</span>
            </button>
            <button
              type="button"
              class="circle-btn"
              onClick={onOpenSwitchProgramme}
              aria-label={t('Switch', lang)}
              title={t('Switch', lang)}
            >
              <Icon name="swap" size="xs" />
            </button>
          </>
        }
      />

      <div class="study-desk-layout">
        <div class="study-hero-slot">
          {showCr && cr ? (
            <section class={`continue-strip panel-swap${crExiting ? ' exit-collapse' : ''}`} aria-label="Continue reading">
              <div class={`mini-cover ${cr.sub?.toLowerCase().includes('question') ? 'is-pyq' : 'is-slm'}`} aria-hidden="true">
                <span>{cr.sub?.toLowerCase().includes('question') ? 'PYQ' : 'SLM'}</span>
              </div>
              <button type="button" class="continue-main" onClick={() => onOpenReader(cr.spec, cr.page)}>
                <span class="continue-kicker">Resume · p.{cr.page}/{cr.total}</span>
                <b class="continue-title trunc-1" dir="auto">{cr.title}</b>
                <div class="continue-prog-row">
                  <div class="progress-track" aria-hidden="true">
                    <i style={{ width: `${Math.max(4, progressPct)}%` }} />
                  </div>
                  <span class="continue-pct">{progressPct}%</span>
                </div>
              </button>
              <button type="button" class="resume-arrow-btn" onClick={() => onOpenReader(cr.spec, cr.page)} aria-label={t('Resume', lang)}>
                <Icon name="arrow" size="sm" />
              </button>
              <button type="button" class="continue-dismiss" onClick={dismissCr} aria-label="Dismiss resume card">
                <Icon name="x" size="xs" />
              </button>
            </section>
          ) : prog ? (
            <button
              type="button"
              class="focus-strip interactive-card panel-swap"
              onClick={() => onNavigate(`/programme/${encodeURIComponent(prog.id)}?sem=${activeSem}`)}
            >
              <span class="stamp code" style={{ minWidth: '48px', height: '40px', fontSize: '0.8rem', fontWeight: 700 }}>
                {prog.s}
              </span>
              <span class="focus-strip-body">
                <span class="focus-strip-kicker">{prog.s} · {t('Active Semester', lang)}</span>
                <b class="focus-strip-title trunc-1">{t('Semester', lang)} {activeSem} · {semCourses.length} {t('Subjects', lang)}</b>
                <span class="focus-strip-meta">{prog.courses.length} {t('courses', lang)} · {prog.papers.length} PYQs</span>
              </span>
              <span class="circle-arrow" aria-hidden="true"><Icon name="arrow" size="xs" /></span>
            </button>
          ) : null}
        </div>

        <nav class="quick-strip study-quick-slot" aria-label="Quick access">
          <a href="/search" class="qa-flat" onClick={(e) => { e.preventDefault(); onNavigate('/search'); }}>
            <span class="qa-circle tone-neutral"><Icon name="search" size="sm" filled /></span>
            <span class="qa-lbl">{t('Search', lang)}</span>
          </a>
          <a href="/search/book" class="qa-flat" onClick={(e) => { e.preventDefault(); onNavigate('/search/book'); }}>
            <span class="qa-circle tone-slm"><Icon name="book" size="sm" filled /></span>
            <span class="qa-lbl">{t('SLMs', lang)}</span>
          </a>
          <a href="/search/paper" class="qa-flat" onClick={(e) => { e.preventDefault(); onNavigate('/search/paper'); }}>
            <span class="qa-circle tone-pyq"><Icon name="paper" size="sm" filled /></span>
            <span class="qa-lbl">{t('Papers', lang)}</span>
          </a>
          <a href="/desk?tab=offline" class="qa-flat" onClick={(e) => { e.preventDefault(); onNavigate('/desk?tab=offline'); }}>
            <span class="qa-circle tone-ok">
              <Icon name="dl" size="sm" filled />
              {offlineCount > 0 && <b key={offlineCount} class="qa-count num-pop">{offlineCount}</b>}
            </span>
            <span class="qa-lbl">{t('Offline', lang)}</span>
          </a>
        </nav>

        <div class="overview-row study-stats-slot" role="region" aria-label="Overview">
          <button type="button" class="ov-cell" onClick={() => onNavigate('/desk?tab=offline')}>
            <b key={offlineCount} class="ov-num num-pop">{offlineCount}</b>
            <span class="ov-lbl">{t('Offline', lang)}</span>
          </button>
          <button type="button" class="ov-cell" onClick={() => onNavigate('/desk?tab=notes')}>
            <b key={totalSavedItems} class="ov-num num-pop">{totalSavedItems}</b>
            <span class="ov-lbl">{t('Saved', lang)}</span>
          </button>
          <button
            type="button"
            class="ov-cell"
            onClick={() => prog && onNavigate(`/programme/${encodeURIComponent(prog.id)}?sem=${activeSem}`)}
          >
            <b key={semPyqCount} class="ov-num num-pop">{semPyqCount}</b>
            <span class="ov-lbl">{t('Sem', lang)} {activeSem} PYQs</span>
          </button>
        </div>

        <div class="study-courses-slot stack-sm" style={{ minWidth: 0 }}>
          {prog && (
            <section>
              <div class="sec-head" style={{ marginTop: 0, marginBottom: '10px' }}>
                <h2 class="t-head">{t('Sem', lang)} {activeSem} · <span key={semCourses.length} class="num-pop">{semCourses.length}</span></h2>
                <button
                  type="button"
                  class="text-link"
                  onClick={() => onNavigate(`/programme/${encodeURIComponent(prog.id)}?sem=${activeSem}`)}
                >
                  {t('All', lang)} <Icon name="chev" size="xs" />
                </button>
              </div>
              <SlidingTabs<number>
                ariaLabel={t('Semester', lang)}
                value={activeSem}
                items={prog.semNums.map((s) => ({ value: s, label: `${t('Sem', lang)} ${s}` }))}
                onChange={(s) => store.setSemester(prog.index, s)}
              />
              <div class="hairline-list panel-swap list-stagger" key={`sem-${prog.id}-${activeSem}`} style={{ marginTop: '10px' }}>
                {semCourses.map((subj) => {
                  const offline = store.isDownloaded(`https://d198y4z1gpgoxg.cloudfront.net/uploads/${subj.path}`);
                  const href = `/course/${encodeURIComponent(subj.code)}?prog=${encodeURIComponent(prog.id)}`;
                  return (
                    <a
                      key={subj.key}
                      href={href}
                      class="list-row"
                      onClick={(e) => { e.preventDefault(); onNavigate(href); }}
                    >
                      <span class={`spine-dot${offline ? ' is-offline' : subj.papers.length ? ' has-pyq' : ''}`} aria-hidden="true" />
                      <div class="list-row-main">
                        <span class="list-row-title trunc-1" dir="auto">{subj.name}</span>
                        <span class="list-row-meta">
                          <Stamp variant="code">{subj.code}</Stamp>
                          {subj.papers.length > 0 && <Stamp variant="pyq">{subj.papers.length} PYQ</Stamp>}
                          {offline && <Stamp variant="ok">{t('Offline', lang)}</Stamp>}
                        </span>
                      </div>
                      <span class="row-chev"><Icon name="chev" size="sm" /></span>
                    </a>
                  );
                })}
              </div>
            </section>
          )}
        </div>

        <div class="study-side-slot stack-md" style={{ minWidth: 0 }}>
          <a
            href="/desk?tab=assignments"
            class="asg-row interactive-card"
            onClick={(e) => { e.preventDefault(); onNavigate('/desk?tab=assignments'); }}
          >
            <span class="stat-ic tone-asg" style={{ width: '40px', height: '40px', borderRadius: '12px' }}>
              <Icon name="studio" size="sm" filled />
            </span>
            <div class="list-row-main">
              <span class="asg-row-title">
                <b>{t('Assignment Studio', lang)}</b>
                <Stamp variant="asg">A4</Stamp>
              </span>
              <span class="list-row-meta trunc-1">{t('Cover → Scan → PDF', lang)}</span>
            </div>
            <span class="circle-arrow" aria-hidden="true"><Icon name="arrow" size="xs" /></span>
          </a>

          {latestExamPapers.length > 0 && (
            <section key={`papers-${examMode ? activeSem : 'all'}`} class="panel-swap">
              <div class="sec-head" style={{ marginTop: 0, marginBottom: '6px' }}>
                <h2 class="t-head">{examMode ? `${t('Sem', lang)} ${activeSem} ${t('Papers', lang)}` : t('Recent Papers', lang)}</h2>
                <button type="button" class="text-link" onClick={() => onNavigate('/search/paper')}>
                  {t('All', lang)} <Icon name="chev" size="xs" />
                </button>
              </div>
              <div class="hairline-list list-stagger">
                {latestExamPapers.map(({ doc, code }) => (
                  <button key={doc.spec} type="button" class="list-row" onClick={() => onOpenReader(doc.spec)}>
                    <span class="stat-ic tone-pyq"><Icon name="paper" size="xs" filled /></span>
                    <div class="list-row-main">
                      <span class="list-row-title trunc-1" dir="auto">{doc.name}</span>
                      <span class="list-row-meta trunc-1">{code} · {doc.session || 'Undated'}</span>
                    </div>
                    <span class="row-chev"><Icon name="chev" size="sm" /></span>
                  </button>
                ))}
              </div>
            </section>
          )}

          <SupportStrip store={store} onOpenSupport={onOpenSupport} />
          <p class="app-credit-foot">
            <b>SGOU Scholar</b> · crafted by Ahayas
          </p>
        </div>
      </div>
    </div>
  );
}
