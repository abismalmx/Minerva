/**
 * Persistencia de las CryptoKey no extractables de sincronización en
 * IndexedDB (structured-clone). La contraseña maestra nunca se guarda: solo
 * las claves derivadas. Si el entorno no permite clonar CryptoKey (p. ej.
 * WebKitGTK sin verificar), putKey devuelve false y el motor queda en
 * `needs-password` con desbloqueo por sesión.
 */

const DB_NAME = "minerva-sync-keys";
const DB_VERSION = 1;
const STORE = "keys";

let readyPromise: Promise<IDBDatabase> | null = null;

function openKeysDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(DB_NAME, DB_VERSION);
    open.onupgradeneeded = () => {
      if (!open.result.objectStoreNames.contains(STORE)) {
        open.result.createObjectStore(STORE, { keyPath: "name" });
      }
    };
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error ?? new Error("No se pudo abrir el llavero."));
  });
}

function ensureKeysDb(): Promise<IDBDatabase> {
  if (!readyPromise) {
    readyPromise = openKeysDb().catch((cause) => {
      readyPromise = null;
      throw cause;
    });
  }
  return readyPromise;
}

export async function getKey(name: string): Promise<CryptoKey | null> {
  const db = await ensureKeysDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readonly");
    const req = tx.objectStore(STORE).get(name);
    req.onsuccess = () => {
      const row = req.result as { name: string; key: CryptoKey } | undefined;
      resolve(row?.key ?? null);
    };
    req.onerror = () => reject(req.error ?? new Error("No se pudo leer la clave."));
  });
}

export async function putKey(name: string, key: CryptoKey): Promise<boolean> {
  try {
    const db = await ensureKeysDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).put({ name, key });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error("No se pudo guardar la clave."));
      tx.onabort = () => reject(tx.error ?? new Error("No se pudo guardar la clave."));
    });
    // Verificar que el clon sobrevivió: algunos WebViews aceptan la escritura
    // pero devuelven un objeto inutilizable al leerlo.
    const readBack = await getKey(name);
    return readBack !== null;
  } catch {
    return false;
  }
}

export async function clearKeys(): Promise<void> {
  const db = await ensureKeysDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("No se pudo vaciar el llavero."));
  });
}
