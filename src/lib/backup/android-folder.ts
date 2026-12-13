/** Carpeta del respaldo en Android: permiso de almacenamiento y selector.
 *
 * El selector de archivos de Tauri en Android solo devuelve archivos, así que
 * la carpeta se elige con el selector de árboles del sistema (SAF) a través
 * del puente nativo `MinervaNative`; la respuesta llega por
 * `window.minervaBackupFolder`, porque el puente JavaScript es síncrono.
 */

interface AndroidBackupBridge {
  hasAllFilesAccess?(): boolean;
  requestAllFilesAccess?(): void;
  pickBackupFolder?(): boolean;
}

function nativeBridge(): AndroidBackupBridge | null {
  if (typeof window === "undefined") return null;
  const bridge = window.MinervaNative as AndroidBackupBridge | undefined;
  if (!bridge || typeof bridge.pickBackupFolder !== "function") return null;
  return bridge;
}

/** `null` cuando la app no corre en Android con el puente disponible. */
export function androidBackupBridge(): AndroidBackupBridge | null {
  return nativeBridge();
}

export function hasAllFilesAccess(): boolean {
  try {
    return nativeBridge()?.hasAllFilesAccess?.() === true;
  } catch {
    return false;
  }
}

export function requestAllFilesAccess(): void {
  try {
    nativeBridge()?.requestAllFilesAccess?.();
  } catch {
    // Sin puente no hay nada que pedir; la UI muestra las instrucciones.
  }
}

/** Resultado de elegir carpeta: distingue cancelar de no poder escribir. */
export type AndroidFolderPick =
  | { status: "picked"; path: string }
  | { status: "unwritable"; path: string | null }
  | { status: "cancelled" }
  | { status: "unavailable" };

/** Abre el selector de carpetas del sistema y espera la ruta elegida. */
export function pickAndroidBackupFolder(): Promise<AndroidFolderPick> {
  return new Promise((resolve) => {
    const bridge = nativeBridge();
    if (!bridge) {
      resolve({ status: "unavailable" });
      return;
    }
    let settled = false;
    const finish = (pick: AndroidFolderPick) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      delete window.minervaBackupFolder;
      resolve(pick);
    };
    // El usuario puede tardar: no se corta a los pocos segundos.
    const timer = window.setTimeout(() => finish({ status: "cancelled" }), 300_000);
    window.minervaBackupFolder = (payloadJson: string | null) => {
      if (!payloadJson) {
        finish({ status: "cancelled" });
        return;
      }
      try {
        const parsed = JSON.parse(payloadJson) as {
          path?: unknown;
          writable?: unknown;
          cancelled?: unknown;
        };
        if (parsed.cancelled === true) {
          finish({ status: "cancelled" });
          return;
        }
        const path = typeof parsed.path === "string" ? parsed.path : null;
        if (parsed.writable === true && path) {
          finish({ status: "picked", path });
          return;
        }
        finish({ status: "unwritable", path });
      } catch {
        finish({ status: "cancelled" });
      }
    };
    try {
      if (!bridge.pickBackupFolder?.()) finish({ status: "unavailable" });
    } catch {
      finish({ status: "unavailable" });
    }
  });
}