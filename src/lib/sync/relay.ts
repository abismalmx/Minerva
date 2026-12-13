/**
 * Conexión persistente con UN relay Nostr para el buzón kind 30078.
 * Port de la mitad de transporte de nostr-mailbox.ts de OmniSync:
 *  - suscripción viva (REQ con `#t` de la sala, since now−120 s),
 *  - publicación con espera de OK (4 s) reutilizando el socket vivo,
 *  - consulta one-shot terminada por EOSE (≤500 eventos, 3,5 s),
 *  - reconexión con backoff min(30 s, 1 s·1.5^n); una conexión que vivió
 *    ≥10 s reinicia el contador (un relay que acepta y cierra no provoca
 *    bucles de reconexión cada segundo).
 *
 * El subId es hex aleatorio: el relay no puede distinguir esta aplicación
 * ni correlacionar sesiones. WebSocket es inyectable para tests en Node.
 */
import type { RelayState } from "./bus.ts";
import { MAX_EVENT_CONTENT_BYTES } from "./keys.ts";
import { MAILBOX_KIND, MAX_EVENTS_PER_FETCH } from "./protocol.ts";

const MAX_RELAY_ERROR_LENGTH = 120;

export interface RelayOptions {
  roomId: string;
  WebSocketImpl?: typeof WebSocket;
  onEvent: (event: unknown) => void;
  onState: (state: RelayState) => void;
  onReconnected: () => void;
}

interface PendingPublish {
  resolve: () => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

function randomHexId(bytes: number = 8): string {
  const buffer = new Uint8Array(bytes);
  crypto.getRandomValues(buffer);
  return [...buffer].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function safeReason(value: unknown): string {
  return String(value ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .trim()
    .slice(0, MAX_RELAY_ERROR_LENGTH);
}

/**
 * Cierra sin el aviso de consola «closed before established»: si el socket
 * aún está conectando, se espera a que abra para cerrarlo limpiamente.
 */
function closeQuietly(ws: WebSocket): void {
  try {
    if (ws.readyState === ws.OPEN) {
      ws.close();
    } else if (ws.readyState === ws.CONNECTING) {
      ws.onopen = () => {
        try {
          ws.close();
        } catch {
          // Socket ya cerrado.
        }
      };
      ws.onerror = () => {};
    }
  } catch {
    // Socket ya cerrado.
  }
}

interface QueryCollector {
  events: unknown[];
  complete: boolean;
  finish: () => void;
}

export class RelayConnection {
  private ws: WebSocket | null = null;
  private subId = "";
  private liveActive = false;
  private destroyed = false;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectAttempts = 0;
  private openedAt = 0;
  private readonly pendingPublishes = new Map<string, PendingPublish>();
  private readonly queryCollectors = new Map<string, QueryCollector>();
  private readonly WebSocketCtor: typeof WebSocket;
  private readonly url: string;
  private readonly opts: RelayOptions;

  constructor(url: string, opts: RelayOptions) {
    this.url = url;
    this.opts = opts;
    this.WebSocketCtor = opts.WebSocketImpl ?? globalThis.WebSocket;
  }

  public get state(): RelayState {
    if (this.destroyed) return "closed";
    if (this.ws?.readyState === this.WebSocketCtor.OPEN) return "open";
    if (this.ws?.readyState === this.WebSocketCtor.CONNECTING) return "connecting";
    return this.liveActive ? "reconnecting" : "closed";
  }

  public startLive(): void {
    this.liveActive = true;
    this.connect();
  }

  private connect(): void {
    if (this.destroyed || !this.liveActive) return;
    if (
      this.ws &&
      (this.ws.readyState === this.WebSocketCtor.OPEN ||
        this.ws.readyState === this.WebSocketCtor.CONNECTING)
    ) {
      return;
    }
    this.opts.onState("connecting");
    let ws: WebSocket;
    try {
      ws = new this.WebSocketCtor(this.url);
    } catch {
      this.scheduleReconnect();
      return;
    }
    this.ws = ws;
    this.subId = randomHexId();
    this.openedAt = 0;

    ws.onopen = () => {
      if (this.destroyed || this.ws !== ws) return;
      this.openedAt = Date.now();
      this.opts.onState("open");
      const nowSec = Math.floor(Date.now() / 1000);
      try {
        ws.send(
          JSON.stringify([
            "REQ",
            this.subId,
            { kinds: [MAILBOX_KIND], "#t": [this.opts.roomId], since: Math.max(0, nowSec - 120) },
          ]),
        );
      } catch {
        // onclose gestionará la reconexión.
      }
      try {
        this.opts.onReconnected();
      } catch {
        // El callback del motor no debe tumbar el socket.
      }
    };

    ws.onmessage = (message: MessageEvent) => {
      if (this.destroyed || this.ws !== ws) return;
      if (typeof message.data !== "string" || message.data.length > MAX_EVENT_CONTENT_BYTES) {
        return;
      }
      let data: unknown;
      try {
        data = JSON.parse(message.data);
      } catch {
        return;
      }
      if (!Array.isArray(data)) return;
      const [type, id, payload, reason] = data as [unknown, unknown, unknown, unknown];
      if (type === "OK" && typeof id === "string") {
        const pending = this.pendingPublishes.get(id);
        if (pending) {
          this.pendingPublishes.delete(id);
          clearTimeout(pending.timer);
          if (payload === false) {
            pending.reject(new Error(safeReason(reason) || "El relay rechazó el evento."));
          } else {
            pending.resolve();
          }
        }
        return;
      }
      if (type === "EVENT" && id === this.subId && payload) {
        try {
          this.opts.onEvent(payload);
        } catch {
          // Un evento problemático no rompe la suscripción.
        }
        return;
      }
      if (typeof id === "string") {
        const collector = this.queryCollectors.get(id);
        if (collector) {
          if (type === "EVENT" && payload) {
            collector.events.push(payload);
            if (collector.events.length >= MAX_EVENTS_PER_FETCH) collector.finish();
          } else if (type === "EOSE") {
            collector.complete = true;
            collector.finish();
          }
        }
      }
    };

    ws.onerror = () => {
      // onclose gestiona la reconexión.
    };

    ws.onclose = () => {
      if (this.openedAt > 0 && Date.now() - this.openedAt >= 10000) {
        this.reconnectAttempts = 0;
      }
      if (this.ws === ws) this.ws = null;
      if (!this.destroyed && this.liveActive) {
        this.opts.onState("reconnecting");
        this.scheduleReconnect();
      }
    };
  }

  private scheduleReconnect(): void {
    if (this.destroyed || !this.liveActive || this.reconnectTimer) return;
    const delay = Math.min(30000, 1000 * Math.pow(1.5, Math.min(this.reconnectAttempts, 8)));
    this.reconnectAttempts += 1;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, delay);
  }

  /** Fuerza una conexión nueva (p. ej. al volver de segundo plano). */
  public reconnectNow(): void {
    if (this.destroyed || !this.liveActive) return;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    const old = this.ws;
    this.ws = null;
    if (old) closeQuietly(old);
    this.connect();
  }

  /** Publica un evento firmado y espera el OK del relay. */
  public async publish(event: { id: string }, timeoutMs: number = 4000): Promise<void> {
    if (this.destroyed) throw new Error("La conexión está destruida.");
    const live = this.ws;
    if (live && live.readyState === this.WebSocketCtor.OPEN) {
      return new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => {
          this.pendingPublishes.delete(event.id);
          reject(new Error("El relay no confirmó la publicación."));
        }, timeoutMs);
        this.pendingPublishes.set(event.id, { resolve, reject, timer });
        try {
          live.send(JSON.stringify(["EVENT", event]));
        } catch (err: unknown) {
          this.pendingPublishes.delete(event.id);
          clearTimeout(timer);
          reject(err instanceof Error ? err : new Error("No se pudo enviar el evento."));
        }
      });
    }
    // Sin socket vivo: conexión efímera dedicada a esta publicación.
    return new Promise<void>((resolve, reject) => {
      let ws: WebSocket;
      try {
        ws = new this.WebSocketCtor(this.url);
      } catch (err: unknown) {
        reject(err instanceof Error ? err : new Error("No se pudo conectar al relay."));
        return;
      }
      let settled = false;
      const finish = (error?: Error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        closeQuietly(ws);
        if (error) reject(error);
        else resolve();
      };
      const timer = setTimeout(
        () => finish(new Error("El relay no confirmó la publicación.")),
        timeoutMs,
      );
      ws.onopen = () => {
        try {
          ws.send(JSON.stringify(["EVENT", event]));
        } catch {
          finish(new Error("No se pudo enviar el evento."));
        }
      };
      ws.onmessage = (message: MessageEvent) => {
        if (typeof message.data !== "string") return;
        let data: unknown;
        try {
          data = JSON.parse(message.data);
        } catch {
          return;
        }
        if (!Array.isArray(data)) return;
        const [type, id, ok, reason] = data as [unknown, unknown, unknown, unknown];
        if (type === "OK" && id === event.id) {
          finish(ok === false ? new Error(safeReason(reason) || "El relay rechazó el evento.") : undefined);
        }
      };
      ws.onerror = () => finish(new Error("No se pudo conectar al relay."));
    });
  }

  /**
   * Consulta one-shot con EOSE. `complete` solo es true si el relay terminó
   * la consulta (EOSE); el cursor del motor nunca avanza sin completitud.
   * Reutiliza el socket vivo si está abierto (menos conexiones, menos avisos
   * del navegador); si no, abre uno dedicado que se cierra limpiamente.
   */
  public query(
    sinceSec: number | null,
    timeoutMs: number = 3500,
  ): Promise<{ events: unknown[]; complete: boolean }> {
    const filter: Record<string, unknown> = {
      kinds: [MAILBOX_KIND],
      "#t": [this.opts.roomId],
      limit: MAX_EVENTS_PER_FETCH,
    };
    if (sinceSec !== null) filter.since = Math.max(0, sinceSec);

    const live = this.ws;
    if (live && live.readyState === this.WebSocketCtor.OPEN) {
      return new Promise((resolve) => {
        const subId = randomHexId();
        const collector: QueryCollector = {
          events: [],
          complete: false,
          finish: () => {
            if (!this.queryCollectors.has(subId)) return;
            this.queryCollectors.delete(subId);
            clearTimeout(timer);
            try {
              live.send(JSON.stringify(["CLOSE", subId]));
            } catch {
              // Socket caído: el resultado parcial ya es válido.
            }
            resolve({ events: collector.events, complete: collector.complete });
          },
        };
        const timer = setTimeout(collector.finish, timeoutMs);
        this.queryCollectors.set(subId, collector);
        try {
          live.send(JSON.stringify(["REQ", subId, filter]));
        } catch {
          collector.finish();
        }
      });
    }

    return new Promise((resolve) => {
      const events: unknown[] = [];
      let complete = false;
      let settled = false;
      let ws: WebSocket;
      const finish = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        closeQuietly(ws);
        resolve({ events, complete });
      };
      const timer = setTimeout(finish, timeoutMs);
      try {
        ws = new this.WebSocketCtor(this.url);
      } catch {
        finish();
        return;
      }
      const subId = randomHexId();
      ws.onopen = () => {
        try {
          ws.send(JSON.stringify(["REQ", subId, filter]));
        } catch {
          finish();
        }
      };
      ws.onmessage = (message: MessageEvent) => {
        if (typeof message.data !== "string" || message.data.length > MAX_EVENT_CONTENT_BYTES) {
          return;
        }
        let data: unknown;
        try {
          data = JSON.parse(message.data);
        } catch {
          return;
        }
        if (!Array.isArray(data)) return;
        const [type, id, payload] = data as [unknown, unknown, unknown];
        if (type === "EVENT" && id === subId && payload) {
          events.push(payload);
          if (events.length >= MAX_EVENTS_PER_FETCH) finish();
        } else if (type === "EOSE" && id === subId) {
          complete = true;
          finish();
        }
      };
      ws.onerror = () => finish();
    });
  }

  public destroy(): void {
    this.destroyed = true;
    this.liveActive = false;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    for (const pending of this.pendingPublishes.values()) {
      clearTimeout(pending.timer);
      pending.reject(new Error("La conexión se cerró."));
    }
    this.pendingPublishes.clear();
    for (const collector of this.queryCollectors.values()) collector.finish();
    this.queryCollectors.clear();
    const old = this.ws;
    this.ws = null;
    if (old) closeQuietly(old);
    this.opts.onState("closed");
  }
}
