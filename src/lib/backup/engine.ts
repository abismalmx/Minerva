/** Motor del respaldo automático: ajustes, estado observable y disparo.
 *
 * El respaldo se escribe fuera del almacén de la app para sobrevivir a una
 * desinstalación, y se rehace unos segundos después de cada cambio local
 * (notas, resaltados, entidades, progreso, estanterías…). Los ajustes viven
 * en `app_settings` en la app nativa y en `localStorage` en la vista previa.
 */
import * as db from "../db";
import { isTauri } from "../platform";
import * as webDb from "../web-db";
import { collectSnapshot } from "./collect";
import {
  BACKUP_REWRITE_MS,
  copyTime,
  isManualCopy,
  parseSnapshot,
  pruneAutomatic,
  snapshotName,
} from "./model";
import { restoreSnapshot, type RestoreReport } from "./restore";
import * as tauriStore from "./store-tauri";
import * as webStore from "./store-web";
import type {
  BackupListing,
  BackupLocation,
  BackupSettings,
  BackupSnapshot,
} from "./types";

const KEY_ENABLED = "backup_auto";
const KEY_ROOT = "backup_root";
const KEY_LAST = "backup_last";
const DEBOUNCE_MS = 2000;

export interface BackupState {
  loaded: boolean;
  settings: BackupSettings;
  location: BackupLocation | null;
  listing: BackupListing | null;
  suggestions: BackupLocation[];
  lastBackupAt: string | null;
  running: boolean;
  restoring: boolean;
  error: string | null;
  message: string | null;
}

let state: BackupState = {
  loaded: false,
  settings: { enabled: false, root: null },
  location: null,
  listing: null,
  suggestions: [],
  lastBackupAt: null,
  running: false,
  restoring: false,
  error: null,
  message: null,
};

const listeners = new Set<() => void>();
let timer = 0;
let initialized = false;

export function getBackupState(): BackupState {
  return state;
}

export function subscribeBackup(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function emit(patch: Partial<BackupState>): void {
  state = { ...state, ...patch };
  for (const listener of listeners) {
    listener();
  }
}

async function readSetting(key: string): Promise<string | null> {
  if (isTauri) {
    try {
      return await db.getAppSetting(key);
    } catch {
      return null;
    }
  }
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

async function writeSetting(key: string, value: string | null): Promise<void> {
  if (isTauri) {
    await db.setAppSetting(key, value ?? "");
    return;
  }
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // Sin almacenamiento del navegador el ajuste simplemente no persiste.
  }
}

export function initBackup(): void {
  if (initialized) return;
  initialized = true;
  void (async () => {
    const [enabled, root, last] = await Promise.all([
      readSetting(KEY_ENABLED),
      readSetting(KEY_ROOT),
      readSetting(KEY_LAST),
    ]);
    emit({
      loaded: true,
      settings: { enabled: enabled === "1", root: root && root.length > 0 ? root : null },
      lastBackupAt: last,
    });
    await refresh();
    if (state.settings.enabled && state.settings.root) {
      schedule(0);
    }
  })();
}

async function refresh(): Promise<void> {
  try {
    if (isTauri) {
      const suggestions = await tauriStore.suggestions();
      const root = state.settings.root;
      const location = root ? await tauriStore.probe(root) : null;
      const listing = await tauriStore.listing(root);
      emit({ suggestions, location, listing });
      return;
    }
    const suggestions = await webStore.suggestions();
    const listing = await webStore.listing();
    emit({ suggestions, location: suggestions[0] ?? null, listing });
  } catch (cause) {
    emit({
      error: cause instanceof Error ? cause.message : "No se pudo leer la carpeta de respaldos.",
    });
  }
}

/** Guarda la carpeta elegida por el usuario y activa el respaldo automático. */
export async function useBackupRoot(root: string): Promise<boolean> {
  const clean = root.trim();
  if (!clean) {
    emit({ error: "Elige una carpeta para guardar el respaldo." });
    return false;
  }
  let location: BackupLocation = {
    root: clean,
    persistent: true,
    writable: true,
    label: "Elegida",
    detail: "Carpeta elegida por ti",
  };
  if (isTauri) {
    location = await tauriStore.probe(clean);
  }
  if (!location.writable) {
    emit({
      error: `No se puede escribir en «${clean}». Elige otra carpeta del dispositivo.`,
      location,
    });
    return false;
  }
  await writeSetting(KEY_ROOT, clean);
  await writeSetting(KEY_ENABLED, "1");
  emit({
    settings: { enabled: true, root: clean },
    location,
    error: null,
    message: `Respaldo automático activo en ${clean}`,
  });
  await refresh();
  await runBackup();
  return true;
}

export async function setBackupEnabled(enabled: boolean): Promise<void> {
  if (enabled && !state.settings.root) {
    emit({ error: "Primero elige dónde guardar el respaldo." });
    return;
  }
  await writeSetting(KEY_ENABLED, enabled ? "1" : "0");
  emit({
    settings: { ...state.settings, enabled },
    message: enabled ? "Respaldo automático activo." : "Respaldo automático en pausa.",
    error: null,
  });
  if (enabled) await runBackup();
}

function schedule(delay: number): void {
  window.clearTimeout(timer);
  timer = window.setTimeout(() => {
    void runBackup().catch(() => undefined);
  }, delay);
}

/** Aviso de cambio local: programa una copia si el respaldo está activo. */
export function markBackupDirty(): void {
  if (!state.settings.enabled || !state.settings.root) return;
  if (state.restoring) return;
  schedule(DEBOUNCE_MS);
}

async function storeAssets(
  root: string | null,
  snapshot: BackupSnapshot,
  files: AssetJob[],
): Promise<void> {
  for (const file of files) {
    if (isTauri) {
      if (!file.source) continue;
      const size = await tauriStore.storeFile(root, file.kind, file.name, file.source);
      snapshot.assets.push({ kind: file.kind, name: file.name, size });
      continue;
    }
    if (file.blob) {
      await webStore.putBlob(file.kind, file.name, file.blob);
      snapshot.assets.push({ kind: file.kind, name: file.name, size: file.blob.size });
    }
  }
}

interface AssetJob {
  kind: "books" | "covers" | "entities";
  name: string;
  source?: string;
  blob?: Blob;
}

/** En la vista previa los bytes salen de IndexedDB, no de un archivo. */
async function previewFiles(snapshot: BackupSnapshot): Promise<AssetJob[]> {
  const files: AssetJob[] = [];
  for (const book of snapshot.books) {
    const bytes = await webDb.getBookBytes(book.id);
    if (bytes) {
      files.push({
        kind: "books",
        name: `${book.fileHash}.epub`,
        blob: new Blob([bytes], { type: "application/epub+zip" }),
      });
    }
    const cover = await webDb.getCoverBlob(book.id);
    if (cover) {
      book.coverImagePath = `${book.id}.cover`;
      files.push({ kind: "covers", name: book.coverImagePath, blob: cover });
    }
  }
  for (const entity of snapshot.entities) {
    const row = await webDb.getEntity(entity.id);
    if (row?.avatarBlob) {
      entity.avatarLocalPath = `${entity.id}.avatar`;
      files.push({ kind: "entities", name: entity.avatarLocalPath, blob: row.avatarBlob });
    }
  }
  return files;
}

/** Borra las copias automáticas que sobran según la política de retención. */
async function pruneCopies(): Promise<number> {
  const listing = isTauri
    ? await tauriStore.listing(state.settings.root)
    : await webStore.listing();
  let recycled = 0;
  for (const stale of pruneAutomatic(listing.snapshots)) {
    try {
      if (isTauri) await tauriStore.remove(state.settings.root, stale);
      else await webStore.remove(stale);
      recycled += 1;
    } catch {
      // Una copia que no se deja borrar no puede romper el respaldo nuevo.
    }
  }
  return recycled;
}

/** Recolecta, copia archivos y escribe una copia nueva. `manual` (el botón
 * «Respaldar ahora») crea un archivo propio que la retención nunca recicla. */
export async function runBackup(options: { manual?: boolean } = {}): Promise<void> {
  if (!state.settings.root) {
    emit({ error: "Primero elige dónde guardar el respaldo." });
    return;
  }
  if (state.running || state.restoring) return;
  emit({ running: true, error: null });
  try {
    const { snapshot, files } = await collectSnapshot();
    const jobs: AssetJob[] = isTauri
      ? files.map((file) => ({ kind: file.kind, name: file.name, source: file.source }))
      : await previewFiles(snapshot);
    await storeAssets(state.settings.root, snapshot, jobs);
    const json = JSON.stringify(snapshot);
    // Una ráfaga de cambios (escribir, borrar, mover) no debe llenar el
    // histórico: la copia automática más reciente se reescribe mientras tenga
    // menos de medio día. «Respaldar ahora» siempre deja un archivo propio.
    const manual = options.manual === true;
    const newest = (state.listing?.snapshots ?? [])
      .filter((item) => !isManualCopy(item.name))
      .map((item) => ({ name: item.name, at: copyTime(item.name) ?? item.modifiedMs }))
      .sort((a, b) => b.at - a.at)[0];
    const recyclable =
      !manual && newest && Date.now() - newest.at < BACKUP_REWRITE_MS
        ? newest.name.replace(/\.json$/, "")
        : null;
    const name = recyclable ?? snapshotName(new Date(), manual);
    const entry = isTauri
      ? await tauriStore.write(state.settings.root, name, json)
      : await webStore.write(name, json);
    // Retención escalonada: las copias viejas se van solas para que un mes de
    // uso ocupe unas treinta en lugar de crecer sin fin.
    const recycled = await pruneCopies();
    const stamp = new Date(entry.modifiedMs).toISOString();
    await writeSetting(KEY_LAST, stamp);
    emit({
      lastBackupAt: stamp,
      message: `Copia guardada · ${name}${recycled > 0 ? ` · ${recycled} anteriores recicladas` : ""}`,
    });
    await refresh();
  } catch (cause) {
    emit({
      error: cause instanceof Error ? cause.message : "No se pudo guardar el respaldo.",
    });
  } finally {
    emit({ running: false });
  }
}

/** Restaura una copia concreta sobre la biblioteca actual. */
export async function restoreBackup(name: string): Promise<RestoreReport | null> {
  if (state.restoring) return null;
  emit({ restoring: true, error: null, message: null });
  try {
    const raw = isTauri
      ? await tauriStore.read(state.settings.root, name)
      : await webStore.read(name);
    const snapshot = parseSnapshot(raw);
    if (!snapshot) {
      emit({ error: "Esa copia no tiene el formato de Minerva." });
      return null;
    }
    const report = await restoreSnapshot(state.settings.root, snapshot);
    const extra = report.missing.length > 0
      ? ` · ${report.missing.length} sin EPUB en la copia`
      : "";
    emit({
      message: `Restaurado: ${report.added} nuevos, ${report.updated} actualizados, ${report.kept} intactos${extra}.`,
    });
    await refresh();
    return report;
  } catch (cause) {
    emit({
      error: cause instanceof Error ? cause.message : "No se pudo restaurar la copia.",
    });
    return null;
  } finally {
    emit({ restoring: false });
  }
}

export async function deleteBackup(name: string): Promise<void> {
  try {
    if (isTauri) await tauriStore.remove(state.settings.root, name);
    else await webStore.remove(name);
    await refresh();
    emit({ message: `Copia ${name} eliminada.` });
  } catch (cause) {
    emit({
      error: cause instanceof Error ? cause.message : "No se pudo borrar la copia.",
    });
  }
}

export async function refreshBackup(): Promise<void> {
  await refresh();
}