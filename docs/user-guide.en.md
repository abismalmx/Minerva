# Minerva — User guide

<div align="center">

**English** | [Español](user-guide.es.md) · [README](../README.md) · [Developer guide](developer-guide.en.md)

</div>

---

## How to read this guide

This manual is written for readers, not programmers. It explains what Minerva
does, how to install it, and how to do each task step by step.

- **Bold** marks something you click or type.
- `Monospace` marks a file name, a folder or a key on the keyboard.
- Every procedure ends with what you should see, so you can tell whether it
  worked.
- Sections 1–3 explain the ideas. Sections 4–9 are the daily use. Sections
  10–13 cover sync, backups and settings. Sections 14–18 are reference.

---

## Table of contents

1. [What Minerva is (and is not)](#1-what-minerva-is-and-is-not)
2. [Glossary](#2-glossary)
3. [Before you start](#3-before-you-start)
4. [Installing Minerva](#4-installing-minerva)
5. [Your first run: the library](#5-your-first-run-the-library)
6. [Adding and organising books](#6-adding-and-organising-books)
7. [Reading a book](#7-reading-a-book)
8. [Taking notes](#8-taking-notes)
9. [Characters, concepts and lookups](#9-characters-concepts-and-lookups)
10. [Sync between your devices](#10-sync-between-your-devices-optional)
11. [Backups and restore](#11-backups-and-restore)
12. [Settings](#12-settings)
13. [Where your data lives](#13-where-your-data-lives)
14. [Keyboard shortcuts](#14-keyboard-shortcuts)
15. [Frequently asked questions](#15-frequently-asked-questions)
16. [Troubleshooting](#16-troubleshooting)
17. [Known limits](#17-known-limits)
18. [Related documents](#18-related-documents)

---

## 1. What Minerva is (and is not)

Minerva is an EPUB reader for Linux desktops and Android phones or tablets. You
open a book, and a notebook sits next to it: notes for the whole book, notes
attached to a sentence, highlights, tags, plus a card file of the characters and
concepts you meet.

**The paper-and-pencil analogy.** Think of a printed book, a notebook, sticky
notes and an index card box. Minerva puts all four in one window: the book, the
notebook, a sticky note on the exact paragraph you selected, and cards for
people and ideas that stay marked in the text.

### What Minerva handles

- Your **library**: the EPUB files you import, their covers and your progress.
- Your **annotations**: highlights, notes anchored to a passage and free study
  notes, all tied to the book.
- Your **study layer**: characters, concepts, places and terms with descriptions
  and avatars.
- Your **reading settings**: theme, typography, page-turn effect and reading
  aids, remembered per device.

### What Minerva does not do

- It does not remove DRM. If a store sold you a protected book, Minerva cannot
  open it.
- It does not sell, lend or download books. You bring your own `.epub` files.
- It does not keep your library in the cloud. Only an opt-in, encrypted sync
  exchanges data between your own devices.
- It does not track what you read. There is no analytics service, no account and
  no background request.

---

## 2. Glossary

| Term | What it means in Minerva |
| --- | --- |
| **Library** | The grid or list of books you imported, with covers, progress and reading time. |
| **Shelf** (estantería) | A named group of books. A book belongs to at most one shelf. |
| **EPUB** | The open e-book format Minerva reads. A ZIP with HTML inside, plus metadata and a cover. |
| **CFI** | *Canonical Fragment Identifier*: the precise address of a position inside an EPUB. Minerva uses it to bring you back to the exact paragraph of a note. |
| **Highlight** | Coloured marks over text, in five preset colours plus custom ones. |
| **Note** (nota) | A comment anchored to a passage. It keeps a clickable quote that jumps back to the text. |
| **Study note** (apunte) | A free note for the whole book or a chapter, without an anchor. |
| **Entity** | A character, concept, place or term you save with a description and an avatar. It appears marked in the text. |
| **Inspector** | The side panel where you look up words and articles and manage entities. |
| **Master password** | The single password that derives your sync encryption keys. It is never stored or sent. |
| **Relay / Blossom** | Public servers used only by sync: Nostr relays carry small encrypted events, Blossom servers carry encrypted files. |
| **Backup** | A JSON file with all your records plus copies of books, covers and avatars, written to a folder you choose. |
| **Web preview** | The same interface running in a browser, storing data in the browser's IndexedDB instead of SQLite. Useful for trying the interface without installing the desktop app. |

---

## 3. Before you start

### Checklist

- [ ] A Linux desktop (x86_64) or an Android device (ARM64).
- [ ] At least one **DRM-free** `.epub` file to try.
- [ ] Optional: internet, for Wikipedia/dictionary lookups and for sync.
- [ ] Optional: a folder outside the app data directory where backups can live.
- [ ] For Android updates: the same signing key as the installed app.

### Requirements

| Target | Needs |
| --- | --- |
| Desktop build | Node.js 20+, Rust 1.90+ and the Tauri system dependencies |
| Android build | JDK 21, Android SDK, NDK 28 and `adb` |
| Just reading | Nothing else — no account, no connection |

---

## 4. Installing Minerva

Minerva ships as an AppImage for Linux and as an APK for Android. Both are
produced locally by `npm run release:local` and saved in `out/releases/` with a
`.sha256` file next to each package.

### 4.1 Desktop (Linux, AppImage)

1. Get `Minerva_<version>_amd64.AppImage`.
2. Open a terminal in the folder that contains it.
3. Make it executable and run it:

   ```bash
   chmod +x Minerva_*_amd64.AppImage
   ./Minerva_*_amd64.AppImage
   ```

4. The library opens. On the first launch it already contains the demo books
   that ship with the application.

**To update without losing data**, use `npm run install:update -- appimage`. It
replaces the binary at the path your desktop entry points to
(`~/.local/share/applications/minerva.desktop`, or `MINERVA_APPIMAGE_PATH`)
and leaves your data in `~/.local/share/minerva`.

### 4.2 Android (APK)

1. Get `Minerva_<version>_arm64-v8a.apk`.
2. Connect the device and install it:

   ```bash
   adb install -r Minerva_*_arm64-v8a.apk
   ```

3. Open Minerva from the launcher.

**Updating:** the new APK must be signed with the same key and have a higher
`versionCode`. `npm run install:update -- apk` checks both before installing. If
the key differs, Android asks you to uninstall first, and that deletes the app's
data — export a backup before doing it.

### 4.3 From source

```bash
npm install
npm run tauri dev
```

For the interface only, without Rust:

```bash
npm run dev     # then open http://localhost:1420
```

### 4.4 How do I know it worked?

- The window shows the Minerva library with a left icon rail and a header.
- The demo book opens and its text renders with the ivory/bronze theme.
- `Esc` from the reader returns to the library.

If the window is blank in the web preview, check that the dev server is on port
1420; `strictPort` makes Vite fail instead of silently moving to another port.

---

## 5. Your first run: the library

The library is the home screen. Three zones matter:

| Zone | What is there |
| --- | --- |
| **Left rail** | Navigation between library, settings and the current book. |
| **Header** | **Añadir libro**, **Respaldo**, **Sincronización** and access to settings. |
| **Shelves bar** | **Todas**, **Sin estantería**, each shelf with its counter, and **Nueva estantería**. |

Below the shelf bar you get the books:

- The **featured cell** is your last read, with its percentage and reading time.
- The rest of the collection follows with the real cover, title, author,
  progress and the shelf it belongs to.
- The grid/list toggle is remembered between sessions.
- The sort control switches between recent, title and progress.

**Opening a book** is a click. The address changes to `#/libro/<id>`, which means
the browser back button and deep links work in the web preview; `Esc` returns to
the library and puts the focus back on the card you came from.

---

## 6. Adding and organising books

### 6.1 Importing

1. Press **Añadir libro**.
2. Select one or several `.epub` files. Multiple selection is supported on the
   desktop, on Android and in the web preview.
3. Confirm. A single summary reports how many books were added, how many were
   already in the library and which ones failed.

**Expected result:** the new books appear with their real cover, title and
author. A duplicate file is reported as such, not added twice, because books are
identified by their SHA-256 hash.

A broken file never stops the batch: Minerva reports it and imports the rest.

### 6.2 Shelves

1. Press **Nueva estantería**, type a name and confirm.
2. Use the folder button on a book card (or on the featured book) to choose its
   shelf.
3. To rename or delete a shelf, use the **⋯** menu on the shelf chip, or right
   click / long press on it.

Deleting a shelf does not delete books: they simply become *unshelved* and the
filter returns to **Todas**.

### 6.3 Deleting a book

The trash button on a card asks for confirmation in two steps. Deleting removes
the book and its local file copy. Your notes stay in the database, because they
may still be useful and are part of your study record.

---

## 7. Reading a book

The reader fills the window. A bar at the top groups the tools; the text is
rendered by the Foliate-js engine with your theme applied to the book itself, not
just to the interface.

### 7.1 Moving around

| Action | How |
| --- | --- |
| Next page | `→`, `PageDown`, or click the right margin |
| Previous page | `←`, `PageUp`, or click the left margin |
| Next section | Space |
| Back to the library | `Esc` or the back arrow |
| Table of contents | The index button in the reader bar; picking an entry jumps there |
| Return to where you were | **Volver al punto de lectura**, available after jumping from the TOC, search, bookmarks, notes or internal links |

On windows wide enough for a comfortable column, the reader composes a two-page
spread. Page numbers are shown per section at the bottom.

### 7.2 Searching inside the book

1. Press `F` (or `Ctrl/Cmd+F`) to open the search panel.
2. Type a word. Matches across the book are listed with their context and
   painted in the text.
3. Use `Enter` / `Shift+Enter` (or the arrows) to move between matches and
   click one to jump to it.

### 7.3 Bookmarks

Press `M` (or use the bookmark control) to mark the current position. The
bookmarks panel lists them with **Ir** and a two-step delete. Bookmarks are kept
per device and are not synchronised.

### 7.4 Selecting text: highlights and notes

1. Select text with the mouse or by long press.
2. The selection toolbar offers:
   - **Highlight colours** — five presets (yellow, green, blue, pink, purple)
     and a custom colour picker that remembers your last four.
   - **RAE** — look the word up in the dictionary (single words only).
   - **Wikipedia** — search the selection in Wikipedia.
   - **Anotar** — write a note anchored to this passage (**Abrir nota** if it
     already has one).
   - **Guardar** — create an entity from the selection.
3. Clicking an existing highlight opens its actions: change colour, open its
   note or remove it.

**Expected result:** highlights are drawn over the text through the engine's
overlay layer, and they survive closing and reopening the book.

### 7.5 Footnotes and images

- Footnote links open a themed window with the note; you can navigate to the
  note's own links and return to the text.
- Clicking an image opens a viewer with zoom from 1× to 4× and drag to pan.

### 7.6 Appearance: typography, themes and page turns

**Typography (the Aa button).** Font family among Literata, EB Garamond, Inter
and Atkinson Hyperlegible; size; line height; justification; hyphenation;
paragraph spacing; letter spacing; and the reading mode (paginated or
continuous). All four families are bundled with the app — no font is fetched from
a CDN.

**Themes.** Light (ivory and bronze), sepia, dark, OLED (true black), automatic
and a custom theme where you pick background, ink and accent, with a warning when
contrast falls below 3:1. The theme applies to the book text, the footnote
window, the article window and the about window.

**Page-turn effects.** Instant, slide, fade, cover, flip and "real book". Choose
one in the reader or in **Settings → Lectura**. If the system asks for reduced
motion, Minerva forces *instant*.

### 7.7 Reading aids

- **Reading ruler** highlights the line you are on.
- **Paragraph mode** dims everything except the current paragraph.
- **Auto-scroll** advances continuously at your chosen speed and pauses while you
  interact.
- **About this book** shows title, author, language, chapters, size, the date it
  was added and the time you have read it.

---

## 8. Taking notes

Open the notebook with `Ctrl/Cmd+B`. It has two tabs, each with its own counter:

### 8.1 Cuaderno — free study notes

1. Choose the **Cuaderno** tab.
2. Press **Nuevo apunte**.
3. Write with the rich-text editor. Notes save themselves while you type.

Use this for chapter summaries, ideas or questions that are not tied to one
sentence.

### 8.2 Notas — notes anchored to a passage

1. Select text in the book and press **Anotar** on the selection toolbar (you can
   also start from an existing highlight).
2. Write the note and close the editor.

The note keeps a **clickable quote**. Clicking it returns to the exact CFI where
the note was created, even after closing the book.

### 8.3 Tags

Create hierarchical tags from the tag field (levels separated as you type) and
filter the notebook with the tag list. Tags belong to the study layer and are
synchronised when sync is on.

### 8.4 Exporting

Each tab has an **Exportar** button that writes a Markdown `.md` file with that
section's notes. On the desktop you choose the destination with the native save
dialog; in the web preview the file is downloaded.

---

## 9. Characters, concepts and lookups

### 9.1 Creating an entity

1. Select the name in the text and press **Guardar** on the selection toolbar, or
   use the inspector panel.
2. Pick the type: **character**, **concept**, **location** or **term**.
3. Add a description.
4. Choose an avatar from the Wikimedia Commons suggestions. The author and the
   licence of the image are shown before you save it.

**Expected result:** the entity appears in the inspector and its occurrences are
marked in the book text with a subtle underline in the accent colour. Hovering or
clicking a mark opens its card.

### 9.2 Dictionary lookup

Select a single word and press **RAE**. The panel shows definitions and
etymology, with Wiktionary as a fallback. Results are cached locally, which also
protects you from the public service's daily limit (about 100 requests per day).
If you have a developer key, paste it in the lookup settings (the field accepts
an `X-API-Key`).

### 9.3 Wikipedia

Select text and press **Wikipedia**, or use the inspector search. The article
opens **inside the reader** in a themed window:

- Navigate between articles without leaving the book.
- Select text inside the article to create a new entity or to **extend** the
  concept you opened it from.
- What gets saved is plain text; the article's own citations and indices are not
  imported.

Both lookups only run when you press the button. Nothing is fetched in the
background.

---

## 10. Sync between your devices (optional)

Sync is **off by default**. With it off, Minerva makes no network requests at all.

### 10.1 What syncs

Books (encrypted file content), reading progress, highlights, notes, entities,
shelves and their assignments. Bookmarks and reading statistics stay on the
device that created them.

### 10.2 Turning it on

1. Open **Sincronización** from the library header.
2. Choose a **master password** and repeat it. It encrypts everything and is
   never stored or sent. There is no password recovery: if you lose it, data
   already synchronised cannot be decrypted.
3. Name this device, for example "Portátil" or "Móvil".
4. Press **Activar sincronización**. The first device shows a **pairing code**
   and a **QR**.

### 10.3 Linking a second device

1. Install Minerva on the other device and open **Sincronización**.
2. Enter the **same master password**.
3. Either type the pairing code or scan the QR with the camera. If the camera is
   unavailable or permission is denied, Minerva tells you to paste the code
   manually.
4. Confirm. The code expires after 120 seconds and regenerates while it is on
   screen; a code that is too old is rejected with a 30-second clock margin.

### 10.4 Day-to-day behaviour

Changes travel automatically: a mutation is grouped for about 250 ms and, if you
keep typing, sent at most 1.2 s later. A live subscription delivers it to the
other device immediately, and failed sends retry with backoff. **Sincronizar
ahora** forces a catch-up, for example after being offline.

### 10.5 Advanced servers

Under **Servidores avanzados** you can replace the default Nostr relays and
Blossom servers, one per line (`wss://…` and `https://…`). The defaults are
public free services. Relays keep events for about seven days; blobs that expire
are re-uploaded between peers when needed.

### 10.6 Linked devices and unpairing

The panel lists devices that have sent a heartbeat, with an estimated connection
state. **Desvincular** sends an order to that device and blocks its new updates on
the devices that receive the order; the target keeps its local library.

For a **lost device**:

1. Gather on a trusted device any changes you want to keep.
2. Use **Olvidar clave en este equipo**.
3. Create a new sync group with a different master password.
4. Link only the devices you trust with the new code.

The old key still opens data the lost device already downloaded, so treat the old
group as compromised.

---

## 11. Backups and restore

### 11.1 Choosing a folder

Open **Respaldo** and choose a folder. Keep it **outside** the application data
directory: that is what makes a copy survive uninstalling the app.

On Android the system folder picker (Storage Access Framework) asks for access.
On Android 11 and later this means granting *all files* access; the panel opens
the right settings screen, checks the result when you come back, and falls back
to an internal folder with a warning if you decline.

### 11.2 What a backup contains

- One **JSON** file with every record.
- `assets/libros` — a copy of each EPUB.
- `assets/portadas` — a copy of each cover.
- `assets/entidades` — a copy of each avatar.

### 11.3 Automatic copies and retention

Every local change —including one received by sync— schedules a copy two seconds
later. The most recent automatic copy is rewritten while it is younger than 12
hours, so you get at most two new files per day:

| Age of the copy | What is kept |
| --- | --- |
| Last 3 days | The newest copy of each half day |
| 4 to 35 days | One copy per day |
| Older than 35 days or beyond 30 copies | Recycled |

**Respaldar ahora** writes a manual copy with the `-manual` suffix. Manual copies
are never recycled; only you can delete them.

### 11.4 Restoring

1. Open **Respaldo** and pick a copy from the list.
2. Press **Restaurar** and confirm.

Restoring **merges**: a record is overwritten only if the backup's copy is newer,
books already present keep their file, and nothing local is deleted. This is
deliberately not a destructive rollback.

### 11.5 Moving to a new computer

Two options, both safe:

- **Backup**: copy the backup folder to the new machine and restore there.
- **Data folder**: close Minerva and copy `$APPDATA/minerva` (see section 13)
  while the app is not running.

---

## 12. Settings

| Section | What it controls |
| --- | --- |
| **Lectura** | Page-turn animation. Typography, margins and line height live inside the book, under the Aa button. |
| **Tema** | Light, sepia, dark, OLED, automatic or custom; the current theme is shown and you can open the selector. |
| **Sincronización** | Opens the sync panel. Sync stays disabled until you activate it. |

Reader changes are remembered and applied to every book you open afterwards.

---

## 13. Where your data lives

| Path | Content |
| --- | --- |
| `$APPDATA/minerva/minerva.db` | SQLite database with every record |
| `$APPDATA/minerva/books/` | Imported EPUB copies |
| `$APPDATA/minerva/covers/` | Extracted covers |
| `$APPDATA/minerva/entities/` | Entity avatars |

`$APPDATA` is `app_data_dir`: `~/.local/share/minerva` on Linux,
`~/Library/Application Support/minerva` on macOS and `%APPDATA%\minerva` on
Windows.

**Uninstalling the app does not delete this folder** on Linux, but a package
manager or a manual cleanup can. Your backup folder is the durable copy.

---

## 14. Keyboard shortcuts

| Key | Action |
| --- | --- |
| `→` / `PageDown` | Next page |
| `←` / `PageUp` | Previous page |
| Space | Next section |
| `F` | Search inside the book |
| `Ctrl/Cmd+F` | Search inside the book (from any state) |
| `Enter` / `Shift+Enter` | Next / previous match while searching |
| `M` | Bookmark the current position |
| `Ctrl/Cmd+B` | Toggle the notebook |
| `Ctrl/Cmd+I` | Toggle the inspector |
| `Esc` | Close a panel, a dialog or the book |

---

## 15. Frequently asked questions

**Does Minerva work offline?**
Yes. Reading, notes, highlights, entities and backups work without a connection.
Only Wikipedia/dictionary lookups and sync need the network, and both are
explicit actions.

**Where are my books stored?**
In `$APPDATA/minerva/books/`, plus the metadata in `minerva.db`. Importing copies
the file; the original file you selected is untouched.

**Can I open DRM-protected books?**
No. Minerva reads standard, DRM-free EPUB 2 and EPUB 3 files.

**Will my notes be lost if I delete a book?**
Deleting a book removes the book and its file copy. Notes and highlights stay in
the database. A backup lets you recover the rest anyway.

**Can I use the same library on two computers?**
Either use sync (encrypted, automatic) or copy the data folder while the app is
closed. Copying while it runs risks an inconsistent SQLite file.

**What happens if I forget the master password?**
There is no recovery. Records already encrypted and uploaded cannot be decrypted
without it. Your **local** library keeps working, because it is not encrypted at
rest; you can enable a new sync group with a new password.

**Does sync send my books to a company?**
It sends encrypted blobs to public Blossom servers and small encrypted events to
public Nostr relays. They only see ciphertext, sizes padded to buckets, and
approximate timing.

**Why does the app ask for the camera?**
Only to scan the pairing QR. If you decline, you can paste the code.

**Why does Android ask for all-files access?**
Only to write backups in the folder you choose. If you decline, backups fall back
to an internal folder.

**Can I export my notes?**
Yes: each notebook tab exports Markdown. The same content is inside the backup
JSON.

**Does it work on iPhone or Windows?**
The packaged builds target Linux x86_64 and Android ARM64. Tauri can build other
desktop targets from source, but those are not exercised by the release scripts.

---

## 16. Troubleshooting

| Symptom | Cause | What to do |
| --- | --- | --- |
| A book does not import | Invalid, corrupted or DRM-protected EPUB | Try another file; the import summary names the failed file. |
| A cover is missing | The book has no cover image | Minerva draws a stamped plate from the title instead. |
| Text looks tiny or huge | Reading size is per-device | Adjust it with the Aa button; the setting follows you between books. |
| Search finds nothing | The text is an image (scanned book) or has unusual encoding | Use the PDF/EPUB source with real text; Minerva searches text, not images. |
| Dictionary lookup fails | Daily limit of the public RAE service | Try later, look the word up in Wikipedia, or configure a developer key. |
| Wikipedia window is empty | No connection or the article name does not exist | Check the connection and try the exact title. |
| Sync does not reach the other device | Wrong password, incompatible version or offline device | Verify the master password on both, check the device list state, press **Sincronizar ahora**. |
| Pairing code rejected | It expired (120 s) | Read the new code on the first device. |
| No backup appears | Folder missing, not writable or permission revoked | Choose the folder again; on Android re-grant access. |
| APK update refuses to install | Different signing key or lower `versionCode` | Export a backup, then uninstall and install the new APK. |
| Reader is blank after an update | A vendored engine guard was lost during maintenance | Reinstall the packaged build; this is a developer issue, see the developer guide. |

---

## 17. Known limits

- **No DRM support.**
- **Bookmarks and reading statistics are local** and do not synchronise.
- **Sync needs the network**; relays retain events for roughly seven days, so a
  device offline for longer relies on on-demand sweeps.
- **Public dictionary limits**: about 100 RAE requests per day without a key.
- **The reading iframe requires `allow-scripts` with `allow-same-origin`**, which
  some browsers warn about in the console; EPUB scripts are removed before
  rendering and the app CSP blocks remote scripts.
- **Two-page spreads need width**: below a wide reading area the reader uses a
  single column.
- **No iOS, Windows or macOS package** is produced by the release scripts.

---

## 18. Related documents

- [README](../README.md) · [README.es.md](../README.es.md)
- [Developer guide (English)](developer-guide.en.md) · [Guía de desarrollo](developer-guide.es.md)
- [Third-party notices](../THIRD-PARTY-NOTICES.md)
- [License](../LICENSE)
