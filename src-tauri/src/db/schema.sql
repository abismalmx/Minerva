-- Minerva — esquema local (SQLite)
-- Local-first: cada tabla vive exclusivamente en el dispositivo del usuario.
--
-- La integridad referencial (`PRAGMA foreign_keys = ON`) la activa sqlx en
-- cada conexión, de modo que los `ON DELETE CASCADE` son efectivos.

-- 1. Libros importados en la biblioteca
CREATE TABLE IF NOT EXISTS books (
    id TEXT PRIMARY KEY,               -- UUID v4
    title TEXT NOT NULL,
    author TEXT,
    language TEXT DEFAULT 'es',
    description TEXT,
    cover_image_path TEXT,             -- Ruta local en $APPDATA/covers/
    file_path TEXT NOT NULL,           -- Ruta local en $APPDATA/books/
    file_hash TEXT UNIQUE NOT NULL,    -- SHA-256 para evitar duplicados
    file_size_bytes INTEGER NOT NULL,
    total_chapters INTEGER DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    last_opened_at DATETIME
);

-- 2. Progreso de lectura por libro
CREATE TABLE IF NOT EXISTS reading_progress (
    book_id TEXT PRIMARY KEY REFERENCES books(id) ON DELETE CASCADE,
    current_cfi TEXT NOT NULL,
    percentage REAL DEFAULT 0.0,
    chapter_index INTEGER DEFAULT 0,
    chapter_title TEXT,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- 3. Resaltados dentro del texto
CREATE TABLE IF NOT EXISTS highlights (
    id TEXT PRIMARY KEY,
    book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
    cfi_range TEXT NOT NULL,
    text_content TEXT NOT NULL,
    color TEXT DEFAULT 'yellow',       -- 'yellow', 'green', 'blue', 'pink', 'purple'
    chapter_index INTEGER,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- 4. Notas del Cuaderno (vinculadas o independientes del capítulo)
CREATE TABLE IF NOT EXISTS notes (
    id TEXT PRIMARY KEY,
    book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
    chapter_index INTEGER,             -- NULL si es nota general del libro
    chapter_title TEXT,
    cfi_anchor TEXT,                   -- Enlace opcional a punto exacto del libro
    quoted_text TEXT,                  -- Fragmento citado del libro (si aplica)
    content_json TEXT NOT NULL,        -- TipTap JSON document
    content_markdown TEXT NOT NULL,    -- Exportable a Obsidian/Markdown
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- 5. Personajes, Glosario y Conceptos
CREATE TABLE IF NOT EXISTS entities (
    id TEXT PRIMARY KEY,
    book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    entity_type TEXT DEFAULT 'character', -- 'character', 'concept', 'location', 'term'
    avatar_local_path TEXT,               -- Guardado local en $APPDATA/entities/
    description TEXT,
    wiki_url TEXT,
    wiki_summary TEXT,
    rae_definition TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- 6. Estado de sincronización local
CREATE TABLE IF NOT EXISTS sync_meta (
    key TEXT PRIMARY KEY,
    value TEXT,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- Índices de acceso frecuente en la biblioteca y el cuaderno.
CREATE INDEX IF NOT EXISTS idx_books_last_opened_at ON books(last_opened_at DESC);
CREATE INDEX IF NOT EXISTS idx_books_title ON books(title);
CREATE INDEX IF NOT EXISTS idx_highlights_book_id ON highlights(book_id);
CREATE INDEX IF NOT EXISTS idx_highlights_chapter ON highlights(book_id, chapter_index);
CREATE INDEX IF NOT EXISTS idx_notes_book_id ON notes(book_id);
CREATE INDEX IF NOT EXISTS idx_notes_chapter ON notes(book_id, chapter_index);
CREATE INDEX IF NOT EXISTS idx_entities_book_id ON entities(book_id);
CREATE INDEX IF NOT EXISTS idx_entities_name ON entities(book_id, name);
