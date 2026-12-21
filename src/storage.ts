// Vse ostane v IndexedDB na tej napravi.
import type { Item, Recipient, Settings } from './core/types';

export interface Batch {
  items: Item[];
  paid: Record<string, boolean>;
  confirmed: boolean;
  total?: string;
  pages: Blob[];
  /** Višine in širine strani izvirnika v slikovnih pikah, v katerih so podani okvirji vrstic. */
  pageSizes: { width: number; height: number }[];
}

export interface State {
  settings: Settings;
  directory: Recipient[];
  batch: Batch;
}

const open = () =>
  new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open('upn-placila', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('kv');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

async function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('kv', mode);
    const req = fn(tx.objectStore('kv'));
    tx.oncomplete = () => (db.close(), resolve(req.result));
    tx.onerror = tx.onabort = () => (db.close(), reject(tx.error));
  });
}

export const load = <K extends keyof State>(key: K) => run<State[K] | undefined>('readonly', (s) => s.get(key));
export const save = <K extends keyof State>(key: K, value: State[K]) => run('readwrite', (s) => s.put(value, key));
export const clearAll = () => run('readwrite', (s) => s.clear());
