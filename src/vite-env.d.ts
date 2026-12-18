/// <reference types="vite/client" />

interface MinervaNativeBridge {
  setTheme(canvasColor: string, dark: boolean): void;
  setReaderMode(active: boolean): void;
  readClipboard(): string;
  readClipboardImage?(): string;
  writeClipboard(text: string): void;
  /** Android 11+: «Acceso a todos los archivos» concedido. */
  hasAllFilesAccess?(): boolean;
  /** Abre los ajustes donde se concede ese acceso. */
  requestAllFilesAccess?(): void;
  /** Abre el selector nativo de carpetas; responde por la ventana. */
  pickBackupFolder?(): boolean;
}

interface Window {
  MinervaNative?: MinervaNativeBridge;
  /** Respuesta del selector de carpetas de Android (ruta o `null`). */
  minervaBackupFolder?: (pathJson: string | null) => void;
  /** Android avisa al volver de los ajustes de permisos. */
  minervaBackupAccessChanged?: () => void;
}
