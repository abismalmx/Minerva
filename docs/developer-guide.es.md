# Minerva — Guía de desarrollo y arquitectura

<div align="center">

<a href="developer-guide.en.md">English</a> | **Español** · [README](../README.es.md) · [Guía de usuario](user-guide.es.md)

</div>

---

## Cómo leer esta guía

- Las **secciones 1–3** orientan: qué es el proyecto, cómo está organizado el
  repositorio y cómo se compila y se prueba.
- Las **secciones 4–6** describen el runtime y la capa de datos.
- Las **secciones 7–12** cubren los módulos de producto: frontend, motor de
  lectura, cuaderno, inspector, sincronización y respaldos.
- Las **secciones 13–16** cubren la vista previa web, la seguridad, Android y el
  pipeline de release.
- Las **secciones 17–20** son pruebas, licencias, contribución y problemas
  frecuentes.

Cada afirmación se apoya en un archivo que puedes abrir. Cuando algo es generado o
depende del entorno, se dice explícitamente.

---

## Índice

1. [Orientación](#1-orientación)
2. [Tecnologías y anatomía del repositorio](#2-tecnologías-y-anatomía-del-repositorio)
3. [Compilar, ejecutar y probar](#3-compilar-ejecutar-y-probar)
4. [Topología de ejecución](#4-topología-de-ejecución)
5. [Backend: plugins, almacenamiento e IPC](#5-backend-plugins-almacenamiento-e-ipc)
6. [Base de datos y migraciones](#6-base-de-datos-y-migraciones)
7. [Arquitectura del frontend](#7-arquitectura-del-frontend)
8. [Integración del motor de lectura](#8-integración-del-motor-de-lectura)
9. [Cuaderno y capa de estudio](#9-cuaderno-y-capa-de-estudio)
10. [Inspector y consultas](#10-inspector-y-consultas)
11. [Interioridades de la sincronización](#11-interioridades-de-la-sincronización)
12. [Motor de respaldo](#12-motor-de-respaldo)
13. [Vista previa web](#13-vista-previa-web)
14. [Modelo de seguridad](#14-modelo-de-seguridad)
15. [Android](#15-android)
16. [Pipeline de release](#16-pipeline-de-release)
17. [Pruebas](#17-pruebas)
18. [Licencias y avisos de terceros](#18-licencias-y-avisos-de-terceros)
19. [Contribuir](#19-contribuir)
20. [Problemas frecuentes](#20-problemas-frecuentes)

---

## 1. Orientación

**En un párrafo.** Minerva es una aplicación Tauri v2: un proceso Rust posee la
ventana, la base SQLite a través de `tauri-plugin-sql`, el sistema de archivos y
las llamadas HTTP salientes, mientras una SPA de React 19 dibuja la biblioteca, el
lector, el cuaderno y el inspector. La misma SPA puede correr en un navegador
(«vista previa web»), donde una capa de datos paralela sobre IndexedDB sustituye a
SQLite para poder desarrollar la interfaz sin toolchain de Rust.

**Qué no es.** No es una tienda de libros, ni un cliente de DRM, ni un servicio en
la nube. No hay componente servidor: la sincronización opcional usa relays Nostr
públicos y almacenamiento Blossom, y solo intercambia cifrado.

**Sesgo de diseño.** Toda decisión sigue una restricción: los datos del usuario
deben poder leerse, moverse y respaldarse sin Minerva. Por eso la base es SQLite
corriente en el directorio de datos y el respaldo es un JSON más assets copiados.

---

## 2. Tecnologías y anatomía del repositorio

| Capa | Elección | Dónde |
| --- | --- | --- |
| Cáscara | Tauri v2, Rust edición 2024, `rust-version = "1.94"` | `src-tauri/Cargo.toml` |
| Frontend | React 19, TypeScript, Vite 8, Tailwind CSS 4 | `package.json`, `vite.config.ts` |
| Editor | Tiptap 3 | notas del cuaderno |
| Motor de lectura | Foliate-js (vendorizado) | `third_party/foliate-js` |
| BD local (escritorio) | SQLite vía `tauri-plugin-sql` | migraciones en Rust |
| BD local (web) | IndexedDB | `src/lib/web-db.ts` |
| Sincronización | Relays Nostr + Blossom | `src/lib/sync/` |
| Criptografía | PBKDF2-SHA256 + AES-256-GCM | `src/lib/crypto.ts`, `src/lib/sync/keys.ts` |

```text
.
├── index.html                  Entrada de Vite, lang="es"
├── package.json                Scripts de desarrollo, pruebas, release e instalación
├── vite.config.ts              Plugins React + Tailwind, alias de foliate, middlewares de dev
├── tsconfig*.json              Configuración de app, node y pruebas
├── public/                     Logo, EPUB de demostración, aviso de Readest incluido
├── scripts/                    Release, instalación y scripts de humo headless
├── src-tauri/
│   ├── Cargo.toml              Dependencias Rust y perfil de release
│   ├── tauri.conf.json         Ventana, CSP, bundle y override del directorio de datos
│   ├── capabilities/default.json   Permisos de la ventana (fs limitado a $APPDATA/**)
│   ├── icons/                  Iconos de escritorio, iOS y Windows
│   ├── gen/android/            Proyecto Android (parte generada, ver §15)
│   └── src/
│       ├── main.rs             Punto de entrada del binario
│       ├── lib.rs              Plugins, URL de la BD y registro de comandos IPC
│       ├── commands/           storage, books, export, lookup, backup
│       └── db/                 Lista de migraciones + schema_v1..v8.sql
├── src/
│   ├── main.tsx / App.tsx      Montaje, composición, cambio de vista y modales
│   ├── components/             library, reader, notebook, inspector, settings, sync, backup, ui
│   ├── hooks/                  Biblioteca, libro, notas, entidades, resaltados, estado de sync, tema, tiempos
│   ├── lib/                    db, web-db, foliate, import, lookup, crypto, backup, sync, readest
│   └── types/                  Interfaces y constantes compartidas (colores, tipos de entidad)
├── third_party/foliate-js/     Motor vendorizado (MIT) con guards y saneado locales
└── docs/                       Esta guía, la guía de usuario y sus versiones en inglés
```

### Responsabilidad por área

| Área | Frontend | Backend |
| --- | --- | --- |
| Biblioteca | `components/library/`, `hooks/useLibrary.ts` | `commands/books.rs` (hash, importación, portada), `commands/storage.rs` |
| Lector | `components/reader/`, `lib/foliate.ts`, `lib/reader-settings.ts` | ninguno (frontend puro) |
| Cuaderno | `components/notebook/`, `hooks/useNotes.ts`, `lib/note-markdown.ts` | `commands/export.rs` |
| Inspector | `components/inspector/`, `hooks/useEntities.ts`, `lib/lookup.ts` | `commands/lookup.rs` |
| Sincronización | `lib/sync/`, `components/sync/`, `hooks/useSyncStatus.ts` | plugin SQL + `plugin-fs` para blobs |
| Respaldo | `lib/backup/`, `components/backup/` | `commands/backup.rs` |
| Ajustes | `components/settings/`, `lib/reader-settings.ts` | tabla `app_settings` |

---

## 3. Compilar, ejecutar y probar

### 3.1 Requisitos

- Node.js 20+ y npm.
- Rust 1.94+ con las dependencias de sistema de Tauri v2. En Fedora:

  ```bash
  sudo dnf install -y webkit2gtk4.1-devel gtk3-devel librsvg2-devel \
    libxdo-devel openssl-devel libappindicator-gtk3-devel
  ```

- Android: JDK 21, Android SDK (platform + build-tools), NDK 28 y `adb`.
  `scripts/build-releases.sh` respeta `JAVA_HOME`, `ANDROID_HOME`,
  `ANDROID_SDK_ROOT`, `NDK_HOME` y `ANDROID_NDK_HOME`.

### 3.2 Comandos

```bash
npm install
npm run dev            # Vite en el puerto 1420, strictPort
npm run tauri dev      # app de escritorio con recarga en caliente
npm run build          # tsc && vite build
npm run typecheck      # tsc --noEmit para la app y las pruebas
npm test               # typecheck + todas las suites + cargo test
```

| Script | Alcance |
| --- | --- |
| `test:crypto` | Derivación de claves, ida y vuelta AEAD, contraseña incorrecta, reutilización de IV |
| `test:notes` | Serializador Tiptap JSON → Markdown |
| `test:note-text` | Cotas estructurales del `contentJson` remoto |
| `test:backup` | Formato, fusión y retención de respaldos |
| `test:tags` | Etiquetas jerárquicas |
| `test:entity-marks` | Tope de trabajo de las marcas de entidad |
| `test:sync` | keys, merge, pairing, outbox, replay, protocol, blossom, relay, engine, qr |
| `test:rust` | Disposición del almacenamiento y aserciones del esquema |
| `smoke:*` | Flujos con navegador headless (ver §17) |

Las suites del frontend son TypeScript corriente ejecutado con el type stripping
de Node, sin build ni runner:

```bash
node --experimental-strip-types --no-warnings src/lib/sync/merge.test.ts
```

### 3.3 Puertos y middlewares solo de desarrollo

Vite corre en **1420** con `strictPort: true` y HMR en **1421** cuando existe
`TAURI_DEV_HOST`. `vite.config.ts` añade dos middlewares que solo existen en
desarrollo:

- `/pruebas/*` sirve dos libros de prueba con copyright desde una carpeta
  `Pruebas_libros/` que **no** forma parte del repositorio (404 si no existe),
  para poder leerlos en local sin redistribuirlos.
- `/api/web-images` hace de proxy de búsqueda de imágenes para el selector de
  avatares de la vista previa.

Ninguno de los dos existe en un paquete de producción.

---

## 4. Topología de ejecución

```text
┌──────────────────────────── Tauri (escritorio / Android) ──────────────────────────┐
│  Proceso Rust                                                                      │
│    plugins: sql (SQLite), fs, dialog, opener                                       │
│    comandos: storage, books, export, lookup, backup                                │
│    directorio de datos: $APPDATA/minerva  (minerva.db, books/, covers/, entities/) │
│         ▲ invoke IPC                        ▲ plugin SQL / fs                      │
│  WebView ──────────────────────────────────────────────────────────────────────    │
│    SPA React 19  ── isTauri ──► src/lib/db.ts, backup/store-tauri, sync/tauri-store│
└────────────────────────────────────────────────────────────────────────────────────┘

┌──────────────────────────── Vista previa web (navegador) ──────────────────────────┐
│    SPA React 19  ── !isTauri ──► src/lib/web-db.ts (IndexedDB), store-web, fixtures │
└────────────────────────────────────────────────────────────────────────────────────┘
```

`src/lib/platform.ts` expone `isTauri` (presencia de `__TAURI_INTERNALS__`) e
`isAndroid` (Tauri más user agent de Android). Los módulos que necesitan una ruta
nativa ramifican con esos flags en lugar de importar APIs de Tauri sin condición;
eso es lo que mantiene viva la vista previa sin Rust.

La ventana se configura en `tauri.conf.json`: 1280×820, mínimo 940×600,
`dragDropEnabled: false` (para que el lector controle los gestos de arrastre),
protocolo de assets habilitado solo para `covers` y `entities`, y
`appDirectoriesOverride` que apunta `config` y `data` a `$DATA/minerva`.

---

## 5. Backend: plugins, almacenamiento e IPC

`src-tauri/src/lib.rs` hace cuatro cosas:

1. Registra `tauri-plugin-sql` con la lista de migraciones para
   `sqlite:minerva.db`, `tauri-plugin-fs`, `tauri-plugin-dialog` y
   `tauri-plugin-opener`.
2. Ejecuta `ensure_storage_layout` en el setup, creando `books/`, `covers/` y
   `entities/` bajo el directorio de datos.
3. Monta 21 comandos IPC.
4. Arranca el runtime de Tauri.

### Superficie IPC

| Módulo | Comandos |
| --- | --- |
| `commands/storage.rs` | `storage_paths` (el árbol lo crea `ensure_storage_layout` en el setup) |
| `commands/books.rs` | `hash_file`, `import_book`, `import_book_bytes`, `save_cover`, `delete_book_files` |
| `commands/export.rs` | `export_markdown` |
| `commands/lookup.rs` | `lookup_word`, `lookup_wikipedia`, `fetch_article`, `search_commons`, `save_entity_image` |
| `commands/backup.rs` | `backup_suggestions`, `backup_probe`, `backup_list`, `backup_write`, `backup_read`, `backup_delete`, `backup_store_file`, `backup_restore_file`, `backup_data_dir` |

Los comandos devuelven `Result<T, String>`; el frontend muestra el mensaje en el
panel correspondiente (resumen de importación, error de consulta, estado del
respaldo) en lugar de un aviso genérico. Las operaciones largas (importación,
descarga de artículo, subida de blobs) se esperan en el llamador, así que todo
llamador debe tratar el rechazo.

### Disposición del almacenamiento

```text
$APPDATA/minerva/
├── minerva.db
├── books/        <sha256>.epub (copias importadas)
├── covers/       portadas extraídas (servidas por el protocolo de assets)
└── entities/     avatares de entidades (servidos por el protocolo de assets)
```

La disposición la comprueban pruebas de Rust que verifican que cada artefacto queda
anidado dentro del directorio de datos: la razón por la que copiar una carpeta es
un respaldo completo.

---

## 6. Base de datos y migraciones

Las migraciones se declaran en `src-tauri/src/db/mod.rs` y se incrustan con
`include_str!`, así que viajan dentro del binario:

| # | Archivo | Añade |
| --- | --- | --- |
| 1 | `schema.sql` | `books`, `reading_progress`, `highlights`, `notes`, `entities`, `sync_meta` e índices |
| 2 | `schema_v2.sql` | Capa de estudio: `lookup_cache`, `app_settings` y columnas relacionadas |
| 3 | `schema_v3.sql` | `shelves` y `book_shelves` (con cascada) |
| 4 | `schema_v4.sql` | `sync_outbox`, `sync_tombstones` |
| 5 | `schema_v5.sql` | `bookmarks`, `reading_stats` |
| 6 | `schema_v6.sql` | Anclajes de entidades |
| 7 | `schema_v7.sql` | Marcas de tiempo de actualización de resaltados |
| 8 | `schema_v8.sql` | Etiquetas jerárquicas |

Tablas actuales: `app_settings`, `bookmarks`, `books`, `book_shelves`,
`entities`, `highlights`, `lookup_cache`, `notes`, `reading_progress`,
`reading_stats`, `shelves`, `sync_meta`, `sync_outbox`, `sync_tombstones`.

### Reglas

- **Nunca edites una migración publicada.** Las instalaciones existentes ya la
  aplicaron; cambia el esquema añadiendo `schema_vN+1.sql` y su entrada en
  `mod.rs`.
- **Mantén el esquema en SQL corriente.** Las mismas sentencias se reflejan en la
  capa web con stores de IndexedDB; una columna que solo exista en un lado rompe
  la vista previa.
- **`lookup_cache` es desechable.** Existe para respetar los límites públicos de
  la RAE y puede vaciarse en cualquier momento.

---

## 7. Arquitectura del frontend

### Entrada y rutas

`src/main.tsx` monta `App`. El enrutado es por hash
(`src/hooks/useHashRoute.ts`): `#/` (biblioteca), `#/libro/:id` (lector) y
`#/ajustes` (ajustes). No hay dependencia de router, así que los enlaces directos
y atrás/adelante funcionan igual en la vista previa y en el WebView de escritorio.
`Esc` en el lector vuelve a `#/` y devuelve el foco a la tarjeta que abrió el
libro.

### Estado

El estado vive en hooks, no en un store global: `useLibrary`, `useReaderBook`,
`useNotes`, `useEntities`, `useHighlights`, `useBackup`, `useSyncStatus`,
`useTheme`, `useReadingTimer`, `useStoragePaths`, `usePageTurn`. Cada hook
gestiona su carga, su error y su persistencia, y la mayoría acepta un store
inyectado, de modo que el mismo componente funciona contra SQLite o IndexedDB.

### Componentes

| Carpeta | Contenido |
| --- | --- |
| `components/library/` | Rejilla/lista, celda destacada, portada grabada cuando no hay imagen, controles de importación y estanterías |
| `components/reader/` | `reader-view` (orquestador), `foliate-view` (montaje del motor), índice, búsqueda, marcadores, barra de selección, tipografía, modal de tema, notas al pie, visor de imágenes, «acerca de» |
| `components/notebook/` | Panel con las dos pestañas, editor, tarjetas de nota, campo de etiquetas, lista de temas |
| `components/inspector/` | Panel, ficha de entidad, ventana de artículo, ajustes de consulta, resultados |
| `components/settings/` | Secciones de lectura, tema y sincronización |
| `components/sync/` | Vinculación, contraseña maestra, lista de dispositivos, servidores avanzados |
| `components/backup/` | Elección de carpeta, estado, lista de copias, confirmación de restauración |
| `components/ui/` | Botón, tarjeta, popover, progreso, barra lateral, aviso |

### Estilos

Tailwind v4 con tokens declarados en `src/index.css` (fondo marfil, acento bronce,
Cinzel para titulares, Inter para la interfaz, JetBrains Mono para datos). Los
temas del lector son variables CSS aparte que se aplican al host y se inyectan en
el documento del libro desde la integración del motor.

---

## 8. Integración del motor de lectura

- `vite.config.ts` aliasa `foliate-js` a `third_party/foliate-js`, de modo que
  la app importa el motor vendorizado igual que un paquete.
- `src/components/reader/foliate-view.tsx` monta `<foliate-view>`, registra el
  manejador de notas al pie, la capa de superposición para resaltados y marcas de
  entidad, y reenvía pasos de página y selecciones.
- **Guards de carga.** La copia vendorizada lleva guards locales en
  `paginator.js` para los manejadores de resize/scroll que pueden dispararse con
  el iframe aún cargando; sin ellos el lector puede quedar con un documento
  vacío. Consérvalos al actualizar desde upstream.
- **Saneado del EPUB.** `third_party/foliate-js/epub.js` elimina `script`,
  `iframe`, `embed`, `object`, `form`, `base`, `meta` de refresco y `link`
  de import, quita manejadores `on*` y `srcdoc`/`formaction`, y descarta URL
  `javascript:`/`vbscript:` antes de serializar el documento a la URL blob que
  carga el paginador. Es obligatorio: el sandbox del iframe necesita
  `allow-scripts` con `allow-same-origin`.
- **Doble página y paginación.** El spread se decide antes de `init()` según la
  anchura del área de lectura; cambiar atributos del renderer a mitad de carga
  recrea el iframe. La paginación es por sección porque el motor vendorizado no
  expone la paginación absoluta del libro.
- **Fuentes y temas.** La familia elegida se fuerza sobre los estilos propios del
  libro y las caras se incrustan en el iframe como data URI, porque el documento
  del EPUB no hereda los `@font-face` de la aplicación.

---

## 9. Cuaderno y capa de estudio

- **Dos tipos de entrada** en un solo panel: las que no tienen `cfiAnchor` son
  apuntes libres (*Cuaderno*); las que lo tienen son notas ancladas (*Notas*). Los
  contadores de las pestañas salen de la misma lista, filtrada por la presencia
  del anclaje.
- **Editor.** Tiptap con el starter kit y un placeholder. El autoguardado va con
  debounce y también vacía al perder el foco o cerrar.
- **Anclajes.** Crear una nota guarda el CFI de la selección y una cita en texto
  plano; el enlace de la cita resuelve el CFI con el motor, y por eso sigue
  funcionando tras reabrir el libro.
- **Markdown.** `src/lib/note-markdown.ts` serializa JSON de Tiptap a Markdown;
  `test:notes` lo cubre. El botón de exportación escribe `.md` con el diálogo
  nativo (Tauri) o una descarga (web).
- **Etiquetas.** Cadenas jerárquicas guardadas por nota; la lista se deriva de las
  notas, así que no hay una tabla de etiquetas que mantener sincronizada.
- **Fronteras.** El `contentJson` remoto se valida con cotas estructurales
  (`test:note-text`) antes de renderizarse, porque la sincronización puede
  entregar notas escritas en otro dispositivo.

---

## 10. Inspector y consultas

### Endpoints

| Función | Endpoint | Dónde |
| --- | --- | --- |
| Diccionario | `https://rae-api.com/api/words/{palabra}` (`api_key` opcional) | `commands/lookup.rs` |
| Respaldo Wikcionario | `https://es.wiktionary.org/api/rest_v1/page/summary/{palabra}` | `commands/lookup.rs` |
| Búsqueda Wikipedia | `https://{lang}.wikipedia.org/w/rest.php/v1/search/title` | `commands/lookup.rs` |
| HTML del artículo | `https://{lang}.wikipedia.org/w/api.php?action=parse` | `commands/lookup.rs` |
| Candidatos de imagen | page images de Wikipedia + `commons.wikimedia.org` `generator=search` | `commands/lookup.rs` |
| Búsqueda de imágenes (dev) | middleware `/api/web-images` | `vite.config.ts` |

- Las consultas las **inicia el usuario**; no hay prefetch.
- Las respuestas se cachean en `lookup_cache` (y en memoria), lo que protege la
  cuota pública de la RAE. Una clave de desarrollador puede guardarse en
  `app_settings` como `rae_api_key`.
- Los candidatos de Commons traen autor y licencia; esas cadenas se guardan con la
  entidad para que la atribución sobreviva.
- Los artículos se renderizan con HTML saneado en una ventana temada; seleccionar
  texto allí permite crear una entidad nueva o ampliar el concepto desde el que se
  abrió el artículo.
- Las marcas de entidad las dibuja la capa de superposición; el hit test decide si
  se abre la tarjeta. `test:entity-marks` acota el trabajo por render.

---

## 11. Interioridades de la sincronización

### Modelo de datos

`src/lib/sync/protocol.ts` define los tipos de registro que pueden viajar:

```text
book, progress, highlight, note, entity, shelf, assignment,
device-heartbeat, device-disconnect, sync-request
```

Los tres últimos son mensajes de control. Los eventos se publican en un kind de
buzón (`MAILBOX_KIND = 30078`) con una etiqueta de sala derivada de un HMAC, de
modo que los relays no pueden agrupar los dispositivos de un usuario por un
identificador en claro. Los límites del protocolo son constantes: 500 eventos por
consulta, 25 MB por blob y 5 minutos de desfase de reloj tolerado.

### Claves

Una contraseña maestra y una sal compartida derivan claves independientes con
PBKDF2-SHA256 de 100 000 iteraciones, un contexto por propósito (cifrado,
derivación de sala/identificador, vinculación). Las claves son objetos
`CryptoKey` no extraíbles que viven en un llavero dedicado (`key-store.ts`,
`tauri-store.ts`, `web-store.ts`) y nunca se persisten como bytes.

### Sobre cifrado

1. Serializar el registro.
2. Rellenar el texto plano a bloques de tamaño (512 B – 180 KB) con espacios
   finales que `JSON.parse` ignora, para que la longitud del cifrado no revele el
   tipo de registro.
3. Cifrar con AES-256-GCM.
4. Publicar el sobre; las cargas grandes (libros, avatares) se suben a Blossom con
   un evento de autorización (BUD-01, kind 24242) y el evento lleva la referencia
   del blob.

### Pipeline

| Módulo | Responsabilidad |
| --- | --- |
| `keys.ts` | Derivación de claves y contextos |
| `key-store.ts` | Almacenamiento de claves no extraíbles |
| `protocol.ts` | Forma del registro, validación, etiquetas, límites |
| `relay.ts` | Suscripción y publicación WebSocket, reconexiones |
| `blossom.ts` | Subida y descarga de blobs con autorización |
| `outbox.ts` | Cola, agrupación, reintentos y backoff |
| `replay.ts` | Idempotencia y comprobación de tombstones |
| `merge.ts` | Fusión último-en-escribir por registro, tombstones y cascadas |
| `limiter.ts` | Limitación de ritmo del trabajo saliente |
| `pairing.ts`, `qr.ts` | Generación de códigos, codificación/decodificación de QR, caducidad |
| `engine.ts` | Orquestación sobre puertos inyectados |
| `ports.ts` | Interfaces que hacen testeable el motor |

**Vinculación**: los códigos codifican la sala y una ventana temporal; caducan a
los 120 segundos y el equipo que se une rechaza los caducados con 30 segundos de
margen de reloj. **Presencia** es un heartbeat con estimación de `lastSeen`;
**desvincular** publica `device-disconnect` para que los pares dejen de aceptar
las actualizaciones de ese equipo.

### Estrategia de pruebas

El motor nunca toca la red directamente: `ports.ts` inyecta un relay, un almacén
de blobs, un reloj y un store. Por eso `test:sync` cubre de forma determinista la
matriz de fusión, el replay y la vinculación, mientras `smoke-sync.mjs` ejercita
dos perfiles de navegador reales contra relays públicos.

---

## 12. Motor de respaldo

| Archivo | Responsabilidad |
| --- | --- |
| `model.ts` | Forma del registro, nombre (`respaldo-AAAAMMDD-HHMMSS`) y retención |
| `collect.ts` | Reunir todos los registros y los archivos de assets |
| `engine.ts` | Debounce, política de reescritura, estado |
| `restore.ts` | Leer un respaldo y mezclarlo |
| `store-tauri.ts` / `store-web.ts` | Lectura, escritura y borrado por plataforma |
| `android-folder.ts` | Selección de carpeta SAF mediante el puente nativo |

**Retención** (constantes en `model.ts`): la copia más reciente se reescribe
mientras tenga menos de 12 h; entre 3 y 35 días se conserva una por día; el tope
duro es 30 copias. Las copias manuales (`…-manual`) nunca se reciclan.

**Semántica de restauración**: un registro se pisa solo si la copia del respaldo es
más reciente, los libros ya presentes conservan su archivo y no se borra nada
local. El archivo se trata como entrada no confiable: las rutas se resuelven contra
la raíz del respaldo y se rechazan si se salen de ella.

En el lado Rust, `commands/backup.rs` expone el trabajo privilegiado de sistema de
archivos (listar, probar, escribir, leer, borrar, copiar un archivo dentro o fuera
del directorio de datos). En Android, `MainActivity` aporta el selector de carpeta
y verifica el árbol elegido con una escritura de prueba antes de aceptarlo.

---

## 13. Vista previa web

La vista previa existe para desarrollar la interfaz sin Rust:

- `src/lib/web-db.ts` refleja el modelo SQLite sobre stores de IndexedDB (libros
  con blobs, notas, resaltados, entidades, progreso, estanterías, marcadores,
  tombstones, outbox, estado de sync). Las claves viven en un llavero aparte,
  `minerva-sync-keys`.
- `src/lib/web-fixtures.ts` siembra datos de ejemplo en el primer arranque.
- Los EPUB de demostración de `public/books` los genera
  `scripts/make-demo-epub.mjs` con texto original.
- Los libros importados en la vista previa viven en el almacenamiento del
  navegador, no en disco.

**Diferencias a tener en cuenta:** sin diálogos nativos (se descarga en lugar de
guardar), sin protocolo de assets (URL de blob), sin carpeta de respaldo
privilegiada (File System Access API cuando está disponible) y sin consultas por
Rust (fetch con CORS donde el servicio lo permite).

---

## 14. Modelo de seguridad

### Activos y amenazas

| Activo | Amenaza |
| --- | --- |
| Biblioteca, notas, entidades | Contenido EPUB malicioso ejecutándose en el origen de la app |
| Claves y registros de sync | Operadores de relay u observadores de red conociendo el contenido |
| Carpeta de respaldo | Otra aplicación del dispositivo leyendo una copia |
| Puente nativo | Contenido del libro alcanzando comandos privilegiados |

### Controles

- **CSP** (`tauri.conf.json`): `default-src 'self'`, `script-src 'self'`,
  `style-src 'self' 'unsafe-inline' blob:`, `frame-src blob:`,
  `object-src 'none'`, `base-uri 'self'`, `frame-ancestors 'self'
  tauri://localhost`. Ningún script remoto puede cargarse.
- **Capacidades** (`capabilities/default.json`): `core:default`,
  `opener:default`, `dialog:default`, `sql:default` + `sql:allow-execute`,
  lectura/exists/stat/mkdir/write/copy/remove de `fs`, y un `fs:scope` limitado
  a `$APPDATA/**`. Sin shell ni ejecución arbitraria de procesos.
- **Alcance del protocolo de assets**: solo `$APPDATA/covers/**` y
  `$APPDATA/entities/**`.
- **Saneador de EPUB** en el motor vendorizado (ver §8): el control más importante,
  porque el iframe no puede aislarse del origen de la app.
- **Criptografía**: AES-256-GCM con claves derivadas en memoria; ningún material
  de clave en disco; relleno y jitter en el tráfico de sync.
- **Puente nativo**: los métodos `@JavascriptInterface` se limitan a aplicar el
  tema, portapapeles, selección de carpeta de respaldo y comprobación de permisos;
  no leen la biblioteca.

### Compensaciones conocidas

- `style-src 'unsafe-inline'` es necesario por el tema dinámico del lector.
- El iframe necesita `allow-scripts allow-same-origin`; el saneador es el control
  compensatorio, no el flag del sandbox.
- El permiso de *todos los archivos* de Android se pide solo para carpetas de
  respaldo elegidas por el usuario, y la app cae a un directorio interno si se
  niega.

---

## 15. Android

`src-tauri/gen/android` es un proyecto Gradle generado por Tauri con
modificaciones locales que hay que conservar:

| Ruta | Por qué importa |
| --- | --- |
| `app/src/main/java/com/minerva/app/MainActivity.kt` | El puente `MinervaNative`: `hasAllFilesAccess`, `requestAllFilesAccess`, `pickBackupFolder`, `applyTheme`/`setTheme`, `readClipboard`/`writeClipboard` y la supresión del menú nativo de selección sobre el texto del libro |
| `app/src/main/AndroidManifest.xml` | Permisos de internet, cámara (QR) y almacenamiento |
| `app/build.gradle.kts`, `settings.gradle`, `tauri.settings.gradle` | Configuración de Gradle |
| `buildSrc/src/main/java/.../RustPlugin.kt`, `BuildTask.kt` | Integración de la compilación Rust |
| `gradle/wrapper/` (incluido `gradle-wrapper.jar`) | Permite ejecutar `gradlew` sin Gradle del sistema |

Generado y por tanto ignorado por git: `app/src/main/java/**/generated`,
`app/src/main/assets/tauri.conf.json`, `app/tauri.properties`,
`src-tauri/gen/schemas`. Si el proyecto Android faltara por completo,
`npm run tauri android init` recrea el andamiaje; después hay que reaplicar las
personalizaciones de arriba.

### Firma

Los APK de release deben firmarse con una clave tuya. **Nunca la subas al
repositorio.**

1. La CLI de Tauri escribe `gen/android/keystore.properties` y un `*.keystore`
   la primera vez que firma un release Android. Para crear tu propio par:

   ```bash
   keytool -genkeypair -v -keystore minerva-release.keystore \
     -alias minerva -keyalg RSA -keysize 2048 -validity 10000
   ```

2. Apunta `keystore.properties` a esa clave, manteniendo ambos archivos fuera del
   control de versiones:

   ```properties
   storeFile=/ruta/absoluta/a/minerva-release.keystore
   storePassword=<contraseña-del-almacén>
   keyAlias=minerva
   keyPassword=<contraseña-de-la-clave>
   ```

3. `npm run release:local -- apk` verifica, antes de publicar:

   - que el identificador y el `versionName` coinciden con `tauri.conf.json`;
   - que solo hay bibliotecas `arm64-v8a` dentro;
   - que el certificado es igual al del release anterior;
   - que el `versionCode` (`tauri.android.versionCode`) es mayor que el anterior.

Perder la clave significa no poder actualizar las copias instaladas; una clave
distinta obliga a desinstalar, y eso pierde los datos de la aplicación.

---

## 16. Pipeline de release

`scripts/build-releases.sh` compila los dos objetivos desde una sola compilación
del frontend:

1. `npm run build` una vez para la interfaz compartida.
2. **AppImage**: copia `dist`, `node_modules` y `src-tauri` a una caché de build y
   ejecuta `tauri build --ci --bundles appimage` dentro de la imagen Podman
   `localhost/minerva-wry-linux:latest` (se puede cambiar con
   `MINERVA_LINUX_IMAGE`), con `--cap-drop=all` y
   `--security-opt=no-new-privileges`. El AppImage producido se ejecuta con
   `--appimage-version` como humo antes de publicarse.
3. **APK**: `tauri android build --ci --apk` para `aarch64`, comprobando con
   `aapt2 dump badging` que el paquete y la versión coinciden, y con `unzip` que
   solo viajan bibliotecas nativas `arm64-v8a`.
4. **Continuidad de firma**: `apksigner verify --print-certs` extrae los digests
   SHA-256 del firmante del APK nuevo y del anterior; deben coincidir, y el
   `versionCode` nuevo debe ser mayor.
5. Los artefactos se publican en `out/releases/` con un archivo `.sha256`; la
   caché de build vive en `out/.build-cache/`.

`scripts/install-update.sh` aplica los paquetes **en sitio**: sustituye el
AppImage en la ruta a la que apunta tu entrada de escritorio
(`MINERVA_APPIMAGE_PATH` lo sobrescribe) e instala el APK con `adb install -r`,
rechazando firmas distintas o un `versionCode` menor.

Los números de versión están duplicados a propósito y deben moverse juntos:
`package.json`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml` y el
`versionCode` del proyecto Android. `release:local -- --check` los informa sin
compilar.

---

## 17. Pruebas

| Capa | Cómo se ejecuta | Qué demuestra |
| --- | --- | --- |
| Suites de dominio | `node --experimental-strip-types` | Cripto, Markdown, modelo de respaldo, etiquetas, cotas de notas, marcas de entidad |
| Suites de sync | El mismo mecanismo | Comportamiento determinista del motor con puertos inyectados |
| Pruebas Rust | `cargo test` | Disposición del almacenamiento, presencia del esquema, lista de migraciones |
| Scripts de humo | Chrome DevTools Protocol | Flujos reales en un navegador |

Los scripts de humo esperan el servidor de desarrollo en el puerto 1420:
`smoke-reader.mjs` (lectura, selección, resaltados, cuaderno, búsqueda, temas),
`smoke-inspector.mjs` (Wikipedia, creación de entidad, avatar de Commons, RAE,
caché), `smoke-parity.mjs` (tipografía, marcadores, navegación de búsqueda,
estadísticas), `smoke-tags.mjs`, `smoke-page-turn.mjs`, `smoke-sync.mjs` (dos
perfiles contra relays públicos), `smoke-qr.mjs` (vídeo de cámara falsa
decodificado por jsQR), `smoke-android.mjs` y `smoke-animation-preview.mjs`.
`scripts/cdp-attach.mjs` contiene los ayudantes CDP compartidos.

**Añadir una suite:** crea `src/lib/<área>/<nombre>.test.ts` como script corriente
que afirme y registre un resumen, añade el script `test:<nombre>` a
`package.json` e inclúyelo en `test`. No añadas un runner: las suites deben
seguir ejecutándose con Node a secas.

**Sin cobertura automatizada:** la cáscara de escritorio (comportamiento de
ventana, diálogos nativos), el empaquetado para macOS/Windows y iOS.

---

## 18. Licencias y avisos de terceros

El proyecto es **AGPL-3.0** porque `src/lib/readest/` adapta los renderizadores de
paso de página de Readest. Al tocar material de terceros:

- Conserva los avisos intactos: `src/lib/readest/LICENSE`,
  `third_party/foliate-js/LICENSE` y el aviso MIT incrustado en
  `src/lib/readest/pageFlipModel.ts`.
- Incluye el aviso de Readest en el paquete cuando la app lo distribuya
  (`public/readest-animation-license.txt` ya lo hace).
- Actualiza [THIRD-PARTY-NOTICES.md](../THIRD-PARTY-NOTICES.md) con cualquier
  dependencia, fuente o asset nuevo, indicando su licencia.
- No sustituyas la licencia de un archivo derivado por una más permisiva: sería un
  incumplimiento de los términos de origen.
- En una compilación distribuida, la AGPL-3.0 exige ofrecer el código
  correspondiente.

---

## 19. Contribuir

1. Crea una rama, mantén el cambio acotado y lee el módulo que vas a tocar antes
   de editarlo. Los textos de interfaz y la mayoría de los comentarios están en
   español; los identificadores, en inglés.
2. Ejecuta `npm run typecheck` y las suites de tu área, y `npm run test:rust` si
   tocas el backend; indica con claridad qué comprobaciones no pudiste ejecutar.
3. Describe los cambios de comportamiento en términos de usuario, incluidas las
   consecuencias para respaldos, compatibilidad de sync y migraciones.
4. No subas nunca material de firma, rutas absolutas locales, `out/`, `dist/`,
   libros de prueba locales ni datos personales.
5. Este repositorio no incluye configuración de CI; las comprobaciones son locales
   y el script de release no lanza pruebas por ti.

---

## 20. Problemas frecuentes

| Síntoma | Causa | Solución |
| --- | --- | --- |
| `npm run tauri dev` falla al enlazar GTK/WebKit | Faltan paquetes de desarrollo del sistema | Instala los requisitos de Tauri de tu distribución |
| El build de Android no encuentra SDK o NDK | Entorno sin exportar | Exporta `ANDROID_HOME`, `NDK_HOME`, `JAVA_HOME`; ejecuta `release:local -- --check` |
| Gradle se queja de que falta el keystore | Los archivos de firma se ignoran a propósito | Recréalos (ver §15) |
| Página en blanco en la vista previa | Puerto 1420 ocupado | Libera el puerto; `strictPort` aborta en lugar de moverse |
| El lector queda vacío tras actualizar el motor | Se perdieron los guards locales de `paginator.js` | Reaplícalos o restaura la copia vendorizada |
| Las suites de sync se cuelgan | Los scripts de relay/QR necesitan red | Ejecútalos con conectividad, o solo las suites deterministas |
| `test:sync` pasa pero los dispositivos reales no sincronizan | Disponibilidad del relay público o desfase de reloj | Prueba otros relays en los ajustes avanzados; mantén los relojes sincronizados |
| El APK se instala pero la actualización se rechaza | Firma o `versionCode` distintos | Firma con la misma clave y sube el `versionCode` |
| Desaparecen notas en un dispositivo | Sync apagada, o el equipo quedó fuera de la retención del relay | Pulsa **Sincronizar ahora**; revisa el estado en la lista de dispositivos |

---

## Documentos relacionados

- [README](../README.es.md) · [README (inglés)](../README.md)
- [Guía de usuario](user-guide.es.md) · [User guide (English)](user-guide.en.md)
- [Avisos de terceros](../THIRD-PARTY-NOTICES.md) · [Licencia](../LICENSE)
