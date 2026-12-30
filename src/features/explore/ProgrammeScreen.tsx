/** Programme detail (/programme/:id): balanced 2-row optical glass head (zero truncation), single Pin pill, animated SlidingTabs, expandable extras. */
import { ExpandableSection } from '../../components/GlassUI';
import { Icon } from '../../components/Icon';
import { SlidingTabs } from '../../components/SlidingTabs';
import { Stamp } from '../../components/Stamp';
import { LEVEL_INFO, normalizeBatch, progMonogram } from '../../core/catalogue';
import type { CatalogueIndex, Programme } from '../../core/types';
import { t } from '../../platform/i18n';
import type { V3Store } from '../../state/store';

export function ProgrammeScreen({
  index,
  store,
  prog,
  semParam,
  onNavigate,
  onOpenReader,
  onDownloadSemPack
}: {
  index: CatalogueIndex;
  store: V3Store;
  prog: Programme;
  semParam?: number;
  onNavigate: (href: string, replace?: boolean) => void;
  onOpenReader: (spec: string) => void;
  onDownloadSemPack: (prog: Programme, sem: number) => void;
}) {
  const lang = store.lang.value;
  const savedSem = store.getSemester(prog.index, prog.semNums[0] ?? 1);
  const sem = semParam && prog.semNums.includes(semParam)
    ? semParam
    : prog.semNums.includes(savedSem)
      ? savedSem
      : (prog.semNums[0] ?? 1);
  const courses = prog.courses.filter((c) => c.sem === sem);
  const extra = prog.extra[sem] ?? [];
  const isPinned = store.mine.value === prog.index;

  const togglePin = () => {
    if (isPinned) store.setMine(null);
    else {
      store.setMine(prog.index);
      store.setSemester(prog.index, sem);
    }
  };

  return (
    <div class="stack-md">
      {/* Balanced 2-row optical glass Programme card — ZERO text truncation */}
      <section class="prog-head-glass">
        <div class="row-between" style={{ alignItems: 'center', gap: '12px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
            <span class="stamp code" style={{ minWidth: '46px', height: '42px', fontSize: '0.82rem', fontWeight: 700 }}>
              {progMonogram(prog)}
            </span>
            <h1 class="t-title trunc-1">{prog.s}</h1>
          </div>

          <button
            type="button"
            class={isPinned ? 'pill-toggle active' : 'pill-toggle'}
            aria-pressed={isPinned}
            aria-label={isPinned ? `Unpin ${prog.s}` : `Pin ${prog.s} to Study`}
            onClick={togglePin}
          >
            <span key={isPinned ? 'p1' : 'p0'} class="icon-pop" style={{ display: 'inline-flex' }}>
              <Icon name="pin" size="xs" filled={isPinned} />
            </span>
            <span>{isPinned ? 'Pinned' : 'Pin'}</span>
          </button>
        </div>

        <div class="prog-stats-row">
          <div class="prog-stat">
            <b>{LEVEL_INFO[prog.l].label}</b>
            <span>Track</span>
          </div>
          <div class="prog-stat">
            <b>{prog.courses.length}</b>
            <span>Subjects</span>
          </div>
          <div class="prog-stat">
            <b>{prog.papers.length}</b>
            <span>PYQs</span>
          </div>
        </div>
      </section>

      <SlidingTabs<number>
        ariaLabel="Semester"
        value={sem}
        items={prog.semNums.map((s) => ({ value: s, label: `Sem ${s}` }))}
        onChange={(s) => {
          store.setSemester(prog.index, s);
          onNavigate(`/programme/${encodeURIComponent(prog.id)}?sem=${s}`, true);
        }}
      />

      <section key={`sem-panel-${prog.id}-${sem}`} class="panel-swap">
        <div class="sec-head" style={{ marginTop: 0, marginBottom: '8px' }}>
          <h2 class="t-head">
            Sem {sem} · <span key={courses.length} class="num-pop">{courses.length}</span>
          </h2>
          <button
            type="button"
            class="pill-toggle"
            style={{ height: '32px', padding: '0 12px', fontSize: '0.75rem' }}
            onClick={() => onDownloadSemPack(prog, sem)}
          >
            <Icon name="dl" size="xs" />
            <span>Save all</span>
          </button>
        </div>

        <div class="hairline-list list-stagger">
          {courses.map((subj) => {
            const href = `/course/${encodeURIComponent(subj.code)}?prog=${encodeURIComponent(prog.id)}`;
            const offline = store.isDownloaded(`https://d198y4z1gpgoxg.cloudfront.net/uploads/${subj.path}`);
            return (
              <a
                key={subj.key}
                href={href}
                class="list-row"
                onClick={(e) => {
                  e.preventDefault();
                  onNavigate(href);
                }}
              >
                <span class={`spine-dot${offline ? ' is-offline' : subj.papers.length ? ' has-pyq' : ''}`} aria-hidden="true" />
                <span class="list-row-main">
                  <span class="list-row-title trunc-1" dir="auto">{subj.name}</span>
                  <span class="list-row-meta">
                    <Stamp variant="code">{subj.code}</Stamp>
                    {subj.papers.length > 0 && <Stamp variant="pyq">{subj.papers.length} PYQ</Stamp>}
                    {offline && <Stamp variant="ok">{t('Offline', lang)}</Stamp>}
                  </span>
                </span>
                <span class="row-chev"><Icon name="chev" size="sm" /></span>
              </a>
            );
          })}
        </div>
      </section>

      {extra.length > 0 && (
        <ExpandableSection title="Other papers" meta={`${extra.length} extra question papers`}>
          <div class="hairline-list" style={{ borderTop: 0 }}>
            {extra.map((p) => {
              const matchSubj = p.code ? index.byCode.get(p.code.trim().toUpperCase()) : undefined;
              const bookSpec = matchSubj ? `c|${matchSubj.key}|0` : undefined;
              return (
                <div key={`${p.pi}-${p.xi}`} class="list-row">
                  <span class="stat-ic tone-pyq"><Icon name="paper" size="xs" filled /></span>
                  <div class="list-row-main">
                    <span class="list-row-title trunc-1" dir="auto">{p.title || p.code || 'Question paper'}</span>
                    <span class="list-row-meta trunc-1">{p.session || 'Undated'} · {normalizeBatch(p.batch)}</span>
                  </div>
                  <div class="row-actions">
                    {bookSpec && (
                      <button type="button" class="pill-toggle" style={{ height: '32px', padding: '0 10px' }} onClick={() => onOpenReader(bookSpec)}>SLM</button>
                    )}
                    <button type="button" class="btn secondary sm" style={{ minHeight: '32px', padding: '0 12px' }} onClick={() => onOpenReader(`x|${p.pi}|${p.xi}`)}>
                      {t('Read', lang)}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </ExpandableSection>
      )}
    </div>
  );
}
