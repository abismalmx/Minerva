/** Panel del respaldo automático: carpeta, estado, copias y restaurar.
 *
 * La carpeta se elige una vez (selector nativo en escritorio; en Android
 * primero el permiso de almacenamiento y después el selector de carpetas) y
 * las copias se rehacen solas unos segundos después de cada cambio. Restaurar
 * nunca borra: mezcla la copia con lo que ya hay en el dispositivo.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { FolderOpen, HardDriveDownload, RefreshCw, RotateCcw, ShieldCheck, Trash2, X } from "lucide-react";

import { useBackup } from "../../hooks/useBackup";
import {
  androidBackupBridge,
  hasAllFilesAccess,
  pickAndroidBackupFolder,
  requestAllFilesAccess,
} from "../../lib/backup/android-folder";
import {
  deleteBackup,
  refreshBackup,
  restoreBackup,
  runBackup,
  setBackupEnabled,
  useBackupRoot,
} from "../../lib/backup/engine";
import { formatBackupDate, formatBytes } from "../../lib/backup/model";
import type { BackupEntry } from "../../lib/backup/types";
import { isAndroid, isTauri } from "../../lib/platform";
import { Button } from "../ui/button";
import { useLanguage } from "../../lib/language";

interface BackupModalProps {
  open: boolean;
  onClose: () => void;
}

export function BackupModal({ open, onClose }: BackupModalProps) {
  const { t, language } = useLanguage();
  const state = useBackup();
  const [busy, setBusy] = useState(false);
  const [pendingRestore, setPendingRestore] = useState<BackupEntry | null>(null);
  const [pendingDelete, setPendingDelete] = useState<BackupEntry | null>(null);
  const [restored, setRestored] = useState(false);
  const [access, setAccess] = useState(() => hasAllFilesAccess());
  const [picking, setPicking] = useState(false);
  const [pickError, setPickError] = useState<string | null>(null);
  // Carpeta elegida sin permiso todavía: se reintenta al concederlo.
  const pendingRef = useRef<string | null>(null);
  // Se pulsó «Elegir carpeta…» sin permiso: al concederlo se abre el selector.
  const awaitingAccessRef = useRef(false);

  /** Flujo de Android: permiso primero y, ya concedido, selector de carpeta. */
  const runAndroidPick = useCallback(async () => {
    setPicking(true);
    setPickError(null);
    try {
      if (!hasAllFilesAccess()) {
        awaitingAccessRef.current = true;
        setPickError(
          t("Concede «Acceso a todos los archivos» a Minerva; al volver se abrirá el selector de carpetas."),
        );
        requestAllFilesAccess();
        return;
      }
      const pick = await pickAndroidBackupFolder();
      if (pick.status === "picked") {
        awaitingAccessRef.current = false;
        pendingRef.current = null;
        await useBackupRoot(pick.path);
        setAccess(hasAllFilesAccess());
        return;
      }
      if (pick.status === "unwritable") {
        const granted = hasAllFilesAccess();
        pendingRef.current = granted ? null : pick.path;
        setAccess(granted);
        setPickError(
          granted
            ? t("Android no deja escribir en esa carpeta (puede estar protegida o en solo lectura). Elige otra.")
            : t("Android todavía no deja escribir en esa carpeta. Pulsa «Conceder acceso…» y Minerva reintentará esta misma carpeta."),
        );
        return;
      }
      if (pick.status === "unavailable") {
        setPickError(
          t("Este dispositivo no ofrece el selector de carpetas: usa una de las carpetas de la lista."),
        );
      }
    } finally {
      setPicking(false);
    }
  }, []);

  // Android avisa al volver de los ajustes de permisos: se refresca el estado,
  // se reintenta la carpeta pendiente y, si solo faltaba el permiso, se abre
  // el selector de carpetas sin obligar a pulsar de nuevo.
  useEffect(() => {
    if (!isAndroid) return;
    window.minervaBackupAccessChanged = () => {
      const granted = hasAllFilesAccess();
      setAccess(granted);
      void refreshBackup();
      if (!granted) return;
      const pending = pendingRef.current;
      if (pending) {
        pendingRef.current = null;
        setPickError(null);
        void useBackupRoot(pending);
        return;
      }
      if (awaitingAccessRef.current) {
        awaitingAccessRef.current = false;
        void runAndroidPick();
      }
    };
    return () => {
      delete window.minervaBackupAccessChanged;
    };
  }, [runAndroidPick]);

  if (!open) return null;

  const listing = state.listing;
  const snapshots = listing?.snapshots ?? [];
  const root = state.settings.root;
  const active = state.settings.enabled && Boolean(root);

  const chooseAndroidFolder = () => void runAndroidPick();

  const androidBridge = androidBackupBridge();

  const chooseNativeFolder = async () => {
    setBusy(true);
    try {
      const selected = await openDialog({
        directory: true,
        multiple: false,
        title: t("Elige dónde guardar el respaldo de Minerva"),
      });
      if (typeof selected === "string") await useBackupRoot(selected);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t("Respaldo automático")}
        onClick={(event) => event.stopPropagation()}
        className="assemble flex max-h-[86vh] w-full max-w-md flex-col overflow-hidden border border-border-strong bg-surface shadow-[0_24px_64px_-24px_var(--minerva-shadow)] [&_button]:rounded-none"
        style={{ "--assemble-from": "translateY(16px)" } as CSSProperties}
      >
        <div className="flex items-center justify-between gap-3 border-b border-border-subtle p-4">
          <h2 className="font-display text-sm font-bold uppercase tracking-[0.1em] text-ink-muted">
            {t("Respaldo")}
          </h2>
          <Button variant="ghost" size="icon" onClick={onClose} aria-label={t("Cerrar respaldo")} title={t("Cerrar (Esc)")}>
            <X aria-hidden className="h-4 w-4" />
          </Button>
        </div>

        <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto p-4">
          {state.error && (
            <p role="alert" className="mb-3 border border-danger/40 bg-danger/10 px-3 py-2 text-sm text-danger">
              {state.error}
            </p>
          )}

          {state.message && !state.error && (
            <p role="status" className="mb-3 border border-border-subtle bg-surface-raised px-3 py-2 text-sm text-ink-muted">
              {t(state.message)}
            </p>
          )}

          {restored && (
            <div className="mb-3 flex flex-col gap-2 border border-accent/40 bg-accent-soft p-3">
              <p className="text-sm text-ink">
                {t("Restauración aplicada. Recarga Minerva para ver la biblioteca al día.")}
              </p>
              <Button onClick={() => window.location.reload()}>{t("Recargar Minerva")}</Button>
            </div>
          )}

          {!root && (
            <div className="flex flex-col gap-3">
              <p className="text-sm text-ink-muted">
                {t("Elige una carpeta del dispositivo donde guardar las copias. Se actualizan solas tras cada cambio (notas, resaltados, entidades, progreso y libros) y sobreviven a desinstalar Minerva.")}
              </p>

              {isTauri && !isAndroid && (
                <Button onClick={() => void chooseNativeFolder()} disabled={busy}>
                  <FolderOpen aria-hidden className="h-4 w-4" />
                  {busy ? t("Abriendo…") : t("Elegir carpeta…")}
                </Button>
              )}

              {isAndroid && androidBridge && (
                <Button onClick={() => void chooseAndroidFolder()} disabled={picking}>
                  <FolderOpen aria-hidden className="h-4 w-4" />
                  {picking ? t("Esperando la carpeta…") : t("Elegir carpeta…")}
                </Button>
              )}

              {isAndroid && pickError && (
                <p role="alert" className="border border-danger/40 bg-danger/10 px-3 py-2 text-sm text-danger">
                  {pickError}
                </p>
              )}

              {isAndroid && (
                <div className="border border-border-subtle bg-surface-raised px-3 py-2">
                  <p className="flex items-center gap-2 text-sm text-ink">
                    <ShieldCheck aria-hidden className="h-4 w-4 text-accent" />
                    {access ? t("Acceso al almacenamiento concedido") : t("Falta el acceso al almacenamiento")}
                  </p>
                  <p className="mt-1 text-[11px] text-ink-muted">
                    {access
                      ? t("Minerva ya puede escribir en las carpetas públicas del dispositivo.")
                      : t("Al pulsar «Elegir carpeta…» Android pedirá este permiso primero; al concederlo se abrirá el selector de carpetas.")}
                  </p>
                  {!access && androidBridge && (
                    <Button
                      variant="outline"
                      className="mt-2"
                      onClick={() => requestAllFilesAccess()}
                    >
                      {t("Conceder acceso…")}
                    </Button>
                  )}
                </div>
              )}

              <div className="flex flex-col gap-2">
                <span className="text-xs font-medium uppercase tracking-[0.08em] text-ink-muted">
                  {isAndroid ? t("Carpetas del dispositivo") : t("Otras carpetas")}
                </span>
                {state.suggestions.map((option) => (
                  <button
                    key={option.root}
                    type="button"
                    onClick={() => void useBackupRoot(option.root)}
                    className="border border-border-strong bg-surface-raised px-3 py-2 text-left text-sm transition-colors hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                  >
                    <span className="flex items-center justify-between gap-2">
                      <span className="font-medium text-ink">{option.label}</span>
                      <span className="font-mono text-[10px] uppercase tracking-wide text-ink-muted">
                        {option.writable ? t("Disponible") : t("Sin permiso")}
                      </span>
                    </span>
                    <span className="mt-0.5 block truncate font-mono text-[11px] text-ink-muted">
                      {option.root}
                    </span>
                    {option.detail && (
                      <span className="mt-0.5 block text-[11px] text-ink-muted">{option.detail}</span>
                    )}
                  </button>
                ))}
              </div>

              {isAndroid && !androidBridge && (
                <p className="text-xs text-ink-muted">
                  {language === "en" ? "This version does not include a folder picker. Grant Minerva “All files access” in Settings → Apps → Minerva → Permissions, then choose one of the folders above." : <>Esta versión no trae el selector de carpetas: concede «Acceso a todos
                  los archivos» a Minerva en Ajustes → Aplicaciones → Minerva → Permisos y
                  elige una de las carpetas de arriba.</>}
                </p>
              )}
              {isAndroid && androidBridge && (
                <p className="text-xs text-ink-muted">
                  {language === "en" ? "First grant access, then choose a folder when you return. You can also tap one of the folders above to use a fixed path." : <>El orden es: conceder el acceso y, en cuanto vuelvas, elegir la carpeta.
                  También puedes tocar una de las carpetas de arriba si prefieres una ruta
                  fija.</>}
                </p>
              )}
            </div>
          )}

          {root && (
            <div className="flex flex-col gap-4">
              <div className="border border-border-subtle bg-surface-raised px-3 py-2">
                <p className="flex items-center gap-2 text-sm text-ink">
                  <HardDriveDownload aria-hidden className="h-4 w-4 text-accent" />
                  {active ? t("Respaldo automático activo") : t("Respaldo automático en pausa")}
                </p>
                <p className="mt-1 break-all font-mono text-[11px] text-ink-muted">{root}</p>
                <p className="mt-1 text-[11px] text-ink-muted">
                  {state.lastBackupAt
                    ? `${language === "en" ? "Last backup" : "Última copia"} ${formatBackupDate(Date.parse(state.lastBackupAt), language === "en" ? "en-US" : "es-MX")}`
                    : t("Aún sin copias")}
                  {listing ? ` · ${snapshots.length} ${language === "en" ? "backups" : "copias"} · ${formatBytes(listing.assetBytes)} ${language === "en" ? "of files" : "en archivos"}` : ""}
                </p>
                {listing && !listing.persistent && (
                  <p className="mt-1 text-[11px] text-danger">
                    {t("Esta carpeta se borra al desinstalar Minerva. Elige una carpeta del dispositivo para no perder las copias.")}
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant={active ? "outline" : "default"}
                  onClick={() => void setBackupEnabled(!active)}
                  disabled={state.running || state.restoring}
                >
                  {active ? t("Pausar respaldo") : t("Activar respaldo")}
                </Button>
                <Button
                  variant="outline"
                  onClick={() => void runBackup({ manual: true })}
                  disabled={state.running || state.restoring}
                >
                  <RefreshCw aria-hidden className="h-4 w-4" />
                  {state.running ? t("Guardando…") : t("Respaldar ahora")}
                </Button>
                <Button variant="ghost" onClick={() => void refreshBackup()}>
                  {t("Actualizar lista")}
                </Button>
                {isTauri && !isAndroid && (
                  <Button variant="ghost" onClick={() => void chooseNativeFolder()} disabled={busy}>
                  {t("Cambiar carpeta")}
                  </Button>
                )}
                {isAndroid && androidBridge && (
                  <Button variant="ghost" onClick={() => void chooseAndroidFolder()} disabled={picking}>
                  {t("Cambiar carpeta")}
                  </Button>
                )}
              </div>

              <div className="flex flex-col gap-2">
                <span className="text-xs font-medium uppercase tracking-[0.08em] text-ink-muted">
                  {t("Copias guardadas")}
                </span>
                <p className="text-[11px] leading-relaxed text-ink-muted">
                  {language === "en" ? "About 30 automatic backups are kept: the newest every 12 hours for the last three days, then one per day for a month. Backups created with “Back up now” are never rotated." : <>Las automáticas se conservan unas 30: la más nueva de cada medio día
                  en los últimos tres días y una por día hasta el mes. Las de «Respaldar
                  ahora» no se reciclan nunca.</>}
                </p>
                {snapshots.length === 0 && (
                  <p className="text-sm text-ink-muted">{t("Todavía no hay copias en esta carpeta.")}</p>
                )}
                {snapshots.map((entry) => (
                  <div
                    key={entry.name}
                    className="flex items-center justify-between gap-2 border border-border-subtle px-3 py-2"
                  >
                    <span className="min-w-0">
                      <span className="block truncate text-sm text-ink">
                        {formatBackupDate(entry.modifiedMs, language === "en" ? "en-US" : "es-MX")}
                      </span>
                      <span className="block font-mono text-[11px] text-ink-muted">
                        {formatBytes(entry.bytes)} · {entry.name}
                      </span>
                    </span>
                    <span className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          setPendingDelete(null);
                          setPendingRestore(entry);
                        }}
                        className="inline-flex h-7 items-center gap-1 px-2 text-[11px] text-ink-muted transition-colors hover:bg-surface-raised hover:text-ink"
                      >
                        <RotateCcw aria-hidden className="h-3 w-3" />
                        {t("Restaurar")}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setPendingRestore(null);
                          setPendingDelete(entry);
                        }}
                        className="inline-flex h-7 items-center gap-1 px-2 text-[11px] text-ink-muted transition-colors hover:bg-danger/10 hover:text-danger"
                        aria-label={`${language === "en" ? "Delete backup" : "Borrar la copia"} ${entry.name}`}
                      >
                        <Trash2 aria-hidden className="h-3 w-3" />
                      </button>
                    </span>
                  </div>
                ))}
              </div>

              {pendingRestore && (
                <div className="border border-accent/40 bg-accent-soft p-3">
                  <p className="text-sm text-ink">
                    {language === "en" ? "Restore the backup from" : "Restaurar la copia del"} {formatBackupDate(pendingRestore.modifiedMs, language === "en" ? "en-US" : "es-MX")}.
                    {language === "en" ? " It will be merged with your existing data; nothing newer on this device will be deleted." :
                    <>Se mezcla con lo que ya tienes: no se borra nada que sea más
                    reciente en este dispositivo.</>}
                  </p>
                  <div className="mt-2 flex gap-2">
                    <Button
                      onClick={() => {
                        const entry = pendingRestore;
                        setPendingRestore(null);
                        void restoreBackup(entry.name).then((report) => {
                          if (report) setRestored(true);
                        });
                      }}
                      disabled={state.restoring}
                    >
                      {state.restoring ? t("Restaurando…") : t("Restaurar ahora")}
                    </Button>
                    <Button variant="ghost" onClick={() => setPendingRestore(null)}>
                      {t("Cancelar")}
                    </Button>
                  </div>
                </div>
              )}

              {pendingDelete && (
                <div className="border border-danger/40 bg-danger/10 p-3">
                  <p className="text-sm text-danger">
                    {language === "en" ? "Delete the backup from" : "¿Borrar la copia del"} {formatBackupDate(pendingDelete.modifiedMs, language === "en" ? "en-US" : "es-MX")}?
                  </p>
                  <div className="mt-2 flex gap-2">
                    <Button
                      onClick={() => {
                        const entry = pendingDelete;
                        setPendingDelete(null);
                        void deleteBackup(entry.name);
                      }}
                    >
                      {t("Borrar copia")}
                    </Button>
                    <Button variant="ghost" onClick={() => setPendingDelete(null)}>
                      {t("Cancelar")}
                    </Button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
