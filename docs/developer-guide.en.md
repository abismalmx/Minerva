# Minerva — Developer & architecture guide

<div align="center">

**English** | [Español](developer-guide.es.md) · [README](../README.md) · [User guide](user-guide.en.md)

</div>

---

## How to read this guide

- **Sections 1–3** orient you: what the project is, how the repository is laid
  out, and how to build and test it.
- **Sections 4–6** describe the runtime and the data layer.
- **Sections 7–12** cover the product modules: frontend, reading engine,
  notebook, inspector, sync and backups.
- **Sections 13–16** cover the web preview, security, Android and the release
  pipeline.
- **Sections 17–20** are testing, licensing, contribution and troubleshooting.

Every claim below is tied to a file you can open. When something is generated or
environment-dependent, it is stated explicitly.

---

## Table of contents

1. [Orientation](#1-orientation)
2. [Stack and repository anatomy](#2-stack-and-repository-anatomy)
3. [Build, run and test](#3-build-run-and-test)
4. [Runtime topology](#4-runtime-topology)
5. [Backend: plugins, storage and IPC](#5-backend-plugins-storage-and-ipc)
6. [Database and migrations](#6-database-and-migrations)
7. [Frontend architecture](#7-frontend-architecture)
8. [Reading engine integration](#8-reading-engine-integration)
9. [Notebook and study layer](#9-notebook-and-study-layer)
10. [Inspector and lookups](#10-inspector-and-lookups)
11. [Sync internals](#11-sync-internals)
12. [Backup engine](#12-backup-engine)
13. [Web preview](#13-web-preview)
14. [Security model](#14-security-model)
15. [Android](#15-android)
16. [Release pipeline](#16-release-pipeline)
17. [Tests](#17-tests)
18. [Licensing and third-party notices](#18-licensing-and-third-party-notices)
19. [Contributing](#19-contributing)
20. [Troubleshooting](#20-troubleshooting)

---

## 1. Orientation

**In one paragraph.** Minerva is a Tauri v2 application: a Rust process owns the
window, the SQLite database through `tauri-plugin-sql`, the filesystem and the
outbound HTTP calls, while a React 19 single-page application renders the
library, the reader, the notebook and the inspector. The same SPA can run in a
plain browser ("web preview"), where a parallel IndexedDB data layer replaces
SQLite so the interface can be developed without a Rust toolchain.

**What it is not.** It is not an e-book store, not a DRM client and not a cloud
service. There is no server component: the optional sync uses public Nostr
relays and Blossom storage, and only ever exchanges ciphertext.

**Design bias.** Every product decision follows one constraint: the user's data
must be readable, movable and backup-able without Minerva. That is why the
database is plain SQLite in the app data directory and backups are a JSON file
plus copied assets.

---

## 2. Stack and repository anatomy

| Layer | Choice | Notes |
| --- | --- | --- |
| Shell | Tauri v2, Rust edition 2024, `rust-version = "1.94"` | `src-tauri/Cargo.toml` |
| Frontend | React 19, TypeScript, Vite 8, Tailwind CSS 4 | `package.json`, `vite.config.ts` |
| Editor | Tiptap 3 | notebook notes |
| Reading engine | Foliate-js (vendored) | `third_party/foliate-js` |
| Local DB (desktop) | SQLite via `tauri-plugin-sql` | migrations in Rust |
| Local DB (web) | IndexedDB | `src/lib/web-db.ts` |
| Sync | Nostr relays + Blossom | `src/lib/sync/` |
| Crypto | PBKDF2-SHA256 + AES-256-GCM | `src/lib/crypto.ts`, `src/lib/sync/keys.ts` |

```text
.
├── index.html                  Vite entry, Spanish lang, CSP meta-free (CSP is in Tauri)
├── package.json                Scripts for dev, test, release, install
├── vite.config.ts              React + Tailwind plugins, foliate alias, dev middlewares
├── tsconfig*.json              App, node and test configurations
├── public/                     Logo, demo EPUBs, bundled Readest notice
├── scripts/                    Release, install and headless smoke scripts
├── src-tauri/
│   ├── Cargo.toml              Rust dependencies and release profile
│   ├── tauri.conf.json         Window, CSP, bundle metadata, data-dir override
│   ├── capabilities/default.json   Window permissions (fs scope = $APPDATA/**)
│   ├── icons/                  Desktop, iOS and Windows icon sets
│   ├── gen/android/            Android project (partly generated, see §15)
│   └── src/
│       ├── main.rs             Binary entry point
│       ├── lib.rs              Plugins, DB URL, IPC handler registration
│       ├── commands/           storage, books, export, lookup, backup
│       └── db/                 Migration list + schema_v1..v8.sql
├── src/
│   ├── main.tsx / App.tsx      Mount, layout, view switching, modals
│   ├── components/             library, reader, notebook, inspector, settings, sync, backup, ui
│   ├── hooks/                  Library, reader book, notes, entities, highlights, sync status, theme, timers, storage paths
│   ├── lib/                    db, web-db, foliate, import, lookup, crypto, backup, sync, readest
│   └── types/                  Shared interfaces and constants (highlight colours, entity types)
├── third_party/foliate-js/     Vendored engine (MIT) with local guards and sanitiser
└── docs/                       This guide, the user guide and their Spanish versions
```

### Module ownership at a glance

| Area | Frontend | Backend |
| --- | --- | --- |
| Library | `components/library/`, `hooks/useLibrary.ts` | `commands/books.rs` (hash, import, cover), `commands/storage.rs` |
| Reader | `components/reader/`, `lib/foliate.ts`, `lib/reader-settings.ts` | none (pure frontend) |
| Notebook | `components/notebook/`, `hooks/useNotes.ts`, `lib/note-markdown.ts` | `commands/export.rs` |
| Inspector | `components/inspector/`, `hooks/useEntities.ts`, `lib/lookup.ts` | `commands/lookup.rs` |
| Sync | `lib/sync/`, `components/sync/`, `hooks/useSyncStatus.ts` | plugin SQL + `plugin-fs` blobs |
| Backup | `lib/backup/`, `components/backup/` | `commands/backup.rs` |
| Settings | `components/settings/`, `lib/reader-settings.ts` | `app_settings` table |

---

## 3. Build, run and test

### 3.1 Prerequisites

- Node.js 20+ and npm.
- Rust 1.94+ with the Tauri v2 system dependencies. On Fedora:

  ```bash
  sudo dnf install -y webkit2gtk4.1-devel gtk3-devel librsvg2-devel \
    libxdo-devel openssl-devel libappindicator-gtk3-devel
  ```

- Android: JDK 21, Android SDK (platform + build-tools), NDK 28, `adb`.
  `scripts/build-releases.sh` honours `JAVA_HOME`, `ANDROID_HOME`,
  `ANDROID_SDK_ROOT`, `NDK_HOME` and `ANDROID_NDK_HOME`.

### 3.2 Commands

```bash
npm install
npm run dev            # Vite on port 1420, strictPort
npm run tauri dev      # desktop app, hot reload
npm run build          # tsc && vite build
npm run typecheck      # tsc --noEmit for app and test configs
npm test               # typecheck + all suites + cargo test
```

| Script | Scope |
| --- | --- |
| `test:crypto` | Key derivation, AEAD round trip, wrong password, IV reuse |
| `test:notes` | Tiptap JSON → Markdown serialiser |
| `test:note-text` | Structural bounds for remote `contentJson` |
| `test:backup` | Backup format, merge and retention |
| `test:tags` | Hierarchical tags |
| `test:entity-marks` | Entity-mark work bounds |
| `test:sync` | keys, merge, pairing, outbox, replay, protocol, blossom, relay, engine, qr |
| `test:rust` | Storage layout and schema assertions |
| `smoke:*` | Headless browser flows (see §17) |

Frontend suites are plain TypeScript executed by Node's type stripping, with no
build step and no test runner:

```bash
node --experimental-strip-types --no-warnings src/lib/sync/merge.test.ts
```

### 3.3 Ports and dev-only middleware

Vite runs on **1420** with `strictPort: true` and HMR on **1421** when
`TAURI_DEV_HOST` is set. `vite.config.ts` adds two development-only
middlewares:

- `/pruebas/*` serves two copyrighted test books from a `Pruebas_libros/`
  folder that is **not** part of the repository (404 when absent), so they can be
  read locally without being redistributed.
- `/api/web-images` proxies an image search for the web preview's avatar picker.

Neither middleware exists in a production bundle.

---

## 4. Runtime topology

```text
┌──────────────────────────── Tauri (desktop / Android) ────────────────────────────┐
│  Rust process                                                                     │
│    plugins: sql (SQLite), fs, dialog, opener                                      │
│    commands: storage, books, export, lookup, backup                               │
│    data dir: $APPDATA/minerva  (minerva.db, books/, covers/, entities/)           │
│         ▲ IPC invoke                       ▲ plugin SQL / fs                      │
│  WebView ─────────────────────────────────────────────────────────────────────    │
│    React 19 SPA  ── isTauri ──► src/lib/db.ts, backup/store-tauri, sync/tauri-store│
└───────────────────────────────────────────────────────────────────────────────────┘

┌──────────────────────────── Web preview (browser) ────────────────────────────────┐
│    React 19 SPA  ── !isTauri ──► src/lib/web-db.ts (IndexedDB), store-web, fixtures │
└───────────────────────────────────────────────────────────────────────────────────┘
```

`src/lib/platform.ts` exposes `isTauri` (presence of `__TAURI_INTERNALS__`) and
`isAndroid` (Tauri plus an Android user agent). Modules that need a native path
branch on those flags rather than importing Tauri APIs unconditionally; that is
what keeps the web preview working without a Rust toolchain.

The window configuration lives in `tauri.conf.json`: 1280×820, minimum 940×600,
`dragDropEnabled: false` (so the reader can own drag gestures), asset protocol
enabled only for `covers` and `entities`, and `appDirectoriesOverride` pointing
both `config` and `data` at `$DATA/minerva`.

---

## 5. Backend: plugins, storage and IPC

`src-tauri/src/lib.rs` does four things:

1. Registers `tauri-plugin-sql` with the migration list for
   `sqlite:minerva.db`, `tauri-plugin-fs`, `tauri-plugin-dialog` and
   `tauri-plugin-opener`.
2. Runs `ensure_storage_layout` at setup, creating `books/`, `covers/` and
   `entities/` under the data directory.
3. Mounts 21 IPC commands.
4. Starts the Tauri runtime.

### IPC surface

| Module | Commands |
| --- | --- |
| `commands/storage.rs` | `storage_paths` (the layout itself is created by `ensure_storage_layout` at setup) |
| `commands/books.rs` | `hash_file`, `import_book`, `import_book_bytes`, `save_cover`, `delete_book_files` |
| `commands/export.rs` | `export_markdown` |
| `commands/lookup.rs` | `lookup_word`, `lookup_wikipedia`, `fetch_article`, `search_commons`, `save_entity_image` |
| `commands/backup.rs` | `backup_suggestions`, `backup_probe`, `backup_list`, `backup_write`, `backup_read`, `backup_delete`, `backup_store_file`, `backup_restore_file`, `backup_data_dir` |

Commands return `Result<T, String>`; the frontend surfaces the message in the
relevant panel (import summary, lookup error, backup status) instead of a generic
toast. Long operations (import, article fetch, blob upload) are awaited by the
caller, so every caller must handle a rejection.

### Storage layout

```text
$APPDATA/minerva/
├── minerva.db
├── books/        <sha256>.epub (imported copies)
├── covers/       extracted cover images (served through the asset protocol)
└── entities/     entity avatars (served through the asset protocol)
```

The layout is asserted by Rust tests that check every artifact stays nested inside
the data directory — the reason a folder copy is a complete backup.

---

## 6. Database and migrations

Migrations are declared in `src-tauri/src/db/mod.rs` and embedded with
`include_str!` so they travel inside the binary:

| # | File | Adds |
| --- | --- | --- |
| 1 | `schema.sql` | `books`, `reading_progress`, `highlights`, `notes`, `entities`, `sync_meta` and indices |
| 2 | `schema_v2.sql` | Study layer: `lookup_cache`, `app_settings` and related columns |
| 3 | `schema_v3.sql` | `shelves` and `book_shelves` (cascade) |
| 4 | `schema_v4.sql` | `sync_outbox`, `sync_tombstones` |
| 5 | `schema_v5.sql` | `bookmarks`, `reading_stats` |
| 6 | `schema_v6.sql` | Entity anchors |
| 7 | `schema_v7.sql` | Highlight update timestamps |
| 8 | `schema_v8.sql` | Hierarchical tags |

Current tables: `app_settings`, `bookmarks`, `books`, `book_shelves`,
`entities`, `highlights`, `lookup_cache`, `notes`, `reading_progress`,
`reading_stats`, `shelves`, `sync_meta`, `sync_outbox`, `sync_tombstones`.

### Rules

- **Never edit a shipped migration.** Existing installs have applied it; change
  the schema by appending `schema_vN+1.sql` and its entry in `mod.rs`.
- **Keep the schema plain SQL.** The same statements are mirrored in the web
  layer through IndexedDB stores, so a column that only exists on one side breaks
  the preview.
- **`lookup_cache` is disposable.** It exists to respect the public RAE limits
  and can be emptied at any time.

---

## 7. Frontend architecture

### Entry and routing

`src/main.tsx` mounts `App`. Routing is hash-based (`src/hooks/useHashRoute.ts`):
`#/` (library), `#/libro/:id` (reader) and `#/ajustes` (settings). There is no
router dependency, so deep links and back/forward work in the web preview and in
the desktop WebView alike. `Esc` in the reader returns to `#/` and restores focus
to the card that opened the book.

### State

State lives in hooks rather than a global store: `useLibrary`, `useReaderBook`,
`useNotes`, `useEntities`, `useHighlights`, `useBackup`, `useSyncStatus`,
`useTheme`, `useReadingTimer`, `useStoragePaths`, `usePageTurn`. Each hook owns
its loading, error and persistence path, and most accept an injected store so the
same component works against SQLite or IndexedDB.

### Components

| Folder | Contents |
| --- | --- |
| `components/library/` | Grid/list, featured cell, cover plate (stamped cover when there is no image), import and shelf controls |
| `components/reader/` | `reader-view` (orchestrator), `foliate-view` (engine mount), TOC, search, bookmarks, selection toolbar, typography, theme modal, footnotes, image viewer, about |
| `components/notebook/` | Panel with the two tabs, editor, note cards, tag input, topic list |
| `components/inspector/` | Panel, entity detail, article window, lookup settings, result rendering |
| `components/settings/` | Reading, theme and sync sections |
| `components/sync/` | Pairing, password setup, device list, advanced servers |
| `components/backup/` | Folder choice, status, copy list, restore confirmation |
| `components/ui/` | Button, card, popover, progress, sidebar, toast |

### Styling

Tailwind v4 with design tokens declared in `src/index.css` (ivory ground, bronze
accent, Cinzel for display, Inter for the interface, JetBrains Mono for data).
Reader themes are separate CSS variables applied to the host shell and injected
into the book document by the engine integration.

---

## 8. Reading engine integration

- `vite.config.ts` aliases `foliate-js` to `third_party/foliate-js`, so the app
  imports the vendored engine exactly like a package.
- `src/components/reader/foliate-view.tsx` mounts `<foliate-view>`, registers the
  footnote handler, the overlayer for highlights and entity marks, and forwards
  page turns and selections.
- **Load guards.** The vendored copy carries local guards in `paginator.js` for
  resize/scroll handlers that can fire while the iframe is still loading; without
  them the reader can end up with an empty document. Keep them when updating
  upstream.
- **EPUB sanitising.** `third_party/foliate-js/epub.js` strips `script`,
  `iframe`, `embed`, `object`, `form`, `base`, refresh `meta` and import
  `link` elements, removes `on*` handlers and `srcdoc`/`formaction`, and drops
  `javascript:`/`vbscript:` URLs before the document is serialised into the blob
  URL the paginator loads. This is mandatory: the iframe sandbox needs
  `allow-scripts` with `allow-same-origin`.
- **Spread and pagination.** The two-page spread is decided before `init()` from
  the reading area width; changing renderer attributes mid-load recreates the
  iframe. Page numbers are per section because the vendored engine does not expose
  absolute book pagination.
- **Fonts and themes.** The chosen family is forced over the book's own styles and
  the font faces are embedded into the iframe as data URIs, because the EPUB
  document does not inherit the app's `@font-face` rules.

---

## 9. Notebook and study layer

- **Two entry kinds** in one panel: entries without `cfiAnchor` are free study
  notes (*Cuaderno*); entries with `cfiAnchor` are notes anchored to a passage
  (*Notas*). The tab counts come from the same list, filtered by anchor presence.
- **Editor.** Tiptap with the starter kit and a placeholder. Autosave is
  debounced and also flushes on blur/close.
- **Anchors.** Creating a note stores the selection's CFI and a plain-text quote;
  the quote link resolves the CFI with the engine, which is why it still works
  after reopening the book.
- **Markdown.** `src/lib/note-markdown.ts` serialises Tiptap JSON to Markdown;
  `test:notes` covers it. The export button writes `.md` through the native save
  dialog (Tauri) or a download (web).
- **Tags.** Hierarchical strings stored per note; the tag list is derived from the
  notes, so there is no separate tag table to keep in sync.
- **Boundaries.** Remote `contentJson` is validated for structural bounds
  (`test:note-text`) before rendering, because sync can deliver notes written by
  another device.

---

## 10. Inspector and lookups

### Endpoints

| Feature | Endpoint | Where |
| --- | --- | --- |
| Dictionary | `https://rae-api.com/api/words/{word}` (optional `api_key`) | `commands/lookup.rs` |
| Wiktionary fallback | `https://es.wiktionary.org/api/rest_v1/page/summary/{word}` | `commands/lookup.rs` |
| Wikipedia search | `https://{lang}.wikipedia.org/w/rest.php/v1/search/title` | `commands/lookup.rs` |
| Article HTML | `https://{lang}.wikipedia.org/w/api.php?action=parse` | `commands/lookup.rs` |
| Image candidates | Wikipedia page images + `commons.wikimedia.org` `generator=search` | `commands/lookup.rs` |
| Web image search (dev preview) | Vite middleware `/api/web-images` | `vite.config.ts` |

- Lookups are **user-initiated**; nothing is prefetched.
- Responses are cached in `lookup_cache` (and in memory), which protects the
  public RAE quota. A developer key can be stored in `app_settings` as
  `rae_api_key`.
- Commons candidates carry author and licence metadata; those strings are stored
  with the entity so attribution survives.
- Articles render sanitised HTML in a themed window; selecting text there can
  create a new entity or extend the concept the article was opened from.
- Entity marks are drawn by the overlayer; hit testing decides whether the hover
  card opens. `test:entity-marks` bounds the work done per render.

---

## 11. Sync internals

### Data model

`src/lib/sync/protocol.ts` defines the record kinds that can travel:

```text
book, progress, highlight, note, entity, shelf, assignment,
device-heartbeat, device-disconnect, sync-request
```

The last three are control messages. Events are published to a mailbox kind
(`MAILBOX_KIND = 30078`) with a room tag derived from an HMAC, so relays cannot
group a user's devices by a plain identifier. Protocol limits are constants:
500 events per fetch, 25 MB per blob, 5 minutes of tolerated clock skew.

### Keys

A single master password plus a shared salt derive independent keys through
PBKDF2-SHA256 with 100 000 iterations, one context per purpose (encryption,
room/identifier derivation, pairing). Keys are non-extractable `CryptoKey`
objects held in a dedicated key store (`key-store.ts`, `tauri-store.ts`,
`web-store.ts`) and never persisted as bytes.

### Envelope

1. Serialise the record.
2. Pad the plaintext to size buckets (512 B – 180 KB) with trailing spaces that
   `JSON.parse` ignores, so ciphertext length does not reveal the record type.
3. Encrypt with AES-256-GCM.
4. Publish the envelope; large payloads (book files, avatars) are uploaded to
   Blossom with an authorisation event (BUD-01, kind 24242) and the event carries
   the blob reference.

### Pipeline

| Module | Responsibility |
| --- | --- |
| `keys.ts` | Key derivation and contexts |
| `key-store.ts` | Non-extractable key storage |
| `protocol.ts` | Record shape, validation, tags, limits |
| `relay.ts` | WebSocket subscribe/publish, reconnects |
| `blossom.ts` | Blob upload/download with authorisation |
| `outbox.ts` | Queue, grouping, retries and backoff |
| `replay.ts` | Idempotency and tombstone checks |
| `merge.ts` | Last-writer-wins merge per record, tombstones, cascades |
| `limiter.ts` | Rate limiting for outbound work |
| `pairing.ts`, `qr.ts` | Code generation, QR encode/decode, expiry |
| `engine.ts` | Orchestration over injected ports |
| `ports.ts` | Interfaces that make the engine testable |

**Pairing** codes encode the room and a time window; they expire after 120
seconds and the joining device rejects stale codes with a 30-second clock margin.
**Device presence** is a heartbeat with a `lastSeen` estimate; **unpairing**
publishes `device-disconnect` so peers stop accepting that device's updates.

### Testing strategy

The engine never touches the network directly: `ports.ts` injects a relay, a
blob store, a clock and a store. That is why `test:sync` can cover the merge
matrix, replay and pairing deterministically, while `smoke-sync.mjs` exercises
two real browser profiles against public relays.

---

## 12. Backup engine

| File | Responsibility |
| --- | --- |
| `model.ts` | Record shape, naming (`respaldo-YYYYMMDD-HHMMSS`), retention |
| `collect.ts` | Gather every record and the asset files |
| `engine.ts` | Debounce, rewrite policy, status reporting |
| `restore.ts` | Read a backup and merge it |
| `store-tauri.ts` / `store-web.ts` | Platform-specific read/write/delete |
| `android-folder.ts` | SAF folder selection through the native bridge |

**Retention** (constants in `model.ts`): the newest copy is rewritten while it is
younger than 12 h; between 3 and 35 days one copy per day is kept; the hard cap
is 30 copies. Manual copies (`…-manual`) are never recycled.

**Restore semantics**: a record is overwritten only if the backup copy is newer,
books already present keep their file, and nothing local is deleted. The archive
is treated as untrusted input: paths are resolved against the backup root and
rejected if they escape it.

On the Rust side, `commands/backup.rs` exposes the privileged filesystem work
(list, probe, write, read, delete, copy a file in/out of the app data dir). On
Android, `MainActivity` provides the folder picker and verifies the chosen tree
with a write probe before it is accepted.

---

## 13. Web preview

The preview exists to develop the interface without Rust:

- `src/lib/web-db.ts` mirrors the SQLite model over IndexedDB stores (books with
  blobs, notes, highlights, entities, progress, shelves, bookmarks, tombstones,
  outbox, sync state). Keys live in a separate `minerva-sync-keys` key store.
- `src/lib/web-fixtures.ts` seeds sample data on first run.
- The demo EPUBs in `public/books` are generated by
  `scripts/make-demo-epub.mjs` with original text.
- Imported books in the preview live in the browser's storage, not on disk.

**Differences to keep in mind:** no native dialogs (downloads instead of saves),
no asset protocol (blob URLs), no privileged backup folder (the File System
Access API where available) and no Rust-side lookups (CORS fetches where the
service allows them).

---

## 14. Security model

### Assets and threats

| Asset | Threat |
| --- | --- |
| Library, notes, entities | Malicious EPUB content executing in the app origin |
| Sync keys and records | Relay operators or network observers learning content |
| Backup folder | Another app on the device reading a snapshot |
| Native bridge | Book content reaching privileged commands |

### Controls

- **CSP** (`tauri.conf.json`): `default-src 'self'`, `script-src 'self'`,
  `style-src 'self' 'unsafe-inline' blob:`, `frame-src blob:`,
  `object-src 'none'`, `base-uri 'self'`, `frame-ancestors 'self'
  tauri://localhost`. No remote script can load.
- **Capabilities** (`capabilities/default.json`): `core:default`,
  `opener:default`, `dialog:default`, `sql:default` + `sql:allow-execute`,
  read/exists/stat/mkdir/write/copy/remove for `fs`, and an `fs:scope` limited
  to `$APPDATA/**`. No shell, no arbitrary process execution.
- **Asset protocol** scope: only `$APPDATA/covers/**` and
  `$APPDATA/entities/**`.
- **EPUB sanitiser** in the vendored engine (see §8) — the single most important
  control, because the iframe cannot be isolated from the app origin.
- **Crypto**: AES-256-GCM with keys derived in memory; no key material on disk;
  padding and jitter on sync traffic.
- **Native bridge**: `@JavascriptInterface` methods are limited to theme
  application, clipboard, backup folder selection and permission checks; they do
  not read the library.

### Known trade-offs

- `style-src 'unsafe-inline'` is required by the reader's dynamic theming.
- The iframe needs `allow-scripts allow-same-origin`; the sanitiser is the
  compensating control, not the sandbox flag.
- Android's *all files* permission is requested only for user-chosen backup
  folders, and the app falls back to an internal directory when denied.

---

## 15. Android

`src-tauri/gen/android` is a Tauri-generated Gradle project with local
modifications that must be preserved:

| Path | Why it matters |
| --- | --- |
| `app/src/main/java/com/minerva/app/MainActivity.kt` | The `MinervaNative` bridge: `hasAllFilesAccess`, `requestAllFilesAccess`, `pickBackupFolder`, `applyTheme`/`setTheme`, `readClipboard`/`writeClipboard`, and suppression of the native text-selection menu over book text |
| `app/src/main/AndroidManifest.xml` | Internet, camera (QR pairing) and storage permissions |
| `app/build.gradle.kts`, `settings.gradle`, `tauri.settings.gradle` | Gradle configuration |
| `buildSrc/src/main/java/.../RustPlugin.kt`, `BuildTask.kt` | Rust build integration |
| `gradle/wrapper/` (including `gradle-wrapper.jar`) | Lets `gradlew` run without a system Gradle |

Generated and therefore ignored by git: `app/src/main/java/**/generated`,
`app/src/main/assets/tauri.conf.json`, `app/tauri.properties`,
`src-tauri/gen/schemas`. If the Android project is missing entirely,
`npm run tauri android init` recreates the scaffolding — then reapply the
customisations above.

### Signing

Release APKs must be signed with a key you own. **Never commit it.**

1. The Tauri CLI writes `gen/android/keystore.properties` and a `*.keystore`
   the first time it signs an Android release. To create your own pair:

   ```bash
   keytool -genkeypair -v -keystore minerva-release.keystore \
     -alias minerva -keyalg RSA -keysize 2048 -validity 10000
   ```

2. Point `keystore.properties` at it, keeping both files out of version control:

   ```properties
   storeFile=/absolute/path/to/minerva-release.keystore
   storePassword=<store-password>
   keyAlias=minerva
   keyPassword=<key-password>
   ```

3. `npm run release:local -- apk` verifies, before publishing:

   - identifier and `versionName` match `tauri.conf.json`;
   - only `arm64-v8a` libraries are inside;
   - the signer certificate equals the previous release's;
   - `versionCode` (`tauri.android.versionCode`) is greater than the previous one.

Losing the key means you cannot update installed copies; a different key forces a
full uninstall and therefore loses app data.

---

## 16. Release pipeline

`scripts/build-releases.sh` builds both targets from one frontend build:

1. `npm run build` once for the shared interface.
2. **AppImage**: copies `dist`, `node_modules` and `src-tauri` into a build cache
   and runs `tauri build --ci --bundles appimage` inside the Podman image
   `localhost/minerva-wry-linux:latest` (override with
   `MINERVA_LINUX_IMAGE`), with `--cap-drop=all` and
   `--security-opt=no-new-privileges`. The produced AppImage is smoke-run with
   `--appimage-version` before being published.
3. **APK**: `tauri android build --ci --apk` for `aarch64`, checking with
   `aapt2 dump badging` that the package name and version match, and with
   `unzip` that only `arm64-v8a` native libraries ship.
4. **Signature continuity**: `apksigner verify --print-certs` extracts the
   signer SHA-256 digests of the new and the previous APK; they must match, and
   the new `versionCode` must be greater.
5. Artifacts are published to `out/releases/` with a `.sha256` file; the build
   cache lives in `out/.build-cache/`.

`scripts/install-update.sh` applies the packages **in place**: it replaces the
AppImage at the path your desktop entry points to (`MINERVA_APPIMAGE_PATH`
overrides) and installs the APK with `adb install -r`, refusing mismatched
signatures or a lower `versionCode`.

Version numbers are duplicated on purpose and must move together:
`package.json`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`, and
`versionCode` in the Android project. `release:local -- --check` reports them
without building.

---

## 17. Tests

| Layer | How it runs | What it proves |
| --- | --- | --- |
| Domain suites | `node --experimental-strip-types` | Crypto, Markdown, backup model, tags, note bounds, entity marks |
| Sync suites | Same mechanism | Deterministic engine behaviour with injected ports |
| Rust tests | `cargo test` | Storage layout, schema presence, migration list |
| Smoke scripts | Chrome DevTools Protocol | Real flows in a browser |

The smoke scripts expect the dev server on port 1420: `smoke-reader.mjs`
(reading, selection, highlights, notebook, search, themes), `smoke-inspector.mjs`
(Wikipedia, entity creation, Commons avatar, RAE, cache), `smoke-parity.mjs`
(typography, bookmarks, search navigation, stats), `smoke-tags.mjs`,
`smoke-page-turn.mjs`, `smoke-sync.mjs` (two profiles against public relays),
`smoke-qr.mjs` (fake camera video decoded by jsQR), `smoke-android.mjs` and
`smoke-animation-preview.mjs`. `scripts/cdp-attach.mjs` holds the shared CDP
helpers.

**Adding a suite:** create `src/lib/<area>/<name>.test.ts` as a plain script that
asserts and logs a summary, then add the `test:<name>` script to
`package.json` and include it in `test`. Do not add a test runner dependency;
the suites must stay runnable with bare Node.

**Not covered by automated tests:** the desktop shell itself (window behaviour,
native dialogs), macOS/Windows packaging, and iOS.

---

## 18. Licensing and third-party notices

The project is **AGPL-3.0** because `src/lib/readest/` adapts Readest's page-turn
renderers. When you touch third-party material:

- Keep notices intact: `src/lib/readest/LICENSE`, `third_party/foliate-js/LICENSE`
  and the embedded MIT notice in `src/lib/readest/pageFlipModel.ts`.
- Ship the Readest notice with the bundle when the app distributes it
  (`public/readest-animation-license.txt` already does).
- Update [THIRD-PARTY-NOTICES.md](../THIRD-PARTY-NOTICES.md) for any new
  dependency, font or asset, and state its licence.
- Do not replace a derived file's licence with a more permissive one; that would
  breach upstream terms.
- For a distribution build, AGPL-3.0 requires offering the corresponding source.

---

## 19. Contributing

1. Branch, keep the change scoped, and prefer reading the module you touch before
   editing. UI strings and most comments are Spanish; identifiers are English.
2. Run `npm run typecheck` plus the suites for your area, and `npm run test:rust`
   when you touch the backend; state clearly which checks you could not run.
3. Describe behaviour changes in user terms, including consequences for backups,
   sync compatibility and migrations.
4. Never commit signing material, local absolute paths, `out/`, `dist/`, local
   test books or personal data.
5. There is no CI configuration in this repository; checks are local and the
   release script does not run tests for you.

---

## 20. Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| `npm run tauri dev` fails to link GTK/WebKit | Missing system development packages | Install the Tauri prerequisites for your distro |
| Android build cannot find SDK or NDK | Environment not exported | Export `ANDROID_HOME`, `NDK_HOME`, `JAVA_HOME`; run `release:local -- --check` |
| Gradle complains about a missing keystore | Signing files are intentionally ignored | Recreate them (see §15) |
| Blank page in the web preview | Port 1420 taken | Free the port; `strictPort` aborts instead of moving |
| Reader empty after updating the engine | Local guards in `paginator.js` were lost | Reapply the guards or restore the vendored copy |
| Sync suites hang | They need network for the relay/QR scripts | Run them with connectivity, or run only the deterministic suites |
| `test:sync` passes but real devices do not sync | Public relay availability or clock skew | Try other relays in the advanced settings; keep device clocks in sync |
| APK installs but the update is refused | Signature or `versionCode` mismatch | Sign with the same key and bump `versionCode` |
| Notes disappear from one device | Sync off, or the device is past the relay retention window | Press **Sincronizar ahora**; check the device list state |

---

## Related documents

- [README](../README.md) · [README.es.md](../README.es.md)
- [User guide (English)](user-guide.en.md) · [Guía de usuario](user-guide.es.md)
- [Third-party notices](../THIRD-PARTY-NOTICES.md) · [License](../LICENSE)
