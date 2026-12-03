// Phone-side storage for the field app. Reports (small text) live in localStorage;
// photo files live in IndexedDB because they are too large for localStorage.
// A photo file is deleted from the phone only after the server confirms it saved it.
const DB_NAME = "srca-field-phone";
const STORE = "photos";

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: "id" });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function run(mode, action) {
  const database = await openDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = database.transaction(STORE, mode);
      const request = action(transaction.objectStore(STORE));
      transaction.oncomplete = () => resolve(request?.result);
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
  } finally { database.close(); }
}

export const savePhotoFile = (id, blob) => run("readwrite", (store) => store.put({ id, blob }));
export const readPhotoFile = async (id) => (await run("readonly", (store) => store.get(id)))?.blob || null;
export const deletePhotoFile = (id) => run("readwrite", (store) => store.delete(id));
