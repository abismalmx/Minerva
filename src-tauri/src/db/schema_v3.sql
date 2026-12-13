-- Minerva — migración v3: estanterías para organizar la biblioteca.
-- Un libro pertenece como mucho a una estantería (clave primaria book_id);
-- al borrar la estantería o el libro, la asignación desaparece en cascada.

CREATE TABLE IF NOT EXISTS shelves (
  id         TEXT PRIMARY KEY,
  name       TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS book_shelves (
  book_id  TEXT PRIMARY KEY REFERENCES books(id) ON DELETE CASCADE,
  shelf_id TEXT NOT NULL REFERENCES shelves(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_book_shelves_shelf ON book_shelves(shelf_id);