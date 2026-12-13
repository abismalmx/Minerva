/** Tienda de respaldos de la aplicación nativa: carpetas reales del disco. */
import { invoke } from "@tauri-apps/api/core";

import type { AssetKind, BackupEntry, BackupListing, BackupLocation } from "./types";

export function suggestions(): Promise<BackupLocation[]> {
  return invoke<BackupLocation[]>("backup_suggestions");
}

export function probe(root: string): Promise<BackupLocation> {
  return invoke<BackupLocation>("backup_probe", { root });
}

export function listing(root: string | null): Promise<BackupListing> {
  return invoke<BackupListing>("backup_list", { root });
}

export function write(
  root: string | null,
  name: string,
  content: string,
): Promise<BackupEntry> {
  return invoke<BackupEntry>("backup_write", { root, name, content });
}

export function read(root: string | null, name: string): Promise<string> {
  return invoke<string>("backup_read", { root, name });
}

export function remove(root: string | null, name: string): Promise<void> {
  return invoke<void>("backup_delete", { root, name });
}

/** Copia un archivo local al almacén de respaldos (idempotente por nombre). */
export async function storeFile(
  root: string | null,
  kind: AssetKind,
  name: string,
  src: string,
): Promise<number> {
  return invoke<number>("backup_store_file", { root, kind, name, src });
}

/** Devuelve un archivo del respaldo a su ruta de trabajo. */
export function restoreFile(
  root: string | null,
  kind: AssetKind,
  name: string,
  dest: string,
): Promise<string> {
  return invoke<string>("backup_restore_file", { root, kind, name, dest });
}

export function dataDir(): Promise<string> {
  return invoke<string>("backup_data_dir");
}