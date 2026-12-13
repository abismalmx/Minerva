/**
 * Genera public/books/demo.epub — libro de demostración de dominio público
 * (prosa original de Minerva) para la vista previa web.
 *
 * Determinista, sin dependencias: escritor ZIP propio (método store + CRC32).
 * Se escribió así porque Gutenberg estaba caído durante la ejecución y el
 * Quijote auténtico de Wikisource es transclusión de escaneos. Cuando
 * Gutenberg vuelva, este fixture puede sustituirse por un EPUB real de
 * dominio público sin tocar el resto de la aplicación.
 *
 * Uso: node scripts/make-demo-epub.mjs
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "public", "books", "demo.epub");

const TITLE = "Ex libris · Libro de demostración";
const AUTHOR = "Minerva";
const UUID = "urn:uuid:6d696e65-7276-6164-656d-6f626f6f6b31";

const CHAPTERS = [
  {
    slug: "ch01",
    title: "I · El umbral",
    paras: [
      "«En un lugar de la Mancha, de cuyo nombre no quiero acordarme…» — Miguel de Cervantes, Don Quijote de la Mancha (1605).",
      "Todo libro empieza dos veces: la primera cuando alguien lo escribe, la segunda cuando alguien lo abre. Minerva existe para esa segunda vez. No para almacenar archivos, sino para acompañar la lectura: el progreso que se recuerda, el capítulo que se retoma, la palabra que se consulta sin salir de la página.",
      "Este libro de demostración acompaña a la vista previa web de Minerva. Sus capítulos son breves a propósito: están aquí para que pruebes el paso de página, el índice, la búsqueda y los resaltados sin necesidad de importar nada.",
      "La biblioteca real vive en la aplicación de escritorio. Allí cada libro se copia a tu dispositivo, se le asigna una huella SHA-256 para no duplicarlo y se le estampa una portada si no trae la suya. Nada sale de tu equipo sin que tú lo pidas.",
      "Pasa la página con las flechas del teclado o con un clic en los márgenes. Cambia el tema y observa cómo el texto, no solo la interfaz, hereda los colores de la marca: marfil, pergamino, carbón y oro.",
    ],
  },
  {
    slug: "ch02",
    title: "II · El cuaderno",
    paras: [
      "Un lector sin cuaderno es un lector con memoria prestada. Minerva abre un cuaderno lateral dentro de la lectura, con la tecla Ctrl+B o con el botón del riel superior.",
      "Cada nota es independiente y rica: encabezados de primer y segundo nivel, negritas, cursivas, subrayado, listas, citas y código. Se guarda sola mientras escribes, sin botón de guardar, sin pérdida al cerrar.",
      "Las notas se catalogan por capítulo o por todo el libro. Una nota anclada a un pasaje conserva la cita y un enlace a la posición exacta: al pulsarlo, el lector salta allí. El cuaderno entero se exporta a Markdown, agrupado por capítulo, listo para Obsidian o para cualquier archivo personal.",
      "Prueba ahora: selecciona una frase de este capítulo y pulsa «Anotar» en la barra flotante. La cita viajará al cuaderno con su anclaje. Escribe encima una idea propia, ponle un encabezado, y cambia el filtro a «Capítulo actual».",
      "Lo que escribes aquí, en la demostración web, vive solo en esta sesión. En la aplicación de escritorio persiste en SQLite, dentro de la misma carpeta que tus libros: una carpeta que puedes copiar para respaldar tu vida lectora entera.",
    ],
  },
  {
    slug: "ch03",
    title: "III · El inspector",
    paras: [
      "Los libros de filosofía están llenos de nombres que merecen una cara. Minerva llama «entidades» a los personajes, conceptos, lugares y términos que decides guardar mientras lees.",
      "Selecciona un nombre y pulsa «Guardar». El inspector te dejará elegir su tipo y buscarlo en Wikipedia bajo demanda: resumen, enlace al artículo e imagen propuesta. Si aceptas la imagen, se descarga a tu dispositivo con su atribución — autor, licencia y fuente — porque las imágenes de Wikimedia exigen crédito y Minerva lo respeta.",
      "Las palabras, en cambio, van a la RAE. Selecciona «episteme» o «voluntad» y pulsa RAE: acepciones numeradas, etimología, categoría gramatical y sinónimos, servidos por una API no oficial con caché local. La segunda consulta de la misma palabra ya no sale a la red.",
      "Cada entidad guardada deja una marca sutil en el texto: un subrayado fino del color del acento, distinto de tus resaltados. Al pasar el cursor aparece su tarjeta con el avatar y el resumen. El libro se va poblando de caras y conceptos a medida que lo estudias.",
      "Nada de esto ocurre automáticamente. Cada consulta nace de un clic explícito: esa es la promesa local-first de Minerva, y también la razón de que puedas leer en modo avión con todo lo ya consultado intacto.",
    ],
  },
  {
    slug: "ch04",
    title: "IV · La tipografía",
    paras: [
      "Leer es una operación tipográfica antes que informática. El tamaño justo, el interlineado que deja respirar, el margen que descansa la vista: pequeñas decisiones que separan una lectura de una fatiga.",
      "Minerva compone el texto con Literata, una serif diseñada para lectura prolongada, autoalojada como todas las fuentes de la aplicación. Puedes cambiar a Inter si prefieres palo seco, y ajustar tamaño, interlineado y márgenes desde el botón «Aa».",
      "El modo paginado imita al papel: páginas discretas, paso por teclado o clic. El modo continuo desplaza el texto como un pergamino. Ambos comparten progreso, resaltados y marcas: cambia de modo a mitad de capítulo y el libro te recuerda dónde estabas.",
      "Los cuatro temas del lector — claro, sepia, oscuro y OLED — no son un filtro sobre la interfaz: el documento del EPUB recibe los mismos tokens de color. El contraste se cuida en los cuatro, y las portadas grabadas en oro sobre lapislázuli conservan su material en todos ellos.",
      "Si tu sistema pide menos movimiento, Minerva lo escucha: la animación de montaje se apaga por completo con prefers-reduced-motion. La elegancia no está en moverse, sino en saber cuándo quedarse quieta.",
    ],
  },
  {
    slug: "ch05",
    title: "V · La búsqueda",
    paras: [
      "Buscar dentro de un libro es volver sobre los propios pasos. Ctrl+F abre la búsqueda del lector: recorre las secciones lineales del EPUB y devuelve cada coincidencia con su contexto, lista para saltar a ella.",
      "La búsqueda no distingue mayúsculas ni tildes: «voluntad» encuentra «Voluntad», y «episteme» encuentra «epistémē» cuando el editor la transcribió con griego. El motor es el mismo que usa Readest — Foliate-js — porque Minerva no reinventa lo que ya funciona: lo supera en la capa de estudio.",
      "Prueba a buscar «cuaderno» en este libro de demostración. Verás las coincidencias de varios capítulos con su fragmento de contexto. Pulsa una y el lector te llevará al pasaje exacto, con la posición guardada como CFI.",
      "El índice, por su parte, navega la estructura real del EPUB: capítulos, partes y subsecciones, con el capítulo actual resaltado. Ninguna navegación se inventa: todo sale del propio libro.",
    ],
  },
  {
    slug: "ch06",
    title: "VI · El ex libris",
    paras: [
      "Un ex libris es la marca de propiedad de un libro: un sello, un nombre, una promesa de cuidado. Minerva lleva un medallón de oro y lapislázuli como ex libris digital, y estampa ese mismo material en las portadas de los libros que no traen imagen.",
      "Cada instalación es una biblioteca privada. No hay cuenta, no hay telemetría, no hay seguimiento de lecturas. La sincronización cifrada opcional — fase futura — cifrará en tu dispositivo antes de subir nada: el servidor solo verá bytes ilegibles.",
      "Este libro de demostración termina aquí, pero la biblioteca real empieza cuando importes tu primer EPUB en la aplicación de escritorio. Dos libros de prueba acompañan al proyecto: los Parerga de Schopenhauer y la Teoría del conocimiento de Hessen, prosa densa donde el inspector y la RAE ganan su sueldo.",
      "Cierra este libro con Esc y volverás a la biblioteca, con el foco devuelto a la tarjeta que lo abrió. Así se cuida un lector: hasta en la forma de salir.",
      "Lector: lo que tienes ante ti no es un archivo. Es un umbral. Cruza.",
    ],
  },
];

// ── ZIP (método store, determinista) ─────────────────────────────────────

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

const DOS_TIME = 0;
const DOS_DATE = ((2026 - 1980) << 9) | (1 << 5) | 1;

function zipStore(entries) {
  const encoder = new TextEncoder();
  const locals = [];
  const centrals = [];
  let offset = 0;

  for (const { name, data } of entries) {
    const nameBytes = encoder.encode(name);
    const bytes = typeof data === "string" ? encoder.encode(data) : data;
    const crc = crc32(bytes);

    const local = Buffer.alloc(30 + nameBytes.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt16LE(DOS_TIME, 10);
    local.writeUInt16LE(DOS_DATE, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(bytes.length, 18);
    local.writeUInt32LE(bytes.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    local.writeUInt16LE(0, 28);
    Buffer.from(nameBytes).copy(local, 30);
    locals.push(local, Buffer.from(bytes));

    const central = Buffer.alloc(46 + nameBytes.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt16LE(DOS_TIME, 12);
    central.writeUInt16LE(DOS_DATE, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(bytes.length, 20);
    central.writeUInt32LE(bytes.length, 24);
    central.writeUInt16LE(nameBytes.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    Buffer.from(nameBytes).copy(central, 46);
    centrals.push(central);

    offset += local.length + bytes.length;
  }

  const centralSize = centrals.reduce((sum, buf) => sum + buf.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralSize, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...locals, ...centrals, eocd]);
}

// ── Contenido EPUB ───────────────────────────────────────────────────────

const esc = (text) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const containerXml = `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>
`;

const manifestItems = CHAPTERS.map(
  (ch) => `    <item id="${ch.slug}" href="${ch.slug}.xhtml" media-type="application/xhtml+xml"/>`,
).join("\n");
const spineItems = CHAPTERS.map((ch) => `    <itemref idref="${ch.slug}"/>`).join("\n");

const contentOpf = `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="pub-id" xml:lang="es">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="pub-id">${UUID}</dc:identifier>
    <dc:title>${esc(TITLE)}</dc:title>
    <dc:creator>${esc(AUTHOR)}</dc:creator>
    <dc:language>es</dc:language>
    <dc:description>Libro de demostración de Minerva: prosa original de dominio público para probar el lector, el cuaderno y el inspector en la vista previa web.</dc:description>
    <meta property="dcterms:modified">2026-01-01T00:00:00Z</meta>
  </metadata>
  <manifest>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
    <item id="css" href="style.css" media-type="text/css"/>
${manifestItems}
  </manifest>
  <spine>
${spineItems}
  </spine>
</package>
`;

const navItems = CHAPTERS.map(
  (ch) => `      <li><a href="${ch.slug}.xhtml">${esc(ch.title)}</a></li>`,
).join("\n");

const navXhtml = `<?xml version="1.0" encoding="UTF-8"?>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="es">
<head><title>Índice</title></head>
<body>
  <nav epub:type="toc">
    <h1>Índice</h1>
    <ol>
${navItems}
    </ol>
  </nav>
</body>
</html>
`;

const styleCss = `body { margin: 0; padding: 0; }
h1 { font-size: 1.4em; line-height: 1.3; margin: 0 0 1em; }
p { margin: 0 0 1em; text-align: justify; }
.epigraph { font-style: italic; }
`;

const chapterXhtml = (ch) => `<?xml version="1.0" encoding="UTF-8"?>
<html xmlns="http://www.w3.org/1999/xhtml" xml:lang="es">
<head>
  <title>${esc(ch.title)}</title>
  <link rel="stylesheet" type="text/css" href="style.css"/>
</head>
<body>
  <h1>${esc(ch.title)}</h1>
${ch.paras
  .map((p, i) => `  <p${i === 0 && ch.slug === "ch01" ? ' class="epigraph"' : ""}>${esc(p)}</p>`)
  .join("\n")}
</body>
</html>
`;

const entries = [
  { name: "mimetype", data: "application/epub+zip" },
  { name: "META-INF/container.xml", data: containerXml },
  { name: "OEBPS/content.opf", data: contentOpf },
  { name: "OEBPS/nav.xhtml", data: navXhtml },
  { name: "OEBPS/style.css", data: styleCss },
  ...CHAPTERS.map((ch) => ({ name: `OEBPS/${ch.slug}.xhtml`, data: chapterXhtml(ch) })),
];

mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, zipStore(entries));
console.log(`demo.epub generado: ${OUT} (${entries.length} entradas, ${CHAPTERS.length} capítulos)`);