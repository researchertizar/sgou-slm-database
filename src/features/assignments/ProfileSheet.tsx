/** Reusable Student Profile & Signature Sheet with searchable glass dropdowns,
 *  smooth animated Draw <-> Upload switching (never wipes strokes!), and full draft auto-caching. */
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { SegmentedControl } from '../../components/Controls';
import { SearchSelect, type SearchSelectOption } from '../../components/SearchSelect';
import { Sheet } from '../../components/Sheet';
import { showToast } from '../../components/Toast';
import type { Programme } from '../../core/types';
import type { V3Store } from '../../state/store';
import { saveProfile, saveSignatureBlob } from './drafts-db';
import { cleanSignatureBlob } from './enhance';
import { findRcForLsc, getLscOptionsForRc, RC_OPTIONS, SEMESTER_OPTIONS } from './sgou-centres';
import type { StudentAssignmentProfile } from './types';

const DRAFT_CACHE_KEY = 'sgou-asg-profile-draft';

interface CachedProfileDraft {
  name: string;
  enrollmentNo: string;
  programme: string;
  semester: string;
  regionalCentre: string;
  centre: string;
  defaultDate: string;
  drawnDataUrl?: string;
}

function readCachedDraft(): CachedProfileDraft | null {
  try {
    const raw = localStorage.getItem(DRAFT_CACHE_KEY);
    return raw ? (JSON.parse(raw) as CachedProfileDraft) : null;
  } catch {
    return null;
  }
}

function writeCachedDraft(d: CachedProfileDraft): void {
  try {
    localStorage.setItem(DRAFT_CACHE_KEY, JSON.stringify(d));
  } catch {
    // ignore quota limits
  }
}

export function ProfileSheet({
  initialProfile,
  initialSigBlob,
  programmes,
  store,
  onSaved,
  onClose
}: {
  initialProfile: StudentAssignmentProfile;
  initialSigBlob: Blob | null;
  programmes: Programme[];
  store: V3Store;
  onSaved: (profile: StudentAssignmentProfile, sigBlob: Blob | null) => void;
  onClose: () => void;
}) {
  const cached = useMemo(() => readCachedDraft(), []);

  const [name, setName] = useState(cached?.name || initialProfile.name || store.studentName.value);
  const [enrollmentNo, setEnrollmentNo] = useState(cached?.enrollmentNo || initialProfile.enrollmentNo);
  const [programme, setProgramme] = useState(cached?.programme || initialProfile.programme);
  const [semester, setSemester] = useState(cached?.semester || initialProfile.semester);
  const [regionalCentre, setRegionalCentre] = useState(
    cached?.regionalCentre || initialProfile.regionalCentre || findRcForLsc(initialProfile.centre)?.label || ''
  );
  const [centre, setCentre] = useState(cached?.centre || initialProfile.centre);
  const [defaultDate, setDefaultDate] = useState(cached?.defaultDate || initialProfile.defaultSubmissionDate);

  const [sigTab, setSigTab] = useState<'upload' | 'draw'>(
    initialSigBlob && !cached?.drawnDataUrl ? 'upload' : 'draw'
  );
  const [sigBlob, setSigBlob] = useState<Blob | null>(initialSigBlob);
  const [rawUploadBlob, setRawUploadBlob] = useState<Blob | null>(null);
  const [cleanupLevel, setCleanupLevel] = useState<'light' | 'normal' | 'strong'>('normal');
  const [sigPreviewUrl, setSigPreviewUrl] = useState('');
  const [inkColor, setInkColor] = useState<'#111827' | '#1E3A8A'>('#1E3A8A');
  const [hasDrawn, setHasDrawn] = useState(Boolean(cached?.drawnDataUrl));
  const [drawnDataUrl, setDrawnDataUrl] = useState(cached?.drawnDataUrl || '');
  const [saving, setSaving] = useState(false);
  const [cleaning, setCleaning] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const drawingRef = useRef(false);
  const lastPtRef = useRef<{ x: number; y: number } | null>(null);

  const progOptions: SearchSelectOption[] = useMemo(
    () =>
      programmes.map((p) => ({
        value: p.n,
        label: p.n,
        meta: p.s
      })),
    [programmes]
  );

  // Restore any cached drawn signature onto the canvas smoothly on mount
  useEffect(() => {
    const src = cached?.drawnDataUrl;
    if (!src || !canvasRef.current) return;
    const img = new Image();
    img.onload = () => {
      canvasRef.current?.getContext('2d')?.drawImage(img, 0, 0);
    };
    img.src = src;
  }, [cached?.drawnDataUrl]);

  const lscOptions = useMemo(() => getLscOptionsForRc(regionalCentre), [regionalCentre]);

  // Auto-persist every single keystroke & drawn stroke so switching apps never loses input!
  useEffect(() => {
    writeCachedDraft({
      name,
      enrollmentNo,
      programme,
      semester,
      regionalCentre,
      centre,
      defaultDate,
      drawnDataUrl: hasDrawn ? drawnDataUrl : undefined
    });
  }, [name, enrollmentNo, programme, semester, regionalCentre, centre, defaultDate, hasDrawn, drawnDataUrl]);

  useEffect(() => {
    if (!sigBlob) {
      setSigPreviewUrl('');
      return;
    }
    const url = URL.createObjectURL(sigBlob);
    setSigPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [sigBlob]);

  const handleUpload = async (file: File | undefined) => {
    if (!file) return;
    setRawUploadBlob(file);
    setCleaning(true);
    try {
      const cleaned = await cleanSignatureBlob(file, cleanupLevel);
      setSigBlob(cleaned);
      showToast('Signature background cleaned');
    } catch {
      showToast('Could not read signature image');
    } finally {
      setCleaning(false);
    }
  };

  const reClean = async (lvl: 'light' | 'normal' | 'strong') => {
    setCleanupLevel(lvl);
    const src = rawUploadBlob ?? sigBlob;
    if (!src) return;
    setCleaning(true);
    try {
      const cleaned = await cleanSignatureBlob(src, lvl);
      setSigBlob(cleaned);
    } finally {
      setCleaning(false);
    }
  };

  const canvasPoint = (e: PointerEvent) => {
    const c = canvasRef.current!;
    const r = c.getBoundingClientRect();
    return {
      x: ((e.clientX - r.left) / r.width) * c.width,
      y: ((e.clientY - r.top) / r.height) * c.height
    };
  };

  const onDown = (e: PointerEvent) => {
    const c = canvasRef.current;
    if (!c) return;
    c.setPointerCapture(e.pointerId);
    drawingRef.current = true;
    lastPtRef.current = canvasPoint(e);
    setHasDrawn(true);
  };

  const onMove = (e: PointerEvent) => {
    if (!drawingRef.current || !canvasRef.current || !lastPtRef.current) return;
    const ctx = canvasRef.current.getContext('2d')!;
    const pt = canvasPoint(e);
    ctx.strokeStyle = inkColor;
    ctx.lineWidth = 4.2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(lastPtRef.current.x, lastPtRef.current.y);
    ctx.lineTo(pt.x, pt.y);
    ctx.stroke();
    lastPtRef.current = pt;
  };

  const onUp = () => {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    lastPtRef.current = null;
    if (canvasRef.current) {
      try {
        setDrawnDataUrl(canvasRef.current.toDataURL('image/png'));
      } catch {
        // ignore
      }
    }
  };

  const clearCanvas = () => {
    const c = canvasRef.current;
    if (!c) return;
    c.getContext('2d')?.clearRect(0, 0, c.width, c.height);
    setHasDrawn(false);
    setDrawnDataUrl('');
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      let finalSig = sigBlob;
      if (sigTab === 'draw' && hasDrawn && canvasRef.current) {
        finalSig = await new Promise<Blob | null>((res) =>
          canvasRef.current!.toBlob((b) => res(b), 'image/png')
        );
      }
      const next: StudentAssignmentProfile = {
        name: name.trim(),
        enrollmentNo: enrollmentNo.trim().toUpperCase(),
        programme: programme.trim(),
        semester: semester.trim(),
        regionalCentre: regionalCentre.trim(),
        centre: centre.trim(),
        defaultSubmissionDate: defaultDate.trim(),
        signatureMimeType: finalSig ? 'image/png' : undefined,
        updatedAt: Date.now()
      };
      await saveProfile(next);
      await saveSignatureBlob(finalSig);
      if (next.name) store.setStudentName(next.name);
      try { localStorage.removeItem(DRAFT_CACHE_KEY); } catch { /* ignore */ }
      onSaved(next, finalSig);
      showToast('Profile saved on device');
      onClose();
    } catch {
      showToast('Could not save profile');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Sheet
      title="Student Profile"
      subtitle="Auto-saved as you type · reused on every sheet"
      wide
      onClose={onClose}
      footer={
        <button type="button" class="btn primary block" disabled={saving} onClick={() => void handleSave()}>
          {saving ? 'Saving…' : 'Save Profile'}
        </button>
      }
    >
      <div class="stack-sm">
        <div class="studio-row-2">
          <label class="studio-field">
            <span class="studio-label">Name of the Candidate *</span>
            <input
              type="text"
              class="studio-input"
              value={name}
              placeholder="e.g. ANANYA NAIR"
              onInput={(e) => setName((e.target as HTMLInputElement).value)}
              onBlur={() => setName((v) => v.trim().toUpperCase())}
            />
          </label>
          <label class="studio-field">
            <span class="studio-label">Enrollment Number *</span>
            <input
              type="text"
              class="studio-input"
              value={enrollmentNo}
              placeholder="e.g. 24XBA01048"
              onInput={(e) => setEnrollmentNo((e.target as HTMLInputElement).value)}
            />
          </label>
        </div>

        <div class="studio-row-2">
          <SearchSelect
            label="Programme *"
            value={programme}
            placeholder="Search degree programme…"
            options={progOptions}
            allowCustom
            onChange={setProgramme}
          />
          <SearchSelect
            label="Semester *"
            value={semester}
            placeholder="Select semester…"
            options={SEMESTER_OPTIONS}
            allowCustom
            onChange={setSemester}
          />
        </div>

        <div class="studio-row-2">
          <SearchSelect
            label="Regional Centre (RC)"
            value={regionalCentre}
            placeholder="Select Regional Centre…"
            options={RC_OPTIONS}
            allowCustom={false}
            onChange={(nextRc) => {
              setRegionalCentre(nextRc);
              // Clear LSC if it doesn't belong to the newly chosen RC
              const allowed = getLscOptionsForRc(nextRc);
              if (centre && !allowed.some((o) => o.label.toLowerCase() === centre.toLowerCase())) {
                setCentre('');
              }
            }}
          />
          <SearchSelect
            label="Learner Support Centre (LSC) *"
            value={centre}
            placeholder={regionalCentre ? `Search ${lscOptions.length} LSCs…` : 'Pick RC or search LSC…'}
            options={lscOptions}
            allowCustom
            onChange={(nextLsc) => {
              setCentre(nextLsc);
              const ownerRc = findRcForLsc(nextLsc);
              if (ownerRc) setRegionalCentre(ownerRc.label);
            }}
          />
        </div>

        <label class="studio-field">
          <span class="studio-label">Default Submission Date</span>
          <input
            type="text"
            class="studio-input"
            value={defaultDate}
            placeholder="DD/MM/YYYY"
            onInput={(e) => setDefaultDate((e.target as HTMLInputElement).value)}
          />
        </label>

        <div class="studio-field" style={{ marginTop: '4px' }}>
          <span class="studio-label">Signature *</span>
          <SegmentedControl<'draw' | 'upload'>
            ariaLabel="Signature input method"
            value={sigTab}
            options={[
              { value: 'draw', label: 'Draw', icon: 'edit' },
              { value: 'upload', label: 'Upload Photo', icon: 'image' }
            ]}
            onChange={setSigTab}
          />

          {/* Both panes stay mounted so Draw <-> Upload switches smoothly with ZERO lost strokes! */}
          <div class="sig-stage" style={{ marginTop: '8px' }}>
            <div class={`sig-pane ${sigTab === 'draw' ? 'is-active' : 'is-hidden'}`} aria-hidden={sigTab !== 'draw'}>
              <div class="stack-sm">
                <div class="sig-pad-wrap">
                  <canvas
                    ref={canvasRef}
                    class="sig-canvas"
                    width={680}
                    height={220}
                    onPointerDown={onDown}
                    onPointerMove={onMove}
                    onPointerUp={onUp}
                    onPointerCancel={onUp}
                  />
                </div>
                <div class="row-between">
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <button
                      type="button"
                      class={`ink-dot${inkColor === '#1E3A8A' ? ' active' : ''}`}
                      style={{ background: '#1E3A8A' }}
                      aria-label="Blue ink"
                      onClick={() => setInkColor('#1E3A8A')}
                    />
                    <button
                      type="button"
                      class={`ink-dot${inkColor === '#111827' ? ' active' : ''}`}
                      style={{ background: '#111827' }}
                      aria-label="Black ink"
                      onClick={() => setInkColor('#111827')}
                    />
                  </div>
                  <button type="button" class="btn secondary sm" onClick={clearCanvas}>Clear</button>
                </div>
              </div>
            </div>

            <div class={`sig-pane ${sigTab === 'upload' ? 'is-active' : 'is-hidden'}`} aria-hidden={sigTab !== 'upload'}>
              <div class="stack-sm">
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/*"
                  style={{ display: 'none' }}
                  onChange={(e) => void handleUpload((e.target as HTMLInputElement).files?.[0])}
                />
                {sigPreviewUrl ? (
                  <>
                    <div class="sig-preview-box">
                      <img src={sigPreviewUrl} alt="Transparent signature preview" />
                    </div>
                    <div class="row-between" style={{ gap: '8px', flexWrap: 'wrap' }}>
                      <div class="studio-chip-row">
                        {(['light', 'normal', 'strong'] as const).map((lvl) => (
                          <button
                            key={lvl}
                            type="button"
                            class={`studio-chip${cleanupLevel === lvl ? ' active' : ''}`}
                            disabled={cleaning}
                            onClick={() => void reClean(lvl)}
                          >
                            {lvl === 'light' ? 'Light' : lvl === 'strong' ? 'Strong' : 'Normal'}
                          </button>
                        ))}
                      </div>
                      <div class="row-actions">
                        <button type="button" class="btn secondary sm" onClick={() => fileRef.current?.click()}>
                          Replace
                        </button>
                        <button
                          type="button"
                          class="btn ghost sm"
                          onClick={() => { setSigBlob(null); setRawUploadBlob(null); }}
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                  </>
                ) : (
                  <button
                    type="button"
                    class="btn secondary block"
                    style={{ height: '152px', borderStyle: 'dashed', borderRadius: '14px' }}
                    onClick={() => fileRef.current?.click()}
                  >
                    {cleaning ? 'Cleaning background…' : 'Choose signature photo'}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </Sheet>
  );
}
