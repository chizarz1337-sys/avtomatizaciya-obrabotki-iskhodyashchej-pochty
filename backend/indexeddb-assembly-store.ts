import type { AssemblyState, AssemblyStore } from './assembly-store.ts';

const databaseVersion = 1;
const snapshotStore = 'assembly';
const snapshotKey = 'current';

export interface IndexedDbAssemblyOptions {
  databaseName?: string;
  factory?: IDBFactory;
}

export function createIndexedDbAssemblyStore(
  initial: AssemblyState,
  { databaseName = 'outgoing-mail-demo', factory }: IndexedDbAssemblyOptions = {},
): AssemblyStore {
  const seed = structuredClone(initial);

  function openDatabase(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
      const indexedDb = factory ?? globalThis.indexedDB;
      if (!indexedDb) {
        reject(new Error('IndexedDB недоступна в этом браузере'));
        return;
      }

      const request = indexedDb.open(databaseName, databaseVersion);
      let blocked = false;

      request.onblocked = () => {
        blocked = true;
        reject(new Error('Закройте другие вкладки приложения и повторите открытие хранилища'));
      };
      request.onerror = () => reject(request.error);
      request.onupgradeneeded = () => {
        if (blocked) {
          request.transaction?.abort();
          return;
        }
        request.result.createObjectStore(snapshotStore).add(seed, snapshotKey);
      };
      request.onsuccess = () => {
        const database = request.result;
        if (blocked) {
          database.close();
          return;
        }
        database.onversionchange = () => database.close();
        resolve(database);
      };
    });
  }

  async function useSnapshot<T>(
    mode: 'readonly' | 'readwrite',
    readSnapshot: (state: AssemblyState, store: IDBObjectStore) => T,
  ): Promise<T> {
    const database = await openDatabase();
    try {
      return await new Promise<T>((resolve, reject) => {
        const transaction = database.transaction(snapshotStore, mode);
        const store = transaction.objectStore(snapshotStore);
        let result: T;
        let operationError: unknown;

        transaction.oncomplete = () => resolve(result);
        transaction.onabort = () => reject(operationError ?? transaction.error
          ?? new Error('Транзакция хранилища отменена'));

        const request = store.get(snapshotKey);
        request.onsuccess = () => {
          try {
            const state = request.result as AssemblyState | undefined;
            if (!state) throw new Error('Снимок рабочей партии отсутствует');
            result = readSnapshot(state, store);
          } catch (error) {
            operationError = error;
            transaction.abort();
          }
        };
      });
    } finally {
      database.close();
    }
  }

  return {
    read: () => useSnapshot('readonly', (state) => state),
    update: (change) => useSnapshot('readwrite', (state, store) => {
      // IndexedDB serializes these transactions across tabs. Read and write in the same transaction.
      const { result, nextState } = change(state);
      if (nextState) store.put(nextState, snapshotKey);
      return result;
    }),
  };
}
