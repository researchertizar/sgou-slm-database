import './styles/tokens.css';
import './styles/app.css';

import { loadCatalogue } from './data/client';
import { launchReader, type ActiveReaderHandle } from './reader/reader-view';
import { parseUrl, routeDepth, routeKey, tabForRoute, toPath, type Route } from './router/routes';
import { bindBrowse, renderBrowse, renderProgramme } from './screens/browse';
import { renderHome } from './screens/home';
import { renderLibrary } from './screens/library';
import { renderMe, type InstallState } from './screens/me';
import { renderOnboarding, type OnboardingState } from './screens/onboarding';
import { bindMaterialList, bindSearch, renderMaterialList, renderSearch } from './screens/search';
import { renderEmptyDetail, renderSubject } from './screens/subject';
import { clearAllOfflineDownloads, removeOfflineDownload } from './offline/downloads';
import { openAiCompanion } from './sheets/ai-companion';
import { openPartnerSheet } from './sheets/partner';
import { openReportSheet } from './sheets/report';
import { openSupportSheet } from './sheets/support';
import {
  openDocActionsSheet,
  openDownloadSheet,
  openInstallHelpSheet,
  openShortcutsSheet,
  openStorageHelpSheet,
  openSwitchProgrammeSheet,
  openThemeSheet,
  openUpdatesSheet
} from './sheets/utility';
import { createPwaUpdateController } from './pwa/updates';
import { migrateLegacyV1State } from './state/migration';
import { createStore } from './state/store';
import { recordZeroSearch, trackEvent } from './telemetry/analytics';
import type { CatalogueIndex, Doc, Level, WindowClass } from './types/catalogue';
import { closeSheet, isSheetOpen, setDialogWindowClassGetter } from './ui/dialog';
import { ICON_SPRITE, brandMarkSvg, icon } from './ui/icons';
import { applyTheme, computeWindowClass, dismissUpdateToast, renderNavItems, showSnack, showUpdateToast } from './ui/shell';

declare const __APP_VERSION__: string;
const APP_VERSION = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : 'v2026.12.01.1';

interface DeferredPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice?: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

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
  const scrollCache = new Map<number, number>();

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

  const root = document.getElementById('app')!;
  root.innerHTML = `
    ${ICON_SPRITE}
    <div class="app-root" id="appRoot" data-wsc="${wsc}" data-split="0" data-onb="0">
      <aside class="nav-rail" id="navRail" aria-label="Primary navigation"></aside>
      <div class="main-col">
        <header class="desk-top">
          <a href="/" data-nav="/" class="brand">
            <span class="brand-mark">${brandMarkSvg()}</span>
            <span class="brand-title">SGOU Scholar</span>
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
            <span class="brand-title">SGOU Scholar</span>
          </a>
          <div class="mob-top-actions">
            <button class="circle-btn heart" data-act="support" aria-label="Support">${icon('heart', 's')}</button>
            <button class="circle-btn" data-act="theme" aria-label="Appearance">${icon('moon', 's')}</button>
            <button class="circle-btn" data-nav="/me" aria-label="More and Settings">${icon('tune', 's')}</button>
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
            <span class="install-app-icon"><img src="/assets/icons/icon-192.png?v=20261202_04" alt="SGOU Scholar" width="34" height="34"></span>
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
    installBanner.hidden = isAppInstalled() || store.get('installHide', false) || !deferredInstall;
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
  const initChromeBars = () => {
    deskNavEl.innerHTML = `
      <a href="/" data-nav="/" data-tab="home">Home</a>
      <a href="/browse" data-nav="/browse" data-tab="browse">Programmes</a>
      <a href="/library" data-nav="/library" data-tab="library">Library <span class="nav-pill-cnt" id="deskLibCnt">0</span></a>
      <a href="/me" data-nav="/me" data-tab="me">More</a>`;
    navBottom.innerHTML = renderNavItems('home', false);
    navRail.innerHTML = `
      <a href="/" data-nav="/" class="brand-mark" style="margin-bottom:8px" aria-label="SGOU Scholar Home">${brandMarkSvg()}</a>
      ${renderNavItems('home', true)}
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
    if (cntEl) cntEl.textContent = String(libCount);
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
        openInstallHelpSheet();
      }
      render(true);
      return;
    }
    openInstallHelpSheet();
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

    const cr = store.getContinueReading();
    const initialPage = pageOverride ?? (cr && cr.spec === spec ? cr.page : 1);

    activeReader?.close(true);
    if (curRoute?.name !== 'reader' && !history.state?.sgReader) {
      history.pushState({ sgIdx: curHistIdx(), sgPath: location.pathname + location.search, sgReader: true }, '', location.href);
    }
    activeReader = launchReader({
      docs,
      index: startIdx,
      initialPage,
      store,
      isDesktop: () => wsc === 'expanded',
      onMoreActions: (doc) =>
        openDocActionsSheet({
          store,
          doc,
          onDownload: () =>
            openDownloadSheet({
              store,
              doc,
              onOpenDoc: (sp) => openDocReader(sp, 1),
              onAfterChange: () => render(true),
              onSupportNudge: () => openSupportSheet(store, 25, trackEvent, 'download')
            }),
          onReport: () => openReportSheet(store, doc)
        }),
      onReportDoc: (doc) => openReportSheet(store, doc),
      onOpenAi: (doc, page, selectedText, pageText, dockEl) =>
        openAiCompanion({
          store,
          doc,
          page,
          selectedText,
          pageText,
          dockEl,
          onUnlockSupport: () => openSupportSheet(store, 25, trackEvent, 'ai')
        }),
      onClose: (silent) => {
        activeReader = null;
        if (!silent && history.state?.sgReader) {
          readerPopBypass = true;
          history.back();
        }
        if (curRoute?.name === 'home') render(true);
      }
    });
    trackEvent('reader_open', { spec, title: docs[startIdx]?.name });
  };

  const mountPane = (pane: HTMLElement, route: Route | { name: 'empty' }, anim: string, restoreScroll?: number) => {
    if (!index) return;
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

    switch (route.name) {
      case 'setup':
        el.innerHTML = renderOnboarding(index, obState);
        break;
      case 'home': {
        const ogMode = new URLSearchParams(location.search).get('og') === '1';
        const ogProgIdx = index.byProgId.get('bca')?.index ?? index.byProgId.get('ba-english')?.index ?? 0;
        const homeStore =
          ogMode && store.getMine() === null
            ? {
                ...store,
                getMine: () => ogProgIdx,
                getStars: () => (store.getStars().length ? store.getStars() : [ogProgIdx])
              }
            : store;
        el.innerHTML = renderHome({ index, store: homeStore, installAvailable: Boolean(deferredInstall) && !isAppInstalled() });
        break;
      }
      case 'browse':
        el.innerHTML = renderBrowse(store, route.level ?? '');
        break;
      case 'programme': {
        const prog =
          index.byProgId.get(route.progId.toLowerCase()) ??
          index.programmes[Number(route.progId)] ??
          index.programmes[0]!;
        el.innerHTML = renderProgramme({ index, store, prog, sem: route.sem });
        break;
      }
      case 'subject': {
        const subj = resolveSubject(route);
        if (!subj) {
          el.innerHTML = renderEmptyDetail();
        } else {
          const backPath = toPath(lastListRoute);
          el.innerHTML = renderSubject({ index, store, subject: subj, backPath });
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
        el.innerHTML = renderLibrary(index, store, route.tab ?? 'saved');
        break;
      case 'me':
        el.innerHTML = renderMe(index, store, version, getInstallState(), pwaUpdates.getState().available);
        break;
      case 'reader':
        el.innerHTML = renderHome({ index, store, installAvailable: Boolean(deferredInstall) && !isAppInstalled() });
        break;
    }

    paneSwap(panePrimary, el, Boolean(anim));
    pane.dataset.k = nextKey;

    if (route.name === 'browse') bindBrowse(el, index, store, route.level ?? '');
    if (route.name === 'search') {
      bindSearch(
        el,
        index,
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
    if (route.name === 'materialList') bindMaterialList(el, index, route.kind, () => {});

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
    if (parsed.name === 'search' && parsed.assignmentRemovedNotice) {
      showSnack('Assignments were removed due to unreliable university updates.');
      history.replaceState({ sgIdx: curHistIdx(), sgPath: '/search' }, '', '/search');
    }

    const isOnb = parsed.name === 'setup';
    appRoot.dataset.onb = isOnb ? '1' : '0';
    appRoot.classList.toggle('push-depth', parsed.name === 'programme' || parsed.name === 'subject');
    appRoot.dataset.split = '0';

    if (parsed.name !== 'subject' && !isOnb && parsed.name !== 'reader') {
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
    if (force || panePrimary.dataset.k !== routeKey(parsed)) {
      mountPane(panePrimary, parsed, anim, savedScroll);
    }
    paneDetail.replaceChildren();
    paneDetail.dataset.k = '';

    const activeTab = tabForRoute(parsed, tabForRoute(lastListRoute));
    const libCount = store.getSaved().length + store.getDownloads().length;
    syncNavChrome(activeTab, libCount);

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
        } else {
          const adHoc: Doc = {
            spec: 'adhoc',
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
          activeReader?.close();
          activeReader = launchReader({
            docs: [adHoc],
            index: 0,
            initialPage: parsed.page ?? 1,
            store,
            isDesktop: () => wsc === 'expanded',
            onMoreActions: () => openDocActionsSheet({ store, doc: adHoc, onDownload: () => {}, onReport: () => openReportSheet(store, adHoc) }),
            onReportDoc: () => openReportSheet(store, adHoc),
            onOpenAi: (d, pg, sel, pt, dockEl) => openAiCompanion({ store, doc: d, page: pg, selectedText: sel, pageText: pt, dockEl, onUnlockSupport: () => openSupportSheet(store, 25, trackEvent, 'ai') }),
            onClose: () => {
              activeReader = null;
              navigate({ name: 'home' }, true);
            }
          });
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
      openDocReader(readEl.dataset.read || '');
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
        openDownloadSheet({
          store,
          doc,
          onOpenDoc: (sp) => openDocReader(sp, 1),
          onAfterChange: () => render(true),
          onSupportNudge: () => openSupportSheet(store, 25, trackEvent, 'download')
        });
      }
      return;
    }

    const repEl = target.closest<HTMLElement>('[data-rep-spec]');
    if (repEl) {
      const doc = index.docFromSpec(repEl.dataset.repSpec || '');
      openReportSheet(store, doc);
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
        if (store.getStars().length < 2) {
          navigate({ name: 'browse' });
          return;
        }
        openSwitchProgrammeSheet({
          index,
          store,
          onSelectMine: (pi) => { store.setMine(pi); showSnack(`${index?.programmes[pi]?.s ?? ''} pinned to Home`); render(true); },
          onBrowse: () => navigate({ name: 'browse' })
        });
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
      } else if (act === 'installhide') {
        store.set('installHide', true); syncInstallBanner();
      } else if (act === 'installPrompt' || act === 'install') {
        void handleInstallAction();
      } else if (act === 'storage') {
        openStorageHelpSheet();
      } else if (act === 'theme') {
        openThemeSheet(store);
      } else if (act === 'keys') {
        openShortcutsSheet();
      } else if (act === 'support') {
        openSupportSheet(store, 25, trackEvent, 'home');
      } else if (act === 'partner') {
        openPartnerSheet(store);
      } else if (act === 'helpr') {
        openReportSheet(store, null);
      } else if (act === 'upd') {
        openUpdatesSheet({
          index,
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
        });
      } else if (act === 'chkupd') {
        if (!navigator.onLine) {
          showSnack('Offline \u2014 connect to check for updates');
          return;
        }
        showSnack('Checking for updates\u2026');
        void pwaUpdates.checkForUpdates().then((res) => {
          if (res.status === 'available') {
            showUpdateToast(applyAppUpdate);
            showSnack('New app update ready \u2014 tap Update Now');
          } else if (res.status === 'error') {
            showSnack(res.message);
          } else {
            const dlCount = store.getDownloads().length;
            showSnack(`All ${dlCount} downloaded files are current`);
          }
        });
      } else if (act === 'dlclear') {
        void clearAllOfflineDownloads(store).then(() => { showSnack('Downloads cleared'); render(true); });
      } else if (act === 'dldel') {
        const dl = store.getDownloads()[Number(actEl.dataset.i)];
        if (dl) void removeOfflineDownload(store, dl.url).then(() => { showSnack('Download deleted'); render(true); });
      }
    }
  });

  document.addEventListener('keydown', (e) => {
    const tag = (document.activeElement as HTMLElement | null)?.tagName || '';
    if (e.key === 'Escape') {
      if (isSheetOpen()) { closeSheet(); return; }
      if (activeReader?.isFullscreen()) { activeReader.exitFullscreen(); return; }
      if (activeReader) { activeReader.close(); return; }
      return;
    }

    if ((e.key === 'k' || e.key === 'K') && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      activeReader?.close();
      if (wsc === 'expanded') deskSearchInput.focus();
      else { navigate({ name: 'search' }); setTimeout(() => (document.getElementById('sq') as HTMLInputElement | null)?.focus(), 50); }
      return;
    }

    if (/INPUT|TEXTAREA|SELECT/.test(tag) || e.metaKey || e.ctrlKey || e.altKey) return;

    if (activeReader && (e.key === 'j' || e.key === 'J' || e.key === 'ArrowRight')) {
      activeReader.stepPage(1);
    } else if (activeReader && (e.key === 'k' || e.key === 'K' || e.key === 'ArrowLeft')) {
      activeReader.stepPage(-1);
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
      showSnack(`Theme: ${next}`);
    } else if (e.key === 'd' || e.key === 'D') {
      activeReader?.close();
      navigate({ name: 'library', tab: 'dl' });
    } else if (e.key === '?' && wsc === 'expanded') {
      openShortcutsSheet();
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
      trackEvent('app_boot', { wsc, programmes: loaded.counts.programmes });
    })
    .catch(() => {
      panePrimary.innerHTML = `<div class="empty" style="padding-top:96px">${icon('warn')}<b>Could not load the catalogue</b>Check your connection and reload the page.<br><button class="btn sm tonal" style="margin-top:14px" onclick="location.reload()">Retry</button></div>`;
    });
}

bootstrap();
