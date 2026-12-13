/** Tienda de respaldos de la vista previa web (IndexedDB, sin disco).
 *
 * La app instalada usa carpetas reales; en el navegador se mantiene el mismo
 * contrato para poder probar el flujo completo sin backend nativo.
 */
import { snapshotName } from "./model";
import type { AssetKind, BackupEntry, BackupListing, BackupLocation } from "./types";

const DB_NAME = "minerva-respaldos";
const DB_VERSION = 1;
const ROOT = "navegador";

interface CopyRow {
  name: string;
  content: string;
  bytes: number;
  modifiedMs: number;
}

interface AssetRow {
  id: string;
  blob: Blob;
}

let connection: Promise<IDBDatabase> | null = null;

function openDatabase(): Promise<IDBDatabase> {
  if (connection) return connection;
  connection = new Promise((resolve, reject) => {
    const open = indexedDB.open(DB_NAME, DB_VERSION);
    open.onupgradeneeded = () => {
      const db = open.result;
      if (!db.objectStoreNames.contains("copias")) {
        db.createObjectStore("copias", { keyPath: "name" });
      }
      if (!db.objectStoreNames.contains("archivos")) {
        db.createObjectStore("archivos", { keyPath: "id" });
      }
    };
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error ?? new Error("Fallo de IndexedDB."));
  });
  return connection;
}

function once<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("Fallo de IndexedDB."));
  });
}

const LOCATION: BackupLocation = {
  root: ROOT,
  persistent: false,
  writable: true,
  label: "Navegador",
  detail: "Vista previa web: el respaldo vive en este navegador.",
};

export async function suggestions(): Promise<BackupLocation[]> {
  return [LOCATION];
}

export async function probe(): Promise<BackupLocation> {
  await openDatabase();
  return LOCATION;
}

export async function listing(): Promise<BackupListing> {
  const db = await openDatabase();
  const rows = await once(db.transaction("copias", "readonly").objectStore("copias").getAll() as IDBRequest<CopyRow[]>);
  const snapshots: BackupEntry[] = rows
    .map((row) => ({
      name: row.name,
      path: `${ROOT}/${row.name}`,
      bytes: row.bytes,
      modifiedMs: row.modifiedMs,
    }))
    .sort((a, b) => b.name.localeCompare(a.name));
  const assets = await once(db.transaction("archivos", "readonly").objectStore("archivos").getAll() as IDBRequest<AssetRow[]>);
  const assetBytes = assets.reduce((total, row) => total + row.blob.size, 0);
  return {
    root: ROOT,
    persistent: LOCATION.persistent,
    detail: LOCATION.detail,
    snapshots,
    assetCount: assets.length,
    assetBytes,
  };
}

export async function write(name: string, content: string): Promise<BackupEntry> {
  const db = await openDatabase();
  const row: CopyRow = {
    name: name.endsWith(".json") ? name : `${name}.json`,
    content,
    bytes: content.length,
    modifiedMs: Date.now(),
  };
  await once(db.transaction("copias", "readwrite").objectStore("copias").put(row));

  // La retención la decide el motor (`pruneAutomatic`), igual que en la app
  // nativa: aquí solo se guarda la copia.
  return { name: row.name, path: `${ROOT}/${row.name}`, bytes: row.bytes, modifiedMs: row.modifiedMs };
}

export async function read(name: string): Promise<string> {
  const db = await openDatabase();
  const row = await once(db.transaction("copias", "readonly").objectStore("copias").get(name) as IDBRequest<CopyRow | undefined>);
  if (!row) throw new Error(`No se encontró la copia ${name}.`);
  return row.content;
}

export async function remove(name: string): Promise<void> {
  const db = await openDatabase();
  await once(db.transaction("copias", "readwrite").objectStore("copias").delete(name));
}

/** Guarda los bytes de un EPUB una sola vez por nombre de archivo. */
export async function putBlob(kind: AssetKind, name: string, blob: Blob): Promise<void> {
  const db = await openDatabase();
  const id = `${kind}/${name}`;
  const existing = await once(db.transaction("archivos", "readonly").objectStore("archivos").get(id) as IDBRequest<AssetRow | undefined>);
  if (existing && existing.blob.size === blob.size) return;
  await once(
    db.transaction("archivos", "readwrite").objectStore("archivos").put({ id, blob } satisfies AssetRow),
  );
}

export async function getBlob(kind: AssetKind, name: string): Promise<Blob | null> {
  const db = await openDatabase();
  const row = await once(
    db.transaction("archivos", "readonly").objectStore("archivos").get(`${kind}/${name}`) as IDBRequest<AssetRow | undefined>,
  );
  return row?.blob ?? null;
}

/** Marca de tiempo del nombre de copia, para la lista de la UI. */
export const webSnapshotName = snapshotName;