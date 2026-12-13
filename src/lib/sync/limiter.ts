/**
 * Limita operaciones pesadas simultáneas (transferencias Blossom) para acotar
 * el pico de memoria. Port del ConcurrencyLimiter de OmniSync: cola FIFO, el
 * error de una operación no bloquea a las siguientes, el exceso se rechaza.
 */
export class ConcurrencyLimiter {
  private readonly limit: number;
  private readonly maxQueueLength: number;
  private active = 0;
  private readonly waiters: Array<() => void> = [];

  constructor(limit: number = 1, maxQueueLength: number = 64) {
    this.limit = Number.isSafeInteger(limit) && limit > 0 ? limit : 1;
    this.maxQueueLength =
      Number.isSafeInteger(maxQueueLength) && maxQueueLength >= 0 ? maxQueueLength : 64;
  }

  public get activeCount(): number {
    return this.active;
  }

  public get pendingCount(): number {
    return this.waiters.length;
  }

  public async run<T>(operation: () => Promise<T>): Promise<T> {
    if (this.active >= this.limit) {
      if (this.waiters.length >= this.maxQueueLength) {
        throw new Error("Demasiadas operaciones pendientes; inténtalo de nuevo más tarde.");
      }
      // El slot se traspasa directamente al despertar: `active` no cambia.
      await new Promise<void>((resolve) => {
        this.waiters.push(resolve);
      });
    } else {
      this.active++;
    }
    try {
      return await operation();
    } finally {
      const next = this.waiters.shift();
      if (next) next();
      else this.active--;
    }
  }
}
