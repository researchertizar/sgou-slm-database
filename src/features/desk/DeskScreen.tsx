/** Desk workspace (/desk): liquid-glass overview pill, compact empty strip, horizontal History grid, zero redundant boxes. */
import { useRef, useState } from 'preact/hooks';
import { FacingSheetsCard } from '../../components/FacingSheetsCard';
import { Icon } from '../../components/Icon';
import { PageHead } from '../../components/PageHead';
import { Stamp } from '../../components/Stamp';
import { showToast } from '../../components/Toast';
import type { CatalogueIndex, DeskTab, Doc, ReaderHighlight } from '../../core/types';
import { t } from '../../platform/i18n';
import { isDarkResolved } from '../../platform/theme';
import { removeOfflineDownload } from '../../state/offline';
import type { V3Store } from '../../state/store';

export interface StorageQuotaInfo {
  usage: number;
  quota: number;
}

const DESK_TABS: DeskTab[] = ['offline', 'notes', 'assignments'];

export function DeskScreen({
  index,
  store,
  tab,
  quota,
  onTabChange,
  onNavigate,
  onOpenReader,
  onOpenDoc,
  onDownload,
  onOpenSupport,
  onToggleTheme,
  onFreeSpace,
  onClearAllOffline,
  onRenameOffline
}: {
  index: CatalogueIndex;
  store: V3Store;
  tab: DeskTab;
  quota: StorageQuotaInfo | null;
  onTabChange: (tab: DeskTab) => void;
  onNavigate: (href: string) => void;
  onOpenReader: (spec: string, page?: number) => void;
  onOpenDoc?: (doc: Doc) => void;
  onDownload?: (doc: Doc) => void;
  onOpenSupport: () => void;
  onToggleTheme?: () => void;
  onFreeSpace: () => void;
  onClearAllOffline: () => void;
  onRenameOffline: (url: string, currentName: string) => void;
}) {
  const lang = store.lang.value;
  const downloads = store.downloads.value;
  const [exitingIds, setExitingIds] = useState<Record<string, boolean>>({});

  const validSavedKeys = store.saved.value.filter((k) => index.byKey.has(k));
  const validRecentKeys = store.recent.value.filter((r) => index.byKey.has(r.k));
  const bookmarkEntries = Object.entries(store.bookmarks.value).flatMap(([spec, pages]) => {
    const doc = index.docFromSpec(spec);
    if (!doc || !pages.length) return [];
    return pages.map((page) => ({ spec, page, title: doc.name, code: doc.code }));
  });
  const highlightEntries: Array<ReaderHighlight & { title: string }> = Object.entries(store.highlights.value).flatMap(([spec, list]) => {
    const doc = index.docFromSpec(spec);
    if (!doc) return [];
    return list.map((h) => ({ ...h, title: doc.name }));
  });

  const totalSaved = validSavedKeys.length + bookmarkEntries.length + highlightEntries.length;
  const totalBytes = downloads.reduce((sum, d) => sum + d.sizeBytes, 0);
  const totalMb = (totalBytes / (1024 * 1024)).toFixed(1);
  const draftCount = store.assignmentDraftCount.value;
  const quotaPct = quota && quota.quota > 0 ? Math.min(100, Math.max(1, Math.round((quota.usage / quota.quota) * 100))) : 0;
  const activeIdx = Math.max(0, DESK_TABS.indexOf(tab));
  const prevIdxRef = useRef(activeIdx);
  const slideClassRef = useRef<'desk-slide-r' | 'desk-slide-l' | 'panel-swap'>('panel-swap');
  if (prevIdxRef.current !== activeIdx) {
    slideClassRef.current = activeIdx > prevIdxRef.current ? 'desk-slide-r' : 'desk-slide-l';
    prevIdxRef.current = activeIdx;
  }

  const animatedDeleteOffline = (url: string, fname: string) => {
    setExitingIds((prev) => ({ ...prev, [url]: true }));
    window.setTimeout(() => {
      void removeOfflineDownload(store, url).then(() => showToast(`Removed ${fname}.pdf`));
    }, 190);
  };

  const animatedDeleteHighlight = (spec: string, id: string) => {
    setExitingIds((prev) => ({ ...prev, [id]: true }));
    window.setTimeout(() => {
      store.removeDocHighlight(spec, id);
    }, 190);
  };

  return (
    <div class="stack-md">
      <PageHead
        kicker={t('Workspace', lang)}
        title={t('Desk', lang)}
        themeKey={store.theme.value}
        dark={isDarkResolved(store.theme.value)}
        onOpenSupport={onOpenSupport}
        onToggleTheme={() => onToggleTheme?.()}
        extra={
          tab === 'offline' && downloads.length > 0 ? (
            <>
              <button type="button" class="pill-toggle" onClick={onFreeSpace}>
                <Icon name="tune" size="xs" />
                <span>{t('Clean', lang)}</span>
              </button>
              <button type="button" class="circle-btn" onClick={onClearAllOffline} aria-label="Clear all offline files" title="Clear all">
                <Icon name="trash" size="xs" />
              </button>
            </>
          ) : undefined
        }
      />

      {/* Unified 3-column horizontal Overview with liquid-glass sliding pill */}
      <div class="desk-tabs-holder">
        <div class="overview-row" role="tablist" aria-label="Desk sections">
          <span
            class="ov-slide-thumb"
            aria-hidden="true"
            style={{
              width: 'calc((100% - 16px) / 3)',
              transform: `translateX(calc(${activeIdx * 100}% + ${activeIdx * 4}px))`
            }}
          />
          <button type="button" role="tab" aria-selected={tab === 'offline'} class="ov-cell" style={{ zIndex: 1, borderRight: 0 }} onClick={() => onTabChange('offline')}>
            <b key={downloads.length} class="ov-num num-pop">{downloads.length}</b>
            <span class="ov-lbl">{downloads.length ? `${totalMb} MB` : t('Offline', lang)}</span>
          </button>
          <button type="button" role="tab" aria-selected={tab === 'notes'} class="ov-cell" style={{ zIndex: 1, borderRight: 0 }} onClick={() => onTabChange('notes')}>
            <b key={totalSaved} class="ov-num num-pop">{totalSaved}</b>
            <span class="ov-lbl">{t('Saved', lang)}</span>
          </button>
          <button type="button" role="tab" aria-selected={tab === 'assignments'} class="ov-cell" style={{ zIndex: 1, borderRight: 0 }} onClick={() => onTabChange('assignments')}>
            <b key={draftCount} class="ov-num num-pop">{draftCount}</b>
            <span class="ov-lbl">{t('Studio', lang)}</span>
          </button>
        </div>
      </div>

      <div key={`desk-panel-${tab}`} class={`stack-md ${slideClassRef.current}`}>
        {tab === 'offline' && (
          <>
            {quota && quota.quota > 0 && downloads.length > 0 && (
              <div class="quota-line">
                <div class="progress-track"><i style={{ width: `${quotaPct}%` }} /></div>
                <span class="t-mono">{totalMb} MB · {quotaPct}%</span>
              </div>
            )}

            {downloads.length === 0 ? (
              <div class="empty-strip soft-card">
                <span class="stat-ic tone-ok"><Icon name="dl" size="xs" /></span>
                <div class="empty-strip-body">
                  <b>{t('No offline PDFs', lang)}</b>
                  <span>{t('Save textbooks for offline study', lang)}</span>
                </div>
                <button type="button" class="btn primary sm" style={{ minHeight: '34px' }} onClick={() => onNavigate('/search/book')}>
                  {t('Browse', lang)}
                </button>
              </div>
            ) : (
              <div class="desk-grid list-stagger">
                {[...downloads]
                  .sort((a, b) => b.sizeBytes - a.sizeBytes)
                  .map((d) => (
                    <div key={d.url} class={`desk-item${exitingIds[d.url] ? ' exit-collapse' : ''}`}>
                      <button type="button" class="desk-item-main" onClick={() => onOpenReader(d.spec)}>
                        <span class={`mini-cover is-sm ${d.kind === 'book' ? 'is-slm' : 'is-pyq'}`} aria-hidden="true">
                          <span>{d.kind === 'book' ? 'SLM' : 'PYQ'}</span>
                        </span>
                        <span class="list-row-main">
                          <span class="list-row-title trunc-1" dir="auto">{d.fname}</span>
                          <span class="list-row-meta trunc-1">
                            <span>{d.prog}</span>
                            <span>·</span>
                            <span class="t-mono">{(d.sizeBytes / (1024 * 1024)).toFixed(1)} MB</span>
                          </span>
                        </span>
                      </button>
                      <div class="desk-item-acts">
                        <button type="button" class="icon-btn sm-ic" onClick={() => onRenameOffline(d.url, d.fname)} aria-label={`Rename ${d.fname}`}>
                          <Icon name="edit" size="xs" />
                        </button>
                        <button type="button" class="icon-btn sm-ic" onClick={() => animatedDeleteOffline(d.url, d.fname)} aria-label={`Delete ${d.fname}`}>
                          <Icon name="trash" size="xs" />
                        </button>
                      </div>
                    </div>
                  ))}
              </div>
            )}
          </>
        )}

        {tab === 'notes' && (
          <div class="stack-md">
            {totalSaved === 0 ? (
              <div class="empty-strip soft-card">
                <span class="stat-ic tone-slm"><Icon name="mark" size="xs" filled /></span>
                <div class="empty-strip-body">
                  <b>{t('No saved items', lang)}</b>
                  <span>{t('Bookmark pages or courses', lang)}</span>
                </div>
                <button type="button" class="btn secondary sm" style={{ minHeight: '34px' }} onClick={() => onNavigate('/explore')}>
                  {t('Explore', lang)}
                </button>
              </div>
            ) : (
              <>
                {validSavedKeys.length > 0 && (
                  <section>
                    <div class="sec-head" style={{ marginTop: 0, marginBottom: '8px' }}>
                      <h2 class="t-head">{t('Saved', lang)} · {validSavedKeys.length}</h2>
                    </div>
                    <div class="desk-grid list-stagger">
                      {validSavedKeys.map((k) => {
                        const s = index.byKey.get(k)!;
                        const prog = index.programmes[s.pi]!;
                        const href = `/course/${encodeURIComponent(s.code)}?prog=${encodeURIComponent(prog.id)}`;
                        return (
                          <a key={k} href={href} class="desk-item" onClick={(e) => { e.preventDefault(); onNavigate(href); }}>
                            <span class="stat-ic tone-slm"><Icon name="mark" size="xs" filled /></span>
                            <span class="list-row-main">
                              <span class="list-row-title trunc-1" dir="auto">{s.name}</span>
                              <span class="list-row-meta trunc-1">{s.code} · {prog.s}</span>
                            </span>
                            <span class="row-chev"><Icon name="chev" size="sm" /></span>
                          </a>
                        );
                      })}
                    </div>
                  </section>
                )}

                {bookmarkEntries.length > 0 && (
                  <section>
                    <div class="sec-head" style={{ marginTop: 0, marginBottom: '8px' }}>
                      <h2 class="t-head">{t('Bookmarks', lang)} · {bookmarkEntries.length}</h2>
                    </div>
                    <div class="desk-grid list-stagger">
                      {bookmarkEntries.map((bm) => (
                        <button key={`${bm.spec}-${bm.page}`} type="button" class="desk-item" onClick={() => onOpenReader(bm.spec, bm.page)}>
                          <Stamp variant="code">p.{bm.page}</Stamp>
                          <span class="list-row-main">
                            <span class="list-row-title trunc-1" dir="auto">{bm.title}</span>
                            <span class="list-row-meta trunc-1">{bm.code}</span>
                          </span>
                          <span class="row-chev"><Icon name="chev" size="sm" /></span>
                        </button>
                      ))}
                    </div>
                  </section>
                )}

                {highlightEntries.length > 0 && (
                  <section>
                    <div class="sec-head" style={{ marginTop: 0, marginBottom: '8px' }}>
                      <h2 class="t-head">{t('Highlights', lang)} · {highlightEntries.length}</h2>
                    </div>
                    <div class="desk-grid list-stagger">
                      {highlightEntries.map((h) => (
                        <div key={h.id} class={`highlight-card${exitingIds[h.id] ? ' exit-collapse' : ''}`}>
                          <button type="button" style={{ flex: 1, textAlign: 'left', minWidth: 0 }} onClick={() => onOpenReader(h.spec, h.page)}>
                            <span class="highlight-quote trunc-2" dir="auto">“{h.text}”</span>
                            <span class="list-row-meta trunc-1" style={{ marginTop: '4px' }}>{h.title} · p.{h.page}</span>
                          </button>
                          <button type="button" class="icon-btn sm-ic" onClick={() => animatedDeleteHighlight(h.spec, h.id)} aria-label="Remove highlight">
                            <Icon name="trash" size="xs" />
                          </button>
                        </div>
                      ))}
                    </div>
                  </section>
                )}
              </>
            )}

            {validRecentKeys.length > 0 && (
              <section>
                <div class="sec-head" style={{ marginTop: 0, marginBottom: '8px' }}>
                  <h2 class="t-head">History · {validRecentKeys.length}</h2>
                  <button type="button" class="text-link" onClick={() => store.clearRecent()}>{t('Clear', lang)}</button>
                </div>
                <div class="desk-grid list-stagger">
                  {validRecentKeys.slice(0, 6).map((r) => {
                    const s = index.byKey.get(r.k)!;
                    const prog = index.programmes[s.pi]!;
                    const href = `/course/${encodeURIComponent(s.code)}?prog=${encodeURIComponent(prog.id)}`;
                    return (
                      <a key={r.k} href={href} class="desk-item" onClick={(e) => { e.preventDefault(); onNavigate(href); }}>
                        <span class="stat-ic tone-neutral"><Icon name="clock" size="xs" filled /></span>
                        <span class="list-row-main">
                          <span class="list-row-title trunc-1" dir="auto">{s.name}</span>
                          <span class="list-row-meta trunc-1">{s.code} · {prog.s}</span>
                        </span>
                        <span class="row-chev"><Icon name="chev" size="sm" /></span>
                      </a>
                    );
                  })}
                </div>
              </section>
            )}
          </div>
        )}

        {tab === 'assignments' && (
          <div class="stack-md">
            <section class="studio-card studio-card-desk">
              <div class="studio-card-main">
                <div class="row-between" style={{ gap: '12px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
                    <span class="stat-ic tone-asg" style={{ width: '44px', height: '44px', borderRadius: '12px' }}>
                      <Icon name="studio" size="lg" filled />
                    </span>
                    <div style={{ minWidth: 0 }}>
                      <b style={{ display: 'block', fontSize: '1.05rem', color: 'var(--ink-primary)' }}>{t('Assignment Studio', lang)}</b>
                      <span class="t-sub trunc-1">{t('Offline A4 PDFs · No uploads', lang)}</span>
                    </div>
                  </div>
                  <Stamp variant="asg">A4</Stamp>
                </div>

                <div class="studio-stepper" aria-label="3-step PDF workflow">
                  <div class="studio-step-node">
                    <span class="studio-step-circle">1</span>
                    <span class="studio-step-lbl">{t('Cover', lang)}</span>
                    <span class="studio-step-sub">{t('Form & info', lang)}</span>
                  </div>
                  <div class="studio-step-node">
                    <span class="studio-step-circle">2</span>
                    <span class="studio-step-lbl">{t('Scan', lang)}</span>
                    <span class="studio-step-sub">{t('Add & clean', lang)}</span>
                  </div>
                  <div class="studio-step-node">
                    <span class="studio-step-circle">3</span>
                    <span class="studio-step-lbl">{t('PDF', lang)}</span>
                    <span class="studio-step-sub">{t('Export A4', lang)}</span>
                  </div>
                </div>
              </div>

              <div class="studio-card-cta">
                <button type="button" class="btn primary block" onClick={() => onNavigate('/desk/assignments')}>
                  <span>{t('Open Studio', lang)}</span>
                  <Icon name="arrow" size="sm" />
                </button>
              </div>
            </section>

            <FacingSheetsCard onViewDoc={onOpenDoc} onDownloadDoc={onDownload} />
          </div>
        )}
      </div>
    </div>
  );
}
