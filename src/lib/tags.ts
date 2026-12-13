/**
 * Etiquetas de estudio con jerarquía `#tema/subtema`.
 *
 * Las etiquetas no tienen tabla propia: viven en `Highlight.tags` y
 * `Note.tags` y el árbol se deriva de los registros. La canónica es
 * determinista para que dos dispositivos coincidan sin coordinación.
 */

/** Registro mínimo que puede llevar etiquetas. */
export interface TagRecord {
  tags: string[];
}

export interface TagNode {
  /** Ruta canónica completa, p. ej. `memoria/olvido`. */
  path: string;
  /** Último segmento, el que se pinta en el árbol. */
  label: string;
  /** Profundidad visual; el nivel raíz es 0. */
  depth: number;
  /** Registros distintos con esta etiqueta o cualquiera de sus descendientes. */
  count: number;
  /** Registros distintos etiquetados exactamente con esta ruta. */
  directCount: number;
  children: TagNode[];
}

// Límites de saneo, no ajustes de producto: acotan registros locales o
// remotos antes de que lleguen a SQLite, IndexedDB o al render del árbol.
const MAX_TAGS_PER_RECORD = 64;
const MAX_TAG_SEGMENTS = 12;
const MAX_SEGMENT_LENGTH = 64;

const CONTROL_CHARS =
  /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g;
const DISALLOWED_CHARS = /[^\p{L}\p{N}\p{M}_/-]+/gu;
const REPEATED_HYPHENS = /-{2,}/g;
const EDGE_HYPHENS = /^-+|-+$/g;

function cleanSegment(raw: string): string {
  const cleaned = raw
    .replace(DISALLOWED_CHARS, "-")
    .replace(REPEATED_HYPHENS, "-")
    .slice(0, MAX_SEGMENT_LENGTH);
  return cleaned.replace(EDGE_HYPHENS, "");
}

/**
 * Devuelve la etiqueta canónica o `null` si no queda contenido utilizable.
 * Conserva los acentos: `filosofía` y `filosofia` son etiquetas distintas.
 */
export function normalizeTag(raw: unknown): string | null {
  if (typeof raw !== "string") return null;

  const value = raw
    .normalize("NFC")
    .replace(CONTROL_CHARS, "")
    .trim()
    .replace(/^#+/, "")
    .trim();
  if (!value) return null;

  const segments = value
    .toLocaleLowerCase("es")
    .replace(/\s+/g, "-")
    .split("/")
    .map(cleanSegment)
    .filter(Boolean)
    .slice(0, MAX_TAG_SEGMENTS);

  return segments.length > 0 ? segments.join("/") : null;
}

/** Normaliza, descarta duplicados y conserva el orden de primera aparición. */
export function normalizeTags(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const result: string[] = [];
  const seen = new Set<string>();
  for (const entry of raw) {
    const tag = normalizeTag(entry);
    if (!tag || seen.has(tag)) continue;
    seen.add(tag);
    result.push(tag);
    if (result.length >= MAX_TAGS_PER_RECORD) break;
  }
  return result;
}

/** Lee la columna JSON o un array ya normalizado; cualquier basura → `[]`. */
export function parseTagsJson(raw: unknown): string[] {
  if (Array.isArray(raw)) return normalizeTags(raw);
  if (typeof raw !== "string" || raw.trim() === "") return [];
  try {
    return normalizeTags(JSON.parse(raw));
  } catch {
    return [];
  }
}

/** Serializa para SQLite con la misma canónica que el resto de fronteras. */
export function serializeTags(tags: unknown): string {
  return JSON.stringify(normalizeTags(tags));
}

/**
 * Separa una entrada tipo «#a #b, #c/d» en etiquetas individuales. Acepta
 * comas, punto y coma, saltos de línea y varios hashtags separados por
 * espacios; un texto sin separadores se trata como una sola etiqueta.
 */
export function splitTagInput(raw: string): string[] {
  const value = raw.trim();
  if (!value) return [];

  const parts: string[] = [];
  for (const chunk of value.split(/[,;\n]+/)) {
    const trimmed = chunk.trim();
    if (!trimmed) continue;
    // Varios hashtags en el mismo bloque («#a #b») se separan por el #;
    // un texto sin # conserva sus espacios y se normaliza a guiones.
    parts.push(...(trimmed.includes("#") ? trimmed.split(/\s+(?=#)/) : [trimmed]));
  }

  const result: string[] = [];
  for (const part of parts) {
    const tag = normalizeTag(part);
    if (tag) result.push(tag);
  }
  return normalizeTags(result);
}

/** `path` es la misma ruta o un descendiente de `ancestor`. */
export function isDescendantOrSelf(path: string, ancestor: string): boolean {
  return path === ancestor || path.startsWith(`${ancestor}/`);
}

/** Un registro coincide si alguna de sus etiquetas cae bajo `tag`. */
export function matchesTag(record: TagRecord, tag: string): boolean {
  return record.tags.some((entry) => isDescendantOrSelf(entry, tag));
}

/** Filtra incluyendo descendientes; `null` significa «todos». */
export function filterByTag<T extends TagRecord>(
  records: readonly T[],
  tag: string | null,
): T[] {
  if (!tag) return [...records];
  return records.filter((record) => matchesTag(record, tag));
}

function recordTagPrefixes(tags: readonly string[]): string[] {
  const paths: string[] = [];
  for (const tag of tags) {
    const segments = tag.split("/");
    for (let index = 1; index <= segments.length; index += 1) {
      paths.push(segments.slice(0, index).join("/"));
    }
  }
  return paths;
}

/**
 * Árbol derivado con padres implícitos. `count` agrega los descendientes y
 * `directCount` cuenta solo los registros etiquetados exactamente con la ruta.
 */
export function buildTagTree(records: readonly TagRecord[]): TagNode[] {
  const counts = new Map<string, Set<number>>();
  records.forEach((record, recordIndex) => {
    for (const path of recordTagPrefixes(normalizeTags(record.tags))) {
      const bucket = counts.get(path) ?? new Set<number>();
      bucket.add(recordIndex);
      counts.set(path, bucket);
    }
  });

  const nodes = new Map<string, TagNode>();
  for (const [path, bucket] of counts) {
    const segments = path.split("/");
    nodes.set(path, {
      path,
      label: segments[segments.length - 1],
      depth: segments.length - 1,
      count: bucket.size,
      directCount: 0,
      children: [],
    });
  }

  for (const record of records) {
    for (const tag of normalizeTags(record.tags)) {
      const node = nodes.get(tag);
      if (node) node.directCount += 1;
    }
  }

  const roots: TagNode[] = [];
  for (const node of nodes.values()) {
    const segments = node.path.split("/");
    if (segments.length === 1) {
      roots.push(node);
      continue;
    }
    const parent = nodes.get(segments.slice(0, -1).join("/"));
    if (parent) parent.children.push(node);
    else roots.push(node);
  }

  const sortNodes = (list: TagNode[]) => {
    list.sort((a, b) => a.label.localeCompare(b.label, "es"));
    for (const node of list) sortNodes(node.children);
  };
  sortNodes(roots);
  return roots;
}

/** Todas las rutas existentes, incluidas las padres implícitas. */
export function collectTagPaths(records: readonly TagRecord[]): string[] {
  const paths = new Set<string>();
  for (const record of records) {
    for (const path of recordTagPrefixes(normalizeTags(record.tags))) {
      paths.add(path);
    }
  }
  return [...paths].sort((a, b) => a.localeCompare(b, "es"));
}

/** Sugerencias priorizando coincidencia de prefijo sobre coincidencia interna. */
export function suggestTags(
  paths: readonly string[],
  query: string,
  limit = 8,
): string[] {
  const normalized = normalizeTag(query);
  if (!normalized) return paths.slice(0, limit);

  const scored: { tag: string; rank: number }[] = [];
  for (const tag of paths) {
    if (tag === normalized) continue;
    if (tag.startsWith(normalized)) scored.push({ tag, rank: 0 });
    else if (tag.includes(normalized)) scored.push({ tag, rank: 1 });
  }

  scored.sort(
    (a, b) => a.rank - b.rank || a.tag.length - b.tag.length || a.tag.localeCompare(b.tag, "es"),
  );
  return scored.slice(0, limit).map((entry) => entry.tag);
}