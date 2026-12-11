/** Exercises service-worker update transitions, user prompting, and timeout recovery. */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createPwaUpdateController } from '../../src/pwa/updates';
import { showSnack, showUpdateToast } from '../../src/ui/shell';
import { openUpdatesSheet } from '../../src/sheets/utility';
import { buildCatalogueIndex } from '../../src/data/client';

function makeFakeRegistration() {
  const listeners = new Map<string, Set<() => void>>();
  const reg: {
    waiting: { state: string; postMessage: ReturnType<typeof vi.fn> } | null;
    installing: {
      state: string;
      addEventListener: (ev: string, fn: () => void) => void;
      emitStateChange: (next: string) => void;
    } | null;
    update: ReturnType<typeof vi.fn>;
    addEventListener: (ev: string, fn: () => void) => void;
    emit: (ev: string) => void;
  } = {
    waiting: null,
    installing: null,
    update: vi.fn(async () => {}),
    addEventListener(ev, fn) {
      if (!listeners.has(ev)) listeners.set(ev, new Set());
      listeners.get(ev)!.add(fn);
    },
    emit(ev) {
      listeners.get(ev)?.forEach((fn) => fn());
    }
  };
  return reg;
}

function makeFakeContainer(reg: ReturnType<typeof makeFakeRegistration>, hasController = true) {
  const listeners = new Map<string, Set<() => void>>();
  return {
    controller: hasController ? {} : null,
    register: vi.fn(async () => reg),
    addEventListener(ev: string, fn: () => void) {
      if (!listeners.has(ev)) listeners.set(ev, new Set());
      listeners.get(ev)!.add(fn);
    },
    emit(ev: string) {
      listeners.get(ev)?.forEach((fn) => fn());
    }
  };
}

describe('PWA version update lifecycle & update toast', () => {
  beforeEach(() => {
    document.body.innerHTML = '<div id="a11yAnnouncer"></div>';
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('sw.js waits for explicit SKIP_WAITING instead of skipping waiting unconditionally during install', () => {
    const sw = fs.readFileSync(path.resolve(__dirname, '../../sw.js'), 'utf8');
    const installBlock = sw.slice(sw.indexOf("addEventListener('install'"), sw.indexOf("addEventListener('activate'"));
    expect(installBlock).not.toContain('self.skipWaiting()');
    expect(sw).toContain("event.data.type === 'SKIP_WAITING'");
  });

  it('detects waiting worker, notifies callback, posts SKIP_WAITING on apply, and reloads once on controllerchange', async () => {
    const reg = makeFakeRegistration();
    const worker = { state: 'installed', postMessage: vi.fn() };
    reg.waiting = worker;
    const container = makeFakeContainer(reg, true);
    const onAvailable = vi.fn();
    const onReload = vi.fn();

    const ctrl = createPwaUpdateController({
      container: container as unknown as ServiceWorkerContainer,
      reload: onReload,
      isProd: true
    });
    ctrl.subscribe((state) => {
      if (state.available) onAvailable(state);
    });
    await ctrl.init();

    expect(container.register).toHaveBeenCalledWith('/sw.js');
    expect(onAvailable).toHaveBeenCalledTimes(1);
    expect(ctrl.getState().available).toBe(true);

    ctrl.applyUpdate();
    expect(worker.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' });

    container.emit('controllerchange');
    container.emit('controllerchange');
    expect(onReload).toHaveBeenCalledTimes(1);
  });

  it('does not reload on first-time SW claim when controller started null, only on subsequent updates', async () => {
    const reg = makeFakeRegistration();
    const container = makeFakeContainer(reg, false);
    const onReload = vi.fn();
    const ctrl = createPwaUpdateController({
      container: container as unknown as ServiceWorkerContainer,
      reload: onReload,
      isProd: true
    });

    await ctrl.init();
    // Initial SW activation triggers controllerchange when controller was previously null
    container.controller = {};
    container.emit('controllerchange');
    expect(onReload).toHaveBeenCalledTimes(0);

    // Subsequent update activation DOES trigger reload once
    container.emit('controllerchange');
    expect(onReload).toHaveBeenCalledTimes(1);
  });

  it('detects updatefound when a new worker finishes installing under an active controller', async () => {
    const reg = makeFakeRegistration();
    const container = makeFakeContainer(reg, true);
    const onReload = vi.fn();
    const ctrl = createPwaUpdateController({
      container: container as unknown as ServiceWorkerContainer,
      reload: onReload,
      isProd: true
    });
    await ctrl.init();
    expect(ctrl.getState().available).toBe(false);

    const stateListeners = new Set<() => void>();
    const newWorker = {
      state: 'installing',
      postMessage: vi.fn(),
      addEventListener(ev: string, fn: () => void) {
        if (ev === 'statechange') stateListeners.add(fn);
      }
    };
    reg.installing = newWorker as unknown as typeof reg.installing;
    reg.emit('updatefound');

    newWorker.state = 'installed';
    reg.waiting = newWorker;
    stateListeners.forEach((fn) => fn());

    expect(ctrl.getState().available).toBe(true);
  });

  it('renders an actionable update toast that triggers update and survives unrelated snacks', () => {
    const onUpdate = vi.fn();
    showUpdateToast(onUpdate);

    const toast = document.getElementById('sgUpdateToast');
    expect(toast).not.toBeNull();
    expect(toast?.textContent).toContain('New version available');

    showSnack('Saved to Library');
    expect(document.getElementById('sgUpdateToast')).not.toBeNull();
    expect(document.getElementById('sgSnack')?.textContent).toBe('Saved to Library');

    const updateBtn = toast?.querySelector<HTMLButtonElement>('[data-upd-apply]');
    expect(updateBtn).not.toBeNull();
    updateBtn?.click();
    expect(onUpdate).toHaveBeenCalledTimes(1);
    expect(updateBtn?.disabled).toBe(true);

    // Dismiss button removes update toast
    showUpdateToast(onUpdate);
    document.querySelector<HTMLButtonElement>('#sgUpdateToast [data-upd-dismiss]')?.click();
    expect(document.getElementById('sgUpdateToast')).toBeNull();
  });

  it('openUpdatesSheet checks real update state and switches CTA when an update is ready', async () => {
    const idx = buildCatalogueIndex([]);
    const onApplyUpdate = vi.fn();
    const onRefreshCache = vi.fn();
    const checkUpdates = vi.fn(async () => ({
      status: 'available' as const,
      message: 'New version downloaded and ready to install.'
    }));

    openUpdatesSheet({
      index: idx,
      version: 'v2026.12.02.1',
      checkUpdates,
      onApplyUpdate,
      onRefreshCache
    });

    const dlg = document.getElementById('sgDialog');
    expect(dlg?.textContent).toContain('Checking');
    await vi.waitFor(() => {
      expect(dlg?.textContent).toContain('New version downloaded and ready to install.');
    });
    const applyBtn = dlg?.querySelector<HTMLButtonElement>('#uForce');
    expect(applyBtn?.textContent).toContain('Update');
    applyBtn?.click();
    expect(onApplyUpdate).toHaveBeenCalledTimes(1);
    expect(onRefreshCache).not.toHaveBeenCalled();
  });
});
