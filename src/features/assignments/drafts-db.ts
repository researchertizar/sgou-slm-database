/** IndexedDB storage wrapper (sgou-assignments-v1) separating lightweight metadata from binary blobs. */
import type { AssignmentDraft, AssignmentPage, StudentAssignmentProfile } from './types';

const DB_NAME = 'sgou-assignments-v1';
const DB_VERSION = 1;

const STORE_PROFILE = 'profile';
const STORE_PROFILE_ASSETS = 'profileAssets';
const STORE_DRAFTS = 'drafts';
const STORE_PAGES = 'pages';
const STORE_PAGE_BLOBS = 'pageBlobs';

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_PROFILE)) db.createObjectStore(STORE_PROFILE);
      if (!db.objectStoreNames.contains(STORE_PROFILE_ASSETS)) db.createObjectStore(STORE_PROFILE_ASSETS);
      if (!db.objectStoreNames.contains(STORE_DRAFTS)) db.createObjectStore(STORE_DRAFTS, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(STORE_PAGES)) db.createObjectStore(STORE_PAGES, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(STORE_PAGE_BLOBS)) db.createObjectStore(STORE_PAGE_BLOBS);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      dbPromise = null;
      reject(req.error ?? new Error('Failed to open Assignment Studio database'));
    };
  });
  return dbPromise;
}

function reqToPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed'));
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
}

export async function getProfile(): Promise<StudentAssignmentProfile | null> {
  const db = await openDb();
  const tx = db.transaction(STORE_PROFILE, 'readonly');
  const val = await reqToPromise(tx.objectStore(STORE_PROFILE).get('default'));
  return (val as StudentAssignmentProfile | undefined) ?? null;
}

export async function saveProfile(profile: StudentAssignmentProfile): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(STORE_PROFILE, 'readwrite');
  tx.objectStore(STORE_PROFILE).put({ ...profile, updatedAt: Date.now() }, 'default');
  await txDone(tx);
}

export async function getSignatureBlob(): Promise<Blob | null> {
  const db = await openDb();
  const tx = db.transaction(STORE_PROFILE_ASSETS, 'readonly');
  const val = await reqToPromise(tx.objectStore(STORE_PROFILE_ASSETS).get('signature'));
  return (val as Blob | undefined) ?? null;
}

export async function saveSignatureBlob(blob: Blob | null): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(STORE_PROFILE_ASSETS, 'readwrite');
  if (blob) tx.objectStore(STORE_PROFILE_ASSETS).put(blob, 'signature');
  else tx.objectStore(STORE_PROFILE_ASSETS).delete('signature');
  await txDone(tx);
}

export async function listDrafts(): Promise<AssignmentDraft[]> {
  const db = await openDb();
  const tx = db.transaction(STORE_DRAFTS, 'readonly');
  const list = (await reqToPromise(tx.objectStore(STORE_DRAFTS).getAll())) as AssignmentDraft[];
  return list.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function getDraft(id: string): Promise<AssignmentDraft | null> {
  const db = await openDb();
  const tx = db.transaction(STORE_DRAFTS, 'readonly');
  const val = await reqToPromise(tx.objectStore(STORE_DRAFTS).get(id));
  return (val as AssignmentDraft | undefined) ?? null;
}

export async function saveDraft(draft: AssignmentDraft): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(STORE_DRAFTS, 'readwrite');
  tx.objectStore(STORE_DRAFTS).put({ ...draft, updatedAt: Date.now() });
  await txDone(tx);
}

export async function deleteDraftWithPages(draftId: string, pageIds: string[]): Promise<void> {
  const db = await openDb();
  const tx = db.transaction([STORE_DRAFTS, STORE_PAGES, STORE_PAGE_BLOBS], 'readwrite');
  tx.objectStore(STORE_DRAFTS).delete(draftId);
  const pStore = tx.objectStore(STORE_PAGES);
  const bStore = tx.objectStore(STORE_PAGE_BLOBS);
  for (const id of pageIds) {
    pStore.delete(id);
    bStore.delete(`${id}:original`);
    bStore.delete(`${id}:enhanced`);
    bStore.delete(`${id}:thumb`);
  }
  await txDone(tx);
}

export async function getPagesByIds(ids: string[]): Promise<Record<string, AssignmentPage>> {
  if (!ids.length) return {};
  const db = await openDb();
  const tx = db.transaction(STORE_PAGES, 'readonly');
  const store = tx.objectStore(STORE_PAGES);
  const out: Record<string, AssignmentPage> = {};
  await Promise.all(
    ids.map(async (id) => {
      const p = (await reqToPromise(store.get(id))) as AssignmentPage | undefined;
      if (p) out[id] = p;
    })
  );
  return out;
}

export async function savePage(page: AssignmentPage): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(STORE_PAGES, 'readwrite');
  tx.objectStore(STORE_PAGES).put(page);
  await txDone(tx);
}

export async function deletePageAndBlobs(pageId: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction([STORE_PAGES, STORE_PAGE_BLOBS], 'readwrite');
  tx.objectStore(STORE_PAGES).delete(pageId);
  const bStore = tx.objectStore(STORE_PAGE_BLOBS);
  bStore.delete(`${pageId}:original`);
  bStore.delete(`${pageId}:enhanced`);
  bStore.delete(`${pageId}:thumb`);
  await txDone(tx);
}

export type PageBlobVariant = 'original' | 'enhanced' | 'thumb';

export async function getPageBlob(pageId: string, variant: PageBlobVariant): Promise<Blob | null> {
  const db = await openDb();
  const tx = db.transaction(STORE_PAGE_BLOBS, 'readonly');
  const val = await reqToPromise(tx.objectStore(STORE_PAGE_BLOBS).get(`${pageId}:${variant}`));
  return (val as Blob | undefined) ?? null;
}

export async function savePageBlob(pageId: string, variant: PageBlobVariant, blob: Blob): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(STORE_PAGE_BLOBS, 'readwrite');
  tx.objectStore(STORE_PAGE_BLOBS).put(blob, `${pageId}:${variant}`);
  await txDone(tx);
}

export async function savePageWithBlobs(
  page: AssignmentPage,
  originalBlob: Blob,
  thumbBlob: Blob
): Promise<void> {
  const db = await openDb();
  const tx = db.transaction([STORE_PAGES, STORE_PAGE_BLOBS], 'readwrite');
  tx.objectStore(STORE_PAGES).put(page);
  tx.objectStore(STORE_PAGE_BLOBS).put(originalBlob, `${page.id}:original`);
  tx.objectStore(STORE_PAGE_BLOBS).put(thumbBlob, `${page.id}:thumb`);
  await txDone(tx);
}

export async function duplicatePageRecord(
  source: AssignmentPage,
  newId: string
): Promise<AssignmentPage | null> {
  const orig = await getPageBlob(source.id, 'original');
  if (!orig) return null;
  const thumb = (await getPageBlob(source.id, 'thumb')) ?? orig;
  const enh = source.hasEnhancedBlob ? await getPageBlob(source.id, 'enhanced') : null;
  const copy: AssignmentPage = {
    ...source,
    id: newId,
    hasEnhancedBlob: Boolean(enh),
    useEnhanced: Boolean(source.useEnhanced && enh),
    createdAt: Date.now()
  };
  const db = await openDb();
  const tx = db.transaction([STORE_PAGES, STORE_PAGE_BLOBS], 'readwrite');
  tx.objectStore(STORE_PAGES).put(copy);
  tx.objectStore(STORE_PAGE_BLOBS).put(orig, `${newId}:original`);
  tx.objectStore(STORE_PAGE_BLOBS).put(thumb, `${newId}:thumb`);
  if (enh) tx.objectStore(STORE_PAGE_BLOBS).put(enh, `${newId}:enhanced`);
  await txDone(tx);
  return copy;
}

export function makeId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}
