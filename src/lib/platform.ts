/** Detección de plataforma sin ciclos de importación. */
export const isTauri =
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

/** Tauri Android: mismo backend nativo que escritorio, pero sin diálogos de archivo. */
export const isAndroid =
  isTauri && typeof navigator !== "undefined" && /Android/i.test(navigator.userAgent);

/** Tauri en Windows: la compilación beta se marca solo en esta plataforma. */
export const isWindows =
  isTauri && typeof navigator !== "undefined" && /Windows/i.test(navigator.userAgent);
