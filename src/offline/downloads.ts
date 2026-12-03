import { getWorkerBase } from '../data/client';
import type { AppStore } from '../state/store';
import type { Doc } from '../types/catalogue';

export const OFFLINE_CACHE_NAME = 'sgou-offline-docs';

export interface SaveFileWritable {
  write(data: Blob): Promise<void>;
  close(): Promise<void>;
}

export interface SaveFileHandle {
  createWritable(): Promise<SaveFileWritable>;
}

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

export function resolveDownloadUrl(rawUrl: string): string {
  const proxy = getWorkerBase();
  if (proxy) {
    return `${proxy}?url=${encodeURIComponent(rawUrl)}`;
  }
  if (typeof location !== 'undefined' && (location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    return `/api/download?url=${encodeURIComponent(rawUrl)}`;
  }
  return rawUrl;
}

/** Verify leading bytes start with `%PDF` so HTML/SPA fallback pages are never saved as PDFs. */
export function isPdfMagicHeader(bytes: Uint8Array): boolean {
  if (bytes.length < 4) return false;
  let i = 0;
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) i = 3;
  while (i < bytes.length && i < 16 && (bytes[i] === 0x20 || bytes[i] === 0x09 || bytes[i] === 0x0a || bytes[i] === 0x0d)) {
    i++;
  }
  return bytes[i] === 0x25 && bytes[i + 1] === 0x50 && bytes[i + 2] === 0x44 && bytes[i + 3] === 0x46;
}

async function fetchValidPdfResponse(docUrl: string, signal: AbortSignal): Promise<Response> {
  const candidates = Array.from(new Set([resolveDownloadUrl(docUrl), docUrl]));
  let lastStatus = 0;
  for (const candidate of candidates) {
    try {
      const resp = await fetch(candidate, { signal });
      if (!resp.ok) {
        lastStatus = resp.status;
        continue;
      }
      const ctype = (resp.headers.get('content-type') || '').toLowerCase();
      if (ctype.includes('text/html')) {
        continue;
      }
      return resp;
    } catch (err) {
      if (signal.aborted) throw err;
    }
  }
  throw new Error(lastStatus ? `Download failed (${lastStatus})` : 'Could not fetch PDF from server.');
}

export async function downloadForOffline(params: {
  doc: Doc;
  fname: string;
  store: AppStore;
  signal: AbortSignal;
  fileHandle?: SaveFileHandle | null;
  onProgress: (loadedBytes: number, totalBytes: number) => void;
}): Promise<{ sizeBytes: number; savedToPickedFile: boolean }> {
  const { doc, fname, store, signal, fileHandle, onProgress } = params;

  if (navigator.storage?.persist) {
    try {
      await navigator.storage.persist();
    } catch {
      // ignore non-critical persistence prompt failures
    }
  }

  const resp = await fetchValidPdfResponse(doc.url, signal);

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
  let headerChecked = false;
  let headBuf = new Uint8Array(0);

  if (reader) {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        if (!headerChecked) {
          const merged = new Uint8Array(headBuf.length + value.length);
          merged.set(headBuf);
          merged.set(value, headBuf.length);
          headBuf = merged;
          if (headBuf.length >= 4) {
            if (!isPdfMagicHeader(headBuf)) {
              throw new Error('Invalid PDF response received from server.');
            }
            headerChecked = true;
          }
        }
        chunks.push(value);
        loaded += value.byteLength;
        onProgress(loaded, contentLen);
      }
    }
    if (!headerChecked && headBuf.length > 0 && !isPdfMagicHeader(headBuf)) {
      throw new Error('Invalid PDF response received from server.');
    }
  } else {
    const buf = new Uint8Array(await resp.arrayBuffer());
    if (!isPdfMagicHeader(buf)) {
      throw new Error('Invalid PDF response received from server.');
    }
    chunks.push(buf);
    loaded = buf.byteLength;
    onProgress(loaded, loaded);
  }

  if (!loaded) {
    throw new Error('Empty or invalid PDF file.');
  }

  const blob = new Blob(chunks as BlobPart[], { type: 'application/pdf' });
  const sizeBytes = blob.size;

  if (!('caches' in window) && !fileHandle) {
    throw new Error('Offline browser storage is unavailable on this connection.');
  }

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

  let savedToPickedFile = false;
  if (fileHandle) {
    const writable = await fileHandle.createWritable();
    await writable.write(blob);
    await writable.close();
    savedToPickedFile = true;
  } else {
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
  }

  return { sizeBytes, savedToPickedFile };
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
