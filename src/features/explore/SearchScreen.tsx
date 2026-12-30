/** Universal Search screen (/search): instant tokenized search, aliases, typo recovery, zero-result request. */
import { useEffect, useRef, useState } from 'preact/hooks';
import { Icon } from '../../components/Icon';
import { Stamp } from '../../components/Stamp';
import { parseAcademicQuery, progMonogram, searchSubjects, suggestSearchTerm } from '../../core/catalogue';
import type { CatalogueIndex } from '../../core/types';
import { t } from '../../platform/i18n';
import { trackEvent } from '../../platform/telemetry';
import type { V3Store } from '../../state/store';

export function SearchScreen({
  index,
  store,
  initialQuery,
  assignmentNotice,
  onQuerySync,
  onNavigate,
  onOpenFeedback
}: {
  index: CatalogueIndex;
  store: V3Store;
  initialQuery: string;
  assignmentNotice?: boolean;
  onQuerySync: (q: string) => void;
  onNavigate: (href: string) => void;
  onOpenFeedback: (prefill?: string) => void;
}) {
  const lang = store.lang.value;
  const [query, setQuery] = useState(initialQuery);
  const inputRef = useRef<HTMLInputElement>(null);
  const logTimer = useRef<number | undefined>(undefined);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const q = query.trim();
  const hits = q ? searchSubjects(index, q) : [];
  const toks = q ? parseAcademicQuery(q).split(/\s+/).filter(Boolean) : [];
  const progHits = q
    ? index.programmes.filter((p) => toks.every((tok) => `${p.s} ${p.n} ${p.l}`.toLowerCase().includes(tok))).slice(0, 6)
    : [];
  const suggestion = q && !hits.length && !progHits.length ? suggestSearchTerm(index, q) : '';

  const commitQuery = (val: string) => {
    setQuery(val);
    onQuerySync(val);
    window.clearTimeout(logTimer.current);
    const trimmed = val.trim();
    if (trimmed.length >= 2) {
      logTimer.current = window.setTimeout(() => {
        const count = searchSubjects(index, trimmed).length;
        trackEvent(count ? 'search' : 'zero_search', { hits: count });
        if (!count) store.addUnmetSearch(trimmed);
      }, 800);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
      <div>
        <p class="t-kicker">{t('Search', lang)}</p>
        <h1 class="t-title">{t('Find courses & codes', lang)}</h1>
      </div>

      {assignmentNotice && (
        <div class="notice warn">
          <Icon name="info" size="sm" />
          <span>
            Official SGOU assignment question booklets are omitted because university updates vary by cycle. To build your own submission PDF, use{' '}
            <button type="button" class="text-link" style={{ minHeight: 'auto' }} onClick={() => onNavigate('/desk?tab=assignments')}>
              Assignment Studio
            </button>.
          </span>
        </div>
      )}

      <label class="search-bar" style={{ maxWidth: '600px' }}>
        <Icon name="search" size="sm" />
        <input
          ref={inputRef}
          type="search"
          placeholder={t('Search subjects, codes...', lang)}
          aria-label="Search subjects and course codes"
          value={query}
          onInput={(e) => commitQuery((e.currentTarget as HTMLInputElement).value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && q) {
              store.setRecentSearches([q, ...store.recentSearches.value.filter((x) => x !== q)].slice(0, 6));
            }
          }}
        />
        {query && (
          <button type="button" class="icon-btn" style={{ width: '32px', height: '32px' }} onClick={() => commitQuery('')} aria-label="Clear search">
            <Icon name="x" size="xs" />
          </button>
        )}
      </label>

      {!q ? (
        <>
          <div class="grid-2" style={{ maxWidth: '600px' }}>
            <button type="button" class="surface-card" style={{ display: 'flex', alignItems: 'center', gap: '12px', textAlign: 'left' }} onClick={() => onNavigate('/search/book')}>
              <Stamp variant="slm">SLM</Stamp>
              <div>
                <b style={{ display: 'block', fontSize: '0.94rem' }}>{t('Textbooks', lang)}</b>
                <span class="t-sub">{index.counts.books.toLocaleString()} official SLMs</span>
              </div>
            </button>
            <button type="button" class="surface-card" style={{ display: 'flex', alignItems: 'center', gap: '12px', textAlign: 'left' }} onClick={() => onNavigate('/search/paper')}>
              <Stamp variant="pyq">PYQ</Stamp>
              <div>
                <b style={{ display: 'block', fontSize: '0.94rem' }}>{t('Question papers', lang)}</b>
                <span class="t-sub">{index.counts.papers.toLocaleString()} past papers</span>
              </div>
            </button>
          </div>

          <div>
            <div class="sec-head" style={{ marginTop: 0 }}>
              <h2 class="t-head">{t('Popular queries', lang)}</h2>
            </div>
            <div class="chips wrap">
              {['B21CA07DC', 'B21EG01LC', 'first sem', 'bcom', 'accounting'].map((term) => (
                <button key={term} type="button" class="chip" onClick={() => commitQuery(term)}>{term}</button>
              ))}
            </div>
          </div>

          {store.recentSearches.value.length > 0 && (
            <div>
              <div class="sec-head" style={{ marginTop: 0 }}>
                <h2 class="t-head">{t('Recent searches', lang)}</h2>
                <button type="button" class="text-link" onClick={() => store.setRecentSearches([])}>{t('Clear', lang)}</button>
              </div>
              <div class="chips wrap">
                {store.recentSearches.value.map((s) => (
                  <button key={s} type="button" class="chip" onClick={() => commitQuery(s)}>
                    <Icon name="search" size="xs" />
                    <span>{s}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </>
      ) : (
        <>
          {progHits.length > 0 && (
            <section>
              <div class="sec-head" style={{ marginTop: 0 }}>
                <h2 class="t-head">{t('Programmes', lang)} ({progHits.length})</h2>
              </div>
              <div class="hairline-list">
                {progHits.map((p) => {
                  const href = `/programme/${encodeURIComponent(p.id)}`;
                  return (
                    <a key={p.id} href={href} class="list-row" onClick={(e) => { e.preventDefault(); onNavigate(href); }}>
                      <span class="stamp code" style={{ minWidth: '46px' }}>{progMonogram(p)}</span>
                      <span class="list-row-main">
                        <span class="list-row-title">{p.s}</span>
                        <span class="list-row-meta">{p.courses.length} subjects</span>
                      </span>
                      <Icon name="chev" size="sm" />
                    </a>
                  );
                })}
              </div>
            </section>
          )}

          {hits.length > 0 && (
            <section>
              <div class="sec-head" style={{ marginTop: 0 }}>
                <h2 class="t-head">{hits.length} {hits.length === 1 ? 'subject' : 'subjects'}{hits.length > 50 ? ' (showing 50)' : ''}</h2>
              </div>
              <div class="hairline-list">
                {hits.slice(0, 50).map((s) => {
                  const prog = index.programmes[s.pi]!;
                  const href = `/course/${encodeURIComponent(s.code)}?prog=${encodeURIComponent(prog.id)}`;
                  return (
                    <a key={s.key} href={href} class="list-row" onClick={(e) => { e.preventDefault(); onNavigate(href); }}>
                      <span class={`spine-dot${s.papers.length ? ' has-pyq' : ''}`} aria-hidden="true" />
                      <span class="list-row-main">
                        <span class="list-row-title" dir="auto">{s.name}</span>
                        <span class="list-row-meta">
                          <Stamp variant="code">{s.code}</Stamp>
                          <span>{prog.s} · Sem {s.sem}</span>
                          {s.papers.length > 0 && <Stamp variant="pyq">{s.papers.length} PYQ</Stamp>}
                        </span>
                      </span>
                      <Icon name="chev" size="sm" />
                    </a>
                  );
                })}
              </div>
            </section>
          )}

          {!hits.length && !progHits.length && (
            <div class="surface-card" style={{ textAlign: 'center', padding: '28px' }}>
              <b style={{ fontSize: '1rem' }}>Nothing matched “{q}”</b>
              {suggestion ? (
                <p class="t-sub" style={{ marginTop: '8px' }}>
                  Did you mean{' '}
                  <button type="button" class="text-link" style={{ minHeight: 'auto' }} onClick={() => commitQuery(suggestion)}>
                    {suggestion}
                  </button>?
                </p>
              ) : (
                <p class="t-sub" style={{ marginTop: '6px' }}>Try a shorter word or exact course code (e.g. B21CA07DC).</p>
              )}
              <div style={{ marginTop: '14px' }}>
                <button type="button" class="btn secondary sm" onClick={() => onOpenFeedback(`Missing subject / search: ${q}`)}>
                  Request missing subject
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
