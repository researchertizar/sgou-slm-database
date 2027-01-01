/** SGOU Scholar v3 composition root — Preact + Signals, strict lazy chunks, Peak-End Support triggers. */
import '../design/tokens.css';
import '../design/base.css';
import '../design/layout.css';
import '../design/motion.css';

import { render } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { EmptyState } from '../components/EmptyState';
import { IconSprite } from '../components/Icon';
import { Sheet } from '../components/Sheet';
import { showToast } from '../components/Toast';
import { findBookDocForPaper } from '../core/catalogue';
import { isSafePdfUrl } from '../core/security';
import type { CatalogueIndex, Doc, NavTab, Programme, Route, Subject, ThemeMode } from '../core/types';
import { loadCatalogue } from '../data/catalogue-client';
import { applySwUpdate, checkSwUpdates, initServiceWorker, swUpdateAvailable } from '../platform/pwa';
import { applyThemeMode, isDarkResolved } from '../platform/theme';
import { setTelemetryOptOut, trackEvent } from '../platform/telemetry';
import { loadCourseOutlineNodes } from '../data/practice-client';
import { migrateLegacyState } from '../state/migration';
import {
  clearAllOfflineDownloads,
  downloadPdfOffline,
  removeOfflineDownload,
  renameOfflineDownload,
  triggerBlobDownload
} from '../state/offline';
import { createReactiveStore } from '../state/store';
import { canShowSupportNudge, type SupportContext } from '../state/support-state';
import { CourseScreen } from '../features/course/CourseScreen';
import { DeskScreen, type StorageQuotaInfo } from '../features/desk/DeskScreen';
import { ExploreScreen } from '../features/explore/ExploreScreen';
import { MaterialListScreen } from '../features/explore/MaterialListScreen';
import { ProgrammeScreen } from '../features/explore/ProgrammeScreen';
import { SearchScreen } from '../features/explore/SearchScreen';
import { ShareSheet } from '../features/sheets/ShareSheet';
import { StudyScreen } from '../features/study/StudyScreen';
import { navTabForRoute, parseRoute, routeToPath } from './router';
import { Shell } from './Shell';

declare const __APP_VERSION__: string;
const APP_VERSION = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : 'v3.2.8';

function applyTheme(mode: ThemeMode, animate = false): void {
  applyThemeMode(mode, animate);
}

type ActiveSheetState =
  | null
  | { kind: 'support'; context: SupportContext }
  | { kind: 'feedback'; doc: Doc | null; prefill?: string; fontMeta?: { fontName?: string; page?: number } }
  | { kind: 'partner' }
  | { kind: 'switch' }
  | { kind: 'guide' }
  | { kind: 'share'; title: string; code: string; meta: string; url: string; citation?: string }
  | { kind: 'download'; doc: Doc; pct: number; done: boolean; error?: string }
  | { kind: 'rename'; url: string; name: string }
  | { kind: 'freespace' }
  | { kind: 'clearall' };

import type { StudioPrefill } from '../features/assignments/types';

type ReaderState = null | { docs: Doc[]; initialIndex: number; initialPage: number; ephemeral?: boolean; sourceBytes?: Uint8Array };

// Lazy module loaders (kept out of initial entry bundle!)
type ReaderMod = typeof import('../features/reader/ReaderView');
type StudioMod = typeof import('../features/assignments/StudioHome');
type SettingsMod = typeof import('../features/settings/SettingsScreen');
type ProfileMod = typeof import('../features/settings/ProfileScreen');
type OnboardingMod = typeof import('../features/onboarding/OnboardingScreen');
type SupportSheetMod = typeof import('../features/sheets/SupportSheet');
type FeedbackSheetMod = typeof import('../features/sheets/FeedbackSheet');
type PartnerSheetMod = typeof import('../features/sheets/PartnerSheet');
type SwitchSheetMod = typeof import('../features/sheets/SwitchProgrammeSheet');

const store = createReactiveStore();

function useLazy<T>(active: boolean, loader: () => Promise<T>): T | null {
  const [mod, setMod] = useState<T | null>(null);
  useEffect(() => {
    if (!active || mod) return;
    let alive = true;
    void loader()
      .then((m) => {
        if (alive) setMod(m);
      })
      .catch(() => {
        // Auto-recover once if a stale cached HTML tried to fetch an outdated Vite chunk hash
        try {
          const key = 'sg-chunk-reload';
          if (!sessionStorage.getItem(key)) {
            sessionStorage.setItem(key, '1');
            location.reload();
            return;
          }
          sessionStorage.removeItem(key);
        } catch {
          // ignore storage restrictions
        }
        showToast('Could not load view. Please refresh.');
      });
    return () => { alive = false; };
  }, [active, mod]);
  return mod;
}

function syncHead(route: Route, index: CatalogueIndex | null): void {
  if (!index) return;
  let title = 'SGOU Scholar | Study Materials';
  let desc = 'Offline-first textbooks and previous question papers for Sree Narayana Guru Open University (SGOU).';
  if (route.name === 'programme') {
    const p = index.byProgId.get(route.progId.toLowerCase());
    if (p) {
      title = `${p.s} | SGOU Scholar`;
      desc = `${p.s}: ${p.courses.length} subjects, official SLM textbooks and previous question papers.`;
    }
  } else if (route.name === 'course') {
    const s = route.code ? index.byCode.get(route.code.toUpperCase()) : route.key ? index.byKey.get(route.key) : undefined;
    if (s) {
      const p = index.programmes[s.pi];
      title = `${s.name} (${s.code}) | SGOU Scholar`;
      desc = `${s.name} (${s.code}) · ${p?.s ?? 'SGOU'} Sem ${s.sem}: textbook, contents and past papers.`;
    }
  } else if (route.name === 'explore') {
    title = 'Explore Programmes | SGOU Scholar';
  } else if (route.name === 'desk' || route.name === 'assignments') {
    title = 'Desk | SGOU Scholar';
  } else if (route.name === 'settings') {
    title = 'Settings | SGOU Scholar';
  }
  document.title = title;
  const canonical = `${location.origin}${routeToPath(route).split('?')[0] || '/'}`;
  document.querySelector('meta[name="description"]')?.setAttribute('content', desc);
  document.querySelector('meta[property="og:title"]')?.setAttribute('content', title);
  document.querySelector('meta[property="og:description"]')?.setAttribute('content', desc);
  document.querySelector('link[rel="canonical"]')?.setAttribute('href', canonical);
}

function App() {
  const [index, setIndex] = useState<CatalogueIndex | null>(null);
  const [bootError, setBootError] = useState('');
  const [version, setVersion] = useState(APP_VERSION);
  const [online, setOnline] = useState(navigator.onLine !== false);
  const [route, setRoute] = useState<Route>({ name: 'study' });
  const [fallbackTab, setFallbackTab] = useState<NavTab>('study');
  const [sheet, setSheet] = useState<ActiveSheetState>(null);
  const [reader, setReader] = useState<ReaderState>(null);
  const [studioPrefill, setStudioPrefill] = useState<StudioPrefill | null>(null);
  const [quota, setQuota] = useState<StorageQuotaInfo | null>(null);
  const [deferredInstall, setDeferredInstall] = useState<{ prompt(): Promise<void> } | null>(null);
  const [installed, setInstalled] = useState(
    Boolean(window.matchMedia?.('(display-mode: standalone)')?.matches) ||
      Boolean((navigator as { standalone?: boolean }).standalone)
  );

  // Lazy chunks loaded strictly on demand
  const readerMod = useLazy<ReaderMod>(Boolean(reader), () => import('../features/reader/ReaderView'));
  const studioMod = useLazy<StudioMod>(route.name === 'assignments' || route.name === 'assignmentEditor', () => import('../features/assignments/StudioHome'));
  const settingsMod = useLazy<SettingsMod>(route.name === 'settings', () => import('../features/settings/SettingsScreen'));
  const profileMod = useLazy<ProfileMod>(route.name === 'profile', () => import('../features/settings/ProfileScreen'));
  const onboardingMod = useLazy<OnboardingMod>(route.name === 'setup', () => import('../features/onboarding/OnboardingScreen'));
  const supportMod = useLazy<SupportSheetMod>(sheet?.kind === 'support', () => import('../features/sheets/SupportSheet'));
  const feedbackMod = useLazy<FeedbackSheetMod>(sheet?.kind === 'feedback', () => import('../features/sheets/FeedbackSheet'));
  const partnerMod = useLazy<PartnerSheetMod>(sheet?.kind === 'partner', () => import('../features/sheets/PartnerSheet'));
  const switchMod = useLazy<SwitchSheetMod>(sheet?.kind === 'switch', () => import('../features/sheets/SwitchProgrammeSheet'));

  const dismissSplash = () => {
    const sp = document.getElementById('sgSplash');
    if (!sp || sp.dataset.done === '1') return;
    sp.dataset.done = '1';
    sp.classList.add('leaving');
    window.setTimeout(() => sp.remove(), 260);
  };

  const applyRouteFromLocation = (loaded: CatalogueIndex) => {
    const needsSetup = store.mine.value === null && !store.skipOnboarding.value;
    const parsed = parseRoute(new URL(location.href), needsSetup);
    setRoute(parsed);
    const nextTab = navTabForRoute(parsed, fallbackTab);
    if (parsed.name !== 'course') setFallbackTab(nextTab);
    syncHead(parsed, loaded);

    if (parsed.name === 'reader') {
      if (parsed.spec) {
        openReaderBySpec(loaded, parsed.spec, parsed.page);
      } else if (parsed.url && isSafePdfUrl(parsed.url)) {
        const adHoc: Doc = {
          spec: `adhoc|${parsed.url}`,
          kind: 'book',
          title: parsed.title || 'Document',
          sub: 'SGOU Document',
          session: '',
          url: parsed.url,
          bad: '',
          code: '',
          name: parsed.title || 'Document',
          prog: 'SGOU',
          lv: 'UG',
          sem: 1,
          fname: parsed.title || 'Document'
        };
        setReader({ docs: [adHoc], initialIndex: 0, initialPage: parsed.page ?? 1 });
      }
    }
  };

  const navigate = (href: string, replace = false) => {
    const nextUrl = new URL(href, location.origin);
    const full = nextUrl.pathname + nextUrl.search + nextUrl.hash;
    if (replace) history.replaceState({}, '', full);
    else if (location.pathname + location.search !== nextUrl.pathname + nextUrl.search) history.pushState({}, '', full);

    const run = () => {
      if (index) applyRouteFromLocation(index);
      window.scrollTo({ top: 0, behavior: 'auto' });
    };
    const docVt = document as Document & { startViewTransition?: (cb: () => void) => unknown };
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (!replace && !reduced && typeof docVt.startViewTransition === 'function') {
      try { docVt.startViewTransition(run); } catch { run(); }
    } else {
      run();
    }
  };

  const openReaderBySpec = (idx: CatalogueIndex, spec: string, pageOverride?: number) => {
    const parts = spec.split('|');
    let docs: Doc[] = [];
    let startIdx = 0;
    if (parts[0] === 'c') {
      const subj = idx.byKey.get(parts[1] ?? '');
      if (!subj) return;
      docs = idx.docsOf(subj);
      startIdx = Math.max(0, Number(parts[2] ?? 0));
    } else {
      const d = idx.docFromSpec(spec);
      if (!d) return;
      docs = [d];
    }
    const target = docs[startIdx]!;
    if (store.crDismissedSpec.value === target.spec) store.setCrDismissedSpec('');
    setReader({ docs, initialIndex: startIdx, initialPage: pageOverride ?? store.getDocPage(target.spec) });
    trackEvent('reader_open', { kind: target.kind });
  };

  const triggerDownload = (doc: Doc) => {
    if (store.isDownloaded(doc.url)) {
      navigate('/desk?tab=offline');
      return;
    }
    setSheet({ kind: 'download', doc, pct: 4, done: false });
    void downloadPdfOffline(store, doc, {
      onProgress: (pct) => setSheet((prev) => (prev?.kind === 'download' && prev.doc.url === doc.url ? { ...prev, pct } : prev))
    })
      .then(({ blob }) => {
        setSheet({ kind: 'download', doc, pct: 100, done: true });
        triggerBlobDownload(blob, doc.fname);
        trackEvent('document_download', { kind: doc.kind });
        store.setInstallInviteEligible(true);
        // Peak-End Rule: offer polite Support card after saving 3rd+ offline PDF
        if (store.downloads.value.length >= 3 && canShowSupportNudge(store)) {
          window.setTimeout(() => {
            setSheet({ kind: 'support', context: 'download' });
          }, 900);
        }
      })
      .catch((err) => {
        setSheet({ kind: 'download', doc, pct: 0, done: false, error: err instanceof Error ? err.message : 'Download failed' });
      });
  };

  const downloadSemPack = async (prog: Programme, sem: number) => {
    if (!index) return;
    const docs = prog.courses.filter((c) => c.sem === sem).map((c) => index.docsOf(c)[0]!);
    const pending = docs.filter((d) => !store.isDownloaded(d.url));
    if (!pending.length) {
      showToast(`All ${docs.length} Semester ${sem} textbooks are already offline`);
      return;
    }
    let done = 0;
    showToast(`Downloading ${pending.length} textbooks offline…`);
    for (const d of pending) {
      try {
        await downloadPdfOffline(store, d);
        done++;
      } catch {
        // continue remaining
      }
    }
    showToast(`Saved ${done}/${pending.length} textbooks offline`);
    if (done > 0 && canShowSupportNudge(store)) {
      window.setTimeout(() => setSheet({ kind: 'support', context: 'pack' }), 700);
    }
  };

  const setTheme = (next: ThemeMode) => {
    store.setTheme(next);
    applyTheme(next, true);
    trackEvent('theme_change', { status: 'ok' });
  };

  const toggleTheme = () => {
    const next: ThemeMode = isDarkResolved(store.theme.value) ? 'light' : 'dark';
    setTheme(next);
    showToast(`Theme: ${next === 'dark' ? 'Dark' : 'Light'}`);
  };

  // Initial boot
  useEffect(() => {
    applyTheme(store.theme.value);
    setTelemetryOptOut(store.telemetryOptOut.value);
    store.incrementSession();
    document.documentElement.lang = store.lang.value;

    const onOnline = () => setOnline(navigator.onLine !== false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOnline);

    const onBip = (e: Event) => {
      e.preventDefault();
      setDeferredInstall(e as unknown as { prompt(): Promise<void> });
    };
    window.addEventListener('beforeinstallprompt', onBip);
    window.addEventListener('appinstalled', () => { setInstalled(true); setDeferredInstall(null); showToast('SGOU Scholar installed'); });

    void initServiceWorker(() => {
      showToast('Update available', {
        actionLabel: 'Update',
        durationMs: 20000,
        onAction: () => { if (!applySwUpdate()) location.reload(); }
      });
    });

    const cap = window.setTimeout(dismissSplash, 2400);
    void loadCatalogue()
      .then(({ index: loaded, manifest }) => {
        if (manifest?.version) setVersion(manifest.version);
        migrateLegacyState(store, loaded);
        if (store.mine.value != null && !loaded.programmes[store.mine.value]) store.setMine(null);
        setIndex(loaded);
        applyRouteFromLocation(loaded);
        window.clearTimeout(cap);
        requestAnimationFrame(dismissSplash);
        trackEvent('app_boot', { app_version: manifest?.version || APP_VERSION });
      })
      .catch((err) => {
        window.clearTimeout(cap);
        dismissSplash();
        setBootError(err instanceof Error ? err.message : 'Unable to load catalogue');
      });

    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOnline);
      window.removeEventListener('beforeinstallprompt', onBip);
    };
  }, []);

  // Sync popstate & language attr
  useEffect(() => {
    document.documentElement.lang = store.lang.value;
    const onPop = () => {
      if (reader) { setReader(null); return; }
      if (sheet) { setSheet(null); return; }
      if (index) applyRouteFromLocation(index);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [index, reader, sheet]);

  // Global keyboard shortcuts (/, Cmd+K, T, D)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (document.activeElement as HTMLElement | null)?.tagName || '';
      if (reader || sheet) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        navigate('/search');
        return;
      }
      if (/INPUT|TEXTAREA|SELECT/.test(tag) || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === '/') {
        e.preventDefault();
        navigate('/search');
      } else if (e.key.toLowerCase() === 't') {
        toggleTheme();
      } else if (e.key.toLowerCase() === 'd') {
        navigate('/desk?tab=offline');
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [reader, sheet, index]);

  // Storage estimate when viewing Desk Offline tab
  useEffect(() => {
    if (route.name === 'desk' && route.tab === 'offline' && navigator.storage?.estimate) {
      void navigator.storage.estimate().then((e) => {
        if (typeof e.usage === 'number' && typeof e.quota === 'number') setQuota({ usage: e.usage, quota: e.quota });
      }).catch(() => {});
    }
  }, [route]);

  const resolveSubject = (r: Extract<Route, { name: 'course' }>): Subject | undefined => {
    if (!index) return undefined;
    if (r.key) {
      const hit = index.byKey.get(r.key);
      if (hit) return hit;
    }
    if (r.prog && r.code) {
      const p = index.byProgId.get(r.prog.toLowerCase());
      const hit = p?.courses.find((c) => c.code.toUpperCase() === r.code!.toUpperCase());
      if (hit) return hit;
    }
    if (r.code) {
      const mine = store.mine.value;
      const myProg = mine != null ? index.programmes[mine] : undefined;
      return myProg?.courses.find((c) => c.code.toUpperCase() === r.code!.toUpperCase()) ?? index.byCode.get(r.code.toUpperCase());
    }
    return undefined;
  };

  let body;
  if (bootError) {
    body = (
      <EmptyState
        icon="warn"
        title="Service temporarily unavailable"
        body={bootError}
        action={<button type="button" class="btn primary" onClick={() => location.reload()}>Retry</button>}
      />
    );
  } else if (!index) {
    body = <p class="t-sub" style={{ paddingTop: '24px' }}>Loading catalogue…</p>;
  } else {
    switch (route.name) {
      case 'setup':
        body = onboardingMod ? (
          <onboardingMod.OnboardingScreen index={index} store={store} onDone={() => navigate('/', true)} />
        ) : <p class="t-sub">Loading setup…</p>;
        break;
      case 'study':
      case 'reader':
        body = (
          <StudyScreen
            index={index}
            store={store}
            onNavigate={navigate}
            onOpenReader={(spec, pg) => openReaderBySpec(index, spec, pg)}
            onOpenSwitchProgramme={() => setSheet({ kind: 'switch' })}
            onOpenSupport={() => setSheet({ kind: 'support', context: 'study' })}
            onToggleTheme={toggleTheme}
          />
        );
        break;
      case 'explore':
        body = (
          <ExploreScreen
            index={index}
            store={store}
            level={route.level ?? ''}
            onNavigate={navigate}
            onOpenSupport={() => setSheet({ kind: 'support', context: 'header' })}
            onToggleTheme={toggleTheme}
            onOpenPartner={() => setSheet({ kind: 'partner' })}
          />
        );
        break;
      case 'programme': {
        const prog = index.byProgId.get(route.progId.toLowerCase()) ?? index.programmes[Number(route.progId)];
        body = prog ? (
          <ProgrammeScreen
            index={index}
            store={store}
            prog={prog}
            semParam={route.sem}
            onNavigate={navigate}
            onOpenReader={(spec) => openReaderBySpec(index, spec)}
            onOpenDoc={(doc) => {
              if (!isSafePdfUrl(doc.url)) { showToast('Blocked unsafe PDF URL'); return; }
              setReader({ docs: [doc], initialIndex: 0, initialPage: 1 });
            }}
            onDownload={triggerDownload}
            onDownloadSemPack={(p, s) => void downloadSemPack(p, s)}
          />
        ) : (
          <EmptyState icon="search" title="Programme not found" body={`We couldn't find ${route.progId}.`} action={<button type="button" class="btn primary" onClick={() => navigate('/explore')}>Explore programmes</button>} />
        );
        break;
      }
      case 'course': {
        const subj = resolveSubject(route);
        body = subj ? (
          <CourseScreen
            index={index}
            store={store}
            subject={subj}
            onNavigate={navigate}
            onOpenReader={(spec, pg) => openReaderBySpec(index, spec, pg)}
            onDownload={triggerDownload}
            onReportDoc={(doc) => setSheet({ kind: 'feedback', doc })}
            onCreateAssignment={(s) => {
              const p = index.programmes[s.pi];
              setStudioPrefill({
                courseCode: s.code,
                courseTitle: s.name,
                programme: p?.n ?? '',
                semester: `Semester ${s.sem}`
              });
              navigate('/desk/assignments');
            }}
            onShareCourse={(info) => setSheet({ kind: 'share', ...info })}
          />
        ) : (
          <EmptyState icon="search" title="Course not found" body="Check the course code or search the catalogue." action={<button type="button" class="btn primary" onClick={() => navigate('/search')}>Search catalogue</button>} />
        );
        break;
      }
      case 'search':
        body = (
          <SearchScreen
            index={index}
            store={store}
            initialQuery={route.query ?? ''}
            assignmentNotice={route.assignmentNotice}
            onQuerySync={(q) => {
              const p = q.trim() ? `/search?q=${encodeURIComponent(q)}` : '/search';
              if (location.pathname + location.search !== p) history.replaceState({}, '', p);
            }}
            onNavigate={navigate}
            onOpenFeedback={(prefill) => setSheet({ kind: 'feedback', doc: null, prefill })}
          />
        );
        break;
      case 'materialList':
        body = (
          <MaterialListScreen
            index={index}
            kind={route.kind}
            onNavigate={navigate}
            onOpenReader={(spec) => openReaderBySpec(index, spec)}
          />
        );
        break;
      case 'desk':
        body = (
          <DeskScreen
            index={index}
            store={store}
            tab={route.tab}
            quota={quota}
            onTabChange={(tab) => navigate(tab === 'notes' ? '/desk' : `/desk?tab=${tab}`, true)}
            onNavigate={navigate}
            onOpenReader={(spec, pg) => openReaderBySpec(index, spec, pg)}
            onOpenDoc={(doc) => {
              if (!isSafePdfUrl(doc.url)) { showToast('Blocked unsafe PDF URL'); return; }
              setReader({ docs: [doc], initialIndex: 0, initialPage: 1 });
            }}
            onDownload={triggerDownload}
            onOpenSupport={() => setSheet({ kind: 'support', context: 'desk' })}
            onToggleTheme={toggleTheme}
            onFreeSpace={() => setSheet({ kind: 'freespace' })}
            onClearAllOffline={() => setSheet({ kind: 'clearall' })}
            onRenameOffline={(url, name) => setSheet({ kind: 'rename', url, name })}
          />
        );
        break;
      case 'assignments':
      case 'assignmentEditor':
        body = studioMod ? (
          <studioMod.StudioHome
            index={index}
            store={store}
            initialDraftId={route.name === 'assignmentEditor' ? route.id : undefined}
            prefill={studioPrefill}
            onClearPrefill={() => setStudioPrefill(null)}
            onNavigate={navigate}
            onOpenDoc={(doc) => {
              if (!isSafePdfUrl(doc.url)) { showToast('Blocked unsafe PDF URL'); return; }
              setReader({ docs: [doc], initialIndex: 0, initialPage: 1 });
            }}
            onDownload={triggerDownload}
            onPreviewPdf={({ bytes, filename }) => {
              const previewDoc: Doc = {
                spec: `preview|${Date.now()}`,
                kind: 'book',
                title: filename,
                sub: 'Assignment Preview (A4)',
                session: '',
                url: 'about:blank',
                bad: '',
                code: '',
                name: filename.replace(/\.pdf$/i, ''),
                prog: 'SGOU Studio',
                lv: 'UG',
                sem: 1,
                fname: filename.replace(/\.pdf$/i, '')
              };
              setReader({ docs: [previewDoc], initialIndex: 0, initialPage: 1, ephemeral: true, sourceBytes: bytes });
            }}
          />
        ) : <p class="t-sub">Loading Assignment Studio…</p>;
        break;
      case 'settings':
        body = settingsMod ? (
          <settingsMod.SettingsScreen
            index={index}
            store={store}
            version={version}
            updateReady={swUpdateAvailable.value}
            installed={installed}
            onOpenSupport={() => setSheet({ kind: 'support', context: 'settings' })}
            onOpenPartner={() => setSheet({ kind: 'partner' })}
            onOpenFeedback={(prefill) => setSheet({ kind: 'feedback', doc: null, prefill })}
            onOpenSwitchProgramme={() => setSheet({ kind: 'switch' })}
            onToggleTheme={toggleTheme}
            onSetTheme={setTheme}
            onInstall={() => {
              if (installed) showToast('Already installed on this device');
              else if (deferredInstall) void deferredInstall.prompt();
              else showToast('Use browser menu → Add to Home Screen');
            }}
            onCheckUpdates={() => {
              showToast('Checking for updates…');
              void checkSwUpdates().then((r) => {
                if (r.status === 'available') {
                  showToast('Update ready', { actionLabel: 'Reload', durationMs: 20000, onAction: () => { if (!applySwUpdate()) location.reload(); } });
                } else showToast(r.message);
              });
            }}
            onOpenGuide={() => setSheet({ kind: 'guide' })}
            onNavigate={navigate}
          />
        ) : <p class="t-sub">Loading settings…</p>;
        break;
      case 'profile':
        body = profileMod ? (
          <profileMod.ProfileScreen
            index={index}
            store={store}
            onNavigate={navigate}
          />
        ) : <p class="t-sub">Loading profile…</p>;
        break;
      case 'notFound':
        body = (
          <EmptyState
            icon="warn"
            title="Page not found (404)"
            body={`We couldn't match ${route.path} to any programme, course, or paper.`}
            action={<button type="button" class="btn primary" onClick={() => navigate('/')}>Go to Study</button>}
          />
        );
        break;
    }
  }

  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
  }, [route]);

  useEffect(() => {
    const locked = Boolean(reader || sheet);
    document.documentElement.classList.toggle('sg-scroll-locked', locked);
    return () => {
      document.documentElement.classList.remove('sg-scroll-locked');
    };
  }, [reader, sheet]);

  void loadCourseOutlineNodes;

  return (
    <>
      <IconSprite />
      <Shell
        store={store}
        activeTab={navTabForRoute(route, fallbackTab)}
        online={online}
        hideNav={route.name === 'setup'}
        hideSearch={route.name === 'search' || route.name === 'explore' || route.name === 'materialList' || route.name === 'setup'}
        minimalChrome={route.name === 'setup'}
        backHref={
          route.name === 'programme'
            ? '/explore'
            : route.name === 'course'
              ? (route.prog ? `/programme/${encodeURIComponent(route.prog)}` : '/explore')
              : route.name === 'materialList'
                ? '/explore'
                : route.name === 'assignments'
                  ? '/desk?tab=assignments'
                  : route.name === 'profile'
                    ? '/settings'
                    : undefined
        }
        backLabel={
          route.name === 'programme'
            ? 'Explore'
            : route.name === 'course'
              ? (route.prog ? (index?.byProgId.get(route.prog.toLowerCase())?.s ?? 'Programme') : 'Explore')
              : route.name === 'materialList'
                ? 'Explore'
                : route.name === 'assignments'
                  ? 'Desk'
                  : route.name === 'profile'
                    ? 'Settings'
                    : undefined
        }
        isStudioActive={route.name === 'assignments' || route.name === 'assignmentEditor'}
        overlayOpen={Boolean(reader || sheet)}
        routeKey={(route.name === 'assignments' || route.name === 'assignmentEditor') ? 'studio' : route.name === 'desk' ? 'desk' : route.name + ('progId' in route ? `:${route.progId}` : '') + ('code' in route ? `:${route.code ?? ''}` : '') + ('kind' in route ? `:${route.kind}` : '')}
        onNavigate={navigate}
        onOpenSearch={() => navigate('/search')}
        onOpenStudio={() => navigate('/desk/assignments')}
        onOpenSupport={() => setSheet({ kind: 'support', context: 'header' })}
        onOpenGuide={() => setSheet({ kind: 'guide' })}
        onToggleTheme={toggleTheme}
      >
        {body}
      </Shell>

      {/* Lazy Floating Dual-Pill PDF Reader */}
      {reader && readerMod && (
        <readerMod.ReaderView
          docs={reader.docs}
          initialIndex={reader.initialIndex}
          initialPage={reader.initialPage}
          ephemeral={reader.ephemeral}
          sourceBytes={reader.sourceBytes}
          store={store}
          sheetOpen={Boolean(sheet)}
          onDownload={triggerDownload}
          onReportDoc={(doc) => setSheet({ kind: 'feedback', doc })}
          onReportFont={(doc, fontName, page) => setSheet({ kind: 'feedback', doc, fontMeta: { fontName, page } })}
          onOpenTextbookForPaper={index ? (paper) => {
            const book = findBookDocForPaper(index, paper);
            if (book) openReaderBySpec(index, book.spec);
          } : undefined}
          onClose={() => {
            setReader(null);
            if (route.name === 'reader') navigate('/', true);
          }}
        />
      )}

      {/* Lazy Sheets */}
      {sheet?.kind === 'support' && supportMod && (
        <supportMod.SupportSheet store={store} context={sheet.context} onClose={() => setSheet(null)} />
      )}
      {sheet?.kind === 'feedback' && feedbackMod && (
        <feedbackMod.FeedbackSheet store={store} doc={sheet.doc} prefill={sheet.prefill} fontMeta={sheet.fontMeta} onClose={() => setSheet(null)} />
      )}
      {sheet?.kind === 'partner' && partnerMod && (
        <partnerMod.PartnerSheet store={store} onClose={() => setSheet(null)} />
      )}
      {sheet?.kind === 'switch' && switchMod && index && (
        <switchMod.SwitchProgrammeSheet index={index} store={store} onClose={() => setSheet(null)} onExplore={() => navigate('/explore')} />
      )}
      {sheet?.kind === 'share' && (
        <ShareSheet
          title={sheet.title}
          code={sheet.code}
          meta={sheet.meta}
          url={sheet.url}
          citation={sheet.citation}
          onClose={() => setSheet(null)}
        />
      )}
      {sheet?.kind === 'guide' && (
        <Sheet title="How to use SGOU Scholar" subtitle="3 quick habits" onClose={() => setSheet(null)}>
          <div class="hairline-list">
            <div class="list-row"><span class="list-row-main"><span class="list-row-title">1. Pin your programme</span><span class="list-row-meta">Study opens directly to your current semester &amp; resume page.</span></span></div>
            <div class="list-row"><span class="list-row-main"><span class="list-row-title">2. Use universal Search ( / )</span><span class="list-row-meta">Jump by course code, keyword, or typo-tolerant term.</span></span></div>
            <div class="list-row"><span class="list-row-main"><span class="list-row-title">3. Save offline to Desk</span><span class="list-row-meta">Read textbooks, bookmarks &amp; highlights with zero internet.</span></span></div>
          </div>
        </Sheet>
      )}
      {sheet?.kind === 'download' && (
        <Sheet
          title={sheet.done ? 'Saved Offline' : sheet.error ? 'Download Failed' : 'Downloading PDF…'}
          subtitle={`${sheet.doc.fname}.pdf`}
          onClose={() => setSheet(null)}
          footer={sheet.error ? <button type="button" class="btn primary block" onClick={() => triggerDownload(sheet.doc)}>Retry</button> : <button type="button" class="btn secondary block" onClick={() => setSheet(null)}>Done</button>}
        >
          {sheet.error ? (
            <p class="t-body" style={{ color: 'var(--err-ink)' }}>{sheet.error}</p>
          ) : (
            <div>
              <div class="progress-track"><i style={{ width: `${sheet.pct}%` }} /></div>
              <p class="t-sub" style={{ marginTop: '8px' }}>{sheet.done ? 'Available in Desk → Offline anytime.' : `${sheet.pct}% complete`}</p>
            </div>
          )}
        </Sheet>
      )}
      {sheet?.kind === 'rename' && (
        <RenameSheet
          initialName={sheet.name}
          onClose={() => setSheet(null)}
          onSave={(next) => {
            void renameOfflineDownload(store, sheet.url, next).then(() => {
              showToast('Filename updated');
              setSheet(null);
            });
          }}
        />
      )}
      {sheet?.kind === 'freespace' && (
        <Sheet
          title="Free up space"
          subtitle="Remove the 3 largest offline PDFs"
          onClose={() => setSheet(null)}
          footer={
            <button
              type="button"
              class="btn danger block"
              onClick={() => {
                const top3 = [...store.downloads.value].sort((a, b) => b.sizeBytes - a.sizeBytes).slice(0, 3);
                void Promise.all(top3.map((d) => removeOfflineDownload(store, d.url))).then(() => {
                  showToast('Storage cleared');
                  setQuota(null);
                  setSheet(null);
                });
              }}
            >
              Remove 3 largest files
            </button>
          }
        >
          <div class="hairline-list">
            {[...store.downloads.value].sort((a, b) => b.sizeBytes - a.sizeBytes).slice(0, 3).map((d) => (
              <div key={d.url} class="list-row">
                <span class="list-row-main">
                  <span class="list-row-title">{d.fname}.pdf</span>
                  <span class="list-row-meta">{(d.sizeBytes / (1024 * 1024)).toFixed(1)} MB</span>
                </span>
              </div>
            ))}
          </div>
        </Sheet>
      )}
      {sheet?.kind === 'clearall' && (
        <Sheet
          title="Clear all offline files?"
          subtitle={`Removes ${store.downloads.value.length} cached PDFs from this device.`}
          onClose={() => setSheet(null)}
          footer={
            <>
              <button type="button" class="btn secondary" style={{ flex: 1 }} onClick={() => setSheet(null)}>Cancel</button>
              <button type="button" class="btn danger" style={{ flex: 1 }} onClick={() => {
                void clearAllOfflineDownloads(store).then(() => { showToast('Offline downloads cleared'); setQuota(null); setSheet(null); });
              }}>Clear All</button>
            </>
          }
        >
          <p class="t-body">You can always re-download any textbook or question paper later.</p>
        </Sheet>
      )}
    </>
  );
}

function RenameSheet({ initialName, onSave, onClose }: { initialName: string; onSave: (n: string) => void; onClose: () => void }) {
  const [val, setVal] = useState(initialName);
  return (
    <Sheet
      title="Rename Offline PDF"
      onClose={onClose}
      footer={<button type="button" class="btn primary block" disabled={!val.trim()} onClick={() => onSave(val)}>Save Name</button>}
    >
      <label class="field-label" htmlFor="rnInp">File name</label>
      <input id="rnInp" class="field" value={val} maxLength={120} onInput={(e) => setVal((e.currentTarget as HTMLInputElement).value)} />
    </Sheet>
  );
}

render(<App />, document.getElementById('app')!);
