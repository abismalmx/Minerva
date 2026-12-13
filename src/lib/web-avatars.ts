/**
 * Avatares de entidad recibidos por sincronización en web: los bytes viven en
 * IndexedDB y se sirven como objectURL cacheada por sesión. Las entidades
 * creadas localmente en web usan la URL https de Wikimedia directamente.
 */
const urls = new Map<string, string>();

export function warmAvatar(entityId: string, blob: Blob): string {
  const existing = urls.get(entityId);
  if (existing) return existing;
  const url = URL.createObjectURL(blob);
  urls.set(entityId, url);
  return url;
}

export function resolveAvatar(path: string | null): string | null {
  if (!path) return null;
  if (!path.startsWith("web-avatar://")) return path;
  return urls.get(path.slice("web-avatar://".length)) ?? null;
}

export function revokeAvatar(entityId: string): void {
  const url = urls.get(entityId);
  if (url) {
    URL.revokeObjectURL(url);
    urls.delete(entityId);
  }
}
