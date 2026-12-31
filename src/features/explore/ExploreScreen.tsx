/** Explore screen (/explore): frosted glass cards, animated SlidingTabs filter, elevated Pinned card, spring star toggles. */
import { useMemo, useState } from 'preact/hooks';
import { EmptyState } from '../../components/EmptyState';
import { Icon } from '../../components/Icon';
import { PageHead } from '../../components/PageHead';
import { SlidingTabs } from '../../components/SlidingTabs';
import { Stamp } from '../../components/Stamp';
import { LEVEL_INFO, parseAcademicQuery, progMonogram, searchSubjects } from '../../core/catalogue';
import type { CatalogueIndex, Level } from '../../core/types';
import { t } from '../../platform/i18n';
import { isDarkResolved } from '../../platform/theme';
import type { V3Store } from '../../state/store';

export function ExploreScreen({
  index,
  store,
  level,
  onNavigate,
  onOpenSupport,
  onToggleTheme
}: {
  index: CatalogueIndex;
  store: V3Store;
  level: Level | 'star' | '';
  onNavigate: (href: string, replace?: boolean) => void;
  onOpenSupport?: () => void;
  onToggleTheme?: () => void;
  onOpenPartner?: () => void;
}) {
  const lang = store.lang.value;
  const [filter, setFilter] = useState('');
  const stars = store.stars.value;
  const mine = store.mine.value;
  const q = parseAcademicQuery(filter);

  const pinnedProg = mine != null ? index.programmes[mine] : undefined;
  const showPinnedHero =
    Boolean(pinnedProg) &&
    !q &&
    (level === '' || level === pinnedProg?.l || (level === 'star' && stars.includes(pinnedProg!.index)));

  const tabs: Array<{ value: Level | 'star' | ''; label: string }> = [
    { value: '', label: t('All', lang) },
    { value: 'FYUG', label: 'FYUG' },
    { value: 'UG', label: 'UG' },
    { value: 'PG', label: 'PG' },
    { value: 'star', label: `${t('Starred', lang)}${stars.length ? ` (${stars.length})` : ''}` }
  ];

  const groups = (['FYUG', 'UG', 'PG'] as Level[])
    .filter((lv) => !level || level === 'star' || level === lv)
    .map((lv) => {
      const items = index.programmes
        .filter((p) => {
          if (p.l !== lv) return false;
          if (level === 'star' && !stars.includes(p.index)) return false;
          if (showPinnedHero && pinnedProg && p.index === pinnedProg.index) return false;
          if (!q) return true;
          return `${p.s} ${p.n} ${p.l}`.toLowerCase().includes(q);
        })
        .sort((a, b) => {
          const rankA = a.index === mine ? 0 : stars.includes(a.index) ? 1 : 2;
          const rankB = b.index === mine ? 0 : stars.includes(b.index) ? 1 : 2;
          if (rankA !== rankB) return rankA - rankB;
          return a.s.localeCompare(b.s);
        });
      return { lv, items };
    })
    .filter((g) => g.items.length > 0);

  const matchingCourses = useMemo(
    () => (q.length >= 2 ? searchSubjects(index, filter).slice(0, 6) : []),
    [index, filter, q]
  );

  return (
    <div class="stack-md">
      <PageHead
        kicker={t('Directory', lang)}
        title={t('Explore', lang)}
        themeKey={store.theme.value}
        dark={isDarkResolved(store.theme.value)}
        onOpenSupport={() => onOpenSupport?.()}
        onToggleTheme={() => onToggleTheme?.()}
      />

      <div class="explore-top-row">
        <label class="search-pill">
          <Icon name="search" size="sm" />
          <input
            type="search"
            placeholder={t('Search degrees, courses or codes…', lang)}
            aria-label={t('Search degrees, courses or codes…', lang)}
            value={filter}
            onInput={(e) => setFilter((e.currentTarget as HTMLInputElement).value)}
          />
          {filter && (
            <button type="button" class="icon-btn sm-ic icon-pop" onClick={() => setFilter('')} aria-label="Clear search">
              <Icon name="x" size="xs" />
            </button>
          )}
        </label>

        {!q && (
          <div class="overview-row panel-swap" style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' }}>
            <button type="button" class="ov-cell ov-inline" style={{ justifyContent: 'center', borderRight: '1px solid var(--og-border)' }} onClick={() => onNavigate('/search/book')}>
              <span class="stat-ic tone-slm"><Icon name="book" size="xs" filled /></span>
              <div style={{ textAlign: 'left', minWidth: 0 }}>
                <b class="ov-num">{index.counts.books.toLocaleString()}</b>
                <span class="ov-lbl">{t('SLMs', lang)}</span>
              </div>
            </button>
            <button type="button" class="ov-cell ov-inline" style={{ justifyContent: 'center', borderRight: 0 }} onClick={() => onNavigate('/search/paper')}>
              <span class="stat-ic tone-pyq"><Icon name="paper" size="xs" filled /></span>
              <div style={{ textAlign: 'left', minWidth: 0 }}>
                <b class="ov-num">{index.counts.papers.toLocaleString()}</b>
                <span class="ov-lbl">{t('Papers', lang)}</span>
              </div>
            </button>
          </div>
        )}
      </div>

      {showPinnedHero && pinnedProg && (
        <div class="pinned-row interactive-card panel-swap">
          <a
            href={`/programme/${encodeURIComponent(pinnedProg.id)}`}
            class="pinned-hero-link"
            onClick={(e) => {
              e.preventDefault();
              onNavigate(`/programme/${encodeURIComponent(pinnedProg.id)}`);
            }}
          >
            <span class="stamp code" style={{ minWidth: '46px', height: '38px', fontSize: '0.78rem', fontWeight: 700 }}>
              {progMonogram(pinnedProg)}
            </span>
            <span class="list-row-main">
              <span class="pinned-kicker">
                <Icon name="pin" size="xs" filled />
                <span>{t('Pinned', lang)}</span>
              </span>
              <b class="pinned-title trunc-1">{pinnedProg.s}</b>
              <span class="list-row-meta trunc-1">
                {pinnedProg.courses.length} subjects · {pinnedProg.papers.length} PYQs
              </span>
            </span>
          </a>
          <a
            href={`/programme/${encodeURIComponent(pinnedProg.id)}`}
            class="circle-arrow"
            aria-label={`Open ${pinnedProg.s}`}
            onClick={(e) => {
              e.preventDefault();
              onNavigate(`/programme/${encodeURIComponent(pinnedProg.id)}`);
            }}
          >
            <Icon name="arrow" size="xs" />
          </a>
        </div>
      )}

      {matchingCourses.length > 0 && (
        <section class="panel-swap">
          <div class="sec-head" style={{ marginTop: 0, marginBottom: '6px' }}>
            <h2 class="t-head">Subjects</h2>
            <button type="button" class="text-link" onClick={() => onNavigate(`/search?q=${encodeURIComponent(filter)}`)}>
              All <Icon name="chev" size="xs" />
            </button>
          </div>
          <div class="hairline-list list-stagger">
            {matchingCourses.map((s) => {
              const p = index.programmes[s.pi]!;
              const href = `/course/${encodeURIComponent(s.code)}?prog=${encodeURIComponent(p.id)}`;
              return (
                <a key={s.key} href={href} class="list-row" onClick={(e) => { e.preventDefault(); onNavigate(href); }}>
                  <span class={`spine-dot${s.papers.length ? ' has-pyq' : ''}`} aria-hidden="true" />
                  <span class="list-row-main">
                    <span class="list-row-title trunc-1" dir="auto">{s.name}</span>
                    <span class="list-row-meta trunc-1">
                      <Stamp variant="code">{s.code}</Stamp>
                      <span>{p.s} · Sem {s.sem}</span>
                    </span>
                  </span>
                  <span class="row-chev"><Icon name="chev" size="sm" /></span>
                </a>
              );
            })}
          </div>
        </section>
      )}

      <SlidingTabs<Level | 'star' | ''>
        ariaLabel="Degree level"
        role="group"
        neutral
        fullWidth
        value={level}
        items={tabs}
        onChange={(lv) => onNavigate(lv ? `/explore?level=${lv}` : '/explore', true)}
      />

      <div key={`exp-${level}-${q}`} class="stack-md panel-swap">
        {groups.length === 0 && !showPinnedHero && matchingCourses.length === 0 ? (
          <EmptyState
            icon="search"
            title={level === 'star' && !q ? t('No starred degrees', lang) : t('No match', lang)}
            body={level === 'star' && !q ? 'Tap the star on any degree.' : 'Try another keyword.'}
          />
        ) : (
          groups.map((g) => (
            <section key={g.lv}>
              <div class="sec-head" style={{ marginTop: 0, marginBottom: '8px' }}>
                <h2 class="t-head">{LEVEL_INFO[g.lv].group}</h2>
                <span class="t-sub">{g.items.length}</span>
              </div>
              <div class="prog-grid list-stagger">
                {g.items.map((p) => {
                  const starred = stars.includes(p.index);
                  const href = `/programme/${encodeURIComponent(p.id)}`;
                  return (
                    <div key={p.id} class={`prog-card interactive-card${starred ? ' is-starred' : ''}`}>
                      <a
                        href={href}
                        class="prog-card-link"
                        onClick={(e) => {
                          e.preventDefault();
                          onNavigate(href);
                        }}
                      >
                        <span class="stamp code" style={{ minWidth: '42px' }}>{progMonogram(p)}</span>
                        <span class="list-row-main">
                          <span class="list-row-title trunc-1">{p.s}</span>
                          <span class="list-row-meta trunc-1">
                            {p.courses.length} subj · {p.papers.length} PYQs
                          </span>
                        </span>
                      </a>
                      <button
                        type="button"
                        class="icon-btn sm-ic"
                        aria-pressed={starred}
                        aria-label={starred ? `Unstar ${p.s}` : `Star ${p.s}`}
                        onClick={() => store.toggleStar(p.index)}
                      >
                        <span key={starred ? 's1' : 's0'} class="icon-pop" style={{ display: 'inline-flex' }}>
                          <Icon name="star" size="sm" filled={starred} />
                        </span>
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>
          ))
        )}
      </div>
    </div>
  );
}
