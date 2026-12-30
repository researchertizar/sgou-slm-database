/** Offline PDF CacheStorage & IndexedDB manager (preserves existing sgou-offline-docs cache!). */
import { getWorkerBase } from '../core/security';
import type { Doc } from '../core/types';
import type { V3Store } from '../state/store';

export const OFFLINE_CACHE_NAME = 'sgou-offline-docs';
const META_DB = 'sgou-offline-meta';
const META_STORE = 'files';

export function isPdfMagicHeader(bytes: Uint8Array): boolean {
  if (bytes.length < 5) return false;
  return bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46 && bytes[4] === 0x2d;
}

function openMetaDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(META_DB, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(META_STORE)) {
          db.createObjectStore(META_STORE, { keyPath: 'url' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function putMeta(rec: { url: string; spec: string; fname: string; prog: string; kind: 'book' | 'paper'; sizeBytes: number; savedAt: number }) {
  const db = await openMetaDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(META_STORE, 'readwrite');
      tx.objectStore(META_STORE).put(rec);
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = () => { db.close(); resolve(); };
    } catch {
      db.close();
      resolve();
    }
  });
}

async function deleteMeta(url: string) {
  const db = await openMetaDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(META_STORE, 'readwrite');
      tx.objectStore(META_STORE).delete(url);
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = () => { db.close(); resolve(); };
    } catch {
      db.close();
      resolve();
    }
  });
}

async function clearMeta() {
  const db = await openMetaDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(META_STORE, 'readwrite');
      tx.objectStore(META_STORE).clear();
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = () => { db.close(); resolve(); };
    } catch {
      db.close();
      resolve();
    }
  });
}

function downloadCandidates(rawUrl: string): string[] {
  const base = getWorkerBase();
  const list: string[] = [];
  if (base) list.push(`${base}?url=${encodeURIComponent(rawUrl)}&inline=1`);
  else if (typeof location !== 'undefined' && (location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    list.push(`/api/download?url=${encodeURIComponent(rawUrl)}&inline=1`);
  }
  list.push(rawUrl);
  return Array.from(new Set(list));
}

export async function downloadPdfOffline(
  store: V3Store,
  doc: Doc,
  opts?: { signal?: AbortSignal; onProgress?: (pct: number, loadedBytes: number, totalBytes: number) => void }
): Promise<{ sizeBytes: number; blob: Blob }> {
  const candidates = downloadCandidates(doc.url);
  let lastErr: unknown;

  for (const cand of candidates) {
    try {
      const resp = await fetch(cand, { signal: opts?.signal });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const total = Number(resp.headers.get('content-length') || 0);
      const reader = resp.body?.getReader();
      let bytes: Uint8Array;
      if (reader) {
        const chunks: Uint8Array[] = [];
        let loaded = 0;
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value) {
            chunks.push(value);
            loaded += value.byteLength;
            opts?.onProgress?.(total > 0 ? Math.min(99, Math.round((loaded / total) * 100)) : 50, loaded, total);
          }
        }
        bytes = new Uint8Array(loaded);
        let offset = 0;
        for (const c of chunks) {
          bytes.set(c, offset);
          offset += c.byteLength;
        }
      } else {
        bytes = new Uint8Array(await resp.arrayBuffer());
      }
      if (!isPdfMagicHeader(bytes)) throw new Error('Invalid PDF response');
      const blob = new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer], { type: 'application/pdf' });
      if ('caches' in window) {
        const cache = await caches.open(OFFLINE_CACHE_NAME);
        await cache.put(
          doc.url,
          new Response(blob.slice(0), {
            headers: { 'Content-Type': 'application/pdf', 'Content-Length': String(bytes.byteLength) }
          })
        );
      }
      const rec = {
        url: doc.url,
        fname: doc.fname,
        sizeBytes: bytes.byteLength,
        prog: doc.prog,
        kind: doc.kind,
        spec: doc.spec,
        t: Date.now()
      };
      await putMeta({ ...rec, savedAt: rec.t });
      const existing = store.downloads.value.filter((d) => d.url !== doc.url);
      store.setDownloads([rec, ...existing]);
      opts?.onProgress?.(100, bytes.byteLength, bytes.byteLength);
      return { sizeBytes: bytes.byteLength, blob };
    } catch (err) {
      if (opts?.signal?.aborted) throw err;
      lastErr = err;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('Download failed');
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.pdf') ? filename : `${filename}.pdf`;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export async function removeOfflineDownload(store: V3Store, url: string): Promise<void> {
  if ('caches' in window) {
    const cache = await caches.open(OFFLINE_CACHE_NAME);
    await cache.delete(url);
  }
  await deleteMeta(url);
  store.setDownloads(store.downloads.value.filter((d) => d.url !== url));
}

export async function renameOfflineDownload(store: V3Store, url: string, nextName: string): Promise<void> {
  const clean = nextName.replace(/\.pdf$/i, '').replace(/[\\/:*?"<>|]+/g, ' ').trim();
  if (!clean) return;
  store.setDownloads(store.downloads.value.map((d) => (d.url === url ? { ...d, fname: clean } : d)));
  const hit = store.downloads.value.find((d) => d.url === url);
  if (hit) await putMeta({ ...hit, savedAt: hit.t });
}

export async function clearAllOfflineDownloads(store: V3Store): Promise<void> {
  if ('caches' in window) await caches.delete(OFFLINE_CACHE_NAME);
  await clearMeta();
  store.setDownloads([]);
}
