/** Some browsers never answer when their storage is broken */
const PATIENCE = 5000;

function open(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open('clipsheet', 1);
        let late = false;
        const timer = setTimeout(() => {
            late = true;
            reject(new Error('IndexedDB does not answer'));
        }, PATIENCE);
        request.onupgradeneeded = () => request.result.createObjectStore('kv');
        request.onsuccess = () => {
            clearTimeout(timer);
            if (late) request.result.close();
            else resolve(request.result);
        };
        request.onerror = () => {
            clearTimeout(timer);
            reject(request.error);
        };
    });
}

/** Resolves when everything is really stored, with what `job` gives back then */
async function run<T>(mode: IDBTransactionMode, job: (store: IDBObjectStore) => () => T): Promise<T> {
    const db = await open();
    try {
        return await new Promise((resolve, reject) => {
            const transaction = db.transaction('kv', mode);
            const result = job(transaction.objectStore('kv'));
            transaction.oncomplete = () => resolve(result());
            transaction.onabort = () => reject(transaction.error);
        });
    } finally {
        db.close();
    }
}

export const kvGet = <T>(key: string): Promise<T | undefined> =>
    run('readonly', (store) => {
        const request = store.get(key);
        return () => request.result as T | undefined;
    });

/** `undefined` deletes the entry */
export const kvSet = (key: string, value: unknown): Promise<void> =>
    run('readwrite', (store) => {
        if (value === undefined) store.delete(key);
        else store.put(value, key);
        return () => {};
    });

/** Everything whose key starts with `prefix`, by the rest of the key */
export const kvAll = (prefix: string): Promise<[string, unknown][]> =>
    run('readonly', (store) => {
        const range = IDBKeyRange.bound(prefix, `${prefix}\uffff`);
        const [keys, values] = [store.getAllKeys(range), store.getAll(range)];
        return () => keys.result.map((key, i) => [String(key).slice(prefix.length), values.result[i]]);
    });

// Small values that are needed before the first paint, or still have to be written while the page is being closed

export function localGet(key: string): string | null {
    try {
        return localStorage.getItem(`clipsheet.${key}`);
    } catch {
        return null;
    }
}

/** Fails silently */
export function localSet(key: string, value: string) {
    try {
        localStorage.setItem(`clipsheet.${key}`, value);
    } catch {
        // It is only forgotten after a reload
    }
}
