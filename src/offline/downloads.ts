import type { AppStore } from '../state/store';
import type { Doc } from '../types/catalogue';

export const OFFLINE_CACHE_NAME = 'sgou-offline-docs';

export function hasEnoughStorage(
  estimate: { quota?: number; usage?: number } | null | undefined,
  requiredBytes: number
): boolean {
  if (!estimate || typeof estimate.quota !== 'number' || typeof estimate.usage !== 'number') {
    return true;
  }
  const free = estimate.quota - estimate.usage;
  return free > requiredBytes + 1_048_576; // keep 1 MB headroom
}

function resolveDownloadUrl(rawUrl: string): string {
  const proxy = (window as unknown as { SGOU_CONFIG?: { PDF_PROXY_URL?: string } }).SGOU_CONFIG?.PDF_PROXY_URL;
  if (location.hostname === 'localhost' || location.hostname === '127.0.0.1') {
    return `/api/download?url=${encodeURIComponent(rawUrl)}`;
  }
  if (proxy) {
    return `${proxy}?url=${encodeURIComponent(rawUrl)}`;
  }
  return rawUrl;
}

export async function downloadForOffline(params: {
  doc: Doc;
  fname: string;
  store: AppStore;
  signal: AbortSignal;
  onProgress: (loadedBytes: number, totalBytes: number) => void;
}): Promise<{ sizeBytes: number }> {
  const { doc, fname, store, signal, onProgress } = params;

  if (navigator.storage?.persist) {
    try {
      await navigator.storage.persist();
    } catch {
      // ignore non-critical persistence prompt failures
    }
  }

  let resp = await fetch(resolveDownloadUrl(doc.url), { signal });
  if (!resp.ok) {
    resp = await fetch(doc.url, { signal });
  }
  if (!resp.ok) {
    throw new Error(`Download failed (${resp.status})`);
  }

  const contentLen = Number(resp.headers.get('content-length') || 0);
  if (navigator.storage?.estimate && contentLen > 0) {
    const est = await navigator.storage.estimate();
    if (!hasEnoughStorage(est, contentLen)) {
      throw new Error('Not enough storage space on this device to save this PDF offline.');
    }
  }

  const reader = resp.body?.getReader();
  const chunks: Uint8Array[] = [];
  let loaded = 0;

  if (reader) {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        chunks.push(value);
        loaded += value.byteLength;
        onProgress(loaded, contentLen);
      }
    }
  } else {
    const buf = new Uint8Array(await resp.arrayBuffer());
    chunks.push(buf);
    loaded = buf.byteLength;
    onProgress(loaded, loaded);
  }

  const blob = new Blob(chunks as BlobPart[], { type: 'application/pdf' });
  const sizeBytes = blob.size;

  if ('caches' in window) {
    try {
      const cache = await caches.open(OFFLINE_CACHE_NAME);
      const cacheResp = new Response(blob, {
        status: 200,
        headers: {
          'Content-Type': 'application/pdf',
          'Content-Length': String(sizeBytes)
        }
      });
      await cache.put(doc.url, cacheResp);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'QuotaExceededError') {
        throw new Error('Device storage quota exceeded. Delete older offline downloads and retry.');
      }
      throw err;
    }
  }

  const existing = store.getDownloads().filter((d) => d.url !== doc.url);
  existing.unshift({
    url: doc.url,
    fname,
    sizeBytes,
    prog: doc.prog,
    kind: doc.kind,
    spec: doc.spec,
    t: Date.now()
  });
  store.setDownloads(existing);

  // Trigger optional browser save-as export alongside in-app offline storage
  try {
    const blobUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = `${fname}.pdf`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(blobUrl), 4000);
  } catch {
    // in-app offline storage succeeded even if browser blocks auto-download
  }

  return { sizeBytes };
}

export async function removeOfflineDownload(store: AppStore, url: string): Promise<void> {
  if ('caches' in window) {
    try {
      const cache = await caches.open(OFFLINE_CACHE_NAME);
      await cache.delete(url);
    } catch {
      // ignore
    }
  }
  store.setDownloads(store.getDownloads().filter((d) => d.url !== url));
}

export async function clearAllOfflineDownloads(store: AppStore): Promise<void> {
  if ('caches' in window) {
    try {
      await caches.delete(OFFLINE_CACHE_NAME);
    } catch {
      // ignore
    }
  }
  store.setDownloads([]);
}
