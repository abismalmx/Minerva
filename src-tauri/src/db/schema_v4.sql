-- Minerva — migración v4: capa de sincronización descentralizada (Fase 5).
--
-- NOTA DE COORDINACIÓN: la spec v2 (PRD_V2_PARIDAD_READEST.md, D10/D11)
-- reservaba el número v4 para bookmarks/reading_stats. La sincronización se
-- ejecutó primero (2026-11-18) y ocupa v4; los bookmarks/stats de v2 deben
-- registrarse como v5.
--
-- Marcas LWW explícitas (ISO-ms en TEXT) para la fusión last-write-wins;
-- outbox persistente con reintentos y tombstones para propagar borrados.

ALTER TABLE books ADD COLUMN updated_at TEXT;
ALTER TABLE shelves ADD COLUMN updated_at TEXT;
ALTER TABLE book_shelves ADD COLUMN updated_at TEXT;

CREATE TABLE IF NOT EXISTS sync_outbox (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    slot_key TEXT UNIQUE NOT NULL,
    kind TEXT NOT NULL,
    record_id TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    next_attempt_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sync_tombstones (
    kind TEXT NOT NULL,
    record_id TEXT NOT NULL,
    book_id TEXT,
    deleted_at TEXT NOT NULL,
    device_id TEXT NOT NULL,
    PRIMARY KEY (kind, record_id)
);

CREATE INDEX IF NOT EXISTS idx_sync_outbox_next ON sync_outbox(next_attempt_at);
CREATE INDEX IF NOT EXISTS idx_sync_tombstones_book ON sync_tombstones(book_id);
