/**
 * Marcas de entidades en el texto: se subraya únicamente la ocurrencia
 * concreta que el usuario ancló al guardar la entidad (`cfiAnchor`). No se
 * buscan nombres ni alias por todo el libro, así que una misma palabra
 * repetida no queda marcada en todas sus apariciones.
 */
import type { Entity } from "../../types";

export interface EntityMark {
  cfi: string;
  entityId: string;
}

export function collectEntityMarks(entities: Entity[]): EntityMark[] {
  const marks: EntityMark[] = [];
  const seen = new Set<string>();
  for (const entity of entities) {
    const cfi = entity.cfiAnchor;
    if (!cfi || seen.has(cfi)) continue;
    seen.add(cfi);
    marks.push({ cfi, entityId: entity.id });
  }
  return marks;
}