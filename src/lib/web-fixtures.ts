/**
 * Libros de muestra de la vista previa web. Se reponen en IndexedDB en cada
 * arranque si faltan, para que la biblioteca de prueba sea siempre la misma
 * (las suites navegan directamente a `#/libro/demo-1`, y la estantería debe
 * abrirse con varias portadas para poder probar la rejilla). Los bytes NO se
 * guardan: se leen por URL (fixture de dominio público en `public/` y EPUB de
 * prueba servidos en local por el middleware de Vite, nunca redistribuidos).
 *
 * `fixture: true` significa que el libro nunca se publica en sincronización:
 * sus bytes pueden no estar disponibles fuera del dev server. Sus hijos
 * (notas, resaltados, entidades, progreso) sí sincronizan entre dispositivos
 * web porque los ids son deterministas.
 */
import type { BookWithProgress } from "../types";

export type FixtureBook = BookWithProgress & { fixture: true };

export const FIXTURE_BOOKS: FixtureBook[] = [
  {
    id: "demo-1",
    title: "Ex libris · Libro de demostración",
    author: "Minerva",
    language: "es",
    description:
      "Prosa original de dominio público para probar el lector, el cuaderno y el inspector en la vista previa web.",
    coverImagePath: null,
    filePath: "/books/demo.epub",
    fileHash: "6d696e6572766164656d6f626f6f6b31",
    fileSizeBytes: 12336,
    totalChapters: 6,
    createdAt: "2026-09-14T10:00:00.000Z",
    lastOpenedAt: "2026-11-14T21:30:00.000Z",
    updatedAt: "2026-09-14T10:00:00.000Z",
    percentage: 34.6,
    chapterTitle: "II · El cuaderno",
    fixture: true,
  },
  {
    id: "demo-2",
    title: "Parerga y paralipómena I",
    author: "Arthur Schopenhauer",
    language: "es",
    description:
      "Ensayos y aforismos sobre la vanidad de la existencia, el destino y la sabiduría de la vida.",
    coverImagePath: null,
    filePath: "/pruebas/schopenhauer.epub",
    fileHash: "35453e6fcb37cba2b5d7600be73efa3908f996adc1c2369949d5d0276f915d21",
    fileSizeBytes: 851551,
    totalChapters: 48,
    createdAt: "2026-10-02T08:15:00.000Z",
    lastOpenedAt: null,
    updatedAt: "2026-10-02T08:15:00.000Z",
    percentage: 0,
    chapterTitle: null,
    fixture: true,
  },
  {
    id: "demo-3",
    title: "Teoría del conocimiento",
    author: "Johannes Hessen",
    language: "es",
    description:
      "Manual clásico de epistemología: posibilidad, origen, esencia y criterios del conocimiento.",
    coverImagePath: null,
    filePath: "/pruebas/hessen.epub",
    fileHash: "41b26f67ed28b2997b49b76262a02dff9955d426175e1016b1cf14c8aba0b583",
    fileSizeBytes: 253306,
    totalChapters: 20,
    createdAt: "2026-08-21T16:40:00.000Z",
    lastOpenedAt: null,
    updatedAt: "2026-08-21T16:40:00.000Z",
    percentage: 0,
    chapterTitle: null,
    fixture: true,
  },
  {
    id: "demo-4",
    title: "Libro de muestra II",
    author: "Minerva",
    language: "es",
    description:
      "Segunda muestra de la vista previa web: existe para que la estantería tenga varias portadas y se pueda probar la rejilla de un vistazo.",
    coverImagePath: null,
    filePath: "/books/demo-ii.epub",
    fileHash: "edf1b6de3712c0e917bb04c2f38760730738ce522c5d3ba601ca4716de9a854e",
    fileSizeBytes: 2436,
    totalChapters: 2,
    createdAt: "2026-09-20T09:00:00.000Z",
    lastOpenedAt: null,
    updatedAt: "2026-09-20T09:00:00.000Z",
    percentage: 0,
    chapterTitle: null,
    fixture: true,
  },
];

export function isFixtureId(bookId: string): boolean {
  return FIXTURE_BOOKS.some((book) => book.id === bookId);
}
