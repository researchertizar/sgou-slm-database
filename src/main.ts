/** Application composition root: loads shared styles, constructs services, mounts routes, and wires browser events. */
import './styles/tokens.css';
import './styles/app.css';

import { findBookDocForPaper, isAiCompanionEnabled, isSafePdfUrl, loadCatalogue } from './data/client';
import { uiLabel } from './i18n/labels';
import type { ActiveReaderHandle } from './reader/reader-view';
import { parseUrl, routeDepth, routeKey, tabForRoute, toPath, type Route } from './router/routes';
import { renderHome } from './screens/home';
import { bindBrowse, renderBrowse, renderProgramme } from './screens/browse';
import type { StorageQuotaInfo } from './screens/library';
import type { InstallState } from './screens/me';
import type { OnboardingState } from './screens/onboarding';
import { bindMaterialList, bindSearch, renderMaterialList, renderSearch } from './screens/search';
import { bindSubject, renderEmptyDetail, renderSubject } from './screens/subject';
import type { Subject } from './types/catalogue';
import { clearAllOfflineDownloads, downloadSemesterPack, removeOfflineDownload, renameOfflineDownload } from './offline/downloads';
import { createPwaUpdateController } from './pwa/updates';
import { migrateLegacyV1State } from './state/migration';
import { createStore } from './state/store';
import { initAnalyticsCollectors, pushDiagnosticError, recordLocalBreadcrumb, recordZeroSearch, setTelemetryOptOutFlag, trackEvent } from './telemetry/analytics';
import type { CatalogueIndex, Doc, Level, WindowClass } from './types/catalogue';
import { closeSheet, isSheetOpen, openSheet, setDialogWindowClassGetter } from './ui/dialog';
import { ICON_SPRITE, brandMarkSvg, icon } from './ui/icons';
import { applyTheme, computeWindowClass, copyToClipboard, dismissUpdateToast, renderNavItems, showSnack, showUpdateToast } from './ui/shell';

declare const __APP_VERSION__: string;
const APP_VERSION = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : 'v2.0.2';

const loadReaderMod = () => import('./reader/reader-view');
const loadSupportMod = () => import('./sheets/support');
const loadPartnerMod = () => import('./sheets/partner');
const loadReportMod = () => import('./sheets/report');
const loadUtilityMod = () => import('./sheets/utility');
const loadAiMod = () => import('./sheets/ai-companion');
let errorScreenMod: typeof import('./screens/error') | null = null;
let libraryScreenMod: typeof import('./screens/library') | null = null;
let meScreenMod: typeof import('./screens/me') | null = null;
let onboardingScreenMod: typeof import('./screens/onboarding') | null = null;

function lazyScreenHtml<T>(
  cached: T | null,
  loader: () => Promise<T>,
  renderWith: (mod: T) => string,
  onLoaded: () => void
): string {
  if (cached) return renderWith(cached);
  void loader().then(() => onLoaded());
  return '<div class="px" style="padding-top:var(--sg-sp-6)"><p class="sub">Loading…</p></div>';
}

interface DeferredPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice?: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

/** Load the catalogue and local state first, then route/render; optional screens remain dynamically imported. */
function bootstrap(): void {
  const store = createStore();
  const initQ = new URLSearchParams(location.search);
  const urlTheme = initQ.get('theme');
  applyTheme(urlTheme === 'light' || urlTheme === 'dark' ? urlTheme : store.getTheme());

  let index: CatalogueIndex | null = null;
  let version = APP_VERSION;
  let wsc: WindowClass = computeWindowClass(window.innerWidth);
  let curRoute: Route | null = null;
  let lastListRoute: Route = { name: 'home' };
  let activeReader: ActiveReaderHandle | null = null;
  let deferredInstall: DeferredPromptEvent | null = null;
  let installedRuntime =
    Boolean(window.matchMedia?.('(display-mode: standalone)')?.matches) ||
    Boolean(window.matchMedia?.('(display-mode: window-controls-overlay)')?.matches) ||
    Boolean((navigator as { standalone?: boolean }).standalone);
  let histSeq = typeof history.state?.sgIdx === 'number' ? Number(history.state.sgIdx) : 0;
  let readerPopBypass = false;
  let routeEnteredAt = Date.now();
  let pdfRuntimePreloaded = false;
  const scrollCache = new Map<number, number>();

  const schedulePdfRuntimePreload = () => {
    if (pdfRuntimePreloaded) return;
    pdfRuntimePreloaded = true;
    const run = () => void loadReaderMod().then(({ preloadPdfRuntime }) => preloadPdfRuntime());
    const ric = (window as Window & { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => void }).requestIdleCallback;
    if (ric) ric(run, { timeout: 1500 });
    else window.setTimeout(run, 350);
  };

  const isAppInstalled = () => installedRuntime;
  const pwaUpdates = createPwaUpdateController();
  const applyAppUpdate = () => {
    dismissUpdateToast();
    if (!pwaUpdates.applyUpdate()) location.reload();
  };
  let wasUpdateAvailable = false;
  const getInstallState = (): InstallState =>
    isAppInstalled() ? 'installed' : deferredInstall ? 'prompt' : 'help';

  const obState: OnboardingState = { step: 1, lv: '', pi: null, sem: 1 };

  setDialogWindowClassGetter(() => wsc);
  document.documentElement.dataset.wsc = wsc;

  const openSupport = (amount = 25, context: 'home' | 'download' | 'ai' = 'home') => {
    void loadSupportMod().then(({ openSupportSheet }) => openSupportSheet(store, amount, trackEvent, context));
  };
  const openReport = (doc: Doc | null) => {
    void loadReportMod().then(({ openReportSheet }) => openReportSheet(store, doc));
  };
  const openPartner = () => {
    void loadPartnerMod().then(({ openPartnerSheet }) => openPartnerSheet(store));
  };

  const syncRouteMetadata = (route: Route) => {
    if (!index) return;
    let title = 'SGOU Scholar | Study Materials';
    let description = 'Find SGOU self-learning materials and previous question papers. Read online or save materials for offline study.';
    if (route.name === 'programme') {
      const programme = index.byProgId.get(route.progId);
      if (programme) {
        title = `${programme.s} | SGOU Scholar`;
        description = `${programme.s}: browse semester subjects, self-learning materials and available previous question papers.`;
      }
    } else if (route.name === 'subject') {
      const subject = route.code ? index.byCode.get(route.code.toUpperCase()) : route.key ? index.byKey.get(route.key) : undefined;
      if (subject) {
        const programme = index.programmes[subject.pi];
        title = `${subject.name} (${subject.code}) | SGOU Scholar`;
        description = `${subject.name} ${subject.code}, ${programme?.s ?? 'SGOU'} Semester ${subject.sem}: open its textbook and available question papers.`;
      }
    } else if (route.name === 'reader' && route.spec) {
      const doc = index.docFromSpec(route.spec);
      if (doc) {
        title = `${doc.name} | SGOU Scholar Reader`;
        description = `${doc.kind === 'book' ? 'Self-learning material' : 'Previous question paper'} for ${doc.name}. Read online or save it for offline study.`;
      }
    } else if (route.name === 'search' || route.name === 'materialList') {
      title = 'Search SGOU study materials | SGOU Scholar';
      description = 'Search SGOU textbooks and previous question papers by course code, subject, programme or semester.';
    } else if (route.name === 'library') {
      title = 'Your Library | SGOU Scholar';
      description = 'Open saved, recent and offline SGOU study materials on this device.';
    } else if (route.name === 'me') {
      title = 'Settings | SGOU Scholar';
      description = 'Manage your local study preferences, accessibility, privacy and offline experience.';
    }
    document.title = title;
    const canonicalPath = toPath(route).split('?')[0] || '/';
    const canonical = `${location.origin}${canonicalPath}`;
    const setContent = (selector: string, value: string) => document.querySelector<HTMLMetaElement>(selector)?.setAttribute('content', value);
    setContent('meta[name="description"]', description);
    setContent('meta[property="og:title"]', title);
    setContent('meta[property="og:description"]', description);
    setContent('meta[property="og:url"]', canonical);
    setContent('meta[name="twitter:title"]', title);
    setContent('meta[name="twitter:description"]', description);
    document.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.setAttribute('href', canonical);
  };

  initAnalyticsCollectors(() => ({
    appVersion: version,
    theme: store.getTheme(),
    wsc,
    route: location.pathname + location.search
  }));

  const root = document.getElementById('app')!;
  root.innerHTML = `
    ${ICON_SPRITE}
    <div class="app-root" id="appRoot" data-wsc="${wsc}" data-split="0" data-onb="0">
      <aside class="nav-rail" id="navRail" aria-label="Primary navigation"></aside>
      <div class="main-col">
        <header class="desk-top">
          <a href="/" data-nav="/" class="brand">
            <span class="brand-mark">${brandMarkSvg()}</span>
            <span class="brand-text">
              <span class="brand-title">SGOU Scholar</span>
              <span class="brand-credit">by Ahayas</span>
            </span>
          </a>
          <nav class="desk-nav" id="deskNav" aria-label="Primary navigation"></nav>
          <div class="desk-search-wrap">
            <label class="search-pill">
              ${icon('search', 's')}
              <input id="deskSearchInput" type="search" placeholder="Search subjects, codes, or semester..." aria-label="Search subjects or course codes" autocomplete="off">
              <span class="kbd-hint">/</span>
            </label>
          </div>
          <div class="desk-right">
            <span class="net-pill" id="deskNetPill"><span class="net-dot"></span><span id="deskNetText">Online</span></span>
            <button class="support-btn" data-act="support">${icon('heart', 's')}<span>Support</span></button>
            <button class="circle-btn" data-act="theme" aria-label="Appearance">${icon('moon', 's')}</button>
            <button class="circle-btn" data-act="keys" aria-label="Keyboard shortcuts">${icon('kbd', 's')}</button>
          </div>
        </header>

        <header class="mob-top">
          <a href="/" data-nav="/" class="brand">
            <span class="brand-mark">${brandMarkSvg()}</span>
            <span class="brand-text">
              <span class="brand-title">SGOU Scholar</span>
              <span class="brand-credit">by Ahayas</span>
            </span>
          </a>
          <div class="mob-top-actions">
            <button class="circle-btn heart" data-act="support" aria-label="Support">${icon('heart', 's')}</button>
            <button class="circle-btn" data-act="theme" aria-label="Appearance">${icon('moon', 's')}</button>
          </div>
        </header>

        <div class="offbar" id="offbar" role="status" hidden>You are offline. Saved materials remain available.</div>
        <div class="panes">
          <main class="pane" id="panePrimary" tabindex="-1"></main>
          <section class="pane" id="paneDetail" aria-label="Subject details"></section>
        </div>
        <nav class="nav-bottom" id="navBottom" aria-label="Primary navigation"></nav>
      </div>
      <aside class="install-banner" id="installBanner" role="region" aria-label="Install App" hidden>
        <div class="install-inner">
          <div class="install-brand-pill">
            <span class="install-app-icon"><img src="/assets/icons/icon-192.png?v=20261203_01" alt="SGOU Scholar" width="34" height="34"></span>
            <span class="install-text-group">
              <b class="install-title">SGOU Scholar App</b>
              <small class="install-subtitle">Offline study access</small>
            </span>
          </div>
          <div class="install-actions">
            <button class="install-btn" id="installBannerBtn" type="button" data-act="installPrompt">Install</button>
            <button class="install-dismiss" id="installBannerDismiss" type="button" data-act="installhide" aria-label="Dismiss install prompt">${icon('x', 's')}</button>
          </div>
        </div>
      </aside>
    </div>`;

  const appRoot = document.getElementById('appRoot')!;
  const panePrimary = document.getElementById('panePrimary')!;
  const paneDetail = document.getElementById('paneDetail')!;
  const navRail = document.getElementById('navRail')!;
  const navBottom = document.getElementById('navBottom')!;
  const deskNav = document.getElementById('deskNav')!;
  const deskSearchInput = document.getElementById('deskSearchInput') as HTMLInputElement;
  const deskNetPill = document.getElementById('deskNetPill')!;
  const deskNetText = document.getElementById('deskNetText')!;
  const offbar = document.getElementById('offbar')!;
  const installBanner = document.getElementById('installBanner')!;

  const syncInstallBanner = () => {
    installBanner.hidden = isAppInstalled() || store.get('installHide', false) || !deferredInstall || !store.get('installInviteEligible', false);
  };

  const paneSwap = (pane: HTMLElement, nextEl: HTMLElement, animate: boolean) => {
    const prevList = Array.from(pane.children) as HTMLElement[];
    prevList.forEach((p) => {
      if (p.classList.contains('screen-exit')) p.remove();
    });
    const outgoing = Array.from(pane.children) as HTMLElement[];
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (animate && outgoing.length && !reduced) {
      outgoing.forEach((prev) => {
        prev.className = 'screen-exit';
        prev.setAttribute('aria-hidden', 'true');
        prev.style.pointerEvents = 'none';
        window.setTimeout(() => prev.remove(), 220);
      });
      pane.appendChild(nextEl);
    } else {
      pane.replaceChildren(nextEl);
    }
  };

  const deskNavEl = deskNav;
  let lastQuotaInfo: StorageQuotaInfo | null = null;
  const initChromeBars = () => {
    const lang = store.getLang();
    document.documentElement.lang = lang === 'ml' ? 'ml' : 'en';
    deskNavEl.innerHTML = `
      <a href="/" data-nav="/" data-tab="home">${uiLabel('Home', lang)}</a>
      <a href="/browse" data-nav="/browse" data-tab="browse">${uiLabel('Programmes', lang)}</a>
      <a href="/search" data-nav="/search" data-tab="search">${uiLabel('Search', lang)}</a>
      <a href="/library" data-nav="/library" data-tab="library">${uiLabel('Library', lang)} <span class="nav-pill-cnt" id="deskLibCnt">0</span></a>
      <a href="/me" data-nav="/me" data-tab="me">${uiLabel('Settings', lang)}</a>`;
    navBottom.innerHTML = renderNavItems('home', false, lang);
    navRail.innerHTML = `
      <a href="/" data-nav="/" class="brand-mark" style="margin-bottom:8px" aria-label="SGOU Scholar Home">${brandMarkSvg()}</a>
      ${renderNavItems('home', true, lang)}
      <div class="rail-spacer"></div>
      <button class="circle-btn" data-act="support" aria-label="Support" style="color:var(--sg-heart)">${icon('heart', 's')}</button>
      <button class="circle-btn" data-act="theme" aria-label="Appearance">${icon('moon', 's')}</button>`;
  };
  initChromeBars();

  const syncNavChrome = (activeTab: string, libCount: number) => {
    const expectedHref =
      activeTab === 'browse' ? '/browse' : activeTab === 'search' ? '/search' : activeTab === 'library' ? '/library' : activeTab === 'me' ? '/me' : '/';
    [deskNavEl, navBottom, navRail].forEach((navRoot) => {
      navRoot.querySelectorAll<HTMLAnchorElement>('a[data-nav]').forEach((link) => {
        const match = link.dataset.nav === expectedHref;
        if (match) link.setAttribute('aria-current', 'page');
        else link.removeAttribute('aria-current');
      });
    });
    const cntEl = document.getElementById('deskLibCnt');
    if (cntEl) {
      cntEl.textContent = String(libCount);
      cntEl.classList.toggle('has-items', libCount > 0);
    }
  };

  const syncOnline = () => {
    const on = navigator.onLine !== false;
    offbar.hidden = on;
    deskNetPill.classList.toggle('offline', !on);
    deskNetText.textContent = on ? 'Online' : 'Offline';
  };
  window.addEventListener('online', syncOnline);
  window.addEventListener('offline', syncOnline);
  syncOnline();

  const curHistIdx = (): number => (typeof history.state?.sgIdx === 'number' ? Number(history.state.sgIdx) : histSeq);

  const saveCurrentScroll = () => {
    const scr = panePrimary.querySelector('.screen') as HTMLElement | null;
    if (scr) scrollCache.set(curHistIdx(), scr.scrollTop);
  };

  if (typeof history.state?.sgIdx !== 'number') {
    history.replaceState({ sgIdx: histSeq, sgPath: location.pathname + location.search }, '', location.href);
  }

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstall = e as DeferredPromptEvent;
    installedRuntime = false;
    render(true);
  });

  window.addEventListener('appinstalled', () => {
    deferredInstall = null;
    installedRuntime = true;
    showSnack('SGOU Scholar installed');
    render(true);
  });

  const navRelated = navigator as { getInstalledRelatedApps?: () => Promise<unknown[]> };
  if (typeof navRelated.getInstalledRelatedApps === 'function') {
    void navRelated
      .getInstalledRelatedApps()
      .then((apps) => {
        if (Array.isArray(apps) && apps.length > 0 && !installedRuntime) {
          installedRuntime = true;
          render(true);
        }
      })
      .catch(() => {});
  }

  const handleInstallAction = async () => {
    if (isAppInstalled()) {
      showSnack('SGOU Scholar is already installed on this device');
      return;
    }
    if (deferredInstall) {
      const promptEvt = deferredInstall;
      deferredInstall = null;
      try {
        await promptEvt.prompt();
        const choice = await promptEvt.userChoice;
        if (choice?.outcome === 'accepted') {
          installedRuntime = true;
          showSnack('Installing SGOU Scholar...');
        }
      } catch {
        void loadUtilityMod().then(({ openInstallHelpSheet }) => openInstallHelpSheet());
      }
      render(true);
      return;
    }
    void loadUtilityMod().then(({ openInstallHelpSheet }) => openInstallHelpSheet());
  };

  const navigate = (route: Route, replace = false) => {
    const nextPath = toPath(route);
    saveCurrentScroll();
    if (replace) {
      history.replaceState({ sgIdx: curHistIdx(), sgPath: nextPath }, '', nextPath);
    } else if (location.pathname + location.search !== nextPath) {
      histSeq = Math.max(histSeq, curHistIdx()) + 1;
      history.pushState({ sgIdx: histSeq, sgPath: nextPath }, '', nextPath);
    }
    render(false, !replace);
  };

  const navigatePath = (path: string, replace = false) => {
    const parsed = parseUrl(new URL(path, location.origin), false);
    navigate(parsed, replace);
  };

  const resolveSubject = (route: Extract<Route, { name: 'subject' }>) => {
    if (!index) return undefined;
    if (route.key) {
      const hit = index.byKey.get(route.key);
      if (hit) return hit;
    }
    if (route.prog && route.code) {
      const codeUpper = route.code.toUpperCase();
      const prog = index.byProgId.get(route.prog.toLowerCase());
      const hit = prog?.courses.find((c) => c.code.toUpperCase() === codeUpper);
      if (hit) return hit;
    }
    if (route.code) {
      const codeUpper = route.code.toUpperCase();
      const mine = store.getMine();
      const myProg = mine != null ? index.programmes[mine] : undefined;
      const mineHit = myProg?.courses.find((c) => c.code.toUpperCase() === codeUpper);
      return mineHit ?? index.byCode.get(codeUpper);
    }
    return undefined;
  };

  const openDocReader = (spec: string, pageOverride?: number) => {
    if (!index) return;
    const parts = spec.split('|');
    let docs: Doc[] = [];
    let startIdx = 0;

    if (parts[0] === 'c') {
      const subj = index.byKey.get(parts[1] ?? '');
      if (!subj) return;
      docs = index.docsOf(subj);
      startIdx = Number(parts[2] ?? 0);
    } else {
      const d = index.docFromSpec(spec);
      if (!d) return;
      docs = [d];
    }

    const targetSpec = docs[startIdx]?.spec || spec;
    const initialPage = pageOverride ?? store.getDocPage(targetSpec);
    if (store.getCrDismissedSpec() === targetSpec) {
      store.setCrDismissedSpec('');
    }

    activeReader?.close(true);
    if (curRoute?.name !== 'reader' && !history.state?.sgReader) {
      history.pushState({ sgIdx: curHistIdx(), sgPath: location.pathname + location.search, sgReader: true }, '', location.href);
    }
    void loadReaderMod().then(({ launchReader }) => {
      activeReader = launchReader({
        docs,
        index: startIdx,
        initialPage,
        store,
        isDesktop: () => wsc === 'expanded',
        onMoreActions: (doc) =>
          void loadUtilityMod().then(({ openDocActionsSheet, openDownloadSheet }) =>
            openDocActionsSheet({
              store,
              doc,
              onDownload: () =>
                openDownloadSheet({
                  store,
                  doc,
                  onOpenDoc: (sp) => openDocReader(sp, 1),
                  onAfterChange: () => render(true),
                  onSuccessfulDownload: () => { store.set('installInviteEligible', true); syncInstallBanner(); },
                  onSupportNudge: () => openSupport(25, 'download')
                }),
              onReport: () => openReport(doc),
              isFullscreen: activeReader?.isFullscreen(),
              onToggleFullscreen: () => activeReader?.toggleFullscreen(),
              onOpenBook:
                doc.kind === 'paper' && index && findBookDocForPaper(index, doc)
                  ? () => {
                      const book = index ? findBookDocForPaper(index, doc) : null;
                      if (book) openDocReader(book.spec);
                    }
                  : undefined
            })
          ),
        onReportDoc: (doc) => openReport(doc),
        hasBookForPaper: (doc) => Boolean(index && findBookDocForPaper(index, doc)),
        onSuccessfulRead: () => {
          store.set('installInviteEligible', true);
          syncInstallBanner();
        },
        onOpenBookForPaper: (doc) => {
          const book = index ? findBookDocForPaper(index, doc) : null;
          if (book) openDocReader(book.spec);
        },
        onOpenAi: (doc, page, selectedText, pageText, dockEl) => {
          if (!isAiCompanionEnabled()) return;
          void loadAiMod().then(({ openAiCompanion }) =>
            openAiCompanion({
              store,
              doc,
              page,
              selectedText,
              pageText,
              dockEl,
              onUnlockSupport: () => openSupport(25, 'ai')
            })
          );
        },
        onClose: (silent) => {
          activeReader = null;
          if (!silent && history.state?.sgReader) {
            readerPopBypass = true;
            history.back();
          }
          if (!silent && curRoute?.name === 'reader') {
            navigate(lastListRoute, true);
            return;
          }
          if (curRoute?.name === 'home') render(true);
        }
      });
    });
    trackEvent('reader_open', {
      spec: targetSpec,
      title: docs[startIdx]?.name,
      prog: docs[startIdx]?.prog || '',
      code: docs[startIdx]?.code || '',
      kind: docs[startIdx]?.kind || ''
    });
  };

  let browseFilterQuery = '';

  const mountPane = (pane: HTMLElement, route: Route | { name: 'empty' }, anim: string, restoreScroll?: number) => {
    const idx = index;
    if (!idx) return;
    const nextKey = route.name === 'empty' ? 'empty' : routeKey(route);
    const sameKey = pane.dataset.k === nextKey;
    const prevScroll = sameKey ? ((pane.querySelector('.screen') as HTMLElement | null)?.scrollTop ?? 0) : 0;

    const el = document.createElement('div');
    el.className = `screen ${anim}`.trim();

    if (route.name === 'empty') {
      el.innerHTML = renderEmptyDetail();
      pane.replaceChildren(el);
      pane.dataset.k = 'empty';
      return;
    }

    let mountedSubject: Subject | null = null;
    switch (route.name) {
      case 'setup':
        el.innerHTML = lazyScreenHtml(
          onboardingScreenMod,
          () => import('./screens/onboarding').then((m) => { onboardingScreenMod = m; return m; }),
          (m) => m.renderOnboarding(idx, obState),
          () => { if (curRoute?.name === 'setup') render(true); }
        );
        break;
      case 'home': {
        const ogMode = new URLSearchParams(location.search).get('og') === '1';
        const ogProgIdx = idx.byProgId.get('bca')?.index ?? idx.byProgId.get('ba-english')?.index ?? 0;
        const homeStore =
          ogMode && store.getMine() === null
            ? {
                ...store,
                getMine: () => ogProgIdx,
                getStars: () => (store.getStars().length ? store.getStars() : [ogProgIdx])
              }
            : store;
        el.innerHTML = renderHome({ index: idx, store: homeStore, installAvailable: Boolean(deferredInstall) && !isAppInstalled() });
        break;
      }
      case 'browse':
        el.innerHTML = renderBrowse(store, route.level ?? '', browseFilterQuery);
        break;
      case 'programme': {
        const prog =
          idx.byProgId.get(route.progId.toLowerCase()) ??
          idx.programmes[Number(route.progId)];
        if (!prog) {
          el.innerHTML = lazyScreenHtml(
            errorScreenMod,
            () => import('./screens/error').then((m) => { errorScreenMod = m; return m; }),
            (m) => m.renderNotFoundScreen(`/programme/${route.progId}`),
            () => { if (curRoute?.name === 'programme') render(true); }
          );
          trackEvent('not_found_hit', { path: `/programme/${route.progId}`, kind: 'programme' });
        } else {
          el.innerHTML = renderProgramme({ index: idx, store, prog, sem: route.sem });
          trackEvent('programme_open', { prog: prog.s, prog_id: prog.id, lv: prog.l, sem: route.sem || 0 });
        }
        break;
      }
      case 'subject': {
        const subj = resolveSubject(route);
        if (!subj) {
          el.innerHTML = lazyScreenHtml(
            errorScreenMod,
            () => import('./screens/error').then((m) => { errorScreenMod = m; return m; }),
            (m) => m.renderNotFoundScreen(`/course/${route.code ?? route.key ?? ''}`),
            () => { if (curRoute?.name === 'subject') render(true); }
          );
          trackEvent('not_found_hit', { path: `/course/${route.code ?? route.key ?? ''}`, kind: 'subject' });
        } else {
          mountedSubject = subj;
          const backPath = toPath(lastListRoute);
          el.innerHTML = renderSubject({ index: idx, store, subject: subj, backPath });
          trackEvent('subject_open', {
            code: subj.code,
            prog: idx.programmes[subj.pi]?.s || '',
            prog_id: idx.programmes[subj.pi]?.id || '',
            lv: idx.programmes[subj.pi]?.l || ''
          });
          schedulePdfRuntimePreload();
        }
        break;
      }
      case 'search':
        el.innerHTML = renderSearch({ query: route.query });
        break;
      case 'materialList':
        el.innerHTML = renderMaterialList(route.kind);
        break;
      case 'library':
        el.innerHTML = lazyScreenHtml(
          libraryScreenMod,
          () => import('./screens/library').then((m) => { libraryScreenMod = m; return m; }),
          (m) => m.renderLibrary(idx, store, route.tab ?? 'saved', lastQuotaInfo),
          () => { if (curRoute?.name === 'library') render(true); }
        );
        schedulePdfRuntimePreload();
        if ((route.tab ?? 'saved') === 'dl' && navigator.storage?.estimate) {
          void navigator.storage.estimate().then((est) => {
            if (typeof est.usage === 'number' && typeof est.quota === 'number') {
              const changed = !lastQuotaInfo || lastQuotaInfo.usage !== est.usage || lastQuotaInfo.quota !== est.quota;
              lastQuotaInfo = { usage: est.usage, quota: est.quota };
              if (changed && curRoute?.name === 'library' && (curRoute.tab ?? 'saved') === 'dl') render(true);
            }
          }).catch(() => {});
        }
        break;
      case 'me':
        el.innerHTML = lazyScreenHtml(
          meScreenMod,
          () => import('./screens/me').then((m) => { meScreenMod = m; return m; }),
          (m) => m.renderMe(idx, store, version, getInstallState(), pwaUpdates.getState().available),
          () => { if (curRoute?.name === 'me') render(true); }
        );
        break;
      case 'reader':
        el.innerHTML = renderHome({ index: idx, store, installAvailable: Boolean(deferredInstall) && !isAppInstalled() });
        break;
      case 'notFound':
        el.innerHTML = lazyScreenHtml(
          errorScreenMod,
          () => import('./screens/error').then((m) => { errorScreenMod = m; return m; }),
          (m) => m.renderNotFoundScreen(route.path),
          () => { if (curRoute?.name === 'notFound') render(true); }
        );
        trackEvent('not_found_hit', { path: route.path, kind: 'route' });
        break;
    }

    paneSwap(pane, el, Boolean(anim));
    pane.dataset.k = nextKey;

    if (route.name === 'browse') {
      bindBrowse(el, idx, store, route.level ?? '');
      el.querySelector('#bf')?.addEventListener('input', (ev) => {
        browseFilterQuery = (ev.target as HTMLInputElement).value;
      });
    }
    if (route.name === 'search') {
      bindSearch(
        el,
        idx,
        store,
        (q) => {
          route.query = q;
          if (deskSearchInput.value !== q) deskSearchInput.value = q;
          const nextQPath = toPath({ name: 'search', query: q });
          if (location.pathname + location.search !== nextQPath) {
            history.replaceState({ sgIdx: curHistIdx(), sgPath: nextQPath }, '', nextQPath);
          }
        },
        () => {},
        (q) => recordZeroSearch(q)
      );
    }
    if (route.name === 'materialList') bindMaterialList(el, idx, route.kind, () => {});
    if (route.name === 'subject' && mountedSubject) {
      bindSubject(el, mountedSubject.code, idx.docsOf(mountedSubject)[0]!.spec);
    }

    if (restoreScroll != null && restoreScroll > 0) {
      el.scrollTop = restoreScroll;
    } else if (sameKey && prevScroll > 0) {
      el.scrollTop = prevScroll;
    }

    const centerActiveChips = () => {
      el.querySelectorAll<HTMLElement>('.chips').forEach((strip) => {
        const active = strip.querySelector<HTMLElement>('[aria-pressed="true"], [aria-current="true"]');
        if (!active || strip.scrollWidth <= strip.clientWidth) return;
        const left = active.offsetLeft - Math.max(0, (strip.clientWidth - active.offsetWidth) / 2);
        strip.scrollLeft = Math.max(0, left);
      });
    };
    centerActiveChips();
    requestAnimationFrame(centerActiveChips);
  };

  const render = (force = false, isPush = false) => {
    if (!index) return;
    wsc = computeWindowClass(window.innerWidth);
    appRoot.dataset.wsc = wsc;
    document.documentElement.dataset.wsc = wsc;

    const ogMode = new URLSearchParams(location.search).get('og') === '1';
    const needsSetup = !ogMode && store.getMine() === null && !store.get('skip', false);
    const parsed = parseUrl(new URL(location.href), needsSetup);
    syncRouteMetadata(parsed);
    if (parsed.name === 'search' && parsed.assignmentRemovedNotice) {
      showSnack('Assignments were removed due to unreliable university updates.');
      history.replaceState({ sgIdx: curHistIdx(), sgPath: '/search' }, '', '/search');
    }

    const isOnb = parsed.name === 'setup';
    appRoot.dataset.onb = isOnb ? '1' : '0';
    appRoot.classList.toggle('push-depth', parsed.name === 'programme' || parsed.name === 'subject');
    const canSplit =
      window.innerWidth >= 840 &&
      parsed.name === 'subject' &&
      (lastListRoute.name === 'programme' || lastListRoute.name === 'library');
    appRoot.dataset.split = canSplit ? '1' : '0';

    if (parsed.name !== 'subject' && !isOnb && parsed.name !== 'reader' && parsed.name !== 'notFound') {
      lastListRoute = parsed;
    }
    if (parsed.name === 'search') {
      if (deskSearchInput.value !== (parsed.query ?? '')) deskSearchInput.value = parsed.query ?? '';
    } else if (deskSearchInput.value && curRoute?.name === 'search') {
      deskSearchInput.value = '';
    }

    let anim = '';
    if (wsc === 'compact' && curRoute && !force) {
      const dPrev = routeDepth(curRoute);
      const dNext = routeDepth(parsed);
      anim = dNext > dPrev ? 'push' : dNext < dPrev ? 'pop' : 'fade';
    } else if (curRoute && !force && curRoute.name !== parsed.name) {
      anim = 'fade';
    }

    const savedScroll = !force && !isPush ? scrollCache.get(curHistIdx()) : undefined;
    const applyDomUpdate = () => {
      if (canSplit) {
        if (force || panePrimary.dataset.k !== routeKey(lastListRoute)) {
          mountPane(panePrimary, lastListRoute, '', savedScroll);
        }
        if (force || paneDetail.dataset.k !== routeKey(parsed)) {
          mountPane(paneDetail, parsed, 'fade');
        }
      } else {
        if (force || panePrimary.dataset.k !== routeKey(parsed)) {
          mountPane(panePrimary, parsed, anim, savedScroll);
        }
        paneDetail.replaceChildren();
        paneDetail.dataset.k = '';
      }
      const activeTab = tabForRoute(parsed, tabForRoute(lastListRoute));
      const libCount = store.getSaved().length + store.getDownloads().length;
      syncNavChrome(activeTab, libCount);
    };

    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const docWithVt = document as Document & { startViewTransition?: (cb: () => void) => unknown };
    const useViewTransition =
      !force &&
      !reducedMotion &&
      wsc !== 'compact' &&
      Boolean(curRoute) &&
      curRoute?.name !== parsed.name &&
      typeof docWithVt.startViewTransition === 'function';

    if (useViewTransition) {
      try {
        docWithVt.startViewTransition!(applyDomUpdate);
      } catch {
        applyDomUpdate();
      }
    } else {
      applyDomUpdate();
    }

    if (curRoute?.name !== parsed.name || force) {
      const nowMs = Date.now();
      const dwellMs = curRoute ? Math.max(0, nowMs - routeEnteredAt) : 0;
      recordLocalBreadcrumb('route_view', `${curRoute?.name || 'boot'}->${parsed.name} (${dwellMs}ms)`);
      if (curRoute?.name !== parsed.name) routeEnteredAt = nowMs;
    }
    curRoute = parsed;
    syncInstallBanner();

    if (parsed.name === 'reader') {
      if (parsed.spec) {
        openDocReader(parsed.spec, parsed.page);
      } else if (parsed.url) {
        let matched: Doc | undefined;
        if (index) {
          for (const s of index.subjects) {
            matched = index.docsOf(s).find((d) => d.url === parsed.url);
            if (matched) break;
          }
        }
        if (matched) {
          openDocReader(matched.spec, parsed.page);
        } else if (isSafePdfUrl(parsed.url)) {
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
            fname: parsed.title || 'SGOU Document'
          };
          activeReader?.close(true);
          void loadReaderMod().then(({ launchReader }) => {
            activeReader = launchReader({
              docs: [adHoc],
              index: 0,
              initialPage: parsed.page ?? 1,
              store,
              isDesktop: () => wsc === 'expanded',
              onMoreActions: () =>
                void loadUtilityMod().then(({ openDocActionsSheet, openDownloadSheet }) =>
                  openDocActionsSheet({
                    store,
                    doc: adHoc,
                    onDownload: () =>
                      openDownloadSheet({
                        store,
                        doc: adHoc,
                        onOpenDoc: () => {},
                        onAfterChange: () => render(true),
                        onSuccessfulDownload: () => { store.set('installInviteEligible', true); syncInstallBanner(); },
                        onSupportNudge: () => openSupport(25, 'download')
                      }),
                    onReport: () => openReport(adHoc)
                  })
                ),
              onReportDoc: () => openReport(adHoc),
              onOpenAi: () => {},
              onClose: () => {
                activeReader = null;
                navigate(lastListRoute, true);
              }
            });
          });
        } else {
          showSnack('Blocked untrusted document URL');
          mountPane(panePrimary, { name: 'notFound', path: location.pathname + location.search }, 'fade');
        }
      }
    }
  };

  deskSearchInput.addEventListener('input', () => {
    const q = deskSearchInput.value;
    if (curRoute?.name !== 'search') {
      navigate({ name: 'search', query: q });
    } else {
      const sq = document.getElementById('sq') as HTMLInputElement | null;
      if (sq && sq.value !== q) {
        sq.value = q;
        sq.dispatchEvent(new Event('input'));
      }
    }
  });

  document.addEventListener('click', (e) => {
    const target = e.target as HTMLElement | null;
    if (!target || !index) return;

    const backEl = target.closest<HTMLElement>('[data-back]');
    if (backEl) {
      e.preventDefault();
      closeSheet(true);
      if (curHistIdx() > 0) {
        history.back();
      } else {
        navigatePath(backEl.dataset.back || '/', true);
      }
      return;
    }

    const navEl = target.closest<HTMLElement>('[data-nav]');
    if (navEl) {
      e.preventDefault();
      closeSheet(true);
      navigatePath(navEl.dataset.nav || '/', navEl.dataset.navReplace === '1');
      return;
    }

    const readEl = target.closest<HTMLElement>('[data-read]');
    if (readEl) {
      const p = Number(readEl.dataset.readPage);
      const pageOverride = Number.isInteger(p) && p > 0 ? p : undefined;
      openDocReader(readEl.dataset.read || '', pageOverride);
      return;
    }

    if (target.closest('[data-resume]') && !target.closest('[data-act]')) {
      const cr = store.getContinueReading();
      if (cr) openDocReader(cr.spec, cr.page);
      return;
    }

    const dlEl = target.closest<HTMLElement>('[data-dl]');
    if (dlEl) {
      const doc = index.docFromSpec(dlEl.dataset.dl || '');
      if (doc) {
        void loadUtilityMod().then(({ openDownloadSheet }) =>
          openDownloadSheet({
            store,
            doc,
            onOpenDoc: (sp) => openDocReader(sp, 1),
            onAfterChange: () => render(true),
            onSuccessfulDownload: () => { store.set('installInviteEligible', true); syncInstallBanner(); },
            onSupportNudge: () => openSupport(25, 'download')
          })
        );
      }
      return;
    }

    const repEl = target.closest<HTMLElement>('[data-rep-spec]');
    if (repEl) {
      const doc = index.docFromSpec(repEl.dataset.repSpec || '');
      openReport(doc);
      return;
    }

    const fillEl = target.closest<HTMLElement>('[data-fill]');
    if (fillEl) {
      const q = fillEl.dataset.fill || '';
      const sq = document.getElementById('sq') as HTMLInputElement | null;
      if (sq) {
        sq.value = q;
        deskSearchInput.value = q;
        sq.dispatchEvent(new Event('input'));
        sq.focus();
      } else {
        navigate({ name: 'search', query: q });
      }
      return;
    }

    const obLv = target.closest<HTMLElement>('[data-ob-lv]');
    if (obLv) {
      obState.lv = (obLv.dataset.obLv as Level) || '';
      obState.pi = null;
      panePrimary.querySelectorAll<HTMLElement>('[data-ob-lv]').forEach((b) => {
        b.setAttribute('aria-checked', String(b.dataset.obLv === obState.lv));
      });
      const nextBtn = panePrimary.querySelector<HTMLButtonElement>('[data-act="obnext"]');
      if (nextBtn) nextBtn.disabled = !obState.lv;
      return;
    }
    const obPi = target.closest<HTMLElement>('[data-ob-pi]');
    if (obPi) {
      obState.pi = Number(obPi.dataset.obPi);
      const validSems = index.programmes[obState.pi]?.semNums ?? [1];
      if (!validSems.includes(obState.sem)) obState.sem = validSems[0] ?? 1;
      panePrimary.querySelectorAll<HTMLElement>('[data-ob-pi]').forEach((b) => {
        b.setAttribute('aria-checked', String(Number(b.dataset.obPi) === obState.pi));
      });
      const nextBtn = panePrimary.querySelector<HTMLButtonElement>('[data-act="obnext"]');
      if (nextBtn) nextBtn.disabled = obState.pi == null;
      return;
    }
    const obSem = target.closest<HTMLElement>('[data-ob-sem]');
    if (obSem) {
      obState.sem = Number(obSem.dataset.obSem);
      panePrimary.querySelectorAll<HTMLElement>('[data-ob-sem]').forEach((b) => {
        b.setAttribute('aria-checked', String(Number(b.dataset.obSem) === obState.sem));
      });
      return;
    }

    const hsem = target.closest<HTMLElement>('[data-hsem]');
    if (hsem) {
      const mine = store.getMine();
      if (mine != null) store.set(`sem-${mine}`, Number(hsem.dataset.hsem));
      render(true);
      return;
    }

    const weeklyGoal = target.closest<HTMLElement>('[data-goal]');
    if (weeklyGoal) {
      store.setWeeklyGoalMinutes(Number(weeklyGoal.dataset.goal));
      showSnack(Number(weeklyGoal.dataset.goal) > 0 ? 'Weekly study goal updated' : 'Weekly study goal turned off');
      render(true);
      return;
    }

    const blv = target.closest<HTMLElement>('[data-blv]');
    if (blv) { navigate({ name: 'browse', level: (blv.dataset.blv as Level | 'star' | '') ?? '' }, true); return; }

    const lt = target.closest<HTMLElement>('[data-lt]');
    if (lt) { navigate({ name: 'library', tab: (lt.dataset.lt as 'saved' | 'recent' | 'dl') ?? 'saved' }, true); return; }

    const actEl = target.closest<HTMLElement>('[data-act]');
    if (actEl) {
      const act = actEl.dataset.act;
      if (act === 'obopen') {
        obState.step = 1; obState.lv = ''; obState.pi = null; obState.sem = 1;
        navigate({ name: 'setup' });
      } else if (act === 'obnext') {
        obState.step = Math.min(3, obState.step + 1) as 1 | 2 | 3;
        render(true);
        const scr = panePrimary.querySelector('.screen') as HTMLElement | null;
        if (scr) scr.scrollTop = 0;
      } else if (act === 'obback') {
        obState.step = Math.max(1, obState.step - 1) as 1 | 2 | 3;
        render(true);
        const scr = panePrimary.querySelector('.screen') as HTMLElement | null;
        if (scr) scr.scrollTop = 0;
      } else if (act === 'obskip') {
        store.set('skip', true);
        navigate({ name: 'home' }, true);
      } else if (act === 'obdone' && obState.pi != null) {
        const pi = obState.pi;
        const stars = store.getStars();
        if (!stars.includes(pi)) stars.push(pi);
        store.setStars(stars);
        store.setMine(pi);
        store.set(`sem-${pi}`, obState.sem);
        store.set('skip', true);
        navigate({ name: 'home' }, true);
        showSnack(`${index.programmes[pi]?.s ?? 'Programme'} set as your programme`);
      } else if (act === 'star') {
        const pi = Number(actEl.dataset.pi);
        const stars = store.getStars();
        const pos = stars.indexOf(pi);
        if (pos > -1) {
          stars.splice(pos, 1);
          if (store.getMine() === pi) store.setMine(stars[0] ?? null);
        } else {
          stars.push(pi);
          if (store.getMine() === null) store.setMine(pi);
        }
        store.setStars(stars);
        showSnack(pos > -1 ? 'Star removed' : `Starred ${index.programmes[pi]?.s ?? ''}`);
        render(true);
      } else if (act === 'mine') {
        const pi = Number(actEl.dataset.pi);
        const stars = store.getStars();
        if (!stars.includes(pi)) stars.push(pi);
        store.setStars(stars);
        store.setMine(pi);
        showSnack(`${index.programmes[pi]?.s ?? ''} pinned to Home`);
        render(true);
      } else if (act === 'switch') {
        void loadUtilityMod().then(({ openSwitchProgrammeSheet }) =>
          openSwitchProgrammeSheet({
            index: index!,
            store,
            onSelectMine: (pi) => {
              store.setMine(pi);
              showSnack(`${index?.programmes[pi]?.s ?? ''} pinned to Home`);
              render(true);
            },
            onBrowse: () => navigate({ name: 'browse' })
          })
        );
      } else if (act === 'save') {
        const key = actEl.dataset.k || '';
        const saved = store.getSaved();
        const pos = saved.indexOf(key);
        if (pos > -1) saved.splice(pos, 1);
        else saved.unshift(key);
        store.setSaved(saved);
        showSnack(pos > -1 ? 'Removed from Library' : 'Saved to Library');
        render(true);
      } else if (act === 'clear') {
        store.setRecent([]); showSnack('History cleared'); render(true);
      } else if (act === 'rsclear') {
        store.setRecentSearches([]); render(true);
      } else if (act === 'crhide') {
        const cr = store.getContinueReading();
        if (cr) store.setCrDismissedSpec(cr.spec);
        render(true);
      } else if (act === 'nextaction-snooze') {
        store.setNextActionSnoozedUntil(Date.now() + 24 * 60 * 60 * 1000);
        showSnack('Suggestion hidden for one day');
        render(true);
      } else if (act === 'nextaction-undo') {
        store.setNextActionSnoozedUntil(0);
        showSnack('Suggestion restored');
        render(true);
      } else if (act === 'installhide') {
        store.set('installHide', true); syncInstallBanner();
      } else if (act === 'installPrompt' || act === 'install') {
        void handleInstallAction();
      } else if (act === 'storage') {
        void loadUtilityMod().then(({ openStorageHelpSheet }) => openStorageHelpSheet());
      } else if (act === 'theme') {
        void loadUtilityMod().then(({ openThemeSheet }) => openThemeSheet(store));
      } else if (act === 'keys') {
        void loadUtilityMod().then(({ openShortcutsSheet }) => openShortcutsSheet());
      } else if (act === 'support') {
        openSupport(25, 'home');
      } else if (act === 'partner') {
        openPartner();
      } else if (act === 'helpr') {
        openReport(null);
      } else if (act === 'upd') {
        void loadUtilityMod().then(({ openUpdatesSheet }) =>
          openUpdatesSheet({
            index: index!,
            version,
            checkUpdates: () => pwaUpdates.checkForUpdates(),
            onApplyUpdate: applyAppUpdate,
            onRefreshCache: async () => {
              if ('caches' in window) {
                const keys = await caches.keys();
                await Promise.all(keys.filter((k) => k !== 'sgou-offline-docs').map((k) => caches.delete(k)));
              }
              location.reload();
            }
          })
        );
      } else if (act === 'chkupd') {
        if (!navigator.onLine) {
          showSnack('Offline \u2014 connect to check for updates');
          return;
        }
        showSnack('Checking for app updates\u2026');
        void pwaUpdates.checkForUpdates().then((res) => {
          if (res.status === 'available') {
            showUpdateToast(applyAppUpdate);
            showSnack('New app update ready \u2014 tap Update Now');
          } else {
            showSnack(res.message);
          }
        });
      } else if (act === 'dlclear') {
        const count = store.getDownloads().length;
        const sh = openSheet(
          `<div class="modal-head"><div class="modal-head-l"><div class="modal-ico err">${icon('trash', 's')}</div><div><h2>Clear offline downloads?</h2><p>Removes ${count} cached ${count === 1 ? 'file' : 'files'} from this browser.</p></div></div></div><div class="modal-foot"><button class="btn out" id="dlCnl" style="flex:1">Cancel</button><button class="btn" id="dlCfm" style="flex:1;background:var(--sg-error);color:#FFF">Clear All</button></div>`,
          false,
          'Clear downloads'
        );
        sh.querySelector('#dlCnl')?.addEventListener('click', () => closeSheet());
        sh.querySelector('#dlCfm')?.addEventListener('click', () => {
          closeSheet();
          void clearAllOfflineDownloads(store).then(() => {
            showSnack('Offline downloads cleared');
            render(true);
          });
        });
      } else if (act === 'dlrename') {
        const dl = store.getDownloads()[Number(actEl.dataset.i)];
        if (dl) {
          const sh = openSheet(
            `<div class="modal-head"><div class="modal-head-l"><div class="modal-ico">${icon('tune', 's')}</div><div><h2>Rename Offline PDF</h2><p>Updates display title in your offline library</p></div></div><button class="circle-btn" id="dlRenClose" aria-label="Close">${icon('x', 's')}</button></div><label class="lb" for="dlRenInp">File name</label><div class="fname-wrap"><input id="dlRenInp" value="${dl.fname.replace(/"/g, '&quot;')}" maxlength="120" autocomplete="off"><span class="fname-ext">.pdf</span></div><div class="modal-foot"><button class="btn out" id="dlRenCancel" style="flex:1">Cancel</button><button class="btn" id="dlRenSave" style="flex:1">Save Name</button></div>`,
            false,
            'Rename Offline PDF'
          );
          sh.querySelector('#dlRenClose')?.addEventListener('click', () => closeSheet());
          sh.querySelector('#dlRenCancel')?.addEventListener('click', () => closeSheet());
          sh.querySelector('#dlRenSave')?.addEventListener('click', () => {
            const val = (sh.querySelector('#dlRenInp') as HTMLInputElement | null)?.value || '';
            if (!val.trim()) return;
            closeSheet();
            void renameOfflineDownload(store, dl.url, val).then(() => {
              showSnack('Filename updated');
              render(true);
            });
          });
        }
      } else if (act === 'dldel') {
        const dl = store.getDownloads()[Number(actEl.dataset.i)];
        if (dl) void removeOfflineDownload(store, dl.url).then(() => { showSnack('Download deleted'); render(true); });
      } else if (act === 'freespace') {
        const list = store.getDownloads().slice().sort((a, b) => a.t - b.t);
        if (!list.length) return;
        const largest = list.slice().sort((a, b) => b.sizeBytes - a.sizeBytes).slice(0, 3);
        const reclaimMb = (largest.reduce((s, d) => s + d.sizeBytes, 0) / (1024 * 1024)).toFixed(1);
        const sh = openSheet(
          `<div class="modal-head"><div class="modal-head-l"><div class="modal-ico">${icon('trash', 's')}</div><div><h2>Free up space</h2><p>Remove the ${largest.length} largest cached PDFs (${reclaimMb} MB)</p></div></div><button class="circle-btn" id="fsClose" aria-label="Close">${icon('x', 's')}</button></div>
           <div style="margin-bottom:10px">${largest.map((d) => `<div class="doc-row"><div class="doc-main"><b>${d.fname}.pdf</b><small>${(d.sizeBytes / (1024 * 1024)).toFixed(1)} MB</small></div></div>`).join('')}</div>
           <div class="modal-foot"><button class="btn out" id="fsCancel" style="flex:1">Cancel</button><button class="btn" id="fsGo" style="flex:1;background:var(--sg-error);color:#FFF">Remove ${reclaimMb} MB</button></div>`,
          false,
          'Free up space'
        );
        sh.querySelector('#fsClose')?.addEventListener('click', () => closeSheet());
        sh.querySelector('#fsCancel')?.addEventListener('click', () => closeSheet());
        sh.querySelector('#fsGo')?.addEventListener('click', async () => {
          closeSheet();
          for (const item of largest) await removeOfflineDownload(store, item.url);
          lastQuotaInfo = null;
          showSnack(`Freed ${reclaimMb} MB`);
          render(true);
        });
      } else if (act === 'dlpack') {
        const pi = Number(actEl.dataset.pi);
        const sem = Number(actEl.dataset.sem);
        const prog = index.programmes[pi];
        if (!prog) return;
        const docs = prog.courses.filter((c) => c.sem === sem).map((c) => index!.docsOf(c)[0]!);
        const abortCtrl = new AbortController();
        const cached = new Set(store.getDownloads().map((d) => d.url));
        const pendingCount = docs.filter((d) => !cached.has(d.url)).length;
        if (!pendingCount) {
          showSnack(`All ${docs.length} Semester ${sem} textbooks are already offline`);
          return;
        }
        const sh = openSheet(
          `<div class="modal-head"><div class="modal-head-l"><div class="modal-ico">${icon('dl', 's')}</div><div><h2>Download Semester ${sem} Pack</h2><p>${pendingCount} textbooks to save offline (${prog.s})</p></div></div><button class="circle-btn" id="pkClose" aria-label="Cancel">${icon('x', 's')}</button></div>
           <p class="sub" id="pkStat" style="margin:6px 0 10px">Preparing download queue\u2026</p>
           <div class="dp-track"><i id="pkBar" style="width:4%"></i></div>
           <div class="modal-foot"><button class="btn out block" id="pkStop">Cancel</button></div>`,
          false,
          'Semester Pack Download'
        );
        const stopPack = () => { abortCtrl.abort(); closeSheet(); showSnack('Semester download cancelled'); render(true); };
        sh.querySelector('#pkClose')?.addEventListener('click', stopPack);
        sh.querySelector('#pkStop')?.addEventListener('click', stopPack);
        void downloadSemesterPack({
          docs,
          store,
          signal: abortCtrl.signal,
          onItemProgress: (done, total, doc) => {
            const st = sh.querySelector('#pkStat');
            const bar = sh.querySelector<HTMLElement>('#pkBar');
            if (st) st.textContent = `Saving ${done}/${total}: ${doc.code} \u2014 ${doc.name}`;
            if (bar) bar.style.width = `${Math.max(5, Math.round((done / Math.max(1, total)) * 100))}%`;
          }
        })
          .then(({ downloaded, skipped }) => {
            if (abortCtrl.signal.aborted) return;
            closeSheet();
            showSnack(`Saved ${downloaded} textbooks${skipped ? ` (${skipped} already offline)` : ''}`);
            render(true);
          })
          .catch((err) => {
            if (abortCtrl.signal.aborted) return;
            closeSheet();
            showSnack(err instanceof Error ? err.message : 'Semester download failed');
            render(true);
          });
      } else if (act === 'exammode') {
        const next = !store.getExamMode();
        store.setExamMode(next);
        showSnack(next ? 'Exam-Time Mode enabled' : 'Exam-Time Mode turned off');
        render(true);
      } else if (act === 'lang') {
        void loadUtilityMod().then(({ openLanguageSheet }) =>
          openLanguageSheet(store, () => {
            initChromeBars();
            render(true);
          })
        );
      } else if (act === 'guide') {
        void loadUtilityMod().then(({ openQuickGuideSheet }) =>
          openQuickGuideSheet(1, () => store.setGuideSeen(true))
        );
      } else if (act === 'telemetrytoggle') {
        const nextOff = !store.getTelemetryOptOut();
        store.setTelemetryOptOut(nextOff);
        setTelemetryOptOutFlag(nextOff);
        showSnack(nextOff ? 'Detailed measurement paused; aggregate counts continue' : 'Detailed measurement enabled');
        render(true);
      } else if (act === 'splitclose') {
        navigate(lastListRoute, true);
      } else if (act === 'share-subj') {
        const subj = index.byKey.get(actEl.dataset.k || '');
        if (!subj) return;
        const prog = index.programmes[subj.pi]!;
        const shareUrl = `${location.origin}/course/${encodeURIComponent(subj.code)}?prog=${encodeURIComponent(prog.id)}`;
        const shareTitle = `${subj.code} \u2014 ${subj.name} (${prog.s})`;
        if (navigator.share) {
          void navigator.share({ title: shareTitle, text: `${shareTitle} on SGOU Scholar`, url: shareUrl }).catch(() => {});
        } else {
          void copyToClipboard(shareUrl, 'Course link copied for WhatsApp');
        }
      }
    }
  });

  document.addEventListener('keydown', (e) => {
    const tag = (document.activeElement as HTMLElement | null)?.tagName || '';
    if (e.key === 'Escape') {
      if (isSheetOpen()) { closeSheet(); return; }
      if (activeReader?.isFindOpen()) { activeReader.closeFind(); return; }
      if (activeReader?.isSelectionOpen()) { activeReader.clearSelection(); return; }
      if (activeReader?.isFullscreen()) { activeReader.exitFullscreen(); return; }
      if (activeReader) { activeReader.close(); return; }
      return;
    }

    if ((e.key === 'f' || e.key === 'F') && (e.ctrlKey || e.metaKey) && activeReader) {
      e.preventDefault();
      activeReader.openFind();
      return;
    }

    if ((e.key === 'k' || e.key === 'K') && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      activeReader?.close();
      if (wsc === 'expanded') deskSearchInput.focus();
      else { navigate({ name: 'search' }); setTimeout(() => (document.getElementById('sq') as HTMLInputElement | null)?.focus(), 50); }
      return;
    }

    if (/INPUT|TEXTAREA|SELECT/.test(tag) || e.metaKey || e.ctrlKey || e.altKey || isSheetOpen()) return;

    if (activeReader && (e.key === 'j' || e.key === 'J' || e.key === 'ArrowRight')) {
      activeReader.stepPage(1);
    } else if (activeReader && (e.key === 'k' || e.key === 'K' || e.key === 'ArrowLeft')) {
      activeReader.stepPage(-1);
    } else if (activeReader && (e.key === 'b' || e.key === 'B')) {
      activeReader.toggleBookmark();
    } else if (activeReader && (e.key === 'o' || e.key === 'O')) {
      activeReader.openStudyNotes();
    } else if (!activeReader && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      const items = Array.from(panePrimary.querySelectorAll<HTMLElement>('.prog-row .prog-main, .subj-row, .doc-row .doc-main, .prog-row[data-act]'));
      if (!items.length) return;
      const curIdx = items.indexOf(document.activeElement as HTMLElement);
      const nextIdx = e.key === 'ArrowDown'
        ? (curIdx + 1) % items.length
        : (curIdx <= 0 ? items.length - 1 : curIdx - 1);
      e.preventDefault();
      items[nextIdx]?.focus();
    } else if (activeReader && (e.key === 'f' || e.key === 'F')) {
      activeReader.toggleFullscreen();
    } else if (activeReader && (e.key === '+' || e.key === '=')) {
      e.preventDefault();
      activeReader.zoomBy(0.25);
    } else if (activeReader && e.key === '-') {
      e.preventDefault();
      activeReader.zoomBy(-0.25);
    } else if (e.key === '/') {
      e.preventDefault();
      activeReader?.close();
      if (wsc === 'expanded') deskSearchInput.focus();
      else { navigate({ name: 'search' }); setTimeout(() => (document.getElementById('sq') as HTMLInputElement | null)?.focus(), 50); }
    } else if (e.key === 't' || e.key === 'T') {
      const darkNow = document.documentElement.getAttribute('data-theme') === 'dark' || (store.getTheme() === 'system' && matchMedia('(prefers-color-scheme:dark)').matches);
      const next = darkNow ? 'light' : 'dark';
      store.setTheme(next);
      applyTheme(next);
      trackEvent('theme_change', { theme: next });
      if (curRoute?.name === 'me') render(true);
      showSnack(`Theme: ${next}`);
    } else if (e.key === 'd' || e.key === 'D') {
      activeReader?.close();
      navigate({ name: 'library', tab: 'dl' });
    } else if (e.key === '?' && wsc === 'expanded') {
      void loadUtilityMod().then(({ openShortcutsSheet }) => openShortcutsSheet());
    }
  });

  window.addEventListener('popstate', () => {
    if (readerPopBypass) {
      readerPopBypass = false;
      return;
    }
    if (activeReader) {
      closeSheet(true);
      activeReader.close(true);
      render(false, false);
      return;
    }
    closeSheet(true);
    render(false, false);
  });

  new ResizeObserver(() => {
    const nextWsc = computeWindowClass(window.innerWidth);
    if (nextWsc !== wsc) {
      wsc = nextWsc;
      appRoot.dataset.wsc = wsc;
      document.documentElement.dataset.wsc = wsc;
      if (index) render(true);
    }
  }).observe(document.documentElement);

  const dismissSplash = () => {
    const sp = document.getElementById('sgSplash');
    if (!sp || sp.dataset.done === '1') return;
    sp.dataset.done = '1';
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      sp.remove();
      return;
    }
    sp.classList.add('leaving');
    window.setTimeout(() => sp.remove(), 260);
  };
  const splashCap = window.setTimeout(dismissSplash, 2800);

  pwaUpdates.subscribe((state) => {
    if (state.available && !wasUpdateAvailable) {
      wasUpdateAvailable = true;
      showUpdateToast(applyAppUpdate);
      if (index && curRoute?.name === 'me') render(true);
    }
  });
  void pwaUpdates.init();

  void loadCatalogue()
    .then(({ index: loaded, manifest }) => {
      index = loaded;
      if (manifest?.version) version = manifest.version;
      migrateLegacyV1State(store, loaded);
      if (urlTheme !== 'light' && urlTheme !== 'dark') {
        applyTheme(store.getTheme());
      }
      const mine = store.getMine();
      if (mine != null && !loaded.programmes[mine]) store.setMine(null);
      render(true);
      window.clearTimeout(splashCap);
      requestAnimationFrame(dismissSplash);
      trackEvent('app_boot', { wsc, programmes: loaded.counts.programmes, version });
    })
    .catch((err) => {
      window.clearTimeout(splashCap);
      dismissSplash();
      const msg = err instanceof Error ? err.message : 'Unable to load catalogue';
      pushDiagnosticError('catalogue_boot', msg);
      trackEvent('api_error', { stage: 'catalogue_boot', message: msg.slice(0, 180) });
      void import('./screens/error').then(({ renderServiceErrorScreen }) => {
        panePrimary.innerHTML = renderServiceErrorScreen(503, msg);
        panePrimary.querySelector('#retryCatalogBtn')?.addEventListener('click', () => location.reload());
      });
    });
}

bootstrap();
