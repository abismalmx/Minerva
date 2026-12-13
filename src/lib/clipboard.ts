/**
 * Portapapeles multiplataforma. En Android usa el puente nativo (el
 * ActionMode del WebView está desactivado sobre el libro y la API web no
 * siempre tiene permiso); en web/escritorio usa `navigator.clipboard` con
 * el respaldo de `execCommand`.
 */
const CLIPBOARD_TIMEOUT_MS = 900;

function withTimeout<T>(promise: Promise<T>, fallback: T): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((resolve) => setTimeout(() => resolve(fallback), CLIPBOARD_TIMEOUT_MS)),
  ]);
}

function legacyCopy(text: string): boolean {
  try {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export async function copyText(text: string): Promise<boolean> {
  const bridge = window.MinervaNative;
  if (bridge?.writeClipboard) {
    try {
      bridge.writeClipboard(text);
      return true;
    } catch {
      // Se intenta la API web.
    }
  }
  if (navigator.clipboard?.writeText) {
    const written = await withTimeout(
      navigator.clipboard
        .writeText(text)
        .then(() => true)
        .catch(() => false),
      false,
    );
    if (written) return true;
  }
  return legacyCopy(text);
}

async function clipboardReadDenied(): Promise<boolean> {
  try {
    if (!navigator.permissions?.query) return false;
    const status = await navigator.permissions.query({
      name: "clipboard-read" as PermissionName,
    });
    return status.state === "denied";
  } catch {
    return false;
  }
}

export async function readClipboardText(): Promise<string | null> {
  const bridge = window.MinervaNative;
  if (bridge?.readClipboard) {
    try {
      return bridge.readClipboard();
    } catch {
      // Se intenta la API web.
    }
  }
  if (await clipboardReadDenied()) return null;
  if (!navigator.clipboard?.readText) return null;
  return withTimeout(
    navigator.clipboard
      .readText()
      .then((text) => text)
      .catch(() => null),
    null,
  );
}