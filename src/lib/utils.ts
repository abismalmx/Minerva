/**
 * Utilidades de clase CSS.
 *
 * Combina clases condicionales de Tailwind resolviendo correctamente los
 * conflictos (última gana) mediante `tailwind-merge`.
 */
import { convertFileSrc } from "@tauri-apps/api/core";
import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

import { resolveAvatar } from "./web-avatars";

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

/** Avatar de entidad: URL https, blob sincronizado en web o ruta local Tauri. */
export function avatarSrc(path: string | null): string | null {
  if (!path) return null;
  if (path.startsWith("http")) return path;
  if (path.startsWith("web-avatar://")) return resolveAvatar(path);
  return convertFileSrc(path);
}
