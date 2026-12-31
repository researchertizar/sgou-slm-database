/** Course detail (/course/:code): unified optical-glass hero & cards, button breadcrumbs,
 *  alive micro-interactions, Contents promoted above empty PYQs. */
import { useEffect, useState } from 'preact/hooks';
import { Icon } from '../../components/Icon';
import { Stamp } from '../../components/Stamp';
import { formatApa, formatVerifiedDate, LEVEL_INFO, normalizeBatch } from '../../core/catalogue';
import type { CatalogueIndex, Doc, Subject } from '../../core/types';
import { loadCourseOutlineNodes, loadCoursePapersSummary, type CoursePapersSummary, type OutlineNode, type UnitWeight } from '../../data/practice-client';
import { t } from '../../platform/i18n';
import type { V3Store } from '../../state/store';

function weightLabel(w: UnitWeight | undefined, tier: number): string {
  if (!w || w.total_marks <= 0) return '';
  return tier <= 1 ? `~${w.total_marks}m` : `${Math.round(w.mark_share_pct)}% · ${w.sessions_hit}/${w.sessions_total}`;
}

export function CourseScreen({
  index,
  store,
  subject,
  onNavigate,
  onOpenReader,
  onDownload,
  onReportDoc,
  onCreateAssignment,
  onShareCourse
}: {
  index: CatalogueIndex;
  store: V3Store;
  subject: Subject;
  onNavigate: (href: string) => void;
  onOpenReader: (spec: string, page?: number) => void;
  onDownload: (doc: Doc) => void;
  onReportDoc: (doc: Doc) => void;
  onCreateAssignment: (subject: Subject) => void;
  onShareCourse: (info: { title: string; code: string; meta: string; url: string; citation: string }) => void;
}) {
  const lang = store.lang.value;
  const prog = index.programmes[subject.pi]!;
  const docs = index.docsOf(subject);
  const bookDoc = docs[0]!;
  const bookOffline = store.isDownloaded(bookDoc.url);
  const saved = store.saved.value.includes(subject.key);
  const verified = formatVerifiedDate(index.verifiedAt);

  const [nodes, setNodes] = useState<OutlineNode[]>([]);
  const [summary, setSummary] = useState<CoursePapersSummary | null>(null);
  const [openBlocks, setOpenBlocks] = useState<Record<string, boolean>>({});
  const [showTocInfo, setShowTocInfo] = useState(false);

  useEffect(() => {
    store.pushRecent(subject.key);
    let alive = true;
    setNodes([]);
    setSummary(null);
    setOpenBlocks({});
    setShowTocInfo(false);
    void Promise.all([loadCourseOutlineNodes(subject.code), loadCoursePapersSummary(subject.code)]).then(
      ([loadedNodes, loadedSummary]) => {
        if (!alive) return;
        setNodes(loadedNodes);
        setSummary(loadedSummary);
      }
    );
    return () => { alive = false; };
  }, [subject.key]);

  const weightByNode = new Map<string, UnitWeight>();
  for (const w of summary?.unit_weights ?? []) weightByNode.set(w.node_id, w);
  const tier = summary?.tier ?? 0;

  const groupedSessions = new Map<string, Array<{ doc: Doc; bad: string }>>();
  subject.papers.forEach((p, idx) => {
    const sess = p.session || 'Date not listed';
    const arr = groupedSessions.get(sess) ?? [];
    arr.push({ doc: docs[idx + 1]!, bad: p.bad });
    groupedSessions.set(sess, arr);
  });

  const peers = prog.courses.filter((c) => c.sem === subject.sem && c.code !== subject.code).slice(0, 5);
  const shareUrl = `${location.origin}/course/${encodeURIComponent(subject.code)}?prog=${encodeURIComponent(prog.id)}`;
  const roots = nodes.filter((n) => n.level === 0 || !n.parent);

  const papersSection = (
    <section class="course-glass-card panel-swap">
      <div class="sec-head" style={{ marginTop: 0, marginBottom: '8px' }}>
        <h2 class="t-head">{t('Question papers', lang)} · {subject.papers.length}</h2>
      </div>
      {subject.papers.length === 0 ? (
        <p class="t-sub">No past papers listed yet for Semester {subject.sem}.</p>
      ) : (
        <div class="stack-sm">
          {Array.from(groupedSessions.entries()).map(([sess, items]) => (
            <div key={sess}>
              <p class="t-kicker" style={{ marginTop: '4px', marginBottom: '4px' }}>{sess}</p>
              <div class="hairline-list list-stagger">
                {items.map(({ doc, bad }) => {
                  const dl = store.isDownloaded(doc.url);
                  return (
                    <div key={doc.spec} style={{ display: 'flex', flexDirection: 'column' }}>
                      <div class="list-row" style={{ gap: '8px' }}>
                        <button
                          type="button"
                          class="list-row-hit"
                          aria-label={`Open ${doc.title} (${normalizeBatch(doc.sub)})`}
                          onClick={() => onOpenReader(doc.spec)}
                        >
                          <span class="stat-ic tone-pyq"><Icon name="paper" size="xs" filled /></span>
                          <span class="list-row-main">
                            <span class="list-row-title trunc-1">{normalizeBatch(doc.sub)}</span>
                            <span class="list-row-meta">
                              <span>{dl ? 'Offline' : 'Question paper'}</span>
                              {bad && <Stamp variant="err">Wrong file</Stamp>}
                            </span>
                          </span>
                        </button>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flex: 'none' }}>
                          <button type="button" class={`icon-btn sm-ic${dl ? ' accent' : ''}`} onClick={() => onDownload(doc)} aria-label={`Download ${doc.title}`}>
                            <span key={dl ? 'dl1' : 'dl0'} class="icon-pop" style={{ display: 'inline-flex' }}>
                              <Icon name={dl ? 'ok' : 'dl'} size="xs" />
                            </span>
                          </button>
                          <button type="button" class="icon-btn sm-ic" onClick={() => onReportDoc(doc)} aria-label={`Report ${doc.title}`}>
                            <Icon name="flag" size="xs" />
                          </button>
                        </div>
                      </div>
                      {bad && (
                        <div class="notice warn" style={{ margin: '6px 0 8px' }}>
                          <Icon name="warn" size="xs" />
                          <span>{bad}</span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );

  const contentsSection = nodes.length > 0 ? (
    <section class="course-glass-card panel-swap">
      <div class="sec-head" style={{ marginTop: 0, marginBottom: '6px' }}>
        <h2 class="t-head">{t('Contents', lang)} · {nodes.length}</h2>
        <button
          type="button"
          class={`icon-btn sm-ic${showTocInfo ? ' accent' : ''}`}
          aria-expanded={showTocInfo}
          aria-label="Contents info"
          onClick={() => setShowTocInfo((v) => !v)}
        >
          <Icon name="info" size="xs" />
        </button>
      </div>
      {showTocInfo && (
        <div class="info-tip panel-swap" style={{ marginBottom: '8px' }}>
          <span>Tap any unit to jump straight to that textbook page.</span>
          <button type="button" class="icon-btn sm-ic" onClick={() => setShowTocInfo(false)} aria-label="Close tip">
            <Icon name="x" size="xs" />
          </button>
        </div>
      )}
      <div class="hairline-list">
        {(roots.length ? roots : nodes.filter((n) => n.level <= 1)).map((node) => {
          const children = roots.length ? nodes.filter((c) => c.parent === node.id) : [];
          if (!children.length) {
            const wl = weightLabel(weightByNode.get(node.id), tier);
            return (
              <button
                key={node.id}
                type="button"
                class="toc-jump"
                style={{ width: '100%', borderBottom: '1px solid var(--border-subtle)', borderRadius: 0 }}
                onClick={() => onOpenReader(bookDoc.spec, node.pdf)}
              >
                <span class="toc-jump-title" dir="auto">{node.title}</span>
                {wl && <Stamp variant="pyq">{wl}</Stamp>}
                <span class="toc-pg">p. {node.pdf}</span>
              </button>
            );
          }
          const expanded = Boolean(openBlocks[node.id]);
          return (
            <div key={node.id} class="toc-block">
              <button
                type="button"
                class="toc-block-btn"
                aria-expanded={expanded}
                onClick={() => setOpenBlocks((prev) => ({ ...prev, [node.id]: !prev[node.id] }))}
              >
                <span style={{ minWidth: 0, textAlign: 'left' }}>
                  <b style={{ display: 'block', fontSize: '0.92rem' }} dir="auto">{node.title}</b>
                  <small class="t-sub">{children.length} {children.length === 1 ? 'unit' : 'units'} · p. {node.pdf}</small>
                </span>
                <span class="toc-chev"><Icon name="chev" size="sm" /></span>
              </button>
              <div class="acc-panel" data-open={expanded ? '1' : '0'}>
                <div>
                  <div class="toc-units">
                    {children.map((u) => {
                      const wl = weightLabel(weightByNode.get(u.id), tier);
                      return (
                        <button key={u.id} type="button" class="toc-jump" onClick={() => onOpenReader(bookDoc.spec, u.pdf)}>
                          <span class="toc-jump-title" dir="auto">{u.title}</span>
                          {wl && <Stamp variant="pyq">{wl}</Stamp>}
                          <span class="toc-pg">p. {u.pdf}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  ) : null;

  return (
    <div class="stack-md">
      <nav class="crumb" aria-label="Breadcrumb" style={{ marginBottom: 0 }}>
        <button type="button" onClick={() => onNavigate('/explore')}>{t('Explore', lang)}</button>
        <span>/</span>
        <button type="button" onClick={() => onNavigate(`/programme/${encodeURIComponent(prog.id)}?sem=${subject.sem}`)}>
          {prog.s}
        </button>
        <span>/</span>
        <span>Sem {subject.sem}</span>
      </nav>

      <div class="course-grid">
        <div class="stack-md" style={{ minWidth: 0 }}>
          {/* Unified Optical-Glass Hero Card */}
          <section class="course-glass-hero panel-swap">
            <div class="row-between" style={{ gap: '8px' }}>
              <div class="row-wrap" style={{ gap: '6px' }}>
                <Stamp variant="code">{subject.code}</Stamp>
                <Stamp variant="slm">SLM</Stamp>
                {bookOffline && <Stamp variant="ok">{t('Offline', lang)}</Stamp>}
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flex: 'none' }}>
                <button
                  type="button"
                  class="circle-btn sm-ic"
                  onClick={() => onShareCourse({
                    title: subject.name,
                    code: subject.code,
                    meta: `${prog.s} · Sem ${subject.sem}`,
                    url: shareUrl,
                    citation: formatApa(bookDoc)
                  })}
                  aria-label={`${t('Share', lang)} ${subject.code}`}
                >
                  <Icon name="share" size="xs" />
                </button>
                <button
                  type="button"
                  class={`circle-btn sm-ic${saved ? ' pill-toggle active' : ''}`}
                  aria-pressed={saved}
                  aria-label={saved ? 'Remove bookmark' : 'Save course'}
                  onClick={() => store.toggleSaved(subject.key)}
                >
                  <span key={saved ? 'bm1' : 'bm0'} class="icon-pop" style={{ display: 'inline-flex' }}>
                    <Icon name="mark" size="xs" filled={saved} />
                  </span>
                </button>
                <button
                  type="button"
                  class="circle-btn sm-ic"
                  onClick={() => onReportDoc(bookDoc)}
                  aria-label="Report textbook issue"
                >
                  <Icon name="flag" size="xs" />
                </button>
              </div>
            </div>

            <div>
              <h1 class="t-display" dir="auto">{subject.name}</h1>
              <p class="t-sub" style={{ marginTop: '4px' }}>
                {prog.s} · {LEVEL_INFO[prog.l].label} · Sem {subject.sem}{verified ? ` · Verified ${verified}` : ''}
              </p>
            </div>

            <div class="course-actions">
              <button type="button" class="btn primary course-read-btn" onClick={() => onOpenReader(bookDoc.spec)}>
                <Icon name="book" size="sm" filled />
                <span>{t('Read Textbook', lang)}</span>
              </button>
              <button
                type="button"
                class={bookOffline ? 'icon-btn accent' : 'icon-btn bordered'}
                style={{ width: '44px', height: '44px', borderRadius: '12px', flex: 'none' }}
                onClick={() => onDownload(bookDoc)}
                aria-label={bookOffline ? 'Open offline file' : t('Download', lang)}
                title={bookOffline ? t('Offline', lang) : t('Download', lang)}
              >
                <span key={bookOffline ? 'ok1' : 'dl0'} class="icon-pop" style={{ display: 'inline-flex' }}>
                  <Icon name={bookOffline ? 'ok' : 'dl'} size="sm" />
                </span>
              </button>
              <button
                type="button"
                class="btn secondary course-studio-btn"
                onClick={() => onCreateAssignment(subject)}
                aria-label="Open Assignment Studio"
                title="Assignment Studio"
              >
                <Icon name="studio" size="xs" filled />
                <span class="course-studio-lbl">Studio</span>
              </button>
            </div>
          </section>

          {subject.papers.length === 0 ? (
            <>
              {contentsSection}
              {papersSection}
            </>
          ) : (
            papersSection
          )}
        </div>

        <div class="stack-md" style={{ minWidth: 0 }}>
          {summary && summary.tier >= 1 && (
            <details class="blueprint course-glass-card">
              <summary>
                <span>
                  <b style={{ display: 'block' }}>
                    Exam Blueprint · {summary.tier <= 1 ? '1 paper' : `${summary.unique_sessions} sessions`}
                  </b>
                  <small class="t-sub">
                    {summary.tier <= 1
                      ? 'Single-paper mark allocation'
                      : `Weighted across ${summary.unique_sessions} papers`}
                  </small>
                </span>
                <Icon name="chev" size="sm" />
              </summary>
              <div class="blueprint-body">
                {summary.unit_weights.slice(0, 5).map((u) => (
                  <div key={u.node_id} class="bp-row">
                    <span dir="auto">{u.title || u.node_id}</span>
                    <b class="t-mono" style={{ whiteSpace: 'nowrap' }}>
                      {summary.tier <= 1 ? `${u.total_marks}m` : `${Math.round(u.mark_share_pct)}% (${u.sessions_hit}/${u.sessions_total})`}
                    </b>
                  </div>
                ))}
              </div>
            </details>
          )}

          {subject.papers.length > 0 && contentsSection}

          {peers.length > 0 && (
            <section class="course-glass-card">
              <div class="sec-head" style={{ marginTop: 0, marginBottom: '6px' }}>
                <h2 class="t-head">More in Sem {subject.sem}</h2>
                <button
                  type="button"
                  class="text-link"
                  onClick={() => onNavigate(`/programme/${encodeURIComponent(prog.id)}?sem=${subject.sem}`)}
                >
                  All <Icon name="chev" size="xs" />
                </button>
              </div>
              <div class="hairline-list list-stagger">
                {peers.map((p) => {
                  const href = `/course/${encodeURIComponent(p.code)}?prog=${encodeURIComponent(prog.id)}`;
                  return (
                    <button key={p.key} type="button" class="list-row" onClick={() => onNavigate(href)}>
                      <span class="list-row-main">
                        <span class="list-row-title trunc-1" dir="auto">{p.name}</span>
                        <span class="list-row-meta"><Stamp variant="code">{p.code}</Stamp></span>
                      </span>
                      <span class="row-chev"><Icon name="chev" size="sm" /></span>
                    </button>
                  );
                })}
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
