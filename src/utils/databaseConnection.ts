/** Reopen closed connections and never retain a rejected/blocked open request. */
export function createDatabaseConnection(name: string, store: string, version: number) {
  let pending: Promise<IDBDatabase> | null = null;
  let generation = 0;
  return function connect(): Promise<IDBDatabase> {
    if (pending) return pending;
    const token = ++generation;
    const opening = new Promise<IDBDatabase>((resolve, reject) => {
      let request: IDBOpenDBRequest;
      let settled = false;
      const clear = () => {if (generation === token) pending = null;};
      const fail = (error: unknown) => {if (settled) return; settled = true; clearTimeout(timer); clear(); reject(error);};
      const timer = setTimeout(() => fail(new Error('저장소 응답이 늦어요. 다른 탭을 닫고 다시 시도해 주세요.')), 10000);
      try {request = indexedDB.open(name, version);} catch (error) {fail(error); return;}
      request.onerror = () => fail(request.error || new Error('브라우저 저장소를 열지 못했어요.'));
      request.onblocked = () => fail(new Error('다른 탭이 저장소를 사용 중이에요. 해당 탭을 닫고 다시 시도해 주세요.'));
      request.onupgradeneeded = () => {if (!request.result.objectStoreNames.contains(store)) request.result.createObjectStore(store);};
      request.onsuccess = () => {
        const db = request.result;
        if (settled || generation !== token) {db.close(); return;}
        settled = true; clearTimeout(timer);
        db.onversionchange = () => {clear(); db.close();};
        db.onclose = clear;
        resolve(db);
      };
    });
    pending = opening;
    // Handles synchronous SecurityError without caching the failed promise.
    void opening.catch(() => {if (generation === token && pending === opening) pending = null;});
    return opening;
  };
}
export function readDatabaseValue<T>(db: IDBDatabase, store: string, key: IDBValidKey): Promise<T | null> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, 'readonly');
    const request = tx.objectStore(store).get(key);
    tx.oncomplete = () => resolve(request.result ?? null);
    tx.onabort = tx.onerror = () => reject(tx.error || request.error || new Error('저장 데이터를 읽지 못했어요.'));
  });
}
