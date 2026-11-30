import './styles/tokens.css';
import './styles/app.css';

import { loadCatalogue } from './data/client';
import { launchReader, type ActiveReaderHandle } from './reader/reader-view';
import { parseUrl, routeDepth, routeKey, tabForRoute, toPath, type Route } from './router/routes';
import { bindBrowse, renderBrowse, renderProgramme } from './screens/browse';
import { renderHome } from './screens/home';
import { renderLibrary } from './screens/library';
import { renderMaintainer, renderMe, renderReview } from './screens/me';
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
import { createStore } from './state/store';
import { trackEvent } from './telemetry/analytics';
import type { CatalogueIndex, Doc, Level, WindowClass } from './types/catalogue';
import { closeSheet, isSheetOpen, setDialogWindowClassGetter } from './ui/dialog';
import { ICON_SPRITE, icon } from './ui/icons';
import { applyTheme, computeWindowClass, renderNavItems, showSnack } from './ui/shell';

declare const __APP_VERSION__: string;
const APP_VERSION = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : 'v2026.11.30.1';

interface DeferredPromptEvent extends Event {
  prompt(): Promise<void>;
}

function bootstrap(): void {
  const store = createStore();
  applyTheme(store.getTheme());

  let index: CatalogueIndex | null = null;
  let version = APP_VERSION;
  let wsc: WindowClass = computeWindowClass(window.innerWidth);
  let curRoute: Route | null = null;
  let lastListRoute: Route = { name: 'home' };
  let activeReader: ActiveReaderHandle | null = null;
  let deferredInstall: DeferredPromptEvent | null = null;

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
          <button class="desk-search-btn" data-nav="/search" aria-label="Search subjects or course codes">
            ${icon('search', 's')}<span>Search subjects or course codes\u2026</span><kbd>/</kbd>
          </button>
          <div style="display:flex;align-items:center;gap:8px">
            <button class="btn sm out" data-act="support">${icon('heart', 's')}Support</button>
            <button class="ib" data-act="theme" aria-label="Appearance">${icon('moon')}</button>
            <button class="ib" data-act="keys" aria-label="Keyboard shortcuts">${icon('kbd')}</button>
          </div>
        </header>
        <div class="offbar" id="offbar" role="status" hidden>You are offline. Downloaded files still open.</div>
        <div class="panes">
          <main class="pane" id="panePrimary" tabindex="-1"></main>
          <section class="pane" id="paneDetail" aria-label="Subject details"></section>
        </div>
        <nav class="nav-bottom" id="navBottom" aria-label="Primary navigation"></nav>
      </div>
    </div>`;

  const appRoot = document.getElementById('appRoot')!;
  const panePrimary = document.getElementById('panePrimary')!;
  const paneDetail = document.getElementById('paneDetail')!;
  const navRail = document.getElementById('navRail')!;
  const navBottom = document.getElementById('navBottom')!;
  const offbar = document.getElementById('offbar')!;

  const syncOnline = () => {
    offbar.hidden = navigator.onLine !== false;
  };
  window.addEventListener('online', syncOnline);
  window.addEventListener('offline', syncOnline);
  syncOnline();

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstall = e as DeferredPromptEvent;
    render(true);
  });

  const navigate = (route: Route, replace = false) => {
    const nextPath = toPath(route);
    if (replace) {
      history.replaceState(null, '', nextPath);
    } else if (location.pathname + location.search !== nextPath) {
      history.pushState(null, '', nextPath);
    }
    render(false);
  };

  const navigatePath = (path: string, replace = false) => {
    const parsed = parseUrl(new URL(path, location.origin), false);
    navigate(parsed, replace);
  };

  const markSelectedRows = () => {
    const curFull = location.pathname + location.search;
    const curPath = location.pathname;
    panePrimary.querySelectorAll<HTMLElement>('.li[data-nav]').forEach((el) => {
      const target = el.dataset.nav || '';
      const matched = target.includes('?') ? target === curFull : target === curPath;
      el.classList.toggle('sel', wsc === 'expanded' && matched);
    });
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

    activeReader?.close();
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
              onSupportNudge: () => openSupportSheet(store, 25, trackEvent)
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
          onUnlockSupport: () => openSupportSheet(store, 25, trackEvent)
        }),
      onClose: () => {
        activeReader = null;
        if (curRoute?.name === 'home') render(true);
      }
    });
    trackEvent('reader_open', { spec, title: docs[startIdx]?.name });
  };

  const mountPane = (pane: HTMLElement, route: Route | { name: 'empty' }, anim: string) => {
    if (!index) return;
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
      case 'home':
        el.innerHTML = renderHome({ index, store, installAvailable: Boolean(deferredInstall) });
        break;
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
          const backPath = wsc === 'expanded' ? null : toPath(lastListRoute);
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
        el.innerHTML = renderMe(index, store, version);
        break;
      case 'review':
        el.innerHTML = renderReview(index);
        break;
      case 'maintainer':
        el.innerHTML = renderMaintainer(index, store);
        break;
      case 'reader':
        el.innerHTML = renderHome({ index, store, installAvailable: Boolean(deferredInstall) });
        break;
    }

    pane.replaceChildren(el);
    pane.dataset.k = routeKey(route);

    if (route.name === 'browse') bindBrowse(el, index, store, route.level ?? '');
    if (route.name === 'search') {
      bindSearch(el, index, store, (q) => {
        route.query = q;
      }, markSelectedRows);
    }
    if (route.name === 'materialList') bindMaterialList(el, index, route.kind, markSelectedRows);
  };

  const render = (force = false) => {
    if (!index) return;
    wsc = computeWindowClass(window.innerWidth);
    appRoot.dataset.wsc = wsc;
    document.documentElement.dataset.wsc = wsc;

    const needsSetup = store.getMine() === null && !store.get('skip', false);
    const parsed = parseUrl(new URL(location.href), needsSetup);
    if (parsed.name === 'search' && parsed.assignmentRemovedNotice) {
      showSnack('Assignments were removed due to unreliable university updates.');
      history.replaceState(null, '', '/search');
    }

    const isOnb = parsed.name === 'setup';
    appRoot.dataset.onb = isOnb ? '1' : '0';

    if (parsed.name !== 'subject' && !isOnb && parsed.name !== 'reader') {
      lastListRoute = parsed;
    }

    const isSplitList =
      wsc === 'expanded' &&
      !isOnb &&
      (parsed.name === 'subject' ||
        lastListRoute.name === 'browse' ||
        lastListRoute.name === 'programme' ||
        lastListRoute.name === 'search' ||
        lastListRoute.name === 'materialList' ||
        lastListRoute.name === 'library');
    appRoot.dataset.split = isSplitList ? '1' : '0';

    let anim = '';
    if (wsc === 'compact' && curRoute && !force) {
      const dPrev = routeDepth(curRoute);
      const dNext = routeDepth(parsed);
      anim = dNext > dPrev ? 'push' : dNext < dPrev ? 'pop' : 'fade';
    } else if (!curRoute || (!force && curRoute.name !== parsed.name)) {
      anim = 'fade';
    }

    const leftRoute: Route =
      wsc === 'expanded' && parsed.name === 'subject'
        ? lastListRoute.name === 'subject'
          ? { name: 'home' }
          : lastListRoute
        : parsed;

    if (force || panePrimary.dataset.k !== routeKey(leftRoute)) {
      mountPane(panePrimary, leftRoute, anim);
    }

    if (isSplitList) {
      const rightRoute: Route | { name: 'empty' } = parsed.name === 'subject' ? parsed : { name: 'empty' };
      const rKey = rightRoute.name === 'empty' ? 'empty' : routeKey(rightRoute);
      if (force || paneDetail.dataset.k !== rKey) {
        mountPane(paneDetail, rightRoute, parsed.name === 'subject' ? 'fade' : '');
      }
    } else {
      paneDetail.replaceChildren();
      paneDetail.dataset.k = '';
    }

    const activeTab = tabForRoute(parsed, tabForRoute(lastListRoute));
    navBottom.hidden = isOnb || wsc !== 'compact';
    navRail.hidden = isOnb || wsc === 'compact';

    navBottom.innerHTML = renderNavItems(activeTab, false);
    const mine = store.getMine();
    const curProg = mine != null ? index.programmes[mine] : undefined;
    navRail.innerHTML = `
      <div class="brand-head">
        <span class="brand-logo">SG</span>
        <div><div class="brand-title">SGOU Study</div><div class="brand-sub">${index.counts.books.toLocaleString()} books \u00b7 ${index.counts.papers.toLocaleString()} papers</div></div>
      </div>
      ${renderNavItems(activeTab, true)}
      <div class="rail-foot">${curProg ? `<div><b>${curProg.s}</b><br><span class="sub">Active programme</span></div>` : '<span class="sub">Pick your programme in Home</span>'}</div>`;

    curRoute = parsed;
    markSelectedRows();

    if (parsed.name === 'reader') {
      if (parsed.spec) {
        openDocReader(parsed.spec);
      } else if (parsed.url) {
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
          initialPage: 1,
          store,
          isDesktop: () => wsc === 'expanded',
          onMoreActions: () => openDocActionsSheet({ store, doc: adHoc, onDownload: () => {}, onReport: () => openReportSheet(store, adHoc) }),
          onReportDoc: () => openReportSheet(store, adHoc),
          onOpenAi: (d, pg, sel, pt, dockEl) => openAiCompanion({ store, doc: d, page: pg, selectedText: sel, pageText: pt, dockEl, onUnlockSupport: () => openSupportSheet(store, 25, trackEvent) }),
          onClose: () => {
            activeReader = null;
            navigate({ name: 'home' }, true);
          }
        });
      }
    }
  };

  // Global delegated click handlers
  document.addEventListener('click', (e) => {
    const target = e.target as HTMLElement | null;
    if (!target || !index) return;

    const navEl = target.closest<HTMLElement>('[data-nav]');
    if (navEl) {
      e.preventDefault();
      closeSheet(true);
      navigatePath(navEl.dataset.nav || '/');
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
          onSupportNudge: () => openSupportSheet(store, 25, trackEvent)
        });
      }
      return;
    }

    const fillEl = target.closest<HTMLElement>('[data-fill]');
    if (fillEl) {
      const sq = document.getElementById('sq') as HTMLInputElement | null;
      if (sq) {
        sq.value = fillEl.dataset.fill || '';
        sq.dispatchEvent(new Event('input'));
        sq.focus();
      }
      return;
    }

    const obLv = target.closest<HTMLElement>('[data-ob-lv]');
    if (obLv) {
      obState.lv = (obLv.dataset.obLv as Level) || '';
      obState.pi = null;
      render(true);
      return;
    }
    const obPi = target.closest<HTMLElement>('[data-ob-pi]');
    if (obPi) {
      obState.pi = Number(obPi.dataset.obPi);
      render(true);
      return;
    }
    const obSem = target.closest<HTMLElement>('[data-ob-sem]');
    if (obSem) {
      obState.sem = Number(obSem.dataset.obSem);
      render(true);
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
    if (blv) {
      navigate({ name: 'browse', level: (blv.dataset.blv as Level | 'star' | '') ?? '' }, true);
      return;
    }

    const lt = target.closest<HTMLElement>('[data-lt]');
    if (lt) {
      navigate({ name: 'library', tab: (lt.dataset.lt as 'saved' | 'recent' | 'dl') ?? 'saved' }, true);
      return;
    }

    const actEl = target.closest<HTMLElement>('[data-act]');
    if (actEl) {
      const act = actEl.dataset.act;
      if (act === 'obopen') {
        obState.step = 1;
        obState.lv = '';
        obState.pi = null;
        obState.sem = 1;
        navigate({ name: 'setup' });
      } else if (act === 'obnext') {
        obState.step = Math.min(3, obState.step + 1) as 1 | 2 | 3;
        render(true);
      } else if (act === 'obback') {
        obState.step = Math.max(1, obState.step - 1) as 1 | 2 | 3;
        render(true);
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
        showSnack(`${index.programmes[pi]?.s ?? ''} is now on Home`);
        render(true);
      } else if (act === 'switch') {
        openSwitchProgrammeSheet({
          index,
          store,
          onSelectMine: (pi) => {
            store.setMine(pi);
            showSnack(`${index?.programmes[pi]?.s ?? ''} is now on Home`);
            render(true);
          },
          onSetup: () => navigate({ name: 'setup' }),
          onBrowse: () => navigate({ name: 'browse' })
        });
      } else if (act === 'save') {
        const key = actEl.dataset.k || '';
        const saved = store.getSaved();
        const pos = saved.indexOf(key);
        if (pos > -1) saved.splice(pos, 1);
        else saved.unshift(key);
        store.setSaved(saved);
        actEl.setAttribute('aria-pressed', String(pos < 0));
        showSnack(pos > -1 ? 'Removed from Library' : 'Saved to Library');
      } else if (act === 'clear') {
        store.setRecent([]);
        showSnack('History cleared');
        render(true);
      } else if (act === 'rsclear') {
        store.setRecentSearches([]);
        render(true);
      } else if (act === 'crhide') {
        const cr = store.getContinueReading();
        if (cr) store.setCrDismissedSpec(cr.spec);
        render(true);
      } else if (act === 'installhide') {
        store.set('installHide', true);
        render(true);
      } else if (act === 'installPrompt' && deferredInstall) {
        void deferredInstall.prompt();
      } else if (act === 'install') {
        openInstallHelpSheet();
      } else if (act === 'storage') {
        openStorageHelpSheet();
      } else if (act === 'theme') {
        openThemeSheet(store);
      } else if (act === 'keys') {
        openShortcutsSheet();
      } else if (act === 'support') {
        openSupportSheet(store, 25, trackEvent);
      } else if (act === 'partner') {
        openPartnerSheet(store);
      } else if (act === 'helpr') {
        openReportSheet(store, null);
      } else if (act === 'upd') {
        openUpdatesSheet(index, version, async () => {
          if ('caches' in window) {
            const keys = await caches.keys();
            await Promise.all(keys.filter((k) => k !== 'sgou-offline-docs').map((k) => caches.delete(k)));
          }
          location.reload();
        });
      } else if (act === 'chkupd') {
        showSnack('All downloaded files are current');
      } else if (act === 'dlclear') {
        void clearAllOfflineDownloads(store).then(() => {
          showSnack('Downloads cleared');
          render(true);
        });
      } else if (act === 'dldel') {
        const dl = store.getDownloads()[Number(actEl.dataset.i)];
        if (dl) {
          void removeOfflineDownload(store, dl.url).then(() => {
            showSnack('Download deleted');
            render(true);
          });
        }
      }
    }
  });

  // Global keyboard shortcuts & Escape hierarchy (Dialog -> Fullscreen -> Reader)
  document.addEventListener('keydown', (e) => {
    const tag = (document.activeElement as HTMLElement | null)?.tagName || '';
    if (e.key === 'Escape') {
      if (isSheetOpen()) {
        closeSheet();
        return;
      }
      if (activeReader?.isFullscreen()) {
        activeReader.exitFullscreen();
        return;
      }
      if (activeReader) {
        activeReader.close();
        return;
      }
      return;
    }

    if ((e.key === 'k' || e.key === 'K') && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      activeReader?.close();
      navigate({ name: 'search' });
      setTimeout(() => (document.getElementById('sq') as HTMLInputElement | null)?.focus(), 50);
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
      navigate({ name: 'search' });
      setTimeout(() => (document.getElementById('sq') as HTMLInputElement | null)?.focus(), 50);
    } else if (e.key === 't' || e.key === 'T') {
      const darkNow = document.documentElement.getAttribute('data-theme') === 'dark' || (store.getTheme() === 'system' && matchMedia('(prefers-color-scheme:dark)').matches);
      const next = darkNow ? 'light' : 'dark';
      store.setTheme(next);
      applyTheme(next);
      showSnack(`Theme: ${next}`);
    } else if (e.key === 'd' || e.key === 'D') {
      activeReader?.close();
      navigate({ name: 'library', tab: 'dl' });
    } else if (e.key === '?') {
      openShortcutsSheet();
    }
  });

  window.addEventListener('popstate', () => {
    closeSheet(true);
    render(false);
  });

  new ResizeObserver(() => {
    const nextWsc = computeWindowClass(window.innerWidth);
    if (nextWsc !== wsc && index) {
      render(true);
    }
  }).observe(document.documentElement);

  if ('serviceWorker' in navigator && import.meta.env.PROD) {
    void navigator.serviceWorker.register('/sw.js').catch(() => {});
  }

  void loadCatalogue()
    .then(({ index: loaded, manifest }) => {
      index = loaded;
      if (manifest?.version) version = manifest.version;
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
