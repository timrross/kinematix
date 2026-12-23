/**
 * Keeps the traced photo with the session. Photos are megabytes, far past what
 * localStorage holds, so this one record lives in IndexedDB. It never leaves the
 * browser: share links and saved files carry the design only.
 */

import type { TraceImage } from '../state/store';

const DB = 'kinematix';
const STORE = 'photo';
const KEY = 'current';

type StoredPhoto = Omit<TraceImage, 'src'> & { blob: Blob };

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = fn(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

// Writes are queued, so a slow save can't land after the clear that followed it.
let queue: Promise<unknown> = Promise.resolve();
let latest = 0;

/** Save (or, given null, forget) the photo. Failure only costs the reload. */
export function savePhoto(trace: TraceImage | null): void {
  if (typeof indexedDB === 'undefined') return;
  const turn = ++latest;
  queue = queue
    .then(async () => {
      if (turn !== latest) return; // a newer save has superseded this one
      if (!trace) { await run('readwrite', (s) => s.delete(KEY)); return; }
      const { src, ...rest } = trace;
      const blob = await (await fetch(src)).blob();
      await run('readwrite', (s) => s.put({ ...rest, blob } satisfies StoredPhoto, KEY));
    })
    .catch(() => { /* private mode or quota: tracing still works this session */ });
}

export async function loadPhoto(): Promise<TraceImage | null> {
  if (typeof indexedDB === 'undefined') return null;
  try {
    const rec = (await run('readonly', (s) => s.get(KEY))) as StoredPhoto | undefined;
    if (!rec?.blob) return null;
    const { blob, ...rest } = rec;
    return { ...rest, src: URL.createObjectURL(blob) };
  } catch {
    return null;
  }
}
