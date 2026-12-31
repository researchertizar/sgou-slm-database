/** Dedicated Student Profile Page (/profile) — shared single source of truth for Study greeting & Assignment Studio.
 *  Reuses IndexedDB profile + transparent signature storage, cascading RC -> LSC, and auto-draft caching. */
import '../../design/studio.css';

import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { SegmentedControl } from '../../components/Controls';
import { Icon } from '../../components/Icon';
import { SearchSelect, type SearchSelectOption } from '../../components/SearchSelect';
import { Stamp } from '../../components/Stamp';
import { showToast } from '../../components/Toast';
import type { CatalogueIndex } from '../../core/types';
import type { V3Store } from '../../state/store';
import { getProfile, getSignatureBlob, saveProfile, saveSignatureBlob } from '../assignments/drafts-db';
import { cleanSignatureBlob } from '../assignments/enhance';
import { findRcForLsc, getLscOptionsForRc, RC_OPTIONS, SEMESTER_OPTIONS } from '../assignments/sgou-centres';
import type { StudentAssignmentProfile } from '../assignments/types';

export function ProfileScreen({
  index,
  store,
  onNavigate
}: {
  index: CatalogueIndex;
  store: V3Store;
  onNavigate: (href: string) => void;
}) {
  const [loaded, setLoaded] = useState(false);
  const [name, setName] = useState(store.studentName.value || '');
  const [enrollmentNo, setEnrollmentNo] = useState('');
  const [programme, setProgramme] = useState('');
  const [semester, setSemester] = useState('');
  const [regionalCentre, setRegionalCentre] = useState('');
  const [centre, setCentre] = useState('');
  const [defaultDate, setDefaultDate] = useState('');

  const [sigTab, setSigTab] = useState<'draw' | 'upload'>('draw');
  const [sigBlob, setSigBlob] = useState<Blob | null>(null);
  const [rawUploadBlob, setRawUploadBlob] = useState<Blob | null>(null);
  const [cleanupLevel, setCleanupLevel] = useState<'light' | 'normal' | 'strong'>('normal');
  const [sigPreviewUrl, setSigPreviewUrl] = useState('');
  const [inkColor, setInkColor] = useState<'#111827' | '#1E3A8A'>('#1E3A8A');
  const [hasDrawn, setHasDrawn] = useState(false);
  const [saving, setSaving] = useState(false);
  const [cleaning, setCleaning] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const drawingRef = useRef(false);
  const lastPtRef = useRef<{ x: number; y: number } | null>(null);

  const progOptions: SearchSelectOption[] = useMemo(
    () => index.programmes.map((p) => ({ value: p.n, label: p.n, meta: p.s })),
    [index.programmes]
  );
  const lscOptions = useMemo(() => getLscOptionsForRc(regionalCentre), [regionalCentre]);

  useEffect(() => {
    let alive = true;
    void Promise.all([getProfile(), getSignatureBlob()]).then(([p, s]) => {
      if (!alive) return;
      const mineProg = store.mine.value != null ? index.programmes[store.mine.value] : undefined;
      setName(p?.name || store.studentName.value || '');
      setEnrollmentNo(p?.enrollmentNo || '');
      setProgramme(p?.programme || mineProg?.n || '');
      setSemester(p?.semester || '');
      setRegionalCentre(p?.regionalCentre || findRcForLsc(p?.centre || '')?.label || '');
      setCentre(p?.centre || '');
      setDefaultDate(p?.defaultSubmissionDate || '');
      if (s) {
        setSigBlob(s);
        setSigTab('upload');
      }
      setLoaded(true);
    });
    return () => { alive = false; };
  }, []);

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
      showToast('Signature cleaned');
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
      setSigBlob(await cleanSignatureBlob(src, lvl));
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
    drawingRef.current = false;
    lastPtRef.current = null;
  };

  const clearCanvas = () => {
    const c = canvasRef.current;
    if (!c) return;
    c.getContext('2d')?.clearRect(0, 0, c.width, c.height);
    setHasDrawn(false);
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
      store.setStudentName(next.name);
      showToast('Profile saved');
      onNavigate('/settings');
    } catch {
      showToast('Could not save profile');
    } finally {
      setSaving(false);
    }
  };

  const initials = (name.trim() || 'S')
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('');

  return (
    <div class="stack-md profile-page-wrap">
      <div>
        <p class="t-kicker">Account</p>
        <h1 class="t-title">Student Profile</h1>
      </div>

      {/* Live Identity Preview Card */}
      <section class="profile-hero-card panel-swap">
        <span class="profile-avatar" aria-hidden="true">{initials}</span>
        <div style={{ minWidth: 0, flex: 1 }}>
          <b style={{ display: 'block', fontSize: '1.06rem', color: 'var(--ink-primary)' }} class="trunc-1">
            {name.trim() || 'Your Name'}
          </b>
          <span class="t-sub trunc-1" style={{ display: 'block', marginTop: '2px' }}>
            {enrollmentNo.trim().toUpperCase() || 'Enrollment number not set'}
            {semester ? ` · ${semester}` : ''}
          </span>
        </div>
        <Stamp variant={sigBlob || hasDrawn ? 'ok' : 'warn'}>
          {sigBlob || hasDrawn ? 'Sig Ready' : 'No Sig'}
        </Stamp>
      </section>

      {!loaded ? (
        <p class="t-sub">Loading profile…</p>
      ) : (
        <div class="stack-md">
          <section class="soft-card stack-sm">
            <p class="t-kicker">Student Details</p>
            <div class="studio-row-2">
              <label class="studio-field">
                <span class="studio-label">Full Name</span>
                <input
                  type="text"
                  class="studio-input"
                  value={name}
                  placeholder="e.g. ANANYA NAIR"
                  onInput={(e) => setName((e.target as HTMLInputElement).value)}
                />
              </label>
              <label class="studio-field">
                <span class="studio-label">Enrollment Number</span>
                <input
                  type="text"
                  class="studio-input"
                  value={enrollmentNo}
                  placeholder="e.g. 24XBA01048"
                  onInput={(e) => setEnrollmentNo((e.target as HTMLInputElement).value.toUpperCase())}
                />
              </label>
            </div>

            <div class="studio-row-2">
              <SearchSelect
                label="Programme"
                value={programme}
                placeholder="Search programme…"
                options={progOptions}
                allowCustom
                onChange={setProgramme}
              />
              <SearchSelect
                label="Semester"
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
                placeholder="Select RC…"
                options={RC_OPTIONS}
                allowCustom={false}
                onChange={(nextRc) => {
                  setRegionalCentre(nextRc);
                  const allowed = getLscOptionsForRc(nextRc);
                  if (centre && !allowed.some((o) => o.label.toLowerCase() === centre.toLowerCase())) setCentre('');
                }}
              />
              <SearchSelect
                label="Learner Support Centre (LSC)"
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
          </section>

          <section class="soft-card stack-sm">
            <div class="row-between">
              <p class="t-kicker" style={{ margin: 0 }}>Signature</p>
              <span class="t-sub" style={{ fontSize: '0.72rem' }}>Saved privately on device</span>
            </div>
            <SegmentedControl<'draw' | 'upload'>
              ariaLabel="Signature method"
              value={sigTab}
              options={[
                { value: 'draw', label: 'Draw', icon: 'edit' },
                { value: 'upload', label: 'Upload', icon: 'image' }
              ]}
              onChange={setSigTab}
            />
            <div class="sig-stage" style={{ marginTop: '4px' }}>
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
                        <img src={sigPreviewUrl} alt="Signature preview" />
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
                          <button type="button" class="btn secondary sm" onClick={() => fileRef.current?.click()}>Replace</button>
                          <button type="button" class="btn ghost sm" onClick={() => { setSigBlob(null); setRawUploadBlob(null); }}>Remove</button>
                        </div>
                      </div>
                    </>
                  ) : (
                    <button
                      type="button"
                      class="btn secondary block"
                      style={{ height: '148px', borderStyle: 'dashed', borderRadius: '14px' }}
                      onClick={() => fileRef.current?.click()}
                    >
                      {cleaning ? 'Cleaning background…' : 'Choose signature photo'}
                    </button>
                  )}
                </div>
              </div>
            </div>
          </section>

          <button type="button" class="btn primary block" disabled={saving} onClick={() => void handleSave()}>
            <Icon name="ok" size="sm" />
            <span>{saving ? 'Saving…' : 'Save Profile'}</span>
          </button>
        </div>
      )}
    </div>
  );
}
