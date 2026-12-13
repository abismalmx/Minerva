-- Minerva — migración v5: marcadores y estadísticas de lectura (spec v2).
-- Locales por dispositivo: sin marcas LWW y fuera del journal de sync
-- (D10/D11). El borrado de libro los limpia en cascada.

CREATE TABLE IF NOT EXISTS bookmarks (
  id         TEXT PRIMARY KEY,
  book_id    TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  cfi        TEXT NOT NULL,
  label      TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_bookmarks_book ON bookmarks(book_id);

CREATE TABLE IF NOT EXISTS reading_stats (
  book_id       TEXT PRIMARY KEY REFERENCES books(id) ON DELETE CASCADE,
  total_seconds INTEGER NOT NULL DEFAULT 0,
  daily_seconds TEXT NOT NULL DEFAULT '{}',
  sessions      INTEGER NOT NULL DEFAULT 0,
  last_read_at  TEXT
);
