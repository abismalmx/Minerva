/**
 * Panel de sincronización descentralizada (Fase 5).
 *
 * Modal centrado con la identidad de marca: activar el primer dispositivo
 * (contraseña maestra + nombre de equipo), vincular otros (código/QR + la
 * misma contraseña), estado en vivo (relays, pares, pendientes), sincronizar
 * ahora y olvidar clave en dos pasos. La contraseña nunca se persiste ni
 * viaja en el código de vinculación.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import jsQR from "jsqr";
import QRCode from "qrcode";
import { Check, Copy, QrCode, RefreshCw, X } from "lucide-react";

import {
  DEFAULT_BLOSSOM,
  DEFAULT_RELAYS,
  disconnectSyncDevice,
  enableSync,
  forgetSync,
  getPairingString,
  joinSync,
  syncNow,
  unlockSync,
} from "../../lib/sync/bootstrap";
import { DEVICE_PRESENCE_SECONDS, type SyncPeer } from "../../lib/sync/bus";
import { decodePairing } from "../../lib/sync/pairing";
import { useSyncStatus } from "../../hooks/useSyncStatus";
import { Button } from "../ui/button";
import { useLanguage } from "../../lib/language";

interface SyncModalProps {
  open: boolean;
  onClose: () => void;
}

function relativeTime(iso: string | null, language: "en" | "es"): string {
  if (!iso) return language === "en" ? "never" : "nunca";
  const seconds = Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 1000));
  if (seconds < 60) return language === "en" ? "just now" : "hace un momento";
  if (seconds < 3600) return language === "en" ? `${Math.floor(seconds / 60)} min ago` : `hace ${Math.floor(seconds / 60)} min`;
  if (seconds < 86400) return language === "en" ? `${Math.floor(seconds / 3600)} hr ago` : `hace ${Math.floor(seconds / 3600)} h`;
  return language === "en" ? `${Math.floor(seconds / 86400)} days ago` : `hace ${Math.floor(seconds / 86400)} días`;
}

const inputClass =
  "h-10 w-full border border-border-strong bg-surface px-3 text-sm outline-none placeholder:text-ink-muted/80 focus-visible:ring-2 focus-visible:ring-accent";
const labelClass = "mb-1 block text-xs font-medium uppercase tracking-[0.08em] text-ink-muted";

export function SyncModal({ open, onClose }: SyncModalProps) {
  const { t, language } = useLanguage();
  const status = useSyncStatus();
  const [view, setView] = useState<"setup" | "join">("setup");
  const [deviceName, setDeviceName] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [pairing, setPairing] = useState("");
  const [relaysText, setRelaysText] = useState(DEFAULT_RELAYS.join("\n"));
  const [blossomText, setBlossomText] = useState(DEFAULT_BLOSSOM.join("\n"));
  const [advanced, setAdvanced] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pairingString, setPairingString] = useState<string | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [confirmForget, setConfirmForget] = useState(false);
  const [disconnectPeer, setDisconnectPeer] = useState<SyncPeer | null>(null);
  const [now, setNow] = useState(Date.now);
  const [syncing, setSyncing] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const regeneratingRef = useRef(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef(0);

  const stopScan = useCallback(() => {
    cancelAnimationFrame(rafRef.current);
    const stream = streamRef.current;
    streamRef.current = null;
    if (stream) {
      for (const track of stream.getTracks()) track.stop();
    }
    if (videoRef.current) videoRef.current.srcObject = null;
    setScanning(false);
  }, []);

  const startScan = useCallback(async () => {
    setScanError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setScanError(t("Este entorno no ofrece cámara; pega el código manualmente."));
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment" },
        audio: false,
      });
      streamRef.current = stream;
      setScanning(true);
    } catch (err: unknown) {
      const name = err instanceof DOMException ? err.name : "";
      setScanError(
        name === "NotAllowedError"
          ? t("Permiso de cámara denegado; pega el código manualmente.")
          : name === "NotFoundError"
            ? t("No hay cámara disponible; pega el código manualmente.")
            : t("No se pudo abrir la cámara; pega el código manualmente."),
      );
    }
  }, []);

  // Bucle de decodificación: jsQR sobre frames del vídeo a resolución acotada.
  useEffect(() => {
    if (!scanning) return;
    const video = videoRef.current;
    const stream = streamRef.current;
    if (!video || !stream) return;
    video.srcObject = stream;
    void video.play().catch(() => undefined);
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    let alive = true;
    const tick = () => {
      if (!alive) return;
      if (ctx && video.readyState >= 2 && video.videoWidth > 0) {
        const scale = Math.min(1, 640 / video.videoWidth);
        canvas.width = Math.round(video.videoWidth * scale);
        canvas.height = Math.round(video.videoHeight * scale);
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const code = jsQR(image.data, image.width, image.height, {
          inversionAttempts: "dontInvert",
        });
        if (code?.data) {
          try {
            decodePairing(code.data);
            stopScan();
            setPairing(code.data);
            setView("join");
            return;
          } catch {
            // QR ajeno al emparejamiento: seguir escaneando.
          }
        }
      }
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => {
      alive = false;
      cancelAnimationFrame(rafRef.current);
    };
  }, [scanning, stopScan]);

  // Al cerrar el modal o desmontar, la cámara nunca queda encendida.
  useEffect(() => stopScan, [stopScan]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        if (scanning) stopScan();
        else onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose, scanning, stopScan]);

  useEffect(() => {
    if (!open) {
      setError(null);
      setConfirmForget(false);
      setDisconnectPeer(null);
      setCopied(false);
      setPassword("");
      setConfirm("");
      stopScan();
    }
  }, [open, stopScan]);

  useEffect(() => {
    if (!open || !status.enabled) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(timer);
  }, [open, status.enabled]);

  useEffect(() => {
    if (!pairingString) {
      setQrDataUrl(null);
      return;
    }
    let alive = true;
    QRCode.toDataURL(pairingString, {
      margin: 4,
      scale: 8,
      color: { dark: "#000000", light: "#ffffff" },
    })
      .then((url) => {
        if (alive) setQrDataUrl(url);
      })
      .catch(() => {
        if (alive) setQrDataUrl(null);
      });
    return () => {
      alive = false;
    };
  }, [pairingString]);

  // El código caduca a los 120 s: cuenta atrás visible y regeneración
  // automática mientras el QR está en pantalla (el escáner del otro equipo
  // recoge el QR nuevo en vivo sin hacer nada).
  useEffect(() => {
    if (!open || !pairingString) {
      setSecondsLeft(null);
      return;
    }
    let exp: number;
    try {
      exp = decodePairing(pairingString).exp;
    } catch {
      setSecondsLeft(null);
      return;
    }
    const tick = () => {
      const left = exp - Math.floor(Date.now() / 1000);
      setSecondsLeft(Math.max(0, left));
      if (left <= 0 && !regeneratingRef.current) {
        regeneratingRef.current = true;
        void getPairingString()
          .then((fresh) => setPairingString(fresh))
          .catch(() => undefined)
          .finally(() => {
            regeneratingRef.current = false;
          });
      }
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [open, pairingString]);

  const run = useCallback(async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
      setPassword("");
      setConfirm("");
    } catch (cause) {
      setError(cause instanceof Error ? t(cause.message) : t("No se pudo completar la operación."));
    } finally {
      setBusy(false);
    }
  }, []);

  const handleEnable = () =>
    void run(async () => {
      if (password !== confirm) {
        throw new Error(t("Las contraseñas no coinciden."));
      }
      await enableSync({
        deviceName,
        password,
        relays: relaysText.split("\n").map((line) => line.trim()).filter(Boolean),
        blossom: blossomText.split("\n").map((line) => line.trim()).filter(Boolean),
      });
      // El QR aparece nada más activar: es lo que el otro equipo escanea.
      setPairingString(await getPairingString());
    });

  const handleJoin = () =>
    void run(async () => {
      await joinSync({ pairing: pairing.trim(), password, deviceName });
      setPairing("");
    });

  const handleUnlock = () => void run(() => unlockSync(password));

  const handleShowPairing = () =>
    void run(async () => {
      setPairingString(await getPairingString());
    });

  const handleCopy = () => {
    if (!pairingString) return;
    void navigator.clipboard
      .writeText(pairingString)
      .then(() => {
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      })
      .catch(() => setError(t("No se pudo copiar; selecciona el texto manualmente.")));
  };

  const handleSyncNow = () => {
    setSyncing(true);
    void syncNow().finally(() => setSyncing(false));
  };

  const handleForget = () =>
    void run(async () => {
      await forgetSync();
      setPairingString(null);
      setConfirmForget(false);
    });

  const handleDisconnect = (peer: SyncPeer) =>
    void run(async () => {
      await disconnectSyncDevice(peer.deviceId);
      setDisconnectPeer(null);
    });

  if (!open) return null;

  const enabled = status.enabled;
  const needsPassword = status.phase === "needs-password";
  const hasRelay = status.relays.some((relay) => relay.state === "open");
  const peers = [...status.peers].sort((a, b) =>
    Number(a.disconnected) - Number(b.disconnected) || b.lastSeen - a.lastSeen,
  );
  const peerLabel = (peer: SyncPeer) => peers.some((other) => other.deviceId !== peer.deviceId && other.name === peer.name)
    ? `${peer.name} · ${peer.deviceId.slice(-6)}`
    : peer.name;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t("Sincronización entre dispositivos")}
        onClick={(event) => event.stopPropagation()}
        className="assemble flex max-h-[86vh] w-full max-w-md flex-col overflow-hidden border border-border-strong bg-surface shadow-[0_24px_64px_-24px_var(--minerva-shadow)] [&_button]:rounded-none"
        style={{ "--assemble-from": "translateY(16px)" } as CSSProperties}
      >
        <div className="flex items-center justify-between gap-3 border-b border-border-subtle p-4">
          <h2 className="font-display text-sm font-bold uppercase tracking-[0.1em] text-ink-muted">
            {t("Sincronización")}
          </h2>
          <Button variant="ghost" size="icon" onClick={onClose} aria-label={t("Cerrar sincronización")} title={t("Cerrar (Esc)")}>
            <X aria-hidden className="h-4 w-4" />
          </Button>
        </div>

        <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto p-4">
          {error && (
            <p role="alert" className="mb-3 border border-danger/40 bg-danger/10 px-3 py-2 text-sm text-danger">
              {error}
            </p>
          )}

          {needsPassword && (
            <div className="flex flex-col gap-3">
              <p className="text-sm text-ink-muted">
                {language === "en" ? "This device could not save the sync keys. Enter your master password to unlock them for this session." : "Este equipo no pudo guardar las claves de sincronización. Introduce tu contraseña maestra para desbloquearla en esta sesión."}
              </p>
              <div>
                <label htmlFor="sync-unlock-password" className={labelClass}>{t("Contraseña maestra")}</label>
                <input
                  id="sync-unlock-password"
                  type="password"
                  className={inputClass}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  autoComplete="current-password"
                />
              </div>
              <Button onClick={handleUnlock} disabled={busy || !password}>
                {busy ? t("Desbloqueando…") : t("Desbloquear sincronización")}
              </Button>
            </div>
          )}

          {!enabled && !needsPassword && (
            <div className="flex flex-col gap-4">
              <p className="text-sm text-ink-muted">
                {language === "en" ? "Sync books, notes, highlights, entities, reading progress, and shelves across your devices over the decentralized Nostr network. Data is end-to-end encrypted, with no proprietary servers or fees." : <>Sincroniza libros, notas, resaltados, entidades, progreso y estanterías
                entre tus dispositivos a través de la red descentralizada Nostr, cifrado
                de extremo a extremo y sin servidores propios ni coste.</>}
              </p>
              <div className="flex gap-2">
                <Button
                  variant={view === "setup" ? "default" : "outline"}
                  size="sm"
                  onClick={() => setView("setup")}
                >
                  {language === "en" ? "Set up this device" : "Activar en este equipo"}
                </Button>
                <Button
                  variant={view === "join" ? "default" : "outline"}
                  size="sm"
                  onClick={() => setView("join")}
                >
                  {language === "en" ? "Link another device" : "Vincular con otro equipo"}
                </Button>
              </div>
              <p className="text-xs text-ink-muted">
                {view === "setup"
                  ? (language === "en" ? "First device: create a master password. Once enabled, this device will show a QR code and pairing code for your other devices." : "Primer equipo: crea la contraseña maestra. Al activar, este equipo mostrará enseguida el QR y el código para vincular tus otros dispositivos.")
                  : (language === "en" ? "Join a device that is already set up: scan its QR code or paste its pairing code, then enter the same master password." : "Este equipo se une a uno ya activado: escanea su QR con la cámara o pega su código, y escribe la misma contraseña maestra.")}
              </p>

              <div>
                <label htmlFor="sync-device-name" className={labelClass}>{t("Nombre de este equipo")}</label>
                <input
                  id="sync-device-name"
                  className={inputClass}
                  value={deviceName}
                  onChange={(event) => setDeviceName(event.target.value)}
                  placeholder={language === "en" ? "Laptop, desktop, phone…" : "Portátil, sobremesa, móvil…"}
                  maxLength={100}
                />
              </div>

              {view === "join" && (
                <div className="flex flex-col gap-2">
                  {!scanning ? (
                    <Button variant="outline" size="sm" onClick={() => void startScan()}>
                      <QrCode aria-hidden className="h-4 w-4" />
                      {language === "en" ? "Scan QR code with camera" : "Escanear QR con la cámara"}
                    </Button>
                  ) : (
                    <div className="flex flex-col gap-2">
                      <video
                        ref={videoRef}
                        muted
                        playsInline
                        aria-label={language === "en" ? "Camera view for scanning the QR code" : "Vista de la cámara para escanear el QR"}
                        className="aspect-video w-full border border-border-strong bg-black object-cover"
                      />
                      <p className="text-xs text-ink-muted">
                        {language === "en" ? "Point your camera at the QR code shown on the other device under “Link another device”." : <>Apunta al código QR que muestra el otro equipo en
                        «Vincular otro dispositivo».
                        </>}
                      </p>
                      <Button variant="outline" size="sm" onClick={stopScan}>
                        {language === "en" ? "Cancel scan" : "Cancelar escaneo"}
                      </Button>
                    </div>
                  )}
                  {scanError && (
                    <p role="alert" className="text-xs text-danger">
                      {scanError}
                    </p>
                  )}
                  <div>
                    <label htmlFor="sync-pairing-code" className={labelClass}>
                      {language === "en" ? "Pairing code from the other device" : "Código de vinculación del otro equipo"}
                    </label>
                    <textarea
                      id="sync-pairing-code"
                      className="min-h-20 w-full border border-border-strong bg-surface px-3 py-2 font-mono text-xs outline-none placeholder:text-ink-muted/80 focus-visible:ring-2 focus-visible:ring-accent"
                      value={pairing}
                      onChange={(event) => setPairing(event.target.value)}
                      placeholder={language === "en" ? "minerva://sync#… (or scan the QR code)" : "minerva://sync#… (o escanea el QR)"}
                    />
                  </div>
                  {(() => {
                    if (!pairing.trim()) return null;
                    try {
                      const decoded = decodePairing(pairing.trim());
                      return (
                        <p className="text-xs text-ink-muted">
                          {language === "en" ? `This code connects to ${decoded.relays.length} relays (${decoded.relays.join(", ")}) and ${decoded.blossom.length} Blossom servers (${decoded.blossom.join(", ")}). Make sure these are the servers configured on your other device before linking.` : <>Este código conecta con {decoded.relays.length} relays ({decoded.relays.join(", ")}) y {decoded.blossom.length} servidores Blossom ({decoded.blossom.join(", ")}). Comprueba que son los de tu otro equipo antes de vincular.</>}
                        </p>
                      );
                    } catch {
                      return null;
                    }
                  })()}
                </div>
              )}

              <div>
                <label htmlFor="sync-password" className={labelClass}>
                  {view === "setup" ? t("Crea una contraseña maestra") : t("Contraseña maestra del otro equipo")}
                </label>
                <input
                  id="sync-password"
                  type="password"
                  className={inputClass}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  autoComplete="new-password"
                  minLength={8}
                />
                <p className="mt-1 text-xs text-ink-muted">
                  {language === "en" ? "At least 8 characters. It never leaves this device; encryption keys for your data are derived from it." : "Mínimo 8 caracteres. Nunca sale de este dispositivo: de ella se derivan las claves que cifran tus datos."}
                </p>
              </div>

              {view === "setup" && (
                <>
                  <div>
                    <label htmlFor="sync-password-confirm" className={labelClass}>{t("Repite la contraseña")}</label>
                    <input
                      id="sync-password-confirm"
                      type="password"
                      className={inputClass}
                      value={confirm}
                      onChange={(event) => setConfirm(event.target.value)}
                      autoComplete="new-password"
                    />
                  </div>
                  <button
                    type="button"
                    className="self-start text-xs font-medium text-accent underline-offset-2 hover:underline"
                    onClick={() => setAdvanced((current) => !current)}
                  >
                    {language === "en" ? (advanced ? "Hide advanced servers" : "Advanced servers (relays and Blossom)") : (advanced ? "Ocultar servidores avanzados" : "Servidores avanzados (relays y Blossom)")}
                  </button>
                  {advanced && (
                    <div className="flex flex-col gap-3">
                      <div>
                        <label htmlFor="sync-relays" className={labelClass}>{language === "en" ? "Nostr relays (one per line, wss://)" : "Relays Nostr (uno por línea, wss://)"}</label>
                        <textarea
                          id="sync-relays"
                          className="min-h-24 w-full border border-border-strong bg-surface px-3 py-2 font-mono text-xs outline-none focus-visible:ring-2 focus-visible:ring-accent"
                          value={relaysText}
                          onChange={(event) => setRelaysText(event.target.value)}
                        />
                      </div>
                      <div>
                        <label htmlFor="sync-blossom" className={labelClass}>{language === "en" ? "Blossom servers (one per line, https://)" : "Servidores Blossom (uno por línea, https://)"}</label>
                        <textarea
                          id="sync-blossom"
                          className="min-h-16 w-full border border-border-strong bg-surface px-3 py-2 font-mono text-xs outline-none focus-visible:ring-2 focus-visible:ring-accent"
                          value={blossomText}
                          onChange={(event) => setBlossomText(event.target.value)}
                        />
                      </div>
                    </div>
                  )}
                </>
              )}

              <Button
                onClick={view === "setup" ? handleEnable : handleJoin}
                disabled={busy || !password || (view === "setup" && !confirm) || (view === "join" && !pairing.trim())}
              >
                {busy
                  ? t("Conectando…")
                  : view === "setup"
                    ? t("Activar sincronización")
                    : t("Vincular este dispositivo")}
              </Button>
            </div>
          )}

          {enabled && !needsPassword && (
            <div className="flex flex-col gap-4">
              <div className="border border-border-subtle bg-surface-raised p-3">
                <p className="font-display text-sm font-semibold tracking-[0.05em]">
                  {status.deviceName || t("Este equipo")}
                </p>
                <p className="mt-1 text-xs text-ink-muted">
                  {language === "en" ? "Last sync:" : "Última sincronización:"} {relativeTime(status.lastSyncAt, language)}
                  {status.pendingCount > 0 && (language === "en" ? ` · ${status.pendingCount} pending` : ` · ${status.pendingCount} pendientes`)}
                </p>
                <ul className="mt-2 flex flex-col gap-1">
                  {status.relays.map((relay) => (
                    <li key={relay.url} className="flex items-center gap-2 text-xs text-ink-muted">
                      <span
                        aria-hidden
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{
                          backgroundColor:
                            relay.state === "open"
                              ? "var(--minerva-accent)"
                              : relay.state === "closed"
                                ? "var(--minerva-ink-muted)"
                                : "var(--minerva-foil)",
                        }}
                      />
                      <span className="truncate font-mono">{relay.url.replace("wss://", "")}</span>
                      <span className="ml-auto shrink-0">
                        {relay.state === "open"
                          ? (language === "en" ? "connected" : "conectado")
                          : relay.state === "connecting"
                            ? (language === "en" ? "connecting…" : "conectando…")
                            : relay.state === "reconnecting"
                              ? (language === "en" ? "reconnecting…" : "reconectando…")
                              : (language === "en" ? "offline" : "sin conexión")}
                      </span>
                    </li>
                  ))}
                </ul>
                {status.lastError && (
                  <p role="alert" className="mt-2 text-xs text-danger">
                    {status.lastError}
                  </p>
                )}
              </div>

              <section aria-labelledby="sync-devices-heading" className="border border-border-subtle">
                <div className="border-b border-border-subtle px-3 py-2.5">
                  <h3 id="sync-devices-heading" className="text-sm font-semibold">{t("Dispositivos vinculados")}</h3>
                  <p className="mt-1 text-xs text-ink-muted">{language === "en" ? "Other devices' connection status is estimated from their recent activity." : "La conexión de otros equipos se estima por su actividad reciente."}</p>
                </div>
                <ul className="divide-y divide-border-subtle">
                  <li className="flex items-center justify-between gap-3 px-3 py-2.5">
                    <p className="text-sm font-medium">{t("Este equipo")}</p>
                    <p className={hasRelay ? "text-xs text-accent" : "text-xs text-ink-muted"}>
                      {t(hasRelay ? "Conectado" : "Sin conexión")}
                    </p>
                  </li>
                  {peers.map((peer) => {
                    const online = !peer.disconnected && hasRelay && now / 1000 - peer.lastSeen <= DEVICE_PRESENCE_SECONDS;
                    return (
                      <li key={peer.deviceId} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-3 py-2.5">
                        <div className="min-w-0">
                          <p className="break-words text-sm font-medium">{peerLabel(peer)}</p>
                          <p className={online ? "mt-0.5 text-xs text-accent" : "mt-0.5 text-xs text-ink-muted"}>
                            {peer.disconnected
                              ? t("Bloqueado")
                              : !hasRelay ? t("Estado desconocido") : online ? t("Conectado") : t("Desconectado")}
                            {!online && !peer.disconnected && ` · ${language === "en" ? "Seen" : "Visto"} ${relativeTime(new Date(peer.lastSeen * 1000).toISOString(), language)}`}
                          </p>
                        </div>
                        {!peer.disconnected && (
                          <Button
                            variant="outline"
                            size="sm"
                            aria-label={`${language === "en" ? "Unlink" : "Desvincular"} ${peerLabel(peer)}`}
                            disabled={busy || !hasRelay}
                            onClick={() => setDisconnectPeer(peer)}
                          >
                            {t("Desvincular")}
                          </Button>
                        )}
                      </li>
                    );
                  })}
                </ul>
                {peers.length === 0 && (
                  <p className="border-t border-border-subtle px-3 py-2.5 text-xs text-ink-muted">
                    {language === "en" ? "Other devices will appear when they connect for the first time." : "Los otros equipos aparecerán cuando se comuniquen por primera vez."}
                  </p>
                )}
                {disconnectPeer && (
                  <div className="flex flex-col gap-2 border-t border-border-subtle bg-surface-raised p-3">
                    <p className="text-sm font-medium">{language === "en" ? `Unlink “${peerLabel(disconnectPeer)}”?` : `¿Desvincular «${peerLabel(disconnectPeer)}»?`}</p>
                    <p className="text-xs text-ink-muted">
                      {language === "en" ? "The device will stop syncing if it receives this command on a compatible version. If it was lost or you no longer trust it, set up sync again with a new master password." : "El equipo dejará de sincronizar si recibe la orden en una versión compatible. Si se perdió o ya no confías en él, configura una sincronización nueva con otra contraseña maestra."}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <Button variant="danger" size="sm" onClick={() => handleDisconnect(disconnectPeer)} disabled={busy || !hasRelay}>
                        {busy ? t("Enviando…") : t("Confirmar desvinculación")}
                      </Button>
                      <Button variant="outline" size="sm" onClick={() => setDisconnectPeer(null)} disabled={busy}>{t("Cancelar")}</Button>
                    </div>
                  </div>
                )}
              </section>

              <p className="text-xs text-ink-muted">
                {language === "en" ? "Changes sync automatically as you make them: notes, notebooks, entities, highlights, progress, and shelves are sent to connected devices. “Sync now” forces a full refresh." : "Los cambios se envían solos en cuanto los haces: notas, cuadernos, entidades, resaltados, progreso y estanterías llegan a los equipos conectados sin pulsar nada. «Sincronizar ahora» solo fuerza una puesta al día completa."}
              </p>

              <div className="flex flex-wrap gap-2">
                <Button onClick={handleSyncNow} disabled={syncing}>
                  <RefreshCw aria-hidden className={syncing ? "h-4 w-4 animate-spin" : "h-4 w-4"} />
                  {syncing ? t("Sincronizando…") : t("Sincronizar ahora")}
                </Button>
                <Button variant="outline" onClick={handleShowPairing} disabled={busy}>
                  {language === "en" ? "Link another device" : "Vincular otro dispositivo"}
                </Button>
              </div>

              {pairingString && (
                <div className="flex flex-col items-center gap-3 border border-border-subtle p-3">
                  <p className="text-center text-xs text-ink-muted">
                    {language === "en" ? "On the other device: choose “Link another device”, paste this code, and enter the same master password. The code does not contain your password." : "En el otro equipo: «Vincular con otro equipo» → pega este código y escribe la misma contraseña maestra. El código no contiene la contraseña."}
                  </p>
                  {qrDataUrl && (
                    <img
                      src={qrDataUrl}
                      alt={t("Código QR de vinculación")}
                      width={288}
                      height={288}
                      className="block aspect-square h-auto w-72 max-w-full [image-rendering:pixelated]"
                    />
                  )}
                  {secondsLeft !== null && (
                    <p className="text-xs text-ink-muted">
                      {language === "en" ? "Expires in" : "Caduca en"} {Math.floor(secondsLeft / 60)}:
                      {String(secondsLeft % 60).padStart(2, "0")} {language === "en" ? "and refreshes automatically; the other device can scan it before then." : "y se regenera solo; el otro equipo puede escanearlo mientras tanto."}
                    </p>
                  )}
                  <input
                    readOnly
                    aria-label={t("Código de vinculación")}
                    className="w-full border border-border-strong bg-surface px-3 py-2 font-mono text-[10px] outline-none focus-visible:ring-2 focus-visible:ring-accent"
                    value={pairingString}
                    onFocus={(event) => event.target.select()}
                  />
                  <Button variant="secondary" size="sm" onClick={handleCopy}>
                    {copied ? <Check aria-hidden className="h-4 w-4" /> : <Copy aria-hidden className="h-4 w-4" />}
                    {copied ? t("Copiado") : t("Copiar código")}
                  </Button>
                </div>
              )}

              <div className="border-t border-border-subtle pt-3">
                {!confirmForget ? (
                  <Button variant="ghost" size="sm" onClick={() => setConfirmForget(true)}>
                    {language === "en" ? "Forget key on this device" : "Olvidar clave en este equipo"}
                  </Button>
                ) : (
                  <div className="flex flex-col gap-2">
                    <p className="text-xs text-ink-muted">
                      {language === "en" ? "This device's keys and sync state will be deleted. Your local books and notes will stay untouched. Other devices will continue syncing with each other." : "Se borrarán las claves y el estado de sincronización de este equipo. Tus libros y notas locales no se tocan. Los demás dispositivos siguen sincronizando entre sí."}
                    </p>
                    <div className="flex gap-2">
                      <Button variant="danger" size="sm" onClick={handleForget} disabled={busy}>
                        {busy ? t("Olvidando…") : (language === "en" ? "Yes, forget key" : "Sí, olvidar clave")}
                      </Button>
                      <Button variant="outline" size="sm" onClick={() => setConfirmForget(false)}>
                        {t("Cancelar")}
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
