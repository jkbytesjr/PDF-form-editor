// Keeps the current session in this browser (IndexedDB) so a closed tab can be
// recovered. Nothing leaves the machine, and protected PDFs are never stored.
import type { FormField, LoadedDocument } from "./types";

export interface Session {
  savedAt: number;
  document: LoadedDocument;
  fields: FormField[];
}

const STORE = "session";
const KEY = "current";

function withStore<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open("pdf-form-editor", 1);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const transaction = db.transaction(STORE, mode);
      const request = run(transaction.objectStore(STORE));
      transaction.oncomplete = () => {
        db.close();
        resolve(request.result);
      };
      transaction.onerror = transaction.onabort = () => {
        db.close();
        reject(transaction.error);
      };
    };
  });
}

// Storage can be missing, full or blocked; the editor works without it.
const quietly = <T>(task: Promise<T>) => task.catch(() => undefined);

export const saveSession = (document: LoadedDocument, fields: FormField[]) =>
  quietly(withStore("readwrite", (s) => s.put({ savedAt: Date.now(), document, fields } satisfies Session, KEY)));

export const loadSession = () => quietly(withStore<Session | undefined>("readonly", (s) => s.get(KEY)));

export const clearSession = () => quietly(withStore("readwrite", (s) => s.delete(KEY)));
