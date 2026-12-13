/**
 * Estado de sincronización para la UI: suscripción al bus del motor con
 * instantánea inicial. Sin engine activo devuelve el estado desactivado.
 */
import { useEffect, useState } from "react";

import { getStatus, syncBus } from "../lib/sync/bootstrap";
import type { SyncStatus } from "../lib/sync/bus";

export function useSyncStatus(): SyncStatus {
  const [status, setStatus] = useState<SyncStatus>(getStatus);
  useEffect(
    () =>
      syncBus.on((event) => {
        if (event.type === "status") setStatus(event.status);
      }),
    [],
  );
  return status;
}
