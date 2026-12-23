/** IndexedDB: recent files (with their bytes, so they reopen offline), thumbnails and markups. */

const DB = 'owlcad';
const VER = 1;

function open(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, VER);
    r.onupgradeneeded = () => {
      const db = r.result;
      if (!db.objectStoreNames.contains('recent')) db.createObjectStore('recent', { keyPath: 'key' });
      if (!db.objectStoreNames.contains('blobs')) db.createObjectStore('blobs');
      if (!db.objectStoreNames.contains('notes')) db.createObjectStore('notes');
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}

async function tx<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  const db = await open();
  return new Promise((res, rej) => {
    const t = db.transaction(store, mode);
    const s = t.objectStore(store);
    const r = fn(s);
    t.oncomplete = () => res(r ? (r as IDBRequest<T>).result : undefined);
    t.onerror = () => rej(t.error);
    t.onabort = () => rej(t.error);
  });
}

export interface RecentFile {
  key: string;
  name: string;
  size: number;
  ext: string;
  openedAt: number;
  thumb?: string; // data url
  pinned?: boolean;
}

export const fileKey = (name: string, size: number) => `${name}::${size}`;

export async function listRecent(): Promise<RecentFile[]> {
  try {
    const all = (await tx<RecentFile[]>('recent', 'readonly', (s) => s.getAll())) ?? [];
    return all.sort((a, b) => (Number(!!b.pinned) - Number(!!a.pinned)) || b.openedAt - a.openedAt);
  } catch { return []; }
}

const MAX_KEEP_BYTES = 80 * 1024 * 1024;

export async function rememberFile(name: string, bytes: ArrayBuffer) {
  const key = fileKey(name, bytes.byteLength);
  const ext = (name.split('.').pop() ?? '').toLowerCase();
  const prev = (await tx<RecentFile>('recent', 'readonly', (s) => s.get(key)).catch(() => undefined)) as RecentFile | undefined;
  const rec: RecentFile = { key, name, size: bytes.byteLength, ext, openedAt: Date.now(), thumb: prev?.thumb, pinned: prev?.pinned };
  await tx('recent', 'readwrite', (s) => s.put(rec)).catch(() => {});
  if (bytes.byteLength <= MAX_KEEP_BYTES) await tx('blobs', 'readwrite', (s) => s.put(new Blob([bytes]), key)).catch(() => {});
  // keep the 30 newest
  const all = await listRecent();
  for (const r of all.slice(30)) await forget(r.key);
  return key;
}

export async function setThumb(key: string, thumb: string) {
  const rec = (await tx<RecentFile>('recent', 'readonly', (s) => s.get(key)).catch(() => undefined)) as RecentFile | undefined;
  if (!rec) return;
  rec.thumb = thumb;
  await tx('recent', 'readwrite', (s) => s.put(rec)).catch(() => {});
}

export async function togglePin(key: string) {
  const rec = (await tx<RecentFile>('recent', 'readonly', (s) => s.get(key))) as RecentFile | undefined;
  if (!rec) return;
  rec.pinned = !rec.pinned;
  await tx('recent', 'readwrite', (s) => s.put(rec));
}

export async function loadBytes(key: string): Promise<ArrayBuffer | null> {
  const b = (await tx<Blob>('blobs', 'readonly', (s) => s.get(key)).catch(() => undefined)) as Blob | undefined;
  return b ? await b.arrayBuffer() : null;
}

export async function forget(key: string) {
  await tx('recent', 'readwrite', (s) => s.delete(key)).catch(() => {});
  await tx('blobs', 'readwrite', (s) => s.delete(key)).catch(() => {});
  for (const a of await listAttachments(key)) await removeAttachment(key, a.kind, a.name);
  await tx('notes', 'readwrite', (s) => s.delete(key)).catch(() => {});
}

export async function saveNotes(key: string, data: unknown) {
  await tx('notes', 'readwrite', (s) => s.put(data, key)).catch(() => {});
}
export async function loadNotes<T>(key: string): Promise<T | null> {
  return ((await tx<T>('notes', 'readonly', (s) => s.get(key)).catch(() => undefined)) as T | undefined) ?? null;
}

// settings in localStorage
export function loadSetting<T>(k: string, d: T): T {
  try { const v = localStorage.getItem('owlcad.' + k); return v ? (JSON.parse(v) as T) : d; } catch { return d; }
}
export function saveSetting(k: string, v: unknown) {
  try { localStorage.setItem('owlcad.' + k, JSON.stringify(v)); } catch {}
}

// attached references and images, kept per drawing
export type AttachKind = 'xref' | 'img';
const attKey = (file: string, kind: AttachKind, name: string) => `${file}#${kind}:${name}`;
export async function saveAttachment(file: string, kind: AttachKind, name: string, data: Blob) {
  await tx('blobs', 'readwrite', (s) => s.put(data, attKey(file, kind, name))).catch(() => {});
}
export async function removeAttachment(file: string, kind: AttachKind, name: string) {
  await tx('blobs', 'readwrite', (s) => s.delete(attKey(file, kind, name))).catch(() => {});
}
export async function listAttachments(file: string): Promise<{ kind: AttachKind; name: string }[]> {
  const keys = ((await tx<IDBValidKey[]>('blobs', 'readonly', (s) => s.getAllKeys()).catch(() => [])) ?? []) as string[];
  const pre = `${file}#`;
  return keys.filter((k) => typeof k === 'string' && k.startsWith(pre)).map((k) => {
    const rest = k.slice(pre.length);
    const i = rest.indexOf(':');
    return { kind: rest.slice(0, i) as AttachKind, name: rest.slice(i + 1) };
  });
}
export async function loadAttachment(file: string, kind: AttachKind, name: string): Promise<Blob | null> {
  return ((await tx<Blob>('blobs', 'readonly', (s) => s.get(attKey(file, kind, name))).catch(() => undefined)) as Blob | undefined) ?? null;
}
export async function clearRecent() {
  for (const r of await listRecent()) if (!r.pinned) await forget(r.key);
}
