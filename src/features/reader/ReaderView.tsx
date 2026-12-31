/** Floating Dual-Pill PDF Reader with legacy copy safety gate, file switcher, contents drawer & ephemeral preview. */
import { useEffect, useRef, useState } from 'preact/hooks';
import { ToggleSwitch } from '../../components/Controls';
import { Icon } from '../../components/Icon';
import { Sheet } from '../../components/Sheet';
import { Stamp } from '../../components/Stamp';
import { showToast } from '../../components/Toast';
import { formatApa, normalizeBatch } from '../../core/catalogue';
import { isSafePdfUrl } from '../../core/security';
import type { ComfortMode, Doc } from '../../core/types';
import { loadCourseOutlineNodes, type OutlineNode } from '../../data/practice-client';
import { copyText } from '../../platform/clipboard';
import { HINT_IDS } from '../../platform/hints';
import { trackEvent } from '../../platform/telemetry';
import type { V3Store } from '../../state/store';
import { verifyDecodedTextQuality, type TextContentNormalizationStats } from './legacy-fonts';
import { mountPdfDocument, type PdfController, type PdfSearchMatch } from './pdf-engine';

const TONES: Array<[ComfortMode, string]> = [
  ['normal', 'Paper'],
  ['sepia', 'Sepia'],
  ['dark', 'Night'],
  ['contrast', 'Contrast']
];

export interface ReaderViewProps {
  docs: Doc[];
  initialIndex: number;
  initialPage: number;
  ephemeral?: boolean;
  sourceBytes?: Uint8Array;
  sheetOpen?: boolean;
  store: V3Store;
  onDownload: (doc: Doc) => void;
  onReportDoc: (doc: Doc) => void;
  onReportFont: (doc: Doc, fontName: string, page: number) => void;
  onOpenTextbookForPaper?: (paper: Doc) => void;
  onClose: () => void;
}

export function ReaderView({
  docs,
  initialIndex,
  initialPage,
  ephemeral,
  sourceBytes,
  sheetOpen,
  store,
  onDownload,
  onReportDoc,
  onReportFont,
  onOpenTextbookForPaper,
  onClose
}: ReaderViewProps) {
  const [docIdx, setDocIdx] = useState(Math.max(0, Math.min(docs.length - 1, initialIndex)));
  const [page, setPage] = useState(Math.max(1, initialPage));
  const [total, setTotal] = useState(1);
  const [scalePct, setScalePct] = useState(100);
  const [status, setStatus] = useState('Loading PDF…');
  const [loadError, setLoadError] = useState('');
  const [fullscreen, setFullscreen] = useState(false);
  const [findOpen, setFindOpen] = useState(false);
  const [findQ, setFindQ] = useState('');
  const [findHits, setFindHits] = useState<PdfSearchMatch[]>([]);
  const [findPos, setFindPos] = useState(-1);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [switchOpen, setSwitchOpen] = useState(false);
  const [toneOpen, setToneOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [jumpOpen, setJumpOpen] = useState(false);
  const [jumpInput, setJumpInput] = useState('1');
  const [outline, setOutline] = useState<OutlineNode[]>([]);
  const [legacyStats, setLegacyStats] = useState<TextContentNormalizationStats | null>(null);
  const [selection, setSelection] = useState('');

  const scrollRef = useRef<HTMLDivElement>(null);
  const pagesRef = useRef<HTMLDivElement>(null);
  const ctrlRef = useRef<PdfController | null>(null);
  const findAbortRef = useRef<AbortController | null>(null);
  const dwellStartRef = useRef(Date.now());
  const doc = docs[docIdx]!;
  const tone = store.comfort.value;
  const bookmarked = !ephemeral && store.getDocBookmarks(doc.spec).includes(page);

  useEffect(() => {
    let alive = true;
    setLoadError('');
    setStatus('Loading PDF…');
    setLegacyStats(null);
    setSelection('');
    dwellStartRef.current = Date.now();

    const scrollEl = scrollRef.current;
    const pagesEl = pagesRef.current;
    if (!scrollEl || !pagesEl) return;

    const startPage = ephemeral ? 1 : docIdx === initialIndex ? initialPage : store.getDocPage(doc.spec);
    setPage(startPage);

    void mountPdfDocument({
      url: doc.url,
      sourceBytes: ephemeral ? sourceBytes : undefined,
      container: scrollEl,
      pagesEl,
      initialPage: startPage,
      dimWatermark: store.dimWatermark.value,
      onStatus: (m) => { if (alive) setStatus(m); },
      onPageChange: (p, tot) => {
        if (!alive) return;
        setPage(p);
        setTotal(tot);
        if (!ephemeral) {
          store.setDocPage(doc.spec, p);
          store.setContinueReading({
            spec: doc.spec,
            title: doc.name,
            sub: `${doc.kind === 'book' ? 'Textbook' : 'Question paper'}${doc.session ? ` · ${doc.session}` : ''}`,
            page: p,
            total: tot
          });
        }
      },
      onScaleChange: (s) => { if (alive) setScalePct(Math.round(s * 100)); },
      onLegacyDetected: (stats) => { if (alive) setLegacyStats(stats); }
    })
      .then((ctrl) => {
        if (!alive) {
          ctrl.destroy();
          return;
        }
        ctrlRef.current = ctrl;
        setTotal(ctrl.totalPages);
        setStatus('');
        if (!ephemeral) trackEvent('reader_load', { kind: doc.kind, status: 'loaded' });
      })
      .catch((err) => {
        if (!alive) return;
        setStatus('');
        setLoadError(err instanceof Error ? err.message : 'Unable to stream PDF — check connection and retry.');
      });

    if (doc.code && !ephemeral) {
      void loadCourseOutlineNodes(doc.code).then((nodes) => {
        if (alive) setOutline(nodes);
      });
    } else {
      setOutline([]);
    }

    return () => {
      alive = false;
      const secs = Math.round((Date.now() - dwellStartRef.current) / 1000);
      if (!ephemeral && secs >= 30) store.recordStudySeconds(secs);
      ctrlRef.current?.destroy();
      ctrlRef.current = null;
    };
  }, [doc.spec, docIdx]);

  // Keep client-side watermark dimmer in sync without remounting the PDF
  useEffect(() => {
    ctrlRef.current?.setDimWatermark(store.dimWatermark.value);
  }, [store.dimWatermark.value]);

  // Selection watcher + Copy safety interceptor (never copy broken mojibake!)
  useEffect(() => {
    const onSelChange = () => {
      const sel = window.getSelection();
      const raw = sel ? sel.toString().trim() : '';
      if (!raw || !pagesRef.current?.contains(sel?.anchorNode ?? null)) {
        setSelection('');
        return;
      }
      setSelection(raw.slice(0, 600));
    };
    const onCopy = (e: ClipboardEvent) => {
      const sel = window.getSelection();
      const raw = sel ? sel.toString() : '';
      if (!raw || !pagesRef.current?.contains(sel?.anchorNode ?? null)) return;
      const check = verifyDecodedTextQuality(raw);
      if (!check.canCopy) {
        e.preventDefault();
        showToast('Copy paused — unmapped PDF font. Tap Report font so we can fix it.');
        return;
      }
      e.clipboardData?.setData('text/plain', check.cleanText);
      e.preventDefault();
    };
    document.addEventListener('selectionchange', onSelChange);
    document.addEventListener('copy', onCopy);
    return () => {
      document.removeEventListener('selectionchange', onSelChange);
      document.removeEventListener('copy', onCopy);
    };
  }, []);

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (document.activeElement as HTMLElement | null)?.tagName || '';
      if (e.key === 'Escape') {
        if (switchOpen) { setSwitchOpen(false); return; }
        if (drawerOpen) { setDrawerOpen(false); return; }
        if (toneOpen) { setToneOpen(false); return; }
        if (moreOpen) { setMoreOpen(false); return; }
        if (jumpOpen) { setJumpOpen(false); return; }
        if (findOpen) { setFindOpen(false); return; }
        if (selection) { window.getSelection()?.removeAllRanges(); setSelection(''); return; }
        if (fullscreen) { setFullscreen(false); return; }
        onClose();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        setFindOpen(true);
        return;
      }
      if (/INPUT|TEXTAREA|SELECT/.test(tag)) return;
      if (e.key === 'j' || e.key === 'ArrowRight') ctrlRef.current?.gotoPage(page + 1);
      else if (e.key === 'k' || e.key === 'ArrowLeft') ctrlRef.current?.gotoPage(page - 1);
      else if (e.key === 'b' && !ephemeral) toggleBm();
      else if (e.key === 'o') setDrawerOpen(true);
      else if (e.key === 'f') setFullscreen((v) => !v);
      else if (e.key === '+' || e.key === '=') ctrlRef.current?.setScale((ctrlRef.current.getScale() || 1) + 0.25);
      else if (e.key === '-') ctrlRef.current?.setScale((ctrlRef.current.getScale() || 1) - 0.25);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [page, findOpen, drawerOpen, switchOpen, toneOpen, moreOpen, jumpOpen, fullscreen, selection]);

  const toggleBm = () => {
    const res = store.toggleDocBookmark(doc.spec, page);
    if (res.added && !store.hintsDismissed.value[HINT_IDS.FIRST_BOOKMARK]) {
      store.dismissHint(HINT_IDS.FIRST_BOOKMARK);
      showToast(`Bookmarked p. ${page} · Find it anytime in Desk → Saved & Notes`);
    } else {
      showToast(res.added ? `Bookmarked p. ${page}` : `Removed bookmark p. ${page}`);
    }
  };

  const runSearch = (q: string) => {
    setFindQ(q);
    findAbortRef.current?.abort();
    const ctrl = ctrlRef.current;
    if (!ctrl || !q.trim()) {
      setFindHits([]);
      setFindPos(-1);
      return;
    }
    const ab = new AbortController();
    findAbortRef.current = ab;
    void ctrl.searchInDocument(q, ab.signal, (hits, done) => {
      if (ab.signal.aborted) return;
      setFindHits(hits);
      if (done && hits.length > 0) {
        setFindPos(0);
        ctrl.gotoPage(hits[0]!.page);
      } else if (done) {
        setFindPos(-1);
      }
    });
  };

  const selCheck = selection ? verifyDecodedTextQuality(selection) : null;
  const hasLegacyNotice = Boolean(legacyStats && legacyStats.legacySpans > 0);
  const showSwitchHint = docs.length > 1 && !ephemeral && !findOpen && !hasLegacyNotice && !store.hintsDismissed.value[HINT_IDS.READER_SWITCH];
  const anyReaderModal = Boolean(sheetOpen || drawerOpen || switchOpen || toneOpen || moreOpen || jumpOpen);

  return (
    <div
      class="reader-overlay"
      data-tone={tone}
      data-fs={fullscreen ? '1' : '0'}
      data-sheet-open={anyReaderModal ? '1' : '0'}
      role="dialog"
      aria-modal="true"
      aria-label={`${doc.name} PDF Reader`}
      ref={(el) => {
        if (el) {
          if (sheetOpen) el.setAttribute('inert', '');
          else el.removeAttribute('inert');
        }
      }}
    >
      {/* TOP FLOATING PILL — zero clipping at 320px */}
      <div class="reader-top-pill">
        <button type="button" class="icon-btn" onClick={onClose} aria-label="Close reader">
          <Icon name="x" size="sm" />
        </button>
        <span class="reader-title" dir="auto">{doc.name}</span>
        {docs.length > 1 && (
          <button
            type="button"
            class="reader-file-pill"
            onClick={() => {
              store.dismissHint(HINT_IDS.READER_SWITCH);
              setSwitchOpen(true);
            }}
            aria-label={`Switch file (${docIdx + 1} of ${docs.length})`}
          >
            {docIdx + 1}/{docs.length} ▾
          </button>
        )}
        <button type="button" class="icon-btn" onClick={() => setMoreOpen(true)} aria-label="More reader actions">
          <Icon name="dots" size="sm" />
        </button>
      </div>

      {/* Switch hint floats cleanly BELOW the top pill — never buried underneath it! */}
      {showSwitchHint && !fullscreen && (
        <div class="reader-float-hint">
          <Icon name="info" size="xs" />
          <span>Tap {docIdx + 1}/{docs.length} ▾ above to switch between textbook &amp; past papers.</span>
          <button type="button" class="icon-btn" style={{ width: '24px', height: '24px', color: 'inherit' }} onClick={() => store.dismissHint(HINT_IDS.READER_SWITCH)} aria-label="Dismiss hint">
            <Icon name="x" size="xs" />
          </button>
        </div>
      )}

      {/* Inline Search Bar */}
      {findOpen && (
        <div class="reader-find-bar">
          <Icon name="search" size="xs" />
          <input
            type="search"
            autoFocus
            placeholder="Find in PDF…"
            aria-label="Find word in PDF"
            value={findQ}
            onInput={(e) => runSearch((e.currentTarget as HTMLInputElement).value)}
          />
          {findQ && <span class="reader-find-cnt">{findHits.length ? `${findPos + 1}/${findHits.length}` : '0'}</span>}
          {findHits.length > 1 && (
            <>
              <button type="button" class="icon-btn" style={{ width: '30px', height: '30px' }} onClick={() => {
                const next = (findPos - 1 + findHits.length) % findHits.length;
                setFindPos(next);
                ctrlRef.current?.gotoPage(findHits[next]!.page);
              }} aria-label="Previous match">
                <Icon name="back" size="xs" />
              </button>
              <button type="button" class="icon-btn" style={{ width: '30px', height: '30px' }} onClick={() => {
                const next = (findPos + 1) % findHits.length;
                setFindPos(next);
                ctrlRef.current?.gotoPage(findHits[next]!.page);
              }} aria-label="Next match">
                <Icon name="chev" size="xs" />
              </button>
            </>
          )}
          <button type="button" class="icon-btn" style={{ width: '30px', height: '30px' }} onClick={() => { setFindOpen(false); ctrlRef.current?.clearHighlights(); }} aria-label="Close find">
            <Icon name="x" size="xs" />
          </button>
        </div>
      )}

      {/* Document Canvas */}
      <div
        class="reader-scroll"
        ref={scrollRef}
        onClick={(e) => {
          if (e.target === scrollRef.current || e.target === pagesRef.current) {
            if (!window.getSelection()?.toString()) setFullscreen((v) => !v);
          }
        }}
      >
        {legacyStats && legacyStats.legacySpans > 0 && (
          <div style={{ maxWidth: '520px', margin: '0 auto 10px' }}>
            <div class="notice warn">
              <Icon name="info" size="xs" />
              <span>
                Legacy font encoding detected — smart Unicode cleanup is active.{' '}
                {legacyStats.flaggedFonts.length > 0 && (
                  <button
                    type="button"
                    class="text-link"
                    style={{ minHeight: 'auto', color: 'inherit', textDecoration: 'underline' }}
                    onClick={() => onReportFont(doc, legacyStats.flaggedFonts[0]!, page)}
                  >
                    Report font
                  </button>
                )}
              </span>
            </div>
          </div>
        )}
        {status && <p style={{ textAlign: 'center', color: 'var(--reader-chrome-muted)', padding: '24px 0' }}>{status}</p>}
        {loadError && (
          <div class="surface-card" style={{ maxWidth: '420px', margin: '40px auto', textAlign: 'center', color: 'var(--ink-primary)' }}>
            <Icon name="warn" size="lg" />
            <b style={{ display: 'block', marginTop: '8px' }}>Could not load PDF</b>
            <p class="t-sub" style={{ marginTop: '4px' }}>{loadError}</p>
            <div style={{ display: 'flex', gap: '8px', justifyContent: 'center', marginTop: '14px' }}>
              <button type="button" class="btn primary sm" onClick={() => setDocIdx((i) => i)}>Retry</button>
              <button type="button" class="btn secondary sm" onClick={() => onReportDoc(doc)}>Report</button>
              {isSafePdfUrl(doc.url) && (
                <a class="btn secondary sm" href={doc.url} target="_blank" rel="noopener">Open URL</a>
              )}
            </div>
          </div>
        )}
        <div class="reader-pages" ref={pagesRef} />
      </div>

      {/* Text Selection Pill with Runtime Copy Safety Gate */}
      {selection && selCheck && (
        <div class="reader-selpill" role="toolbar" aria-label="Text selection actions">
          {selCheck.canCopy ? (
            <>
              <button type="button" onClick={() => void copyText(selCheck.cleanText, 'Copied')}>
                <Icon name="copy" size="xs" /><span>Copy</span>
              </button>
              {!ephemeral && (
                <button type="button" onClick={() => void copyText(`“${selCheck.cleanText}” (${doc.name}, p. ${page})`, 'Copied quote')}>
                  <Icon name="quote" size="xs" /><span>Quote</span>
                </button>
              )}
              {!ephemeral && (
                <button type="button" onClick={() => {
                  store.addDocHighlight(doc.spec, page, selCheck.cleanText);
                  showToast('Highlight saved to Desk → Saved & Notes');
                }}>
                  <Icon name="mark" size="xs" /><span>Save</span>
                </button>
              )}
            </>
          ) : (
            <button
              type="button"
              class="warn-txt"
              onClick={() => onReportFont(doc, legacyStats?.flaggedFonts[0] || 'unknown-legacy', page)}
            >
              <Icon name="flag" size="xs" />
              <span>Copy paused · Report font</span>
            </button>
          )}
        </div>
      )}

      {/* BOTTOM FLOATING PILL — compact, centered, single-line */}
      <div class="reader-bottom-pill" role="toolbar" aria-label="PDF controls">
        <button
          type="button"
          class="reader-pg-pill"
          onClick={() => { setJumpInput(String(page)); setJumpOpen(true); }}
          aria-label={`Page ${page} of ${total}. Jump to page`}
        >
          {page} / {total}
        </button>
        <span class="reader-sep" aria-hidden="true" />
        <span class="reader-zoom-grp">
          <button type="button" class="icon-btn" onClick={() => ctrlRef.current?.setScale((ctrlRef.current.getScale() || 1) - 0.25)} aria-label="Zoom out">
            <Icon name="minus" size="xs" />
          </button>
          <button type="button" class="reader-pg-pill" onClick={() => ctrlRef.current?.setScale(ctrlRef.current.getFitWidthScale())} aria-label="Fit width">
            {scalePct}%
          </button>
          <button type="button" class="icon-btn" onClick={() => ctrlRef.current?.setScale((ctrlRef.current.getScale() || 1) + 0.25)} aria-label="Zoom in">
            <Icon name="plus" size="xs" />
          </button>
        </span>
        <button type="button" class="icon-btn" onClick={() => setDrawerOpen(true)} aria-label="Contents and bookmarks">
          <Icon name="list" size="sm" />
        </button>
        {!ephemeral && (
          <button type="button" class="icon-btn" aria-pressed={bookmarked} onClick={toggleBm} aria-label="Bookmark page">
            <Icon name="mark" size="sm" />
          </button>
        )}
        <button type="button" class="icon-btn" onClick={() => setFindOpen((v) => !v)} aria-label="Find in PDF">
          <Icon name="search" size="sm" />
        </button>
        <button type="button" class="icon-btn" onClick={() => setToneOpen(true)} aria-label="Page tone">
          <Icon name="palette" size="sm" />
        </button>
      </div>

      {/* Sub-sheets */}
      {switchOpen && (
        <Sheet title="Switch File" subtitle={`${docs.length} files for ${doc.code}`} onClose={() => setSwitchOpen(false)}>
          <div class="hairline-list">
            {docs.map((d, i) => (
              <button key={d.spec} type="button" class="list-row" onClick={() => { setSwitchOpen(false); setDocIdx(i); }}>
                <Stamp variant={d.kind === 'book' ? 'slm' : 'pyq'}>{d.kind === 'book' ? 'SLM' : 'PYQ'}</Stamp>
                <span class="list-row-main">
                  <span class="list-row-title">{d.kind === 'book' ? 'SLM Textbook' : `Question paper · ${normalizeBatch(d.sub)}`}</span>
                  {d.session && <span class="list-row-meta">{d.session}</span>}
                </span>
                {i === docIdx && <Icon name="ok" size="sm" />}
              </button>
            ))}
          </div>
        </Sheet>
      )}

      {drawerOpen && (
        <Sheet title="Contents & Bookmarks" subtitle={doc.name} onClose={() => setDrawerOpen(false)}>
          {outline.length > 0 && (
            <div style={{ marginBottom: '18px' }}>
              <p class="t-kicker">Table of contents</p>
              <div class="hairline-list">
                {outline.filter((n) => n.level <= 1).map((n) => (
                  <button key={n.id} type="button" class="toc-jump" onClick={() => { setDrawerOpen(false); ctrlRef.current?.gotoPage(n.pdf); }}>
                    <span class="toc-jump-title" dir="auto">{n.title}</span>
                    <span class="toc-pg">p. {n.pdf}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
          {!ephemeral && (
            <div>
              <p class="t-kicker">Bookmarks</p>
              {store.getDocBookmarks(doc.spec).length === 0 ? (
                <p class="t-sub">No bookmarks yet in this document.</p>
              ) : (
                <div class="chips wrap">
                  {store.getDocBookmarks(doc.spec).map((p) => (
                    <button key={p} type="button" class="chip" onClick={() => { setDrawerOpen(false); ctrlRef.current?.gotoPage(p); }}>
                      p. {p}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </Sheet>
      )}

      {toneOpen && (
        <Sheet title="Page Tone" subtitle="Comfortable colours for long reading" onClose={() => setToneOpen(false)}>
          <div class="stack-md">
            <div class="grid-2">
              {TONES.map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  class="surface-card"
                  aria-pressed={tone === id}
                  style={{ borderColor: tone === id ? 'var(--accent-fill)' : undefined, textAlign: 'left', fontWeight: 600 }}
                  onClick={() => { store.setComfort(id); setToneOpen(false); }}
                >
                  {label}
                </button>
              ))}
            </div>
            <div class="surface-card row-between" style={{ gap: '12px' }}>
              <div style={{ minWidth: 0 }}>
                <b style={{ fontSize: '0.9rem', display: 'block' }}>Reduce SGOU watermark</b>
                <span class="t-sub">Dims diagonal gray watermark visually; copy already skips it.</span>
              </div>
              <ToggleSwitch
                checked={store.dimWatermark.value}
                label="Reduce SGOU watermark"
                onChange={(on) => store.setDimWatermark(on)}
              />
            </div>
          </div>
        </Sheet>
      )}

      {jumpOpen && (
        <Sheet
          title="Go to page"
          subtitle={`1 to ${total}`}
          onClose={() => setJumpOpen(false)}
          footer={
            <button type="button" class="btn primary block" onClick={() => {
              const target = Number(jumpInput) || 1;
              setJumpOpen(false);
              ctrlRef.current?.gotoPage(target);
            }}>
              Jump to page {jumpInput}
            </button>
          }
        >
          <input
            type="range"
            min={1}
            max={total}
            value={Number(jumpInput) || 1}
            style={{ width: '100%', accentColor: 'var(--accent-fill)', marginBottom: '12px' }}
            onInput={(e) => setJumpInput((e.currentTarget as HTMLInputElement).value)}
          />
          <input
            class="field"
            type="number"
            inputMode="numeric"
            min={1}
            max={total}
            value={jumpInput}
            onInput={(e) => setJumpInput((e.currentTarget as HTMLInputElement).value)}
          />
        </Sheet>
      )}

      {moreOpen && (
        <Sheet title="Reader Actions" subtitle={doc.name} onClose={() => setMoreOpen(false)}>
          <div class="hairline-list">
            {doc.kind === 'paper' && onOpenTextbookForPaper && (
              <button type="button" class="list-row" onClick={() => { setMoreOpen(false); onOpenTextbookForPaper(doc); }}>
                <Icon name="book" size="sm" /><span class="list-row-main"><span class="list-row-title">Open Matching Textbook</span></span>
              </button>
            )}
            <button type="button" class="list-row" onClick={() => { setMoreOpen(false); setFullscreen((v) => !v); }}>
              <Icon name="full" size="sm" /><span class="list-row-main"><span class="list-row-title">{fullscreen ? 'Exit Full Screen' : 'Full Screen'}</span></span>
            </button>
            <div class="list-row" style={{ cursor: 'default' }}>
              <Icon name="spark" size="sm" />
              <span class="list-row-main">
                <span class="list-row-title">Reduce Watermark</span>
                <span class="list-row-meta">Visual only · copy already skips SGOU</span>
              </span>
              <ToggleSwitch
                checked={store.dimWatermark.value}
                label="Reduce SGOU watermark"
                onChange={(on) => store.setDimWatermark(on)}
              />
            </div>
            {!ephemeral && (
              <>
                <button type="button" class="list-row" onClick={() => { setMoreOpen(false); onDownload(doc); }}>
                  <Icon name="dl" size="sm" /><span class="list-row-main"><span class="list-row-title">Download PDF Offline</span></span>
                </button>
                <button type="button" class="list-row" onClick={() => { setMoreOpen(false); void copyText(formatApa(doc), 'APA citation copied'); }}>
                  <Icon name="quote" size="sm" /><span class="list-row-main"><span class="list-row-title">Copy APA Citation</span></span>
                </button>
                <button type="button" class="list-row" onClick={() => { setMoreOpen(false); onReportDoc(doc); }}>
                  <Icon name="flag" size="sm" /><span class="list-row-main"><span class="list-row-title">Report Issue</span></span>
                </button>
              </>
            )}
          </div>
        </Sheet>
      )}
    </div>
  );
}
