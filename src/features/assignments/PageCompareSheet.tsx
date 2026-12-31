/** Pro Document Scanner Editor (inspired by OKEN Scanner workflow):
 *  - Live 7-filter thumbnail strip (Orig, Magic, Lighten, No Shadow, Gray, B&W, Eco)
 *  - Animated scan sweep beam during processing
 *  - Brightness / Contrast / Sharpness fine-tune sliders
 *  - Interactive 4-corner Crop & Perspective launcher
 *  - 1-tap "Apply to All" batch processing + Rotate & Delete */
import { useEffect, useState } from 'preact/hooks';
import { Icon } from '../../components/Icon';
import { Sheet } from '../../components/Sheet';
import { getPageBlob } from './drafts-db';
import {
  generateFilterThumbnails,
  isFullQuad,
  SCAN_FILTERS
} from './scanner-engine';
import {
  DEFAULT_ADJUSTMENTS,
  type AssignmentPage,
  type CropQuad,
  type ScanAdjustments,
  type ScanFilterMode
} from './types';

export function PageCompareSheet({
  page,
  pdfPageNum,
  totalPages,
  pageCount,
  onProcessPage,
  onApplyToAll,
  onOpenCrop,
  onRotate,
  onDelete,
  onClose
}: {
  page: AssignmentPage;
  pdfPageNum: number;
  totalPages: number;
  pageCount: number;
  onProcessPage: (opts: {
    filterMode: ScanFilterMode;
    adjustments: ScanAdjustments;
    cropQuad?: CropQuad;
  }) => Promise<void>;
  onApplyToAll: (filterMode: ScanFilterMode, adjustments: ScanAdjustments) => Promise<void>;
  onOpenCrop: () => void;
  onRotate: (delta: 90 | -90) => Promise<void>;
  onDelete: () => void;
  onClose: () => void;
}) {
  const activeFilter: ScanFilterMode = page.useEnhanced ? (page.filterMode ?? 'magic') : 'original';
  const [filterMode, setFilterMode] = useState<ScanFilterMode>(activeFilter);
  const [adj, setAdj] = useState<ScanAdjustments>(page.adjustments ?? { ...DEFAULT_ADJUSTMENTS });
  const [showAdj, setShowAdj] = useState(false);
  const [url, setUrl] = useState('');
  const [thumbs, setThumbs] = useState<Partial<Record<ScanFilterMode, string>>>({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setFilterMode(page.useEnhanced ? (page.filterMode ?? 'magic') : 'original');
    setAdj(page.adjustments ?? { ...DEFAULT_ADJUSTMENTS });
  }, [page.id, page.filterMode, page.useEnhanced, page.adjustments]);

  useEffect(() => {
    let alive = true;
    let objUrl = '';
    const variant = filterMode === 'original' && isFullQuad(page.cropQuad) && !(adj.brightness || adj.contrast || adj.sharpness)
      ? 'original'
      : page.hasEnhancedBlob
        ? 'enhanced'
        : 'original';
    void getPageBlob(page.id, variant).then((b) => {
      if (!alive || !b) return;
      objUrl = URL.createObjectURL(b);
      setUrl(objUrl);
    });
    return () => {
      alive = false;
      if (objUrl) URL.revokeObjectURL(objUrl);
    };
  }, [page.id, page.hasEnhancedBlob, page.useEnhanced, page.filterMode, page.adjustments, page.cropQuad, filterMode]);

  useEffect(() => {
    let alive = true;
    void getPageBlob(page.id, 'original').then(async (b) => {
      if (!alive || !b) return;
      const map = await generateFilterThumbnails(b, page.cropQuad).catch(() => ({}));
      if (alive) setThumbs(map);
    });
    return () => { alive = false; };
  }, [page.id, page.cropQuad]);

  const applyFilter = async (next: ScanFilterMode) => {
    setFilterMode(next);
    setBusy(true);
    try {
      await onProcessPage({ filterMode: next, adjustments: adj, cropQuad: page.cropQuad });
    } finally {
      setBusy(false);
    }
  };

  const applyAdj = async (nextAdj: ScanAdjustments) => {
    setAdj(nextAdj);
    setBusy(true);
    try {
      await onProcessPage({ filterMode, adjustments: nextAdj, cropQuad: page.cropQuad });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet
      title={`Page ${pdfPageNum} of ${totalPages}`}
      subtitle={page.sourceFileName}
      wide
      onClose={onClose}
      footer={
        <div class="row-between" style={{ width: '100%', gap: '6px', flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', gap: '6px' }}>
            <button type="button" class="btn secondary sm" onClick={onOpenCrop}>
              <Icon name="full" size="xs" /> Crop
            </button>
            <button type="button" class="btn secondary sm" onClick={() => void onRotate(-90)} aria-label="Rotate left">
              <Icon name="rotate-ccw" size="xs" />
            </button>
            <button type="button" class="btn secondary sm" onClick={() => void onRotate(90)} aria-label="Rotate right">
              <Icon name="rotate-cw" size="xs" />
            </button>
            <button
              type="button"
              class={`btn secondary sm${showAdj ? ' is-toggled' : ''}`}
              aria-pressed={showAdj}
              onClick={() => setShowAdj((v) => !v)}
              aria-label="Fine tune brightness, contrast & sharpness"
            >
              <Icon name="tune" size="xs" />
            </button>
          </div>
          <div style={{ display: 'flex', gap: '6px' }}>
            {pageCount > 1 && (
              <button
                type="button"
                class="btn secondary sm"
                disabled={busy}
                onClick={() => void onApplyToAll(filterMode, adj)}
              >
                <Icon name="layers" size="xs" /> Apply All
              </button>
            )}
            <button type="button" class="btn danger sm" onClick={() => { onDelete(); onClose(); }} aria-label="Delete page">
              <Icon name="trash" size="xs" />
            </button>
          </div>
        </div>
      }
    >
      <div class="stack-sm">
        <div class={`cmp-stage${busy ? ' is-scanning' : ''}`}>
          {url ? (
            <img
              src={url}
              alt={`Preview page ${pdfPageNum}`}
              style={{ transform: `rotate(${page.rotation}deg)` }}
            />
          ) : (
            <span class="t-sub">Loading…</span>
          )}
          {busy && <span class="scan-sweep-bar" aria-hidden="true" />}
        </div>

        {/* Live 7-Filter Thumbnail Strip (OKEN-inspired) */}
        <div class="scan-filter-strip" role="radiogroup" aria-label="Scan filter preset">
          {SCAN_FILTERS.map((f) => {
            const active = filterMode === f.id;
            const src = thumbs[f.id];
            return (
              <button
                key={f.id}
                type="button"
                role="radio"
                aria-checked={active}
                disabled={busy}
                class={`scan-filter-btn${active ? ' active' : ''}`}
                onClick={() => void applyFilter(f.id)}
              >
                <span class="scan-filter-thumb">
                  {src ? <img src={src} alt="" draggable={false} /> : <span class="t-sub">…</span>}
                </span>
                <span class="scan-filter-lbl">{f.short}</span>
              </button>
            );
          })}
        </div>

        {/* Expandable Fine-Tune Sliders */}
        {showAdj && (
          <div class="scan-sliders panel-swap">
            <label class="scan-slider-row">
              <span>Brightness</span>
              <input
                type="range"
                min={-40}
                max={40}
                step={5}
                value={adj.brightness}
                onChange={(e) => void applyAdj({ ...adj, brightness: Number((e.currentTarget as HTMLInputElement).value) })}
              />
              <b class="t-mono">{adj.brightness > 0 ? `+${adj.brightness}` : adj.brightness}</b>
            </label>
            <label class="scan-slider-row">
              <span>Contrast</span>
              <input
                type="range"
                min={-40}
                max={40}
                step={5}
                value={adj.contrast}
                onChange={(e) => void applyAdj({ ...adj, contrast: Number((e.currentTarget as HTMLInputElement).value) })}
              />
              <b class="t-mono">{adj.contrast > 0 ? `+${adj.contrast}` : adj.contrast}</b>
            </label>
            <label class="scan-slider-row">
              <span>Sharpness</span>
              <input
                type="range"
                min={0}
                max={40}
                step={5}
                value={adj.sharpness}
                onChange={(e) => void applyAdj({ ...adj, sharpness: Number((e.currentTarget as HTMLInputElement).value) })}
              />
              <b class="t-mono">{adj.sharpness}</b>
            </label>
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button type="button" class="text-link" onClick={() => void applyAdj({ ...DEFAULT_ADJUSTMENTS })}>
                Reset adjustments
              </button>
            </div>
          </div>
        )}
      </div>
    </Sheet>
  );
}
