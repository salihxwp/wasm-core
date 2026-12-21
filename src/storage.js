const databaseName = "weblinux-state";
const storeName = "snapshots";
const stateStoreName = "states";
const databaseVersion = 1;

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(databaseName, databaseVersion);
    request.onupgradeneeded = () => {
      const store = request.result.createObjectStore(storeName, { keyPath: "id" });
      store.createIndex("createdAt", "createdAt");
      request.result.createObjectStore(stateStoreName, { keyPath: "id" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("IndexedDB could not be opened."));
    request.onblocked = () => reject(new Error("IndexedDB upgrade is blocked by another tab."));
  });
}

export async function saveSnapshot(snapshot, buffer) {
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction([storeName, stateStoreName], "readwrite");
    transaction.objectStore(storeName).put({
      id: snapshot.id,
      name: snapshot.name,
      createdAt: snapshot.createdAt,
      isAutosave: snapshot.isAutosave,
    });
    transaction.objectStore(stateStoreName).put({ id: snapshot.id, buffer });
    transaction.oncomplete = () => {
      database.close();
      resolve();
    };
    transaction.onerror = () => {
      database.close();
      reject(transaction.error ?? new Error("Snapshot could not be saved."));
    };
    transaction.onabort = () => {
      database.close();
      reject(transaction.error ?? new Error("Snapshot transaction was aborted."));
    };
  });
}

export async function getSnapshot(id) {
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const request = database.transaction(stateStoreName, "readonly").objectStore(stateStoreName).get(id);
    request.onsuccess = () => {
      database.close();
      resolve(request.result?.buffer);
    };
    request.onerror = () => {
      database.close();
      reject(request.error ?? new Error("Snapshot could not be read."));
    };
  });
}

export async function listSnapshots() {
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const request = database.transaction(storeName, "readonly").objectStore(storeName).getAll();
    request.onsuccess = () => {
      database.close();
      resolve(request.result.sort((left, right) => right.createdAt - left.createdAt));
    };
    request.onerror = () => {
      database.close();
      reject(request.error ?? new Error("Snapshots could not be listed."));
    };
  });
}

export async function deleteSnapshot(id) {
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction([storeName, stateStoreName], "readwrite");
    transaction.objectStore(storeName).delete(id);
    transaction.objectStore(stateStoreName).delete(id);
    transaction.oncomplete = () => {
      database.close();
      resolve();
    };
    transaction.onerror = () => {
      database.close();
      reject(transaction.error ?? new Error("Snapshot could not be deleted."));
    };
    transaction.onabort = () => {
      database.close();
      reject(transaction.error ?? new Error("Snapshot deletion was aborted."));
    };
  });
}

export async function deleteAutosave() {
  return deleteSnapshot("autosave");
}
