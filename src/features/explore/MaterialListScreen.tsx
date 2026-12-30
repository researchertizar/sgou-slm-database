/** Batched material list (/search/book & /search/paper) with content-visibility performance. */
import { useMemo, useState } from 'preact/hooks';
import { Icon } from '../../components/Icon';
import { Stamp } from '../../components/Stamp';
import { EmptyState } from '../../components/EmptyState';
import { normalizeBatch, parseAcademicQuery } from '../../core/catalogue';
import type { CatalogueIndex, Level } from '../../core/types';

export function MaterialListScreen({
  index,
  kind,
  onNavigate,
  onOpenReader
}: {
  index: CatalogueIndex;
  kind: 'book' | 'paper';
  onNavigate: (href: string) => void;
  onOpenReader: (spec: string) => void;
}) {
  const [lv, setLv] = useState<Level | ''>('');
  const [q, setQ] = useState('');
  const [limit, setLimit] = useState(40);

  const allItems = useMemo(() => {
    if (kind === 'book') {
      return index.subjects.map((s) => {
        const prog = index.programmes[s.pi]!;
        return {
          key: s.key,
          searchKey: `${s.name} ${s.code} ${prog.s}`.toLowerCase(),
          lv: prog.l,
          href: `/course/${encodeURIComponent(s.code)}?prog=${encodeURIComponent(prog.id)}`,
          read: '',
          title: s.name,
          code: s.code,
          sub: `${s.code} · ${prog.s} · Sem ${s.sem}`,
          bad: false,
          sort: 0
        };
      });
    }
    return index.programmes
      .flatMap((p) =>
        p.papers.map((x) => ({
          key: `x|${x.pi}|${x.xi}`,
          searchKey: `${x.title} ${x.code} ${p.s}`.toLowerCase(),
          lv: p.l,
          href: '',
          read: `x|${x.pi}|${x.xi}`,
          title: x.title || x.code || 'Question paper',
          code: x.code || '',
          sub: `${p.s} · ${x.session || 'Date not listed'} · ${normalizeBatch(x.batch)}`,
          bad: Boolean(x.bad),
          sort: -x.sortYm
        }))
      )
      .sort((a, b) => a.sort - b.sort);
  }, [index, kind]);

  const toks = parseAcademicQuery(q).split(/\s+/).filter(Boolean);
  const filtered = allItems.filter((it) => (!lv || it.lv === lv) && toks.every((tok) => it.searchKey.includes(tok)));
  const shown = filtered.slice(0, limit);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
      <nav class="crumb" aria-label="Breadcrumb">
        <a href="/search" onClick={(e) => { e.preventDefault(); onNavigate('/search'); }}>Search</a>
        <span>/</span>
        <span>{kind === 'book' ? 'SLM Textbooks' : 'Question Papers'}</span>
      </nav>
      <h1 class="t-title">{kind === 'book' ? 'SLM Textbooks' : 'Question Papers'}</h1>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', alignItems: 'center' }}>
        <div class="chips" role="group" aria-label="Level">
          {([['', 'All'], ['FYUG', 'FYUG'], ['UG', 'UG'], ['PG', 'PG']] as Array<[Level | '', string]>).map(([val, label]) => (
            <button key={val || 'all'} type="button" class="chip" aria-pressed={lv === val} onClick={() => { setLv(val); setLimit(40); }}>
              {label}
            </button>
          ))}
        </div>
        <label class="search-bar" style={{ flex: '1 1 240px', maxWidth: '420px' }}>
          <Icon name="search" size="sm" />
          <input
            type="search"
            placeholder="Filter by title, code or programme"
            aria-label="Filter materials"
            value={q}
            onInput={(e) => { setQ((e.currentTarget as HTMLInputElement).value); setLimit(40); }}
          />
        </label>
      </div>

      <span class="t-sub">{filtered.length.toLocaleString()} {filtered.length === 1 ? 'item' : 'items'}</span>

      {shown.length === 0 ? (
        <EmptyState icon="search" title="Nothing matches" body="Clear the filter or pick All levels." />
      ) : (
        <div class="hairline-list">
          {shown.map((it) => (
            <button
              key={it.key}
              type="button"
              class="list-row"
              onClick={() => (it.href ? onNavigate(it.href) : onOpenReader(it.read))}
            >
              <Stamp variant={kind === 'book' ? 'slm' : 'pyq'}>{kind === 'book' ? 'SLM' : 'PYQ'}</Stamp>
              <span class="list-row-main">
                <span class="list-row-title" dir="auto">{it.title}</span>
                <span class="list-row-meta">
                  {kind === 'paper' && it.code && <Stamp variant="code">{it.code}</Stamp>}
                  <span>{it.sub}</span>
                  {it.bad && <Stamp variant="err">Upstream mismatch</Stamp>}
                </span>
              </span>
              <Icon name="chev" size="sm" />
            </button>
          ))}
        </div>
      )}

      {filtered.length > limit && (
        <button type="button" class="btn secondary block" onClick={() => setLimit((n) => n + 40)}>
          Show more ({filtered.length - limit} remaining)
        </button>
      )}
    </div>
  );
}
