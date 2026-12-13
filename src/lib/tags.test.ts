/**
 * Canónica, saneo, árbol y filtros de etiquetas jerárquicas.
 * npm run test:tags
 */
import assert from "node:assert/strict";

import {
  buildTagTree,
  collectTagPaths,
  filterByTag,
  isDescendantOrSelf,
  normalizeTag,
  normalizeTags,
  parseTagsJson,
  serializeTags,
  splitTagInput,
  suggestTags,
} from "./tags.ts";

function check(condition: boolean, message: string) {
  assert.ok(condition, message);
}

// Canónica: minúsculas, # fuera, acentos conservados, espacios → guion.
assert.equal(normalizeTag(" #Café/Arte "), "café/arte");
assert.equal(normalizeTag("#MEMORIA//OLVIDO/"), "memoria/olvido");
assert.equal(normalizeTag("memoria y olvido"), "memoria-y-olvido");
assert.notEqual(normalizeTag("#filosofia"), normalizeTag("#filosofía"));
assert.equal(normalizeTag("  ###  "), null);
assert.equal(normalizeTag(42), null);

// Saneo de controles y HTML: no queda nada ejecutable ni invisible.
assert.equal(normalizeTag("\u0000te\u200bma"), "tema");
const html = normalizeTag("<script>x</script>");
assert.equal(html, "script-x/script");
check(!/[<>]/.test(html ?? ""), "la canónica no conserva ángulos de HTML");

// Dedupe conservando orden y sin tocar entradas no-array.
assert.deepEqual(normalizeTags(["#Tema", " tema ", "#TEMA", "#tema/sub"]), [
  "tema",
  "tema/sub",
]);
assert.deepEqual(normalizeTags("tema"), []);

// JSON tolerante: columnas legacy, vacías o corruptas → [].
assert.deepEqual(parseTagsJson('["#A","#a","#A/B"]'), ["a", "a/b"]);
assert.deepEqual(parseTagsJson(""), []);
assert.deepEqual(parseTagsJson(null), []);
assert.deepEqual(parseTagsJson("{roto"), []);
assert.equal(serializeTags(["#A", "a"]), '["a"]');

// Entrada rápida: varios hashtags, comas, texto libre.
assert.deepEqual(splitTagInput("#a #b, #c/d"), ["a", "b", "c/d"]);
assert.deepEqual(splitTagInput("Memoria y Olvido"), ["memoria-y-olvido"]);
assert.deepEqual(splitTagInput("###"), []);

// Jerarquía y filtro con descendientes.
check(isDescendantOrSelf("a/b/c", "a/b"), "descendiente directo");
check(isDescendantOrSelf("a/b", "a/b"), "la propia ruta");
check(!isDescendantOrSelf("ab", "a"), "prefijo textual no es descendiente");
check(!isDescendantOrSelf("a/b", "a/c"), "ramas distintas");

const records = [
  { id: "r1", tags: ["memoria/olvido"] },
  { id: "r2", tags: ["memoria"] },
  { id: "r3", tags: ["memoria/olvido/reflejo"] },
  { id: "r4", tags: ["otro"] },
];
assert.deepEqual(
  filterByTag(records, "memoria").map((record) => record.id),
  ["r1", "r2", "r3"],
);
assert.deepEqual(
  filterByTag(records, "memoria/olvido").map((record) => record.id),
  ["r1", "r3"],
);
assert.deepEqual(
  filterByTag(records, null).map((record) => record.id),
  ["r1", "r2", "r3", "r4"],
);

// Árbol con padres implícitos y conteos agregados.
const tree = buildTagTree(records);
const memoria = tree.find((node) => node.path === "memoria");
check(Boolean(memoria), "el padre implícito existe");
assert.equal(memoria?.count, 3);
assert.equal(memoria?.directCount, 1);
assert.equal(memoria?.children.length, 1);
const olvido = memoria?.children[0];
assert.equal(olvido?.path, "memoria/olvido");
assert.equal(olvido?.count, 2);
assert.equal(olvido?.directCount, 1);
assert.equal(olvido?.children[0]?.path, "memoria/olvido/reflejo");
assert.equal(olvido?.children[0]?.count, 1);
assert.equal(tree.find((node) => node.path === "otro")?.count, 1);

assert.deepEqual(collectTagPaths(records), [
  "memoria",
  "memoria/olvido",
  "memoria/olvido/reflejo",
  "otro",
]);

// Sugerencias: prefijo primero, luego coincidencia interna.
const paths = collectTagPaths(records);
assert.deepEqual(suggestTags(paths, "#mem", 2), ["memoria", "memoria/olvido"]);
assert.deepEqual(suggestTags(paths, "olvido"), ["memoria/olvido", "memoria/olvido/reflejo"]);
assert.deepEqual(suggestTags(paths, "memoria"), [
  "memoria/olvido",
  "memoria/olvido/reflejo",
]);

// Límites de saneo técnicos, no de producto: acotan sin romper.
const many = normalizeTags(Array.from({ length: 100 }, (_, index) => `t${index}`));
assert.equal(many.length, 64);
assert.equal(normalizeTag("a".repeat(200))?.length, 64);
assert.equal(normalizeTag("a/b/c/d/e/f/g/h/i/j/k/l/m/n"), "a/b/c/d/e/f/g/h/i/j/k/l");

// Un registro con la misma etiqueta repetida cuenta una sola vez.
const duplicated = buildTagTree([{ tags: ["tema", "#TEMA"] }]);
assert.equal(duplicated[0]?.count, 1);
assert.equal(duplicated[0]?.directCount, 1);

console.log("✔ tags: canónica, árbol, filtros y saneo superados.");