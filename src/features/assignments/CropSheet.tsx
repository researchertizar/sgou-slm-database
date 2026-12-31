/** Interactive 4-Corner Perspective Crop Sheet with live magnifying loupe & auto edge detection.
 *  100% offline, non-destructive: raw photo stays untouched in IndexedDB. */
import { useEffect, useRef, useState } from 'preact/hooks';
import { Icon } from '../../components/Icon';
import { Sheet } from '../../components/Sheet';
import { getPageBlob } from './drafts-db';
import { detectPageQuad, FULL_QUAD } from './scanner-engine';
import type { AssignmentPage, CropQuad } from './types';

const HANDLE_LABELS = ['Top left', 'Top right', 'Bottom right', 'Bottom left'];

export function CropSheet({
  page,
  onApply,
  onClose
}: {
  page: AssignmentPage;
  onApply: (quad: CropQuad) => Promise<void>;
  onClose: () => void;
}) {
  const [url, setUrl] = useState('');
  const [blob, setBlob] = useState<Blob | null>(null);
  const [quad, setQuad] = useState<CropQuad>(page.cropQuad ?? [...FULL_QUAD] as CropQuad);
  const [activeIdx, setActiveIdx] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [detecting, setDetecting] = useState(false);
  const [stageRect, setStageRect] = useState<{ width: number; height: number }>({ width: 300, height: 420 });
  const stageRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let alive = true;
    let objUrl = '';
    void getPageBlob(page.id, 'original').then((b) => {
      if (!alive || !b) return;
      setBlob(b);
      objUrl = URL.createObjectURL(b);
      setUrl(objUrl);
    });
    return () => {
      alive = false;
      if (objUrl) URL.revokeObjectURL(objUrl);
    };
  }, [page.id]);

  useEffect(() => {
    const updateSize = () => {
      if (!stageRef.current) return;
      const r = stageRef.current.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) setStageRect({ width: r.width, height: r.height });
    };
    updateSize();
    window.addEventListener('resize', updateSize);
    return () => window.removeEventListener('resize', updateSize);
  }, [url]);

  const onPointerMove = (e: PointerEvent) => {
    if (activeIdx === null || !stageRef.current) return;
    e.preventDefault();
    const r = stageRef.current.getBoundingClientRect();
    const nx = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
    const ny = Math.max(0, Math.min(1, (e.clientY - r.top) / r.height));
    setQuad((prev) => {
      const next = [...prev] as CropQuad;
      next[activeIdx] = { x: nx, y: ny };
      return next;
    });
  };

  useEffect(() => {
    if (activeIdx === null) return;
    const stop = () => setActiveIdx(null);
    window.addEventListener('pointermove', onPointerMove, { passive: false });
    window.addEventListener('pointerup', stop);
    window.addEventListener('pointercancel', stop);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', stop);
      window.removeEventListener('pointercancel', stop);
    };
  }, [activeIdx]);

  const runAutoDetect = async () => {
    if (!blob || detecting) return;
    setDetecting(true);
    try {
      const detected = await detectPageQuad(blob);
      setQuad(detected);
    } finally {
      setDetecting(false);
    }
  };

  const apply = async () => {
    setBusy(true);
    try {
      await onApply(quad);
      onClose();
    } finally {
      setBusy(false);
    }
  };

  const pts = quad.map((p) => `${p.x * 100},${p.y * 100}`).join(' ');
  const activePt = activeIdx !== null ? quad[activeIdx] : null;
  const loupeZoom = 2.4;
  const loupeSize = 92;

  return (
    <Sheet
      title="Crop & Perspective"
      subtitle="Drag the 4 corners onto page edges"
      wide
      onClose={onClose}
      footer={
        <div class="row-between" style={{ width: '100%', gap: '8px', flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', gap: '8px' }}>
            <button type="button" class="btn secondary sm" disabled={detecting || !blob} onClick={() => void runAutoDetect()}>
              <Icon name="spark" size="xs" /> {detecting ? 'Detecting…' : 'Auto Detect'}
            </button>
            <button type="button" class="btn secondary sm" onClick={() => setQuad([...FULL_QUAD] as CropQuad)}>
              Full Frame
            </button>
          </div>
          <button type="button" class="btn primary sm" disabled={busy || !blob} onClick={() => void apply()}>
            <Icon name="ok" size="xs" /> {busy ? 'Flattening…' : 'Apply Crop'}
          </button>
        </div>
      }
    >
      <div class="crop-outer">
        {url ? (
          <div
            ref={stageRef}
            class="crop-stage"
            style={{ aspectRatio: `${page.width || 1000} / ${page.height || 1400}` }}
          >
            <img src={url} alt="Original scan for perspective crop" draggable={false} class="crop-img" />
            <svg class="crop-svg" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
              <defs>
                <mask id="cropMaskCut">
                  <rect width="100" height="100" fill="white" />
                  <polygon points={pts} fill="black" />
                </mask>
              </defs>
              <rect width="100" height="100" fill="rgba(12, 15, 13, 0.56)" mask="url(#cropMaskCut)" />
              <polygon points={pts} fill="none" stroke="#71B8A4" strokeWidth="0.7" />
            </svg>
            {quad.map((p, i) => (
              <button
                key={i}
                type="button"
                class={`crop-handle${activeIdx === i ? ' is-active' : ''}`}
                style={{ left: `${p.x * 100}%`, top: `${p.y * 100}%` }}
                aria-label={`${HANDLE_LABELS[i]} corner`}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  if (stageRef.current) {
                    const r = stageRef.current.getBoundingClientRect();
                    if (r.width > 0 && r.height > 0) setStageRect({ width: r.width, height: r.height });
                  }
                  setActiveIdx(i);
                }}
              />
            ))}
            {/* Magnified corner loupe while dragging */}
            {activePt && (
              <div
                class="crop-loupe"
                style={{
                  left: `${activePt.x < 0.45 ? Math.min(stageRect.width - loupeSize - 8, activePt.x * stageRect.width + 26) : Math.max(8, activePt.x * stageRect.width - loupeSize - 26)}px`,
                  top: `${activePt.y < 0.45 ? Math.min(stageRect.height - loupeSize - 8, activePt.y * stageRect.height + 26) : Math.max(8, activePt.y * stageRect.height - loupeSize - 26)}px`,
                  width: `${loupeSize}px`,
                  height: `${loupeSize}px`,
                  backgroundImage: `url("${url}")`,
                  backgroundSize: `${stageRect.width * loupeZoom}px ${stageRect.height * loupeZoom}px`,
                  backgroundPosition: `${-activePt.x * stageRect.width * loupeZoom + loupeSize / 2}px ${-activePt.y * stageRect.height * loupeZoom + loupeSize / 2}px`
                }}
                aria-hidden="true"
              >
                <span class="crop-loupe-cross" />
              </div>
            )}
          </div>
        ) : (
          <p class="t-sub" style={{ padding: '40px 0' }}>Loading original scan…</p>
        )}
      </div>
    </Sheet>
  );
}
