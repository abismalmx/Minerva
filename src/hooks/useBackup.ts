/** Estado del respaldo automático para React (useSyncExternalStore). */
import { useSyncExternalStore } from "react";

import {
  getBackupState,
  initBackup,
  subscribeBackup,
  type BackupState,
} from "../lib/backup/engine";

export function useBackup(): BackupState {
  return useSyncExternalStore(subscribeBackup, getBackupState, getBackupState);
}

/** Arranca el motor una sola vez; lo llama `App` al montar. */
export function startBackupEngine(): void {
  initBackup();
}