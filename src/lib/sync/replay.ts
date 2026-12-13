/**
 * Guarda acotada de IDs aceptados para impedir replay de ciphertext AEAD.
 * Port del ReplayGuard de OmniSync (security/protocol-security.ts): reserva
 * tras descifrar, liberación si el apply local falla, TTL y tope de entradas.
 */
export class ReplayGuard {
  private readonly seen = new Map<string, number>();
  private readonly ttlMs: number;
  private readonly maxEntries: number;

  constructor(ttlMs: number, maxEntries: number) {
    this.ttlMs = ttlMs;
    this.maxEntries = maxEntries;
  }

  public accept(messageId: string, now: number = Date.now()): boolean {
    this.prune(now);
    const expiresAt = this.seen.get(messageId);
    if (expiresAt !== undefined && expiresAt > now) {
      return false;
    }
    // Reinsertar mueve el ID al final para conservar el orden de expiración.
    this.seen.delete(messageId);
    this.seen.set(messageId, now + this.ttlMs);
    while (this.seen.size > this.maxEntries) {
      const oldest = this.seen.keys().next().value;
      if (oldest === undefined) break;
      this.seen.delete(oldest);
    }
    return true;
  }

  public isAccepted(messageId: string, now: number = Date.now()): boolean {
    this.prune(now);
    const expiresAt = this.seen.get(messageId);
    return expiresAt !== undefined && expiresAt > now;
  }

  /** Libera una reserva para permitir reintentar una operación que falló. */
  public release(messageId: string): void {
    this.seen.delete(messageId);
  }

  public prune(now: number = Date.now()): void {
    for (const [id, expiresAt] of this.seen) {
      if (expiresAt <= now) this.seen.delete(id);
    }
  }

  public clear(): void {
    this.seen.clear();
  }
}
