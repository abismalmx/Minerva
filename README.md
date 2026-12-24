<div align="center">

<img src="docs/assets/minerva-logo.png" alt="Minerva" width="140" height="140" />

# Minerva — EPUB book reader

[![Tauri](https://img.shields.io/badge/Tauri-v2-24C8DB?logo=tauri&logoColor=white)](https://tauri.app)
[![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)](https://react.dev)
[![License](https://img.shields.io/badge/License-AGPL--3.0-blue.svg)](LICENSE)
[![Privacy](https://img.shields.io/badge/Privacy-no%20telemetry-brightgreen)](#privacy-and-security-model)
[![Security tests](https://img.shields.io/badge/Security%20tests-included-blue)](#security-tests)
[![Platforms](https://img.shields.io/badge/Platforms-Linux%20%C2%B7%20Android-lightgrey)](#install)

**Release scans:** [![VirusTotal](https://img.shields.io/badge/VirusTotal-APK%20report-394EFF?logo=virustotal&logoColor=white)](https://www.virustotal.com/gui/file/d0473ce06946c808555fd292c264599a234cc2cd3bf24c007a2e44fc03599750?nocache=1) [![VirusTotal](https://img.shields.io/badge/VirusTotal-AppImage%20report-394EFF?logo=virustotal&logoColor=white)](https://www.virustotal.com/gui/file/0d236916b6d7045117926b00330acfd1202ddbd4d7fd4af5b842f3dac8ab1d10?nocache=1) [![VirusTotal](https://img.shields.io/badge/VirusTotal-Windows%20report-394EFF?logo=virustotal&logoColor=white)](https://www.virustotal.com/gui/file/a9f3e54fb6e4015e0dff60a7924c3b64e1e49cbdaf3a7789ad60d159253166c0?nocache=1)<br>
[![Hybrid Analysis](https://img.shields.io/badge/Hybrid%20Analysis-APK%20report-16A085)](https://hybrid-analysis.com/sample/d0473ce06946c808555fd292c264599a234cc2cd3bf24c007a2e44fc03599750) [![Hybrid Analysis](https://img.shields.io/badge/Hybrid%20Analysis-AppImage%20report-16A085)](https://hybrid-analysis.com/sample/0d236916b6d7045117926b00330acfd1202ddbd4d7fd4af5b842f3dac8ab1d10) [![Hybrid Analysis](https://img.shields.io/badge/Hybrid%20Analysis-Windows%20report-16A085)](https://hybrid-analysis.com/sample/a9f3e54fb6e4015e0dff60a7924c3b64e1e49cbdaf3a7789ad60d159253166c0)

**Read at your own pace. Keep your ideas. Return to each note from the passage that inspired it.**  
Minerva brings your EPUB books and reading notes together in one place. Save quotes and ideas linked to each passage; your library stays on your device, and encrypted sync between devices is optional.

<p>
  <strong>English</strong> | <a href="README.es.md">Español</a>
</p>

<p align="center">
  <img src="docs/assets/minerva-demo-en.gif" alt="Minerva English demo: reading an EPUB and taking a note in the notebook" width="800" />
</p>

<p>
  📖 <strong>User guide:</strong> <a href="docs/user-guide.en.md">English</a> &bull; <a href="docs/user-guide.es.md">Español</a>
  &nbsp;&bull;&nbsp;
  💻 <strong>Developer guide:</strong> <a href="docs/developer-guide.en.md">English</a> &bull; <a href="docs/developer-guide.es.md">Español</a>
  <br>
  📜 <strong>Third-party notices:</strong> <a href="THIRD-PARTY-NOTICES.md">THIRD-PARTY-NOTICES.md</a>
  &nbsp;&bull;&nbsp;
  ⚖️ <strong>License:</strong> <a href="LICENSE">AGPL-3.0</a>
</p>

</div>

---

## Table of contents

- [Overview](#overview)
- [What makes it different](#what-makes-it-different)
- [Features](#features)
  - [Library](#library) · [Reader](#reader) · [Notebook](#notebook) · [Inspector](#inspector) · [Sync](#sync-optional) · [Backup](#backup)
- [Privacy and security model](#privacy-and-security-model)
- [Security tests](#security-tests)
- [Requirements](#requirements)
- [Install](#install)
- [Build and develop](#build-and-develop)
- [Where your data lives](#where-your-data-lives)
- [Status and known limits](#status-and-known-limits)
- [Documentation](#documentation)
- [License](#license)
- [Acknowledgements](#acknowledgements)

---

## Overview

**Minerva** is a desktop and Android EPUB reader built around a single idea: reading
and studying happen in the same place. The book is on the left, and a notebook
for your notes, quotes, tags, characters and concepts is on the right, anchored
to the exact passage you are reading.

It is built with **Tauri v2** (Rust backend) and **React 19 + TypeScript + Vite +
Tailwind CSS 4**. Everything —books, notes, highlights, entities, reading
progress, statistics— is stored in a SQLite database inside your own application
data directory. There is no account, no telemetry and no background network
traffic. Sync between your own devices is optional and end-to-end encrypted.

The reading engine is [Foliate-js](https://github.com/johnfactotum/foliate-js),
vendored so its load guards and our EPUB sanitising stay under our control, and
the page-turn renderers are adapted from [Readest](https://github.com/readest/readest).

---

## What makes it different

| | Minerva |
| :--- | :--- |
| **Notes next to the text** | Two notebooks in one panel: free study notes per book or chapter, and notes anchored to a passage with a clickable quote that returns to the exact position. |
| **Study layer** | Characters, concepts, places and terms become entities with avatars, descriptions and marks inside the book text. |
| **Lookups without leaving the book** | Dictionary (RAE, Wiktionary fallback) and Wikipedia articles open inside the reader, in the app theme. |
| **Your device owns the data** | SQLite plus files under `$APPDATA/minerva`. Backups are plain JSON and assets in a folder you choose, outside the app data directory. |
| **Sync without a server of ours** | Encrypted records travel through public Nostr relays; blobs go to Blossom storage. Keys derive from your master password and never leave the device. |
| **Reading that feels like paper** | Six page-turn effects, five themes plus a custom one, four bundled fonts, justification, hyphenation, reading ruler, paragraph mode and auto-scroll. |

Minerva reads **DRM-free EPUB 2 and EPUB 3** files. It does not manage DRM, does
not sell books and does not upload your library anywhere.

---

## Features

### Library

- Import one or many `.epub` files at once. Duplicates are detected by SHA-256,
  so importing the same file twice never creates a second copy, and a broken file
  does not stop the rest of the batch.
- Real cover, title, author, language, description and section count read from
  the book itself.
- Shelves with inline creation and rename, one shelf per book, sorting by
  recent/title/progress, grid or list view.
- Featured cell with your last read, progress ring and accumulated reading time
  (measured locally, only while the document is visible).
- Two-step deletion; the local file copy goes away, your notes stay.

### Reader

- Table of contents, in-book search with highlighted matches and `Enter`/`Shift+Enter`
  navigation, bookmarks, highlights in five preset colours plus up to four
  custom colours.
- Selection toolbar: highlight, RAE, Wikipedia, note, save as entity.
- Footnotes in a themed modal; images with zoom (1×–4×) and panning.
- Double-page spread on wide windows, page numbers per section, click zones in
  the margins, keyboard page turning.
- Six page-turn effects (instant, slide, fade, cover, flip, real book), forced to
  instant under `prefers-reduced-motion`.
- Themes: light, sepia, dark, OLED, automatic and a custom theme with a contrast
  warning below 3:1.
- Typography: Literata, EB Garamond, Inter and Atkinson Hyperlegible; size, line
  height, justification, hyphenation, paragraph and letter spacing.
- Reading ruler, paragraph mode, auto-scroll with speed and pause, "return to
  reading point" after jumping from the TOC, search, bookmarks or links.

### Notebook

- **Cuaderno**: free study notes per book or chapter.
- **Notas**: notes anchored to a passage (CFI), created from a selection or from
  a highlight, with a clickable quote.
- Rich-text editor with autosave, hierarchical tags, and Markdown export per
  section.

### Inspector

- Entities of type character, concept, location or term, searchable by name or
  alias, with an avatar chosen from Wikimedia Commons (author and licence shown).
- Entity marks drawn over the book text, with a hover/click card.
- Wikipedia articles inside the reader: internal navigation, text selection and
  "extend this concept" from a selection.

### Sync (optional)

- End-to-end encrypted sync of books, progress, highlights, notes, entities and
  shelves across your devices.
- Master password → PBKDF2-SHA256 (100 000 iterations) → independent keys →
  AES-256-GCM. Keys are non-extractable and stored in a separate key store.
- Pairing by code or QR (camera), codes expire after 120 seconds.
- Payload padding to size buckets and jittered flushes to blur record size and
  timing on the relay.
- Linked-device list with remote unpair, and a "forget key on this device" path
  for lost devices.
- Configurable Nostr relays and Blossom servers; sync disabled means zero
  network requests.

### Backup

- Automatic snapshots into a folder you pick, outside the application data
  directory, so they survive uninstalling the app.
- One JSON file with every record plus `assets/libros`, `assets/portadas` and
  `assets/entidades`.
- Staggered retention: newest copy of each half day for three days, one per day
  up to 35 days, hard cap of 30 copies. Manual backups are never recycled.
- Restore merges by recency and never deletes local records.

---

## Privacy and security model

- **No telemetry, no accounts, no automatic requests.** Reading works fully
  offline.
- **Lookups are user-initiated.** Wikipedia, Wiktionary and RAE requests only run
  when you press the corresponding button.
- **Zero-knowledge sync.** Relays and Blob servers only ever receive ciphertext.
  The master password is never stored or transmitted.
- **EPUB scripts are removed** before a book document is rendered, and the app
  CSP is `script-src 'self'`. The reading iframe still needs `allow-scripts`
  together with `allow-same-origin` (an engine constraint), which is why the
  sanitising step exists and must be preserved when updating the engine.
- **Scoped capabilities.** The Tauri window can only reach `$APPDATA/**`; no
  shell or arbitrary process permissions are granted.

### Antivirus reports

**Minerva is not malware.** It is an open-source (AGPL-3.0) local-first EPUB
reader built with Tauri. It reads local EPUB files, keeps the library, notes
and annotations in a local SQLite database, offers optional end-to-end
encrypted sync, and only contacts Wikipedia, Wiktionary, RAE or Merriam-Webster
(or searches images) when you press a lookup button. It has no telemetry, no
accounts, no automatic background network requests, and no shell or arbitrary
process permissions: its filesystem capability is limited to `$APPDATA/**`.

Some scanners flag Minerva because of the packaging runtimes it uses, not
because of anything Minerva does. Reports for version 1.1.0:

| Platform | VirusTotal | Hybrid Analysis |
| --- | --- | --- |
| Android APK (`Minerva_1.1.0_arm64-v8a.apk`) | [APK report](https://www.virustotal.com/gui/file/d0473ce06946c808555fd292c264599a234cc2cd3bf24c007a2e44fc03599750?nocache=1) | [APK report](https://hybrid-analysis.com/sample/d0473ce06946c808555fd292c264599a234cc2cd3bf24c007a2e44fc03599750) |
| Linux AppImage (`Minerva_1.1.0_amd64.AppImage`) | [AppImage report](https://www.virustotal.com/gui/file/0d236916b6d7045117926b00330acfd1202ddbd4d7fd4af5b842f3dac8ab1d10?nocache=1) | [AppImage report](https://hybrid-analysis.com/sample/0d236916b6d7045117926b00330acfd1202ddbd4d7fd4af5b842f3dac8ab1d10) |
| Windows beta installer (`Minerva_1.1.0-beta_x64-setup.exe`) | [Windows report](https://www.virustotal.com/gui/file/a9f3e54fb6e4015e0dff60a7924c3b64e1e49cbdaf3a7789ad60d159253166c0?nocache=1) | [Windows report](https://hybrid-analysis.com/sample/a9f3e54fb6e4015e0dff60a7924c3b64e1e49cbdaf3a7789ad60d159253166c0) |

The Android APK is the same Minerva codebase packaged with Tauri for Android.
It requests network access only for user-initiated lookups, image search and
optional encrypted sync, and camera access only to scan a pairing QR code;
reading and notes work fully offline.

#### AppImage (Hybrid Analysis)

Hybrid Analysis gives the AppImage a behavioral threat score and labels it
"MALICIOUS", but its antivirus engines report zero detections (0/0). Every
indicator comes from the standard [AppImage type 2 runtime](https://github.com/AppImage/type2-runtime),
which mounts the packaged filesystem and launches Minerva inside it:

- **"Discards command output"** maps to MITRE
  [T1070.003, Clear Command History](https://attack.mitre.org/techniques/T1070%2F003/):
  the runtime redirects launcher output to `/dev/null` while starting the app.
  Opening `/dev/null` does not clear a user's command history.
- **"Attempts to daemonize the process via system calls"** maps to MITRE
  [T1543.002](https://attack.mitre.org/techniques/T1543%2F002/): the runtime
  calls `setsid` to detach from the controlling terminal and manage background
  helper processes. It does not create or modify a systemd service.
- **"Terminates process(es) (syscall)"** maps to MITRE
  [T1685](https://attack.mitre.org/techniques/T1685/): the runtime sends
  `SIGTERM` to stop a helper process during normal cleanup. It does not disable
  security tools or destroy system data.

#### Windows installer (VirusTotal and Hybrid Analysis)

- **VirusTotal:** 1 of 70 engines flags the installer, from Microsoft as
  `Trojan:Win32/Wacatac.Cl!ml`. The `!ml` suffix denotes a generic
  machine-learning heuristic, and Wacatac is a broad label frequently applied
  to NSIS and other installers. The installer is an NSIS package generated by
  Tauri and is not Authenticode-signed, which commonly triggers generic
  installer heuristics. The other 69 engines report no detection.
- **Hybrid Analysis:** its single indicator is a registry read by
  `msedgewebview2.exe` under `HKLM` and `HKCU\Software\Microsoft\IdentityCRL`
  and `Immersive\Production`. Microsoft Edge WebView2 is the system webview
  used by Tauri to render Minerva's interface on Windows; those keys hold
  WebView2's own identity and application state. The alert labels this as
  stealing email credentials from the registry, but Minerva's application code
  does not read email credentials or the Windows registry; that access is
  standard WebView2 behavior.

Minerva's own code does not drop malware, execute downloaded files, disable
security tools, or access files outside its app data directory. The Windows
installer is unsigned, so SmartScreen may warn on first run; you can verify the
file against the `.sha256` checksum published with each release.

### Security tests

The project includes automated tests for security-sensitive controls. Run them
locally with `npm test`. This describes implemented coverage; it is not a
certification or an independent audit report.

| Area | Automated coverage |
| --- | --- |
| Sync cryptography | Key derivation, AES-GCM authenticated encryption, decryption, wrong passwords and IV handling (`src/lib/crypto.test.ts`, `src/lib/sync/keys.test.ts`) |
| Device pairing and protocol | Message validation, pairing, QR, replay, bounds and sync flows (`src/lib/sync/*.test.ts`) |
| Untrusted content and work bounds | Structure of synced notes, entity marking and operation limits (`src/lib/note-text.test.ts`, `src/components/inspector/entity-marks.test.ts`) |
| Native persistence | Rust tests for schema, migrations and storage layout (`npm run test:rust`) |

### Attack scenarios and defenses

This section explains which risks the current design addresses and where its
controls live. It is not a historical list of reported and fixed
vulnerabilities: the project does not maintain a CVE, penetration-test or
external-audit record.

| Risk or attack vector | Implemented defense | Tests or location |
| --- | --- | --- |
| An EPUB with JavaScript or active content trying to execute in Minerva's origin | The engine removes EPUB scripts before display. The CSP limits scripts to `'self'`; the reader iframe retains `allow-scripts` and `allow-same-origin` due to an engine constraint, making sanitisation essential. | `third_party/foliate-js/epub.js`; CSP in `src-tauri/tauri.conf.json` |
| Book content trying to reach system files or commands | Tauri capabilities scope filesystem access to `$APPDATA/**`; shell and arbitrary process execution are not granted. The asset protocol scopes cover and entity paths. | `src-tauri/capabilities/default.json`; `src-tauri/tauri.conf.json` |
| A relay, blob server or network observer trying to read or alter synced data | Records are encrypted with AES-256-GCM using locally derived keys. The master password is neither stored nor sent; authenticated encryption detects tampering. | `src/lib/crypto.ts`, `src/lib/sync/keys.ts` and sync tests |
| Malformed, replayed or excessive remote messages | The protocol validates shapes and limits; the sync engine handles replay, queues and work rate. Remote notes are validated before rendering. | `src/lib/sync/protocol.ts`, `replay.ts`, `limiter.ts`, `src/lib/note-text.ts` and related suites |
| Abuse of native functions from the Android UI | Native bridge methods are limited to theme, clipboard, backup-folder selection and permission checks; they do not expose the library. | `src-tauri/gen/android/app/src/main/java/com/minerva/app/MainActivity.kt` |

Automated tests cover parts of these controls, but cannot prove that all
vulnerabilities are absent. Minerva does not claim to have passed a penetration
test or independent security review.

Type checks and builds help catch errors but are not static security analysis.
The project does not claim vulnerability scanner results, penetration tests or
external audits here.

---

## Requirements

| Target | Needs |
| --- | --- |
| Desktop | Node.js 20+, Rust 1.94+, [Tauri v2 system dependencies](https://tauri.app/start/prerequisites/) |
| Linux packages | `webkit2gtk4.1-devel`, `gtk3-devel`, `librsvg2-devel`, `libxdo-devel`, `openssl-devel` (Fedora names) |
| Android | JDK 21, Android SDK + build-tools, NDK 28, `adb` |
| Web preview | Node.js 20+ only — no Rust toolchain |

---

## Install

### Prebuilt packages (built locally by the release script)

```bash
npm run release:local              # AppImage x86_64 + APK ARM64, verified
npm run release:local -- --check   # only report versions and host requirements
```

Artifacts land in `out/releases/` with a `.sha256` next to each package.

### Desktop

```bash
chmod +x Minerva_*_amd64.AppImage
./Minerva_*_amd64.AppImage
```

### Android

```bash
adb install -r Minerva_*_arm64-v8a.apk
```

Updates must keep the same signing key and a higher `versionCode`, otherwise
Android forces a reinstall and deletes app data. `npm run install:update`
performs both in-place updates and refuses packages that would break that rule.

### From source

```bash
npm install
npm run tauri dev      # desktop app with hot reload
npm run dev            # frontend only, in the browser (web preview)
```

---

## Build and develop

| Command | Purpose |
| --- | --- |
| `npm run dev` | Vite dev server on port 1420 (web preview) |
| `npm run build` | `tsc` + `vite build` |
| `npm run typecheck` | TypeScript checks for the app and the test config |
| `npm test` | Type check, every frontend suite and `cargo test` |
| `npm run test:sync` | Ten sync suites: keys, merge, pairing, outbox, replay, protocol, Blossom, relay, engine, QR |
| `npm run test:rust` | Backend tests (`cargo test`) |
| `npm run tauri dev` / `npm run tauri build` | Desktop development / packaging |
| `npm run android:build` | Android APK for `aarch64` |
| `npm run release:local` | AppImage + APK with version, ABI and signature checks |
| `npm run install:update` | Install the built packages in place, keeping data |

Frontend suites run with Node's type stripping, no bundler:

```bash
node --experimental-strip-types --no-warnings src/lib/sync/keys.test.ts
```

Headless browser smoke scripts live in `scripts/` (`smoke-reader.mjs`,
`smoke-inspector.mjs`, `smoke-parity.mjs`, `smoke-tags.mjs`,
`smoke-page-turn.mjs`, `smoke-sync.mjs`, `smoke-qr.mjs`). They expect the dev
server on port 1420 and a local Chrome/Chromium.

---

## Where your data lives

| Path | Content |
| --- | --- |
| `$APPDATA/minerva/minerva.db` | SQLite: books, progress, highlights, notes, entities, shelves, bookmarks, statistics, tags, lookup cache, sync state |
| `$APPDATA/minerva/books/` | Local copies of imported EPUB files |
| `$APPDATA/minerva/covers/` | Extracted covers |
| `$APPDATA/minerva/entities/` | Entity avatars |

`$APPDATA` is Tauri's `app_data_dir`: `~/.local/share/minerva` on Linux,
`~/Library/Application Support/minerva` on macOS, `%APPDATA%\minerva` on
Windows.

---

## Status and known limits

- Version **1.0.5**. The frontend, its suites and the web preview are the most
  exercised paths; `scripts/build-releases.sh` produces the AppImage and the APK.
- Dictionary lookups without an API key are limited by the public RAE service
  (about 100 requests/day); results are cached locally and a developer key can be
  configured.
- Bookmarks and reading statistics are local to each device and do not sync.
- Nostr relays keep events for about seven days; devices offline for longer catch
  up with on-demand sweeps.
- DRM-protected EPUB files are not supported.
- No CI configuration is included; checks run locally.

---

## Documentation

| Document | English | Español |
| :--- | :--- | :--- |
| User guide — install, read, take notes, sync, backups, FAQ | [user-guide.en.md](docs/user-guide.en.md) | [user-guide.es.md](docs/user-guide.es.md) |
| Developer guide — architecture, data model, sync internals, release | [developer-guide.en.md](docs/developer-guide.en.md) | [developer-guide.es.md](docs/developer-guide.es.md) |
| Third-party notices | [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md) | — |
| License | [LICENSE](LICENSE) | — |

---

## License

Minerva is distributed under the **GNU Affero General Public License v3.0**. See
[LICENSE](LICENSE).

The project contains page-turn components adapted from **Readest** (AGPL-3.0),
which is why the whole work is AGPL-3.0, and the **Foliate-js** reading engine
(MIT). Fonts are bundled under the SIL Open Font License 1.1. Full details in
[THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).

If you distribute a modified version, or run one as a network service, AGPL-3.0
requires you to offer its complete corresponding source under the same licence.

---

## Acknowledgements

- [Foliate-js](https://github.com/johnfactotum/foliate-js) by John Factotum — the
  reading engine that makes reflowable EPUB rendering possible.
- [Readest](https://github.com/readest/readest) — the page-curl and page-flip
  renderers this project adapts.
- [Tauri](https://tauri.app), [React](https://react.dev),
  [Vite](https://vite.dev), [Tailwind CSS](https://tailwindcss.com) and
  [Tiptap](https://tiptap.dev) — the stack underneath.
- Wikipedia, Wikimedia Commons, Wiktionary and the public RAE API — the sources
  behind the inspector.
