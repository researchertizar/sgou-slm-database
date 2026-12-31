/** OKEN-inspired Live Document Camera Scanner (100% offline, zero WASM, zero uploads).
 *  Fixes portrait viewport matching:
 *  - Computes exact object-fit: cover crop rectangle (sx, sy, sw, sh) matching user's viewport
 *  - Runs live dual-metric connected-component document detector directly on that cropped portrait space
 *  - Draws live glowing Malabar Spruce polygon in the exact same coordinate space (zero distortion!)
 *  - Captures high-resolution portrait JPEG (0.94) matching what the user sees 1:1
 *  - Auto-capture stability lock, quick filter bar (Orig/Magic/Clean/Gray/B&W), Grid, Torch, Flip, Batch tray */
import { useEffect, useRef, useState } from 'preact/hooks';
import { createPortal } from 'preact/compat';
import { Icon } from '../../components/Icon';
import { detectQuadFromCanvas, isFullQuad } from './scanner-engine';
import type { CropQuad, ScanFilterMode } from './types';

export interface CameraCaptureMeta {
  filterMode: ScanFilterMode;
  cropQuad?: CropQuad;
}

const LIVE_FILTERS: Array<{ id: ScanFilterMode; label: string }> = [
  { id: 'original', label: 'Orig' },
  { id: 'magic', label: 'Magic' },
  { id: 'noshadow', label: 'Clean' },
  { id: 'gray', label: 'Gray' },
  { id: 'bw', label: 'B&W' }
];

/** Exact source-pixel crop rectangle corresponding to CSS `object-fit: cover` inside (sw, sh). */
function computeCoverCrop(
  vw: number,
  vh: number,
  stageW: number,
  stageH: number
): { sx: number; sy: number; sw: number; sh: number } {
  if (!vw || !vh || !stageW || !stageH) return { sx: 0, sy: 0, sw: vw, sh: vh };
  const videoAR = vw / vh;
  const stageAR = stageW / stageH;
  if (videoAR > stageAR) {
    // Video is wider than portrait stage -> crop left & right symmetrically
    const sw = vh * stageAR;
    return { sx: (vw - sw) * 0.5, sy: 0, sw, sh: vh };
  }
  // Video is taller than stage -> crop top & bottom symmetrically
  const sh = vw / stageAR;
  return { sx: 0, sy: (vh - sh) * 0.5, sw: vw, sh };
}

function cornerDrift(a: CropQuad, b: CropQuad): number {
  let maxD = 0;
  for (let i = 0; i < 4; i++) {
    const d = Math.hypot(a[i]!.x - b[i]!.x, a[i]!.y - b[i]!.y);
    if (d > maxD) maxD = d;
  }
  return maxD;
}

export function CameraModal({
  onCapture,
  onFallbackFile,
  onClose
}: {
  onCapture: (blob: Blob, meta: CameraCaptureMeta) => Promise<void>;
  onFallbackFile: () => void;
  onClose: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const probeCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const lastQuadRef = useRef<CropQuad | null>(null);
  const stableTicksRef = useRef(0);
  const cooldownRef = useRef(0);
  const busyRef = useRef(false);
  const lastThumbUrlRef = useRef('');

  const [facing, setFacing] = useState<'environment' | 'user'>('environment');
  const [hasMultiCam, setHasMultiCam] = useState(false);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [showGrid, setShowGrid] = useState(true);
  const [autoMode, setAutoMode] = useState(true);
  const [filterMode, setFilterMode] = useState<ScanFilterMode>('magic');
  const [camError, setCamError] = useState('');
  const [ready, setReady] = useState(false);
  const [flash, setFlash] = useState(false);
  const [shots, setShots] = useState(0);
  const [lastThumb, setLastThumb] = useState('');
  const [busy, setBusy] = useState(false);

  const [detectedQuad, setDetectedQuad] = useState<CropQuad | null>(null);
  const [confident, setConfident] = useState(false);
  const [holdPct, setHoldPct] = useState(0);

  const stopStream = () => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setTorchOn(false);
    setTorchSupported(false);
    setReady(false);
  };

  useEffect(() => {
    let alive = true;
    setCamError('');
    setDetectedQuad(null);
    setConfident(false);
    setHoldPct(0);
    stableTicksRef.current = 0;

    if (!navigator.mediaDevices?.getUserMedia) {
      setCamError('Live camera is unavailable in this browser. Pick a photo or use your phone camera.');
      return;
    }

    const start = async () => {
      stopStream();
      try {
        // Request crisp high-res sensor frame without forcing mismatched landscape/portrait distortion
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: facing },
            width: { ideal: 1920, min: 640 },
            height: { ideal: 1080, min: 480 }
          },
          audio: false
        });
        if (!alive) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
        const track = stream.getVideoTracks()[0];
        if (track && typeof track.getCapabilities === 'function') {
          const caps = track.getCapabilities() as { torch?: boolean; focusMode?: string[] };
          setTorchSupported(Boolean(caps?.torch));
          if (caps?.focusMode?.includes('continuous')) {
            void track.applyConstraints({ advanced: [{ focusMode: 'continuous' } as unknown as MediaTrackConstraintSet] }).catch(() => {});
          }
        }
        setReady(true);

        if (navigator.mediaDevices.enumerateDevices) {
          navigator.mediaDevices.enumerateDevices().then((devs) => {
            if (!alive) return;
            setHasMultiCam(devs.filter((d) => d.kind === 'videoinput').length > 1);
          }).catch(() => {});
        }
      } catch (err) {
        if (!alive) return;
        const msg = err instanceof Error && err.name === 'NotAllowedError'
          ? 'Camera permission was blocked. Allow camera access or pick photos directly.'
          : 'No live camera detected on this device. Use your phone camera or pick photos.';
        setCamError(msg);
      }
    };

    void start();
    return () => {
      alive = false;
      stopStream();
    };
  }, [facing]);

  useEffect(() => {
    return () => {
      if (lastThumbUrlRef.current) URL.revokeObjectURL(lastThumbUrlRef.current);
    };
  }, []);

  const toggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track || !torchSupported) return;
    const next = !torchOn;
    try {
      await track.applyConstraints({ advanced: [{ torch: next } as unknown as MediaTrackConstraintSet] });
      setTorchOn(next);
    } catch {
      setTorchSupported(false);
    }
  };

  /** Captures the EXACT portrait/viewport region shown in the viewfinder at native sensor density. */
  const snap = async (useLiveQuad = true) => {
    const v = videoRef.current;
    const st = stageRef.current;
    if (!v || !st || busyRef.current || v.videoWidth < 10 || v.videoHeight < 10) return;
    busyRef.current = true;
    setBusy(true);
    setFlash(true);
    window.setTimeout(() => setFlash(false), 160);
    if (typeof navigator.vibrate === 'function') navigator.vibrate(18);
    cooldownRef.current = Date.now() + 1800;
    stableTicksRef.current = 0;
    setHoldPct(0);

    try {
      const sr = st.getBoundingClientRect();
      const { sx, sy, sw, sh } = computeCoverCrop(v.videoWidth, v.videoHeight, sr.width || 360, sr.height || 640);
      const outW = Math.max(320, Math.round(sw));
      const outH = Math.max(320, Math.round(sh));

      const c = document.createElement('canvas');
      c.width = outW;
      c.height = outH;
      const ctx = c.getContext('2d')!;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(v, sx, sy, sw, sh, 0, 0, outW, outH);

      const blob = await new Promise<Blob | null>((res) => c.toBlob((b) => res(b), 'image/jpeg', 0.94));
      if (blob) {
        const prevUrl = lastThumbUrlRef.current;
        const nextUrl = URL.createObjectURL(blob);
        lastThumbUrlRef.current = nextUrl;
        setLastThumb(nextUrl);
        if (prevUrl) URL.revokeObjectURL(prevUrl);

        // detectedQuad is ALREADY normalized (0..1) in the exact cropped viewport coordinate space!
        const q = useLiveQuad && confident && detectedQuad && !isFullQuad(detectedQuad) ? detectedQuad : undefined;
        await onCapture(blob, { filterMode, cropQuad: q });
        setShots((s) => s + 1);
      }
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  // Real-time document edge detection loop (~6 fps) directly on the cropped viewport space
  useEffect(() => {
    if (!ready || camError) return;
    if (!probeCanvasRef.current) probeCanvasRef.current = document.createElement('canvas');
    const pc = probeCanvasRef.current;
    const pctx = pc.getContext('2d', { willReadFrequently: true });
    if (!pctx) return;

    const timer = window.setInterval(() => {
      const v = videoRef.current;
      const st = stageRef.current;
      if (!v || !st || v.videoWidth < 16 || v.videoHeight < 16 || busyRef.current) return;

      const sr = st.getBoundingClientRect();
      const stageW = sr.width || 360;
      const stageH = sr.height || 640;
      const { sx, sy, sw, sh } = computeCoverCrop(v.videoWidth, v.videoHeight, stageW, stageH);

      const tw = 140;
      const th = Math.max(90, Math.min(260, Math.round((stageH / stageW) * tw)));
      if (pc.width !== tw || pc.height !== th) {
        pc.width = tw;
        pc.height = th;
      }
      pctx.drawImage(v, sx, sy, sw, sh, 0, 0, tw, th);
      const res = detectQuadFromCanvas(pc);

      if (!res.confident) {
        setConfident(false);
        setDetectedQuad(null);
        lastQuadRef.current = null;
        stableTicksRef.current = 0;
        setHoldPct(0);
        return;
      }

      // Exponential smoothing prevents jitter while keeping corners responsive
      const prev = lastQuadRef.current;
      const smoothed: CropQuad = prev
        ? (res.quad.map((p, i) => ({
            x: prev[i]!.x * 0.50 + p.x * 0.50,
            y: prev[i]!.y * 0.50 + p.y * 0.50
          })) as CropQuad)
        : res.quad;
      setDetectedQuad(smoothed);
      setConfident(true);

      if (autoMode && Date.now() > cooldownRef.current && prev) {
        const drift = cornerDrift(prev, res.quad);
        if (drift < 0.045) {
          stableTicksRef.current = Math.min(6, stableTicksRef.current + 1);
          setHoldPct(Math.round((stableTicksRef.current / 6) * 100));
          if (stableTicksRef.current >= 6) {
            lastQuadRef.current = smoothed;
            void snap(true);
            return;
          }
        } else {
          stableTicksRef.current = Math.max(0, stableTicksRef.current - 1);
          setHoldPct(Math.round((stableTicksRef.current / 6) * 100));
        }
      } else {
        stableTicksRef.current = 0;
        setHoldPct(0);
      }
      lastQuadRef.current = smoothed;
    }, 170);

    return () => window.clearInterval(timer);
  }, [ready, camError, autoMode, filterMode]);

  // Normalized 0..100 SVG viewBox matches cropped portrait viewport 1:1!
  const mappedPts = detectedQuad
    ? detectedQuad.map((p) => `${(p.x * 100).toFixed(2)},${(p.y * 100).toFixed(2)}`).join(' ')
    : '';

  const ringCirc = 2 * Math.PI * 31;
  const ringOffset = ringCirc * (1 - holdPct / 100);

  return createPortal(
    <div class="cam-overlay" role="dialog" aria-modal="true" aria-label="Live document scanner">
      <div class="cam-top">
        <button type="button" class="cam-icon-btn" onClick={onClose} aria-label="Close scanner">
          <Icon name="x" size="sm" />
        </button>
        <div class="cam-top-pills">
          <button
            type="button"
            class={`cam-chip${autoMode ? ' active' : ''}`}
            aria-pressed={autoMode}
            onClick={() => { setAutoMode((v) => !v); stableTicksRef.current = 0; setHoldPct(0); }}
          >
            <Icon name="spark" size="xs" />
            <span>Auto</span>
          </button>
          <button
            type="button"
            class={`cam-chip${showGrid ? ' active' : ''}`}
            aria-pressed={showGrid}
            onClick={() => setShowGrid((v) => !v)}
            aria-label="Toggle alignment grid"
          >
            <Icon name="grid" size="xs" />
          </button>
          {torchSupported && (
            <button
              type="button"
              class={`cam-chip${torchOn ? ' active' : ''}`}
              aria-pressed={torchOn}
              onClick={() => void toggleTorch()}
              aria-label="Toggle flashlight"
            >
              <Icon name="bolt" size="xs" filled={torchOn} />
            </button>
          )}
          {hasMultiCam && (
            <button
              type="button"
              class="cam-chip"
              onClick={() => setFacing((f) => (f === 'environment' ? 'user' : 'environment'))}
              aria-label="Switch camera"
            >
              <Icon name="swap" size="xs" />
            </button>
          )}
        </div>
      </div>

      <div ref={stageRef} class="cam-stage">
        {camError ? (
          <div class="cam-error-box">
            <span class="cam-error-ic"><Icon name="camera" size="lg" /></span>
            <b>Camera not active</b>
            <p>{camError}</p>
            <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', justifyContent: 'center', marginTop: '6px' }}>
              <button type="button" class="btn primary sm" onClick={() => { onFallbackFile(); onClose(); }}>
                <Icon name="camera" size="xs" /> Open Phone Camera
              </button>
              <button type="button" class="btn secondary sm" onClick={onClose}>
                Close
              </button>
            </div>
          </div>
        ) : (
          <>
            <video ref={videoRef} class="cam-video" autoPlay playsInline muted />
            {showGrid && (
              <div class="cam-grid" aria-hidden="true">
                <span /><span /><span /><span />
              </div>
            )}
            {confident && mappedPts ? (
              <svg class="cam-quad-svg" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
                <polygon
                  points={mappedPts}
                  fill="rgba(113, 184, 164, 0.16)"
                  stroke="#71B8A4"
                  strokeWidth="0.9"
                  strokeLinejoin="round"
                />
              </svg>
            ) : (
              <div class="cam-guide" aria-hidden="true" />
            )}
            <div class={`cam-status-pill${confident ? ' is-locked' : ''}`}>
              {busy
                ? 'Saving scan…'
                : confident
                  ? autoMode && holdPct > 15
                    ? `Hold steady… ${holdPct}%`
                    : 'Document detected'
                  : 'Align page inside frame'}
            </div>
            {flash && <div class="cam-flash" aria-hidden="true" />}
          </>
        )}
      </div>

      {!camError && (
        <div class="cam-filter-bar" role="radiogroup" aria-label="Capture filter">
          {LIVE_FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              role="radio"
              aria-checked={filterMode === f.id}
              class={`cam-filter-pill${filterMode === f.id ? ' active' : ''}`}
              onClick={() => setFilterMode(f.id)}
            >
              {f.label}
            </button>
          ))}
        </div>
      )}

      <div class="cam-foot">
        <div class="cam-tray">
          {lastThumb ? (
            <span class="cam-thumb-badge">
              <img src={lastThumb} alt="Last scanned page" />
              <b>{shots}</b>
            </span>
          ) : (
            <button type="button" class="cam-icon-btn" onClick={() => { onFallbackFile(); onClose(); }} aria-label="Import from gallery">
              <Icon name="image" size="sm" />
            </button>
          )}
        </div>

        <button
          type="button"
          class={`cam-shutter${busy ? ' is-busy' : ''}`}
          disabled={Boolean(camError) || !ready || busy}
          onClick={() => void snap(true)}
          aria-label="Capture page"
        >
          {autoMode && holdPct > 0 && (
            <svg class="cam-shutter-ring" viewBox="0 0 68 68" aria-hidden="true">
              <circle
                cx="34"
                cy="34"
                r="31"
                fill="none"
                stroke="#71B8A4"
                strokeWidth="4"
                strokeDasharray={ringCirc}
                strokeDashoffset={ringOffset}
                strokeLinecap="round"
                transform="rotate(-90 34 34)"
              />
            </svg>
          )}
          <span class="cam-shutter-core" />
        </button>

        <div class="cam-done-wrap">
          <button type="button" class="btn primary sm" onClick={onClose}>
            {shots > 0 ? `Done (${shots})` : 'Close'}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
