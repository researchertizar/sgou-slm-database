/** Assignment Studio (lazy inside Desk): complete offline-first A4 PDF workspace.
 *  Screen A: Home (profile status, drafts grid, + New Assignment, Try sample draft).
 *  Screen C: 3-Step Editor (Details | Pages | Export) with live auto-save & Reader PDF preview. */
import '../../design/studio.css';

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { SegmentedControl, ToggleSwitch } from '../../components/Controls';
import { FacingSheetsCard } from '../../components/FacingSheetsCard';
import { ExpandableSection } from '../../components/GlassUI';
import { Icon } from '../../components/Icon';
import { SlidingTabs } from '../../components/SlidingTabs';
import { Stamp } from '../../components/Stamp';
import { showToast } from '../../components/Toast';
import type { CatalogueIndex, Doc } from '../../core/types';
import { t } from '../../platform/i18n';
import type { V3Store } from '../../state/store';
import { CameraModal, type CameraCaptureMeta } from './CameraModal';
import { CropSheet } from './CropSheet';
import {
  deleteDraftWithPages,
  deletePageAndBlobs,
  duplicatePageRecord,
  getPageBlob,
  getPagesByIds,
  getProfile,
  getSignatureBlob,
  listDrafts,
  makeId,
  saveDraft,
  savePage,
  savePageBlob,
  savePageWithBlobs
} from './drafts-db';
import {
  createSampleNotebookPage,
  readImageSize,
  splitPdfIntoPageBlobs
} from './enhance';
import { findTemplateByMarksForm, getFacingTemplate } from './facing-templates';
import { PageCompareSheet } from './PageCompareSheet';
import {
  buildAssignmentPdf,
  canSharePdfFile,
  formatExportFilename,
  sharePdfFile,
  triggerPdfDownload
} from './pdf-builder';
import { ProfileSheet } from './ProfileSheet';
import { applyScanPipeline, isFullQuad, SCAN_FILTERS } from './scanner-engine';
import {
  createEmptyProfile,
  DEFAULT_ADJUSTMENTS,
  formatRelativeTime,
  isProfileComplete,
  todayDisplayDate,
  type AssignmentDraft,
  type AssignmentPage,
  type CropQuad,
  type ExportQuality,
  type FacingFormNo,
  type FacingMarks,
  type PageRotation,
  type PdfFitMode,
  type ScanAdjustments,
  type ScanFilterMode,
  type StudentAssignmentProfile,
  type StudioPrefill,
  type StudioStep
} from './types';

function ThumbImage({
  page,
  alt
}: {
  page: AssignmentPage;
  alt: string;
}) {
  const [url, setUrl] = useState('');
  const pipelineKey = `${page.filterMode || 'original'}|${page.adjustments?.brightness || 0},${page.adjustments?.contrast || 0},${page.adjustments?.sharpness || 0}|${page.cropQuad ? page.cropQuad.map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(';') : ''}`;
  useEffect(() => {
    let alive = true;
    let objUrl = '';
    const variant = page.useEnhanced && page.hasEnhancedBlob ? 'enhanced' : 'thumb';
    void getPageBlob(page.id, variant).then(async (b) => {
      const target = b ?? (await getPageBlob(page.id, 'original'));
      if (!alive || !target) return;
      objUrl = URL.createObjectURL(target);
      setUrl(objUrl);
    });
    return () => {
      alive = false;
      if (objUrl) URL.revokeObjectURL(objUrl);
    };
  }, [page.id, page.useEnhanced, page.hasEnhancedBlob, pipelineKey]);

  if (!url) return <span class="t-sub" style={{ fontSize: '0.7rem' }}>…</span>;
  return (
    <img
      src={url}
      alt={alt}
      draggable={false}
      class="page-thumb-img"
      style={{ transform: `rotate(${page.rotation}deg)` }}
    />
  );
}

function SwipeDraftCard({
  draft,
  subtitle,
  statusLabel,
  statusVariant,
  meta,
  openLabel,
  dupLabel,
  delLabel,
  isOpen,
  onToggleOpen,
  onOpen,
  onDuplicate,
  onDelete
}: {
  draft: AssignmentDraft;
  subtitle: string;
  statusLabel: string;
  statusVariant: 'ok' | 'warn';
  meta: string;
  openLabel: string;
  dupLabel: string;
  delLabel: string;
  isOpen: boolean;
  onToggleOpen: (open: boolean) => void;
  onOpen: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
}) {
  const [dragX, setDragX] = useState(0);
  const [swiping, setSwiping] = useState(false);
  const dragXRef = useRef(0);
  const startRef = useRef<{ x: number; y: number; base: number; id: number; moved: boolean } | null>(null);
  const suppressClickRef = useRef(false);
  const TRAY = 140;

  const currentX = swiping ? dragX : (isOpen ? -TRAY : 0);

  const onDown = (e: PointerEvent) => {
    if ((e.target as HTMLElement).closest('button.swipe-act-btn, .swipe-desk-acts button')) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    suppressClickRef.current = false;
    const base = isOpen ? -TRAY : 0;
    dragXRef.current = base;
    startRef.current = { x: e.clientX, y: e.clientY, base, id: e.pointerId, moved: false };
    setDragX(base);
  };

  const onMove = (e: PointerEvent) => {
    const s = startRef.current;
    if (!s || e.pointerId !== s.id) return;
    const dx = e.clientX - s.x;
    const dy = e.clientY - s.y;
    if (!s.moved) {
      if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) {
        startRef.current = null;
        return;
      }
      if (Math.abs(dx) < 8) return;
      s.moved = true;
      suppressClickRef.current = true;
      setSwiping(true);
      try { (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId); } catch {}
    }
    const next = Math.max(-TRAY - 16, Math.min(12, s.base + dx));
    dragXRef.current = next;
    setDragX(next);
  };

  const onUp = () => {
    const s = startRef.current;
    if (!s) return;
    startRef.current = null;
    if (!s.moved) return;
    setSwiping(false);
    const openNext = dragXRef.current < -TRAY * 0.35;
    onToggleOpen(openNext);
    const target = openNext ? -TRAY : 0;
    dragXRef.current = target;
    setDragX(target);
  };

  return (
    <div class="swipe-card-wrap">
      <div class="swipe-actions-tray" aria-hidden={!isOpen}>
        <button type="button" class="swipe-act-btn dup" onClick={onDuplicate} aria-label={`${dupLabel} ${draft.courseTitle || 'assignment'}`}>
          <Icon name="copy" size="xs" />
          <span>{dupLabel}</span>
        </button>
        <button type="button" class="swipe-act-btn del" onClick={onDelete} aria-label={`${delLabel} ${draft.courseTitle || 'assignment'}`}>
          <Icon name="trash" size="xs" />
          <span>{delLabel}</span>
        </button>
      </div>
      <div
        class={`swipe-front${swiping ? ' is-swiping' : ''}`}
        style={{ transform: `translate3d(${currentX}px, 0, 0)` }}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
      >
        <button
          type="button"
          class="studio-draft-hit"
          aria-label={`${openLabel} ${draft.courseTitle || 'Untitled Assignment'}`}
          onClick={(e) => {
            e.stopPropagation();
            if (suppressClickRef.current) { suppressClickRef.current = false; return; }
            if (isOpen) { onToggleOpen(false); return; }
            onOpen();
          }}
        >
          <span class="studio-draft-title trunc-1">{draft.courseTitle || 'Untitled Assignment'}</span>
          <span class="studio-draft-sub trunc-1">{subtitle}</span>
          <div class="studio-draft-foot">
            <Stamp variant={statusVariant}>{statusLabel}</Stamp>
            <span class="t-sub" style={{ fontSize: '0.72rem' }}>{meta}</span>
          </div>
        </button>
        <div class="swipe-desk-acts">
          <button type="button" class="icon-btn sm-ic" aria-label={`${dupLabel} ${draft.courseTitle || 'assignment'}`} onClick={(e) => { e.stopPropagation(); onDuplicate(); }}>
            <Icon name="copy" size="xs" />
          </button>
          <button type="button" class="icon-btn sm-ic" aria-label={`${delLabel} ${draft.courseTitle || 'assignment'}`} onClick={(e) => { e.stopPropagation(); onDelete(); }}>
            <Icon name="trash" size="xs" />
          </button>
        </div>
        <span class="swipe-hint-chev" aria-hidden="true"><Icon name="chev" size="sm" /></span>
      </div>
    </div>
  );
}

export function StudioHome({
  index,
  store,
  initialDraftId,
  prefill,
  onClearPrefill,
  onNavigate,
  onOpenDoc,
  onDownload,
  onPreviewPdf
}: {
  index: CatalogueIndex;
  store: V3Store;
  initialDraftId?: string;
  prefill?: StudioPrefill | null;
  onClearPrefill?: () => void;
  onNavigate: (href: string, replace?: boolean) => void;
  onOpenDoc?: (doc: Doc) => void;
  onDownload?: (doc: Doc) => void;
  onPreviewPdf?: (info: { bytes: Uint8Array; filename: string }) => void;
}) {
  const lang = store.lang.value;
  const mineProg = store.mine.value != null ? index.programmes[store.mine.value] : undefined;
  const defaultSem = mineProg ? `Semester ${store.getSemester(mineProg.index, mineProg.semNums[0] ?? 1)}` : '';

  const [loaded, setLoaded] = useState(false);
  const [profile, setProfile] = useState<StudentAssignmentProfile>(() => createEmptyProfile(mineProg?.n ?? '', defaultSem));
  const [sigBlob, setSigBlob] = useState<Blob | null>(null);
  const [drafts, setDrafts] = useState<AssignmentDraft[]>([]);
  const [activeId, setActiveId] = useState<string | null>(initialDraftId ?? null);
  const [pagesById, setPagesById] = useState<Record<string, AssignmentPage>>({});
  const [step, setStep] = useState<StudioStep>('details');
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [courseQuery, setCourseQuery] = useState('');
  const [courseFocus, setCourseFocus] = useState(false);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [showProfile, setShowProfile] = useState(false);
  const [showCamera, setShowCamera] = useState(false);
  const [comparePageId, setComparePageId] = useState<string | null>(null);
  const [cropPageId, setCropPageId] = useState<string | null>(null);
  const [enhancingMap, setEnhancingMap] = useState<Record<string, boolean>>({});
  const [bulkProgress, setBulkProgress] = useState<string>('');
  const [building, setBuilding] = useState(false);
  const [buildMsg, setBuildMsg] = useState('');
  const [filenameDraft, setFilenameDraft] = useState('');
  const [dragIdx, setDragIdx] = useState<number | null>(null);

  const photoInputRef = useRef<HTMLInputElement>(null);
  const cameraFallbackRef = useRef<HTMLInputElement>(null);
  const pdfInputRef = useRef<HTMLInputElement>(null);
  const saveTimerRef = useRef<number | null>(null);
  const latestDraftRef = useRef<AssignmentDraft | null>(null);
  const pendingPrefillHandled = useRef(false);
  const [dropIdx, setDropIdx] = useState<number | null>(null);
  const [dragOffset, setDragOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const dragStateRef = useRef<{
    pointerId: number;
    from: number;
    over: number;
    startX: number;
    startY: number;
    active: boolean;
    didMove: boolean;
    timer: number | null;
  } | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const movePageRef = useRef<(from: number, to: number) => void>(() => {});
  const suppressClickRef = useRef(false);
  const flipRectsRef = useRef<Record<string, DOMRect>>({});
  const dragSlotRectsRef = useRef<DOMRect[]>([]);
  const [dragSlotShift, setDragSlotShift] = useState<Record<number, { x: number; y: number }>>({});

  const profileOk = isProfileComplete(profile, Boolean(sigBlob));
  const activeDraft = useMemo(() => drafts.find((d) => d.id === activeId) ?? null, [drafts, activeId]);
  const shareSupported = useMemo(() => canSharePdfFile(), []);

  // Load local profile, signature, and drafts on mount
  useEffect(() => {
    let alive = true;
    void Promise.all([getProfile(), getSignatureBlob(), listDrafts()]).then(async ([p, s, ds]) => {
      if (!alive) return;
      if (p) setProfile(p);
      setSigBlob(s);
      setDrafts(ds);
      store.setAssignmentDraftCount(ds.length);
      setLoaded(true);

      // If arriving from CourseScreen "ASG" button with prefill
      if (prefill && !pendingPrefillHandled.current) {
        pendingPrefillHandled.current = true;
        onClearPrefill?.();
        const created = createDraftRecord(prefill);
        await saveDraft(created);
        setDrafts([created, ...ds]);
        store.setAssignmentDraftCount(ds.length + 1);
        setActiveId(created.id);
        setStep('details');
        onNavigate(`/desk/assignments/${encodeURIComponent(created.id)}`, true);
      } else if (initialDraftId) {
        const hit = ds.find((d) => d.id === initialDraftId);
        if (hit) setActiveId(hit.id);
      }
    });
    return () => { alive = false; };
  }, []);

  // Sync URL draft ID when navigating
  useEffect(() => {
    if (!loaded) return;
    setActiveId(initialDraftId ?? null);
  }, [initialDraftId, loaded]);

  // Load page metadata whenever active draft changes
  useEffect(() => {
    if (!activeDraft) {
      setPagesById({});
      return;
    }
    setFilenameDraft(formatExportFilename(activeDraft));
    let alive = true;
    void getPagesByIds(activeDraft.pageOrder).then((map) => {
      if (alive) setPagesById(map);
    });
    return () => { alive = false; };
  }, [activeDraft?.id]);

  // Close menus on outside click
  useEffect(() => {
    if (!openMenuId) return;
    const onDocClick = () => setOpenMenuId(null);
    window.addEventListener('click', onDocClick);
    return () => window.removeEventListener('click', onDocClick);
  }, [openMenuId]);

  // Flush any pending draft save immediately when leaving tab / switching apps
  useEffect(() => {
    const flush = () => {
      if (saveTimerRef.current) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      if (latestDraftRef.current) {
        void saveDraft(latestDraftRef.current);
      }
    };
    const onVis = () => { if (document.visibilityState === 'hidden') flush(); };
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('pagehide', flush);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('pagehide', flush);
      flush();
    };
  }, []);

  const createDraftRecord = (pf?: StudioPrefill | null): AssignmentDraft => {
    let defaultWm = true;
    try {
      const saved = window.localStorage.getItem('sgou.studio.watermark');
      if (saved === '0') defaultWm = false;
    } catch {}
    return {
      id: makeId('asg'),
      templateId: 'form-1-15m',
      courseCode: (pf?.courseCode ?? '').toUpperCase(),
      courseTitle: pf?.courseTitle ?? '',
      setLabel: 'Set - 1 Descriptive (15m · 6 Credit)',
      submissionDate: profile.defaultSubmissionDate || todayDisplayDate(),
      includeTopicCover: true,
      topicPrompt: '',
      extraFields: {},
      exportQuality: 'balanced',
      includeWatermark: defaultWm,
      pageOrder: [],
      updatedAt: Date.now()
    };
  };

  const persistDraftUpdate = (next: AssignmentDraft) => {
    latestDraftRef.current = next;
    setDrafts((prev) => prev.map((d) => (d.id === next.id ? next : d)));
    setSaveState('saving');
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => {
      saveTimerRef.current = null;
      void saveDraft(next).then(() => setSaveState('saved'));
    }, 180);
  };

  const patchActive = (patch: Partial<AssignmentDraft>) => {
    if (!activeDraft) return;
    const next: AssignmentDraft = { ...activeDraft, ...patch, updatedAt: Date.now() };
    persistDraftUpdate(next);
    if ('courseCode' in patch || 'courseTitle' in patch || 'setLabel' in patch) {
      setFilenameDraft(formatExportFilename(next));
    }
  };

  const createNewDraft = async () => {
    const d = createDraftRecord();
    await saveDraft(d);
    const nextList = [d, ...drafts];
    setDrafts(nextList);
    store.setAssignmentDraftCount(nextList.length);
    setStep('details');
    setActiveId(d.id);
    onNavigate(`/desk/assignments/${encodeURIComponent(d.id)}`);
  };

  const loadSampleDraft = async () => {
    showToast('Creating sample draft…');
    const id = makeId('asg');
    const p1Data = await createSampleNotebookPage(1, 'Digital Marketing');
    const p2Data = await createSampleNotebookPage(2, 'Digital Marketing');
    const p1: AssignmentPage = {
      id: makeId('pg'),
      kind: 'image',
      sourceFileName: 'sample-notebook-1.jpg',
      rotation: 0,
      width: p1Data.width,
      height: p1Data.height,
      useEnhanced: false,
      hasEnhancedBlob: false,
      createdAt: Date.now()
    };
    const p2: AssignmentPage = {
      id: makeId('pg'),
      kind: 'image',
      sourceFileName: 'sample-notebook-2.jpg',
      rotation: 0,
      width: p2Data.width,
      height: p2Data.height,
      useEnhanced: false,
      hasEnhancedBlob: false,
      createdAt: Date.now() + 1
    };
    await savePageWithBlobs(p1, p1Data.blob, p1Data.thumb);
    await savePageWithBlobs(p2, p2Data.blob, p2Data.thumb);

    const sample: AssignmentDraft = {
      id,
      templateId: 'form-1-15m',
      courseCode: 'B21CA22DE',
      courseTitle: 'DIGITAL MARKETING',
      setLabel: 'Set - 1 Descriptive (15m · 6 Credit)',
      submissionDate: todayDisplayDate(),
      includeTopicCover: true,
      topicPrompt: '1. Define Digital Marketing and explain its core channels with examples.\n2. Discuss key performance metrics used to evaluate an online campaign.',
      extraFields: {},
      exportQuality: 'balanced',
      pageOrder: [p1.id, p2.id],
      updatedAt: Date.now()
    };
    await saveDraft(sample);
    const nextList = [sample, ...drafts];
    setDrafts(nextList);
    setPagesById({ [p1.id]: p1, [p2.id]: p2 });
    store.setAssignmentDraftCount(nextList.length);
    setActiveId(sample.id);
    setStep('pages');
    onNavigate(`/desk/assignments/${encodeURIComponent(sample.id)}`);
    showToast('Sample draft ready — try Enhance or Preview PDF');
  };

  const deleteDraft = async (d: AssignmentDraft) => {
    const prevList = drafts;
    const nextList = drafts.filter((x) => x.id !== d.id);
    setDrafts(nextList);
    store.setAssignmentDraftCount(nextList.length);
    let undone = false;
    showToast('Draft removed', {
      actionLabel: 'Undo',
      durationMs: 5000,
      onAction: () => {
        undone = true;
        setDrafts(prevList);
        store.setAssignmentDraftCount(prevList.length);
      }
    });
    window.setTimeout(() => {
      if (!undone) void deleteDraftWithPages(d.id, d.pageOrder);
    }, 5200);
  };

  const duplicateDraft = async (d: AssignmentDraft) => {
    const copyId = makeId('asg');
    const newOrder: string[] = [];
    const oldPages = await getPagesByIds(d.pageOrder);
    for (const pid of d.pageOrder) {
      const p = oldPages[pid];
      if (!p) continue;
      const cloned = await duplicatePageRecord(p, makeId('pg'));
      if (cloned) newOrder.push(cloned.id);
    }
    const copy: AssignmentDraft = {
      ...d,
      id: copyId,
      courseTitle: `${d.courseTitle || 'Untitled'} (Copy)`,
      pageOrder: newOrder,
      updatedAt: Date.now()
    };
    await saveDraft(copy);
    const next = [copy, ...drafts];
    setDrafts(next);
    store.setAssignmentDraftCount(next.length);
    showToast('Draft duplicated');
  };

  // Add image blob(s) to active draft (uses latestDraftRef so rapid batch camera snaps never drop pages!)
  const addImageBlobs = async (items: Array<{ blob: Blob; name: string; meta?: CameraCaptureMeta }>) => {
    const baseDraft = latestDraftRef.current ?? activeDraft;
    if (!baseDraft || !items.length) return;
    const addedPages: AssignmentPage[] = [];
    for (const it of items) {
      try {
        const { width, height, thumb } = await readImageSize(it.blob);
        const pg: AssignmentPage = {
          id: makeId('pg'),
          kind: 'image',
          sourceFileName: it.name,
          rotation: 0,
          width,
          height,
          useEnhanced: false,
          hasEnhancedBlob: false,
          filterMode: it.meta?.filterMode ?? 'original',
          cropQuad: it.meta?.cropQuad,
          createdAt: Date.now()
        };
        await savePageWithBlobs(pg, it.blob, thumb);
        addedPages.push(pg);
      } catch {
        showToast(`Skipped ${it.name} (unsupported image)`);
      }
    }
    if (!addedPages.length) return;
    setPagesById((prev) => {
      const next = { ...prev };
      for (const p of addedPages) next[p.id] = p;
      return next;
    });
    const cur = latestDraftRef.current ?? baseDraft;
    const nextOrder = [...cur.pageOrder, ...addedPages.map((p) => p.id)];
    patchActive({ pageOrder: nextOrder });
    // Non-destructively apply live camera quad / selected filter while keeping raw photo untouched
    for (let i = 0; i < addedPages.length; i++) {
      const meta = items[i]?.meta;
      const pg = addedPages[i]!;
      if (meta && (meta.filterMode !== 'original' || (meta.cropQuad && meta.cropQuad.length === 4))) {
        void applyPagePipeline(pg.id, { filterMode: meta.filterMode, cropQuad: meta.cropQuad }, pg);
      }
    }
    showToast(`Added ${addedPages.length} page${addedPages.length > 1 ? 's' : ''}`);
  };

  const handleImportPdf = async (file: File | undefined) => {
    if (!file || !activeDraft) return;
    showToast(`Importing ${file.name}…`);
    try {
      const extracted = await splitPdfIntoPageBlobs(file, (done, total) => {
        setBulkProgress(`Importing PDF ${done}/${total}…`);
      });
      const added: AssignmentPage[] = [];
      for (const ex of extracted) {
        const pg: AssignmentPage = {
          id: makeId('pg'),
          kind: 'pdf-page',
          sourceFileName: ex.name,
          rotation: 0,
          width: ex.width,
          height: ex.height,
          useEnhanced: false,
          hasEnhancedBlob: false,
          createdAt: Date.now()
        };
        await savePageWithBlobs(pg, ex.blob, ex.thumb);
        added.push(pg);
      }
      setPagesById((prev) => {
        const next = { ...prev };
        for (const p of added) next[p.id] = p;
        return next;
      });
      patchActive({ pageOrder: [...activeDraft.pageOrder, ...added.map((p) => p.id)] });
      showToast(`Imported ${added.length} PDF page${added.length > 1 ? 's' : ''}`);
    } catch {
      showToast('Couldn’t read this PDF (password-protected or damaged)');
    } finally {
      setBulkProgress('');
    }
  };

  const rotatePage = async (pageId: string, delta: 90 | -90) => {
    const pg = pagesById[pageId];
    if (!pg) return;
    const nextRot = (((pg.rotation + delta) % 360) + 360) % 360 as PageRotation;
    const updated: AssignmentPage = { ...pg, rotation: nextRot };
    setPagesById((prev) => ({ ...prev, [pageId]: updated }));
    await savePage(updated);
  };

  const applyPagePipeline = async (
    pageId: string,
    opts: { filterMode: ScanFilterMode; adjustments?: ScanAdjustments; cropQuad?: CropQuad },
    pageRecord?: AssignmentPage
  ) => {
    const pg = pageRecord ?? pagesById[pageId];
    if (!pg) return;
    const adj = opts.adjustments ?? pg.adjustments ?? { ...DEFAULT_ADJUSTMENTS };
    const quad = opts.cropQuad ?? pg.cropQuad;
    const isPlain =
      opts.filterMode === 'original' &&
      isFullQuad(quad) &&
      adj.brightness === 0 &&
      adj.contrast === 0 &&
      adj.sharpness === 0;

    if (isPlain) {
      const reverted: AssignmentPage = {
        ...pg,
        useEnhanced: false,
        filterMode: 'original',
        adjustments: { ...DEFAULT_ADJUSTMENTS },
        cropQuad: quad
      };
      setPagesById((prev) => ({ ...prev, [pageId]: reverted }));
      await savePage(reverted);
      return;
    }

    setEnhancingMap((prev) => ({ ...prev, [pageId]: true }));
    try {
      const orig = await getPageBlob(pageId, 'original');
      if (!orig) return;
      const outBlob = await applyScanPipeline(orig, {
        filterMode: opts.filterMode,
        adjustments: adj,
        cropQuad: quad
      });
      await savePageBlob(pageId, 'enhanced', outBlob);
      const updated: AssignmentPage = {
        ...pg,
        hasEnhancedBlob: true,
        useEnhanced: true,
        filterMode: opts.filterMode,
        adjustments: adj,
        cropQuad: quad
      };
      setPagesById((prev) => ({ ...prev, [pageId]: updated }));
      await savePage(updated);
    } catch {
      showToast('Scan processing failed for this page');
    } finally {
      setEnhancingMap((prev) => ({ ...prev, [pageId]: false }));
    }
  };

  const setPageEnhanced = async (pageId: string, wantEnhanced: boolean) => {
    const pg = pagesById[pageId];
    if (!pg) return;
    if (!wantEnhanced) {
      await applyPagePipeline(pageId, { filterMode: 'original', adjustments: { ...DEFAULT_ADJUSTMENTS } });
      return;
    }
    await applyPagePipeline(pageId, { filterMode: pg.filterMode && pg.filterMode !== 'original' ? pg.filterMode : 'magic' });
  };

  const applyFilterToAll = async (filterMode: ScanFilterMode, adjustments: ScanAdjustments) => {
    if (!activeDraft) return;
    const ids = activeDraft.pageOrder.filter((id) => Boolean(pagesById[id]));
    for (let i = 0; i < ids.length; i++) {
      setBulkProgress(`Applying ${filterMode} ${i + 1}/${ids.length}…`);
      await applyPagePipeline(ids[i]!, { filterMode, adjustments });
    }
    setBulkProgress('');
    showToast(`Applied ${SCAN_FILTERS.find((f) => f.id === filterMode)?.label ?? filterMode} to all ${ids.length} pages`);
  };

  const toggleAllEnhanced = async () => {
    if (!activeDraft) return;
    const ids = activeDraft.pageOrder.filter((id) => Boolean(pagesById[id]));
    const allEnh = ids.length > 0 && ids.every((id) => pagesById[id]?.useEnhanced);
    if (allEnh) {
      for (const id of ids) await applyPagePipeline(id, { filterMode: 'original', adjustments: { ...DEFAULT_ADJUSTMENTS } });
      showToast('Reverted all pages to original');
      return;
    }
    await applyFilterToAll('magic', { ...DEFAULT_ADJUSTMENTS });
  };

  const captureFlipRects = () => {
    const grid = gridRef.current;
    if (!grid) return;
    const rects: Record<string, DOMRect> = {};
    grid.querySelectorAll<HTMLElement>('[data-page-id]').forEach((el) => {
      const id = el.dataset.pageId;
      if (id) rects[id] = el.getBoundingClientRect();
    });
    flipRectsRef.current = rects;
  };

  const movePage = (from: number, to: number) => {
    if (!activeDraft || from === to || to < 0 || to >= activeDraft.pageOrder.length) return;
    captureFlipRects();
    const order = [...activeDraft.pageOrder];
    const [moved] = order.splice(from, 1);
    order.splice(to, 0, moved!);
    patchActive({ pageOrder: order });
  };
  movePageRef.current = movePage;

  // FLIP glide animation for ANY page reorder (Move earlier/later, arrows, drop settle)
  useLayoutEffect(() => {
    const prev = flipRectsRef.current;
    const grid = gridRef.current;
    if (!grid || !Object.keys(prev).length) return;
    flipRectsRef.current = {};
    grid.querySelectorAll<HTMLElement>('[data-page-id]').forEach((el) => {
      const id = el.dataset.pageId;
      const oldRect = id ? prev[id] : undefined;
      if (!oldRect) return;
      const newRect = el.getBoundingClientRect();
      const dx = oldRect.left - newRect.left;
      const dy = oldRect.top - newRect.top;
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
      el.style.transition = 'none';
      el.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
      requestAnimationFrame(() => {
        el.style.transition = 'transform 340ms cubic-bezier(0.22, 1.24, 0.36, 1)';
        el.style.transform = '';
      });
    });
  }, [activeDraft?.pageOrder.join(',')]);

  // Rock-solid unified Mouse + Touch Pointer Drag-to-Reorder Engine
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const ds = dragStateRef.current;
      if (!ds || e.pointerId !== ds.pointerId) return;
      const dx = e.clientX - ds.startX;
      const dy = e.clientY - ds.startY;
      const dist = Math.hypot(dx, dy);

      if (!ds.active) {
        // LONG-PRESS ONLY: moving > 8px in ANY direction before the hold timer fires
        // cancels drag cleanly so vertical, horizontal, and diagonal scrolling ALWAYS win!
        if (dist > 8 && ds.timer) {
          window.clearTimeout(ds.timer);
          ds.timer = null;
          dragStateRef.current = null;
        }
        return;
      }

      e.preventDefault();
      ds.didMove = true;
      setDragOffset({ x: dx, y: dy });

      // Detect hovered slot using fixed start-of-drag rects (exact hit first, then nearest slot center!)
      // Handles vertical dragging smoothly even across row gaps or slightly past row 1 / last row!
      const rects = dragSlotRectsRef.current;
      if (!rects.length) return;
      let targetIdx = -1;
      for (let i = 0; i < rects.length; i++) {
        const r = rects[i]!;
        if (e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) {
          targetIdx = i;
          break;
        }
      }
      if (targetIdx === -1) {
        let bestDist = Infinity;
        for (let i = 0; i < rects.length; i++) {
          const r = rects[i]!;
          const cx = r.left + r.width * 0.5;
          const cy = r.top + r.height * 0.5;
          const d = Math.hypot(e.clientX - cx, e.clientY - cy);
          if (d < bestDist) {
            bestDist = d;
            targetIdx = i;
          }
        }
      }
      if (targetIdx !== -1 && targetIdx !== ds.over) {
        ds.over = targetIdx;
        setDropIdx(targetIdx);
        const shifts: Record<number, { x: number; y: number }> = {};
        if (targetIdx > ds.from) {
          for (let k = ds.from + 1; k <= targetIdx; k++) {
            shifts[k] = { x: rects[k - 1]!.left - rects[k]!.left, y: rects[k - 1]!.top - rects[k]!.top };
          }
        } else if (targetIdx < ds.from) {
          for (let k = targetIdx; k < ds.from; k++) {
            shifts[k] = { x: rects[k + 1]!.left - rects[k]!.left, y: rects[k + 1]!.top - rects[k]!.top };
          }
        }
        setDragSlotShift(shifts);
      }
    };

    const finishDrag = (e: PointerEvent) => {
      const ds = dragStateRef.current;
      if (!ds || e.pointerId !== ds.pointerId) return;
      if (ds.timer) window.clearTimeout(ds.timer);
      if (ds.active) {
        if (ds.didMove) {
          suppressClickRef.current = true;
          window.setTimeout(() => { suppressClickRef.current = false; }, 120);
        }
        if (ds.over !== ds.from) {
          movePageRef.current(ds.from, ds.over);
        }
      }
      dragStateRef.current = null;
      dragSlotRectsRef.current = [];
      setDragIdx(null);
      setDropIdx(null);
      setDragOffset({ x: 0, y: 0 });
      setDragSlotShift({});
    };

    window.addEventListener('pointermove', onMove, { passive: false });
    window.addEventListener('pointerup', finishDrag);
    window.addEventListener('pointercancel', finishDrag);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', finishDrag);
      window.removeEventListener('pointercancel', finishDrag);
    };
  }, []);

  const startCardDrag = (e: PointerEvent, idx: number) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    if ((e.target as HTMLElement).closest('button.page-act-btn, .studio-menu')) return;
    if (dragStateRef.current?.timer) window.clearTimeout(dragStateRef.current.timer);
    const state = {
      pointerId: e.pointerId,
      from: idx,
      over: idx,
      startX: e.clientX,
      startY: e.clientY,
      active: false,
      didMove: false,
      timer: null as number | null
    };
    // Unified 320ms long-press activation for BOTH touch and mouse
    state.timer = window.setTimeout(() => {
      if (dragStateRef.current !== state) return;
      state.active = true;
      state.didMove = true;
      if (gridRef.current) {
        dragSlotRectsRef.current = Array.from(
          gridRef.current.querySelectorAll<HTMLElement>('[data-page-idx]')
        ).map((c) => c.getBoundingClientRect());
      }
      setDragIdx(idx);
      setDropIdx(idx);
      navigator.vibrate?.(18);
    }, 320);
    dragStateRef.current = state;
  };

  const duplicatePage = async (pageId: string) => {
    if (!activeDraft) return;
    const pg = pagesById[pageId];
    if (!pg) return;
    const cloned = await duplicatePageRecord(pg, makeId('pg'));
    if (!cloned) return;
    const idx = activeDraft.pageOrder.indexOf(pageId);
    const order = [...activeDraft.pageOrder];
    order.splice(idx + 1, 0, cloned.id);
    setPagesById((prev) => ({ ...prev, [cloned.id]: cloned }));
    patchActive({ pageOrder: order });
    showToast('Page duplicated');
  };

  const removePage = (pageId: string) => {
    if (!activeDraft) return;
    const prevOrder = activeDraft.pageOrder;
    const nextOrder = prevOrder.filter((id) => id !== pageId);
    patchActive({ pageOrder: nextOrder });
    let undone = false;
    showToast('Page removed', {
      actionLabel: 'Undo',
      durationMs: 5000,
      onAction: () => {
        undone = true;
        patchActive({ pageOrder: prevOrder });
      }
    });
    window.setTimeout(() => {
      if (!undone) void deletePageAndBlobs(pageId);
    }, 5200);
  };

  const runExport = async (mode: 'download' | 'preview' | 'share') => {
    if (!activeDraft || building) return;
    setBuilding(true);
    setBuildMsg('Preparing PDF…');
    try {
      const built = await buildAssignmentPdf(activeDraft, profile, pagesById, (m) => setBuildMsg(m));
      const cleanName = (filenameDraft.trim() || built.filename).replace(/[\\/:*?"<>|]/g, '');
      const finalName = cleanName.toLowerCase().endsWith('.pdf') ? cleanName : `${cleanName}.pdf`;
      const sizeMb = (built.blob.size / (1024 * 1024)).toFixed(2);

      if (mode === 'preview' && onPreviewPdf) {
        onPreviewPdf({ bytes: built.bytes, filename: finalName });
      } else if (mode === 'share') {
        const ok = await sharePdfFile(built.blob, finalName);
        if (!ok) {
          triggerPdfDownload(built.blob, finalName);
          showToast(`Saved ${finalName} (${sizeMb} MB)`);
        }
      } else {
        triggerPdfDownload(built.blob, finalName);
        showToast(`Downloaded ${finalName} (${sizeMb} MB)`);
      }
    } catch {
      showToast('Could not generate PDF');
    } finally {
      setBuilding(false);
      setBuildMsg('');
    }
  };

  // Course search matches from SGOU catalogue
  const courseMatches = useMemo(() => {
    const q = courseQuery.trim().toLowerCase();
    if (q.length < 2) return [];
    return index.subjects
      .filter((s) => s.code.toLowerCase().includes(q) || s.name.toLowerCase().includes(q))
      .slice(0, 6);
  }, [courseQuery, index]);

  if (!loaded) {
    return <p class="t-sub" style={{ paddingTop: '12px' }}>Loading Assignment Studio…</p>;
  }

  // ===== SCREEN C: 3-STEP EDITOR =====
  if (activeDraft) {
    const tpl = getFacingTemplate(activeDraft.templateId);
    const orderedPages = activeDraft.pageOrder.map((id) => pagesById[id]).filter((p): p is AssignmentPage => Boolean(p));
    const enhancedCount = orderedPages.filter((p) => p.useEnhanced).length;
    const allEnhanced = orderedPages.length > 0 && enhancedCount === orderedPages.length;
    const pageOffset = activeDraft.includeTopicCover ? 2 : 1;
    const totalPdfPages = pageOffset + orderedPages.length;
    const comparePage = comparePageId ? pagesById[comparePageId] : undefined;
    const compareIdx = comparePageId ? activeDraft.pageOrder.indexOf(comparePageId) : -1;

    return (
      <div class="studio-wrap panel-swap">
        {/* Compact Header with contextual primary action on TOP */}
        <div class="studio-bar">
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0, flex: 1 }}>
            <button
              type="button"
              class="circle-btn"
              onClick={() => onNavigate('/desk/assignments')}
              aria-label="Back to Assignment Studio"
            >
              <Icon name="back" size="sm" />
            </button>
            <div style={{ minWidth: 0 }}>
              <p class="t-kicker">{activeDraft.courseCode || 'Draft'} · {saveState === 'saving' ? t('Saving…', lang) : t('Saved', lang)}</p>
              <h1 class="t-head trunc-1">{activeDraft.courseTitle || 'Untitled Assignment'}</h1>
            </div>
          </div>
          {step === 'details' && (
            <button type="button" class="btn primary sm" style={{ flex: 'none' }} onClick={() => setStep('pages')}>
              <span>Next</span>
              <Icon name="arrow" size="xs" />
            </button>
          )}
          {step === 'pages' && (
            <button type="button" class="btn primary sm" style={{ flex: 'none' }} onClick={() => setStep('export')}>
              <span>Export</span>
              <Icon name="arrow" size="xs" />
            </button>
          )}
          {step === 'export' && (
            <button type="button" class="btn primary sm" style={{ flex: 'none' }} disabled={building} onClick={() => void runExport('download')}>
              <Icon name="dl" size="xs" />
              <span>{building ? 'Building…' : 'Download'}</span>
            </button>
          )}
        </div>

        {/* Tappable 3-Step Stepper (non-blocking) */}
        <SlidingTabs<StudioStep>
          ariaLabel="Assignment Studio steps"
          fullWidth
          value={step}
          items={[
            { value: 'details', label: t('1 · Details', lang) },
            { value: 'pages', label: `${t('2 · Pages', lang)} (${orderedPages.length})` },
            { value: 'export', label: t('3 · Export', lang) }
          ]}
          onChange={setStep}
        />

        {/* Hidden file inputs */}
        <input
          ref={photoInputRef}
          type="file"
          accept="image/*"
          multiple
          style={{ display: 'none' }}
          onChange={(e) => {
            const files = Array.from((e.target as HTMLInputElement).files ?? []);
            (e.target as HTMLInputElement).value = '';
            void addImageBlobs(files.map((f) => ({ blob: f, name: f.name })));
          }}
        />
        <input
          ref={cameraFallbackRef}
          type="file"
          accept="image/*"
          capture="environment"
          style={{ display: 'none' }}
          onChange={(e) => {
            const f = (e.target as HTMLInputElement).files?.[0];
            (e.target as HTMLInputElement).value = '';
            if (f) void addImageBlobs([{ blob: f, name: f.name }]);
          }}
        />
        <input
          ref={pdfInputRef}
          type="file"
          accept="application/pdf"
          style={{ display: 'none' }}
          onChange={(e) => {
            const f = (e.target as HTMLInputElement).files?.[0];
            (e.target as HTMLInputElement).value = '';
            void handleImportPdf(f);
          }}
        />

        {/* STEP 1: DETAILS */}
        {step === 'details' && (
          <div class="stack-md panel-swap">
            <section class="soft-card stack-sm">
              <div class="row-between">
                <p class="t-kicker" style={{ margin: 0 }}>{t('1 · Facing Sheet', lang)}</p>
                <Stamp variant="ok">Official SGOU</Stamp>
              </div>
              <div class="studio-field">
                <span class="studio-label">Marks · Credits</span>
                <SegmentedControl<'15' | '10' | '5'>
                  ariaLabel="Assignment marks and credits"
                  value={String(tpl.marks) as '15' | '10' | '5'}
                  options={[
                    { value: '15', label: '15m · 6 Cr' },
                    { value: '10', label: '10m · 4 Cr' },
                    { value: '5', label: '5m · 2 Cr' }
                  ]}
                  onChange={(m) => {
                    const nextTpl = findTemplateByMarksForm(Number(m) as FacingMarks, tpl.form);
                    patchActive({ templateId: nextTpl.id, setLabel: nextTpl.defaultSetLabel });
                  }}
                />
              </div>
              <div class="studio-field">
                <span class="studio-label">Assignment Set</span>
                <SegmentedControl<FacingFormNo>
                  ariaLabel="Assignment set"
                  value={tpl.form}
                  options={[
                    { value: 'I', label: 'Set 1 · Desc.' },
                    { value: 'II', label: 'Set 2 · Analytics' }
                  ]}
                  onChange={(f) => {
                    const nextTpl = findTemplateByMarksForm(tpl.marks, f);
                    patchActive({ templateId: nextTpl.id, setLabel: nextTpl.defaultSetLabel });
                  }}
                />
              </div>
              <div class="row-between" style={{ paddingTop: '2px', gap: '8px' }}>
                <span class="t-sub trunc-1" style={{ fontSize: '0.78rem' }}>{tpl.subtitle}</span>
                {onOpenDoc && (
                  <button
                    type="button"
                    class="text-link"
                    style={{ fontSize: '0.76rem', flex: 'none' }}
                    onClick={() =>
                      onOpenDoc({
                        spec: `f|tpl-${tpl.id}`,
                        kind: 'book',
                        title: tpl.label,
                        name: `${tpl.label} (Official SGOU)`,
                        sub: `${tpl.marks} Marks · ${tpl.credits} Credit`,
                        session: '',
                        bad: '',
                        url: tpl.pdfAssetPath,
                        fname: tpl.pdfAssetPath.split('/').pop() || 'facing-sheet.pdf',
                        prog: 'SGOU Official Forms',
                        code: `${tpl.marks}M-${tpl.credits}CR`,
                        lv: 'UG',
                        sem: 0
                      })
                    }
                  >
                    Preview blank <Icon name="book" size="xs" />
                  </button>
                )}
              </div>
            </section>

            <section class="soft-card stack-sm">
              <p class="t-kicker">{t('2 · Course Details', lang)}</p>

              {/* Live SGOU catalogue search picker */}
              <div style={{ position: 'relative' }}>
                <input
                  type="search"
                  class="studio-input"
                  value={courseQuery}
                  placeholder="Search SGOU course code or title…"
                  aria-label="Search course catalogue"
                  onFocus={() => setCourseFocus(true)}
                  onBlur={() => window.setTimeout(() => setCourseFocus(false), 160)}
                  onInput={(e) => setCourseQuery((e.target as HTMLInputElement).value)}
                />
                {courseFocus && courseMatches.length > 0 && (
                  <div class="course-suggest-box" style={{ marginTop: '6px' }}>
                    {courseMatches.map((subj) => (
                      <button
                        key={subj.key}
                        type="button"
                        class="course-suggest-row"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          patchActive({ courseCode: subj.code, courseTitle: subj.name });
                          setCourseQuery('');
                          setCourseFocus(false);
                        }}
                      >
                        <span class="trunc-1" style={{ fontWeight: 600, fontSize: '0.84rem' }}>{subj.name}</span>
                        <Stamp variant="code">{subj.code}</Stamp>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div class="studio-row-2">
                <label class="studio-field">
                  <span class="studio-label">Course Code *</span>
                  <input
                    type="text"
                    class="studio-input"
                    value={activeDraft.courseCode}
                    placeholder="e.g. B21CA22DE"
                    onInput={(e) => patchActive({ courseCode: (e.target as HTMLInputElement).value.toUpperCase() })}
                  />
                </label>
                <label class="studio-field">
                  <span class="studio-label">Submission Date</span>
                  <input
                    type="text"
                    class="studio-input"
                    value={activeDraft.submissionDate}
                    placeholder="DD/MM/YYYY"
                    onInput={(e) => patchActive({ submissionDate: (e.target as HTMLInputElement).value })}
                  />
                </label>
              </div>

              <label class="studio-field">
                <span class="studio-label">Course Title *</span>
                <input
                  type="text"
                  class="studio-input"
                  value={activeDraft.courseTitle}
                  placeholder="DIGITAL MARKETING"
                  onInput={(e) => patchActive({ courseTitle: (e.target as HTMLInputElement).value })}
                />
              </label>

              <div class="studio-field">
                <span class="studio-label">Set / Part Label</span>
                <input
                  type="text"
                  class="studio-input"
                  value={activeDraft.setLabel}
                  onInput={(e) => patchActive({ setLabel: (e.target as HTMLInputElement).value })}
                />
                <div class="studio-chip-row" style={{ marginTop: '4px' }}>
                  {tpl.setLabelPresets.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      class={`studio-chip${activeDraft.setLabel === preset ? ' active' : ''}`}
                      onClick={() => patchActive({ setLabel: preset })}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>

              {tpl.extraFields?.map((ef) => (
                <label key={ef.key} class="studio-field">
                  <span class="studio-label">{ef.label}</span>
                  <input
                    type="text"
                    class="studio-input"
                    value={activeDraft.extraFields?.[ef.key] ?? ''}
                    placeholder={ef.placeholder}
                    onInput={(e) =>
                      patchActive({
                        extraFields: {
                          ...(activeDraft.extraFields ?? {}),
                          [ef.key]: (e.target as HTMLInputElement).value
                        }
                      })
                    }
                  />
                </label>
              ))}
            </section>

            <section class="soft-card stack-sm">
              <div class="row-between">
                <div>
                  <b style={{ fontSize: '0.92rem' }}>{t('Topic Cover Page', lang)}</b>
                  <p class="t-sub">Page 2 with title, set &amp; prompt</p>
                </div>
                <ToggleSwitch
                  checked={activeDraft.includeTopicCover}
                  label="Include Topic Cover Page"
                  onChange={(on) => patchActive({ includeTopicCover: on })}
                />
              </div>
              <div class="acc-panel" data-open={activeDraft.includeTopicCover ? '1' : '0'}>
                <div>
                  <textarea
                    class="studio-textarea"
                    style={{ marginTop: '6px' }}
                    value={activeDraft.topicPrompt}
                    placeholder="Paste or type your assignment question / topic here…"
                    onInput={(e) => patchActive({ topicPrompt: (e.target as HTMLTextAreaElement).value })}
                  />
                </div>
              </div>
            </section>

            <ExpandableSection title="Student info overrides" meta="Optional · defaults to Profile">
              <div class="studio-row-2" style={{ paddingTop: '10px' }}>
                <label class="studio-field">
                  <span class="studio-label">Override Name</span>
                  <input
                    type="text"
                    class="studio-input"
                    placeholder={profile.name || 'Uses profile'}
                    value={activeDraft.profileOverride?.name ?? ''}
                    onInput={(e) =>
                      patchActive({
                        profileOverride: { ...activeDraft.profileOverride, name: (e.target as HTMLInputElement).value }
                      })
                    }
                  />
                </label>
                <label class="studio-field">
                  <span class="studio-label">Override Enrollment</span>
                  <input
                    type="text"
                    class="studio-input"
                    placeholder={profile.enrollmentNo || 'Uses profile'}
                    value={activeDraft.profileOverride?.enrollmentNo ?? ''}
                    onInput={(e) =>
                      patchActive({
                        profileOverride: { ...activeDraft.profileOverride, enrollmentNo: (e.target as HTMLInputElement).value }
                      })
                    }
                  />
                </label>
              </div>
            </ExpandableSection>
          </div>
        )}

        {/* STEP 2: PAGES */}
        {step === 'pages' && (
          <div class="stack-md panel-swap">
            <div class="source-btn-row">
              <button type="button" class="source-btn" onClick={() => setShowCamera(true)}>
                <Icon name="camera" size="sm" />
                <span>{t('Camera', lang)}</span>
              </button>
              <button type="button" class="source-btn" onClick={() => photoInputRef.current?.click()}>
                <Icon name="image" size="sm" />
                <span>{t('Photos', lang)}</span>
              </button>
              <button type="button" class="source-btn" onClick={() => pdfInputRef.current?.click()}>
                <Icon name="paper" size="sm" />
                <span>{t('PDF', lang)}</span>
              </button>
            </div>

            {bulkProgress && (
              <div class="soft-card" style={{ padding: '10px 14px' }}>
                <b style={{ fontSize: '0.84rem' }}>{bulkProgress}</b>
              </div>
            )}

            <div class="row-between">
              <div>
                <b style={{ fontSize: '0.9rem' }}>{orderedPages.length} page{orderedPages.length === 1 ? '' : 's'}</b>
                {orderedPages.length > 1 && <span class="t-sub" style={{ display: 'block', fontSize: '0.7rem' }}>{t('Drag to reorder · tap to compare', lang)}</span>}
              </div>
              {orderedPages.length > 0 && (
                <button type="button" class="btn secondary sm" disabled={Boolean(bulkProgress)} onClick={() => void toggleAllEnhanced()}>
                  <Icon name={allEnhanced ? 'undo' : 'spark'} size="xs" />
                  <span>{allEnhanced ? t('Revert All', lang) : t('Enhance All', lang)}</span>
                </button>
              )}
            </div>

            {orderedPages.length === 0 ? (
              <div class="soft-card stack-sm" style={{ alignItems: 'center', textAlign: 'center', padding: '28px 18px', borderStyle: 'dashed' }}>
                <span class="stat-ic tone-asg" style={{ width: '44px', height: '44px', borderRadius: '14px' }}>
                  <Icon name="camera" size="sm" />
                </span>
                <b style={{ fontSize: '0.98rem' }}>Add your handwritten pages</b>
                <p class="t-sub">Snap photos, pick from gallery, or split an existing PDF.</p>
                <button
                  type="button"
                  class="btn secondary sm"
                  onClick={() => {
                    void Promise.all([
                      createSampleNotebookPage(1, activeDraft.courseTitle || 'Sample Course'),
                      createSampleNotebookPage(2, activeDraft.courseTitle || 'Sample Course')
                    ]).then(([p1, p2]) =>
                      addImageBlobs([
                        { blob: p1.blob, name: 'sample-notebook-1.jpg' },
                        { blob: p2.blob, name: 'sample-notebook-2.jpg' }
                      ])
                    );
                  }}
                >
                  Load 2 sample pages
                </button>
              </div>
            ) : (
              <div ref={gridRef} class={dragIdx !== null ? 'pages-grid is-reordering' : 'pages-grid list-stagger'}>
                {orderedPages.map((pg, idx) => {
                  const pdfPg = pageOffset + idx + 1;
                  const busy = Boolean(enhancingMap[pg.id]);
                  const menuOpen = openMenuId === pg.id;
                  const isDropTarget = dropIdx === idx && dragIdx !== null && dragIdx !== idx;
                  const tilt = dragIdx === idx ? Math.max(-5, Math.min(5, dragOffset.x * 0.04)) : 0;
                  const shift = dragIdx !== null && dragIdx !== idx ? dragSlotShift[idx] : undefined;
                  return (
                    <div
                      key={pg.id}
                      data-page-idx={idx}
                      data-page-id={pg.id}
                      class={`page-card${dragIdx === idx ? ' is-dragging' : ''}${isDropTarget ? ' is-drop-target' : ''}`}
                      style={
                        dragIdx === idx
                          ? { transform: `translate3d(${dragOffset.x}px, ${dragOffset.y}px, 0) rotate(${tilt}deg) scale(1.06)`, transition: 'box-shadow 180ms ease, border-color 180ms ease' }
                          : shift
                            ? { transform: `translate3d(${shift.x}px, ${shift.y}px, 0)`, transition: 'transform 300ms cubic-bezier(0.22, 1.24, 0.36, 1)' }
                            : undefined
                      }
                      onPointerDown={(e) => startCardDrag(e, idx)}
                      onKeyDown={(e) => {
                        const cols = window.innerWidth >= 1024 ? 4 : window.innerWidth >= 600 ? 3 : 2;
                        if (e.key === 'ArrowLeft') movePage(idx, idx - 1);
                        if (e.key === 'ArrowRight') movePage(idx, idx + 1);
                        if (e.key === 'ArrowUp') movePage(idx, Math.max(0, idx - cols));
                        if (e.key === 'ArrowDown') movePage(idx, Math.min(orderedPages.length - 1, idx + cols));
                      }}
                    >
                      <button
                        type="button"
                        class="page-thumb-btn"
                        onClick={() => {
                          if (suppressClickRef.current) return;
                          setComparePageId(pg.id);
                        }}
                        aria-label={`Preview page ${pdfPg}`}
                      >
                        <ThumbImage page={pg} alt={`Assignment page ${pdfPg}`} />
                        <span class="page-badge-tl">p.{pdfPg}</span>
                        <span class={`page-badge-tr${pg.useEnhanced ? ' enh' : ''}`}>
                          {busy ? '…' : pg.useEnhanced ? (SCAN_FILTERS.find((f) => f.id === (pg.filterMode || 'magic'))?.short || 'Enh') : 'Orig'}
                        </span>
                      </button>
                      <div class="page-card-acts">
                        <button
                          type="button"
                          class="page-act-btn"
                          aria-label={`Rotate page ${pdfPg} clockwise`}
                          onClick={() => void rotatePage(pg.id, 90)}
                        >
                          <Icon name="rotate-cw" size="xs" />
                        </button>
                        <button
                          type="button"
                          class={`page-act-btn${pg.useEnhanced ? ' is-enh' : ''}`}
                          disabled={busy}
                          aria-label={pg.useEnhanced ? `Revert page ${pdfPg}` : `Enhance page ${pdfPg}`}
                          onClick={() => void setPageEnhanced(pg.id, !pg.useEnhanced)}
                        >
                          <span key={pg.useEnhanced ? 'enh' : 'orig'} class="icon-pop" style={{ display: 'inline-flex' }}>
                            <Icon name={pg.useEnhanced ? 'undo' : 'spark'} size="xs" />
                          </span>
                        </button>
                        <button
                          type="button"
                          class="page-act-btn"
                          aria-label={`More actions for page ${pdfPg}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            setOpenMenuId(menuOpen ? null : pg.id);
                          }}
                        >
                          <Icon name="dots" size="xs" />
                        </button>
                      </div>
                      {menuOpen && (
                        <div class="studio-menu" role="menu" onClick={(e) => e.stopPropagation()}>
                          <button type="button" class="studio-menu-item" onClick={() => { setOpenMenuId(null); setComparePageId(pg.id); }}>
                            <Icon name="spark" size="xs" /> Edit &amp; Filter
                          </button>
                          <button type="button" class="studio-menu-item" onClick={() => { setOpenMenuId(null); setCropPageId(pg.id); }}>
                            <Icon name="full" size="xs" /> Crop &amp; Perspective
                          </button>
                          <button type="button" class="studio-menu-item" disabled={idx === 0} onClick={() => { setOpenMenuId(null); movePage(idx, idx - 1); }}>
                            <Icon name="back" size="xs" /> {t('Move earlier', lang)}
                          </button>
                          <button type="button" class="studio-menu-item" disabled={idx === orderedPages.length - 1} onClick={() => { setOpenMenuId(null); movePage(idx, idx + 1); }}>
                            <Icon name="arrow" size="xs" /> {t('Move later', lang)}
                          </button>
                          <button type="button" class="studio-menu-item" onClick={() => { setOpenMenuId(null); void rotatePage(pg.id, -90); }}>
                            <Icon name="rotate-ccw" size="xs" /> {t('Rotate left', lang)}
                          </button>
                          <button type="button" class="studio-menu-item" onClick={() => { setOpenMenuId(null); void duplicatePage(pg.id); }}>
                            <Icon name="copy" size="xs" /> {t('Duplicate', lang)}
                          </button>
                          <button type="button" class="studio-menu-item danger" onClick={() => { setOpenMenuId(null); removePage(pg.id); }}>
                            <Icon name="trash" size="xs" /> {t('Delete', lang)}
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* STEP 3: EXPORT */}
        {step === 'export' && (
          <div class="stack-md panel-swap">
            <section class="group-glass">
              <div class="hairline-list">
                <div class="list-row">
                  <span class="stat-ic tone-ok"><Icon name="ok" size="xs" /></span>
                  <div class="list-row-main">
                    <span class="list-row-title">{tpl.label}</span>
                    <span class="list-row-meta">{activeDraft.courseCode || 'Missing code'} · Official SGOU PDF</span>
                  </div>
                </div>
                <div class="list-row">
                  <span class={`stat-ic ${profileOk ? 'tone-ok' : 'tone-asg'}`}>
                    <Icon name={profileOk ? 'ok' : 'warn'} size="xs" />
                  </span>
                  <div class="list-row-main">
                    <span class="list-row-title">{profileOk ? t('Profile & signature ready', lang) : t('Profile incomplete', lang)}</span>
                    <span class="list-row-meta">{profileOk ? profile.name : t('Add name, enrollment & signature', lang)}</span>
                  </div>
                  {!profileOk && (
                    <button type="button" class="btn secondary sm" onClick={() => setShowProfile(true)}>Fix</button>
                  )}
                </div>
                <div class="list-row">
                  <span class={`stat-ic ${activeDraft.includeTopicCover ? 'tone-ok' : 'tone-neutral'}`}>
                    <Icon name="studio" size="xs" />
                  </span>
                  <div class="list-row-main">
                    <span class="list-row-title">{t('Topic Cover Page', lang)}</span>
                    <span class="list-row-meta">{activeDraft.includeTopicCover ? 'Included (Page 2)' : 'Skipped'}</span>
                  </div>
                </div>
                <div class="list-row">
                  <span class={`stat-ic ${orderedPages.length ? 'tone-ok' : 'tone-neutral'}`}>
                    <Icon name="layers" size="xs" />
                  </span>
                  <div class="list-row-main">
                    <span class="list-row-title">{orderedPages.length} content page{orderedPages.length === 1 ? '' : 's'}</span>
                    <span class="list-row-meta">{enhancedCount} enhanced · {totalPdfPages} total A4 pages</span>
                  </div>
                </div>
              </div>
            </section>

            {/* Mini Sequence Strip */}
            <section>
              <p class="t-kicker" style={{ marginBottom: '6px' }}>Final A4 sequence ({totalPdfPages})</p>
              <div class="mini-strip">
                <div class="mini-strip-item">
                  <div class="mini-strip-box">{tpl.shortLabel}</div>
                  <span class="mini-strip-lbl">p.1</span>
                </div>
                {activeDraft.includeTopicCover && (
                  <div class="mini-strip-item">
                    <div class="mini-strip-box">Topic Cover</div>
                    <span class="mini-strip-lbl">p.2</span>
                  </div>
                )}
                {orderedPages.map((pg, idx) => (
                  <button
                    key={pg.id}
                    type="button"
                    class="mini-strip-item"
                    onClick={() => setComparePageId(pg.id)}
                  >
                    <div class="mini-strip-box" style={{ padding: 0 }}>
                      <ThumbImage page={pg} alt={`Page ${pageOffset + idx + 1}`} />
                    </div>
                    <span class="mini-strip-lbl">p.{pageOffset + idx + 1}</span>
                  </button>
                ))}
              </div>
            </section>

            <section class="soft-card stack-sm">
              <label class="studio-field">
                <span class="studio-label">PDF Filename</span>
                <input
                  type="text"
                  class="studio-input"
                  value={filenameDraft}
                  onInput={(e) => setFilenameDraft((e.target as HTMLInputElement).value)}
                />
              </label>

              <div class="studio-field">
                <span class="studio-label">Quality / File Size</span>
                <SegmentedControl<ExportQuality>
                  ariaLabel="PDF export quality"
                  value={activeDraft.exportQuality}
                  options={[
                    { value: 'small', label: 'Small' },
                    { value: 'balanced', label: 'Balanced' },
                    { value: 'high', label: 'High' }
                  ]}
                  onChange={(q) => patchActive({ exportQuality: q })}
                />
              </div>

              <div class="studio-field">
                <span class="studio-label">Page Fit</span>
                <SegmentedControl<PdfFitMode>
                  ariaLabel="PDF page fit mode"
                  value={activeDraft.pageFit ?? 'fit'}
                  options={[
                    { value: 'fit', label: 'A4 Fit' },
                    { value: 'fill', label: 'A4 Full' },
                    { value: 'original', label: 'Ratio' }
                  ]}
                  onChange={(m) => patchActive({ pageFit: m })}
                />
              </div>

              <div class="row-between" style={{ paddingTop: '6px', borderTop: '1px solid var(--border-subtle, rgba(128,128,128,0.14))' }}>
                <div style={{ minWidth: 0 }}>
                  <b style={{ fontSize: '0.88rem' }}>{t('Footer mark', lang)}</b>
                  <p class="t-sub" style={{ fontSize: '0.74rem' }}>{t('Tiny SGOU Scholar mark · never on facing sheet', lang)}</p>
                </div>
                <ToggleSwitch
                  checked={activeDraft.includeWatermark !== false}
                  label="Include subtle footer mark"
                  onChange={(on) => {
                    patchActive({ includeWatermark: on });
                    try { window.localStorage.setItem('sgou.studio.watermark', on ? '1' : '0'); } catch {}
                  }}
                />
              </div>

              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '4px' }}>
                <button
                  type="button"
                  class="btn secondary"
                  style={{ flex: 1 }}
                  disabled={building}
                  onClick={() => void runExport('preview')}
                >
                  <Icon name="book" size="xs" />
                  <span>{t('Preview PDF', lang)}</span>
                </button>
                {shareSupported && (
                  <button
                    type="button"
                    class="btn secondary"
                    style={{ flex: 1 }}
                    disabled={building}
                    onClick={() => void runExport('share')}
                  >
                    <Icon name="share" size="xs" />
                    <span>{t('Share', lang)}</span>
                  </button>
                )}
              </div>
            </section>
          </div>
        )}

        {showProfile && (
          <ProfileSheet
            initialProfile={profile}
            initialSigBlob={sigBlob}
            programmes={index.programmes}
            store={store}
            onSaved={(p, s) => { setProfile(p); setSigBlob(s); }}
            onClose={() => setShowProfile(false)}
          />
        )}
        {showCamera && (
          <CameraModal
            onCapture={(blob, meta) => addImageBlobs([{ blob, name: `scan-${Date.now()}.jpg`, meta }])}
            onFallbackFile={() => cameraFallbackRef.current?.click()}
            onClose={() => setShowCamera(false)}
          />
        )}
        {comparePage && (
          <PageCompareSheet
            page={comparePage}
            pdfPageNum={pageOffset + compareIdx + 1}
            totalPages={totalPdfPages}
            pageCount={orderedPages.length}
            onProcessPage={(opts) => applyPagePipeline(comparePage.id, opts)}
            onApplyToAll={(fm, adj) => applyFilterToAll(fm, adj)}
            onOpenCrop={() => {
              const id = comparePage.id;
              setComparePageId(null);
              setCropPageId(id);
            }}
            onRotate={(d) => rotatePage(comparePage.id, d)}
            onDelete={() => removePage(comparePage.id)}
            onClose={() => setComparePageId(null)}
          />
        )}
        {cropPageId && pagesById[cropPageId] && (
          <CropSheet
            page={pagesById[cropPageId]!}
            onApply={(quad) =>
              applyPagePipeline(cropPageId, {
                filterMode: pagesById[cropPageId]?.filterMode ?? 'magic',
                adjustments: pagesById[cropPageId]?.adjustments ?? { ...DEFAULT_ADJUSTMENTS },
                cropQuad: quad
              })
            }
            onClose={() => {
              const id = cropPageId;
              setCropPageId(null);
              setComparePageId(id);
            }}
          />
        )}
      </div>
    );
  }

  // ===== SCREEN A: STUDIO HOME =====
  return (
    <div class="studio-wrap panel-swap">
      <div class="studio-bar">
        <div style={{ minWidth: 0 }}>
          <p class="t-kicker">{t('Offline & Private', lang)}</p>
          <h1 class="t-title">{t('Assignment Studio', lang)}</h1>
        </div>
        <button type="button" class="btn primary sm" style={{ flex: 'none' }} onClick={() => void createNewDraft()}>
          <Icon name="plus" size="xs" />
          <span>New</span>
        </button>
      </div>

      {/* Profile status card */}
      <section class={`studio-profile-card soft-card${profileOk ? '' : ' needs-setup'}`}>
        <span class={`stat-ic ${profileOk ? 'tone-ok' : 'tone-asg'}`}>
          <Icon name={profileOk ? 'ok' : 'user'} size="xs" filled={profileOk} />
        </span>
        <div class="studio-profile-body">
          <b class="trunc-1">{profileOk ? profile.name : t('Set up student profile', lang)}</b>
          <span class="trunc-1">
            {profileOk ? `${profile.enrollmentNo} · ${t('Signature saved', lang)}` : t('Name, enrollment & signature (saved once)', lang)}
          </span>
        </div>
        <button type="button" class="btn secondary sm" onClick={() => onNavigate('/profile')}>
          {profileOk ? t('Edit', lang) : t('Setup', lang)}
        </button>
      </section>

      {/* Drafts Section */}
      <section class="stack-sm">
        <div class="row-between">
          <p class="t-kicker">{t('Your assignments', lang)} ({drafts.length})</p>
          <Stamp variant="ok">Official SGOU</Stamp>
        </div>

        {drafts.length === 0 ? (
          <div class="soft-card stack-sm" style={{ alignItems: 'center', textAlign: 'center', padding: '28px 18px' }}>
            <span class="stat-ic tone-asg" style={{ width: '48px', height: '48px', borderRadius: '14px' }}>
              <Icon name="studio" size="lg" filled />
            </span>
            <b style={{ fontSize: '1.02rem' }}>{t('No assignments yet', lang)}</b>
            <p class="t-sub">{t('Turn handwritten pages into A4 PDFs offline.', lang)}</p>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', justifyContent: 'center', marginTop: '4px' }}>
              <button type="button" class="btn secondary sm" onClick={() => void loadSampleDraft()}>
                {t('Try sample draft', lang)}
              </button>
            </div>
          </div>
        ) : (
          <div class="studio-drafts-grid list-stagger">
            {drafts.map((d) => {
              const tpl = getFacingTemplate(d.templateId);
              const pageCount = d.pageOrder.length;
              const status = !d.courseCode.trim() ? 'Needs details' : pageCount === 0 ? 'No pages' : 'Ready';
              return (
                <SwipeDraftCard
                  key={d.id}
                  draft={d}
                  subtitle={`${d.courseCode || 'No code'} · ${tpl.shortLabel}`}
                  statusLabel={t(status, lang)}
                  statusVariant={status === 'Ready' ? 'ok' : 'warn'}
                  meta={`${pageCount} page${pageCount === 1 ? '' : 's'} · ${formatRelativeTime(d.updatedAt)}`}
                  openLabel={t('Open', lang)}
                  dupLabel={t('Duplicate', lang)}
                  delLabel={t('Delete', lang)}
                  isOpen={openMenuId === d.id}
                  onToggleOpen={(open) => setOpenMenuId(open ? d.id : null)}
                  onOpen={() => {
                    setOpenMenuId(null);
                    setStep('details');
                    setActiveId(d.id);
                    onNavigate(`/desk/assignments/${encodeURIComponent(d.id)}`);
                  }}
                  onDuplicate={() => { setOpenMenuId(null); void duplicateDraft(d); }}
                  onDelete={() => { setOpenMenuId(null); void deleteDraft(d); }}
                />
              );
            })}
          </div>
        )}
      </section>

      <FacingSheetsCard onViewDoc={onOpenDoc} onDownloadDoc={onDownload} />

      <p class="t-sub" style={{ textAlign: 'center', fontSize: '0.74rem' }}>
        {t('Offline & private — stays on your device.', lang)}
      </p>

      {showProfile && (
        <ProfileSheet
          initialProfile={profile}
          initialSigBlob={sigBlob}
          programmes={index.programmes}
          store={store}
          onSaved={(p, s) => { setProfile(p); setSigBlob(s); }}
          onClose={() => setShowProfile(false)}
        />
      )}
    </div>
  );
}
