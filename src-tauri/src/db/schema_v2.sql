-- Minerva — migración v2: capa de estudio (PRD fases 2–4).
-- Atribución de imágenes Wikimedia, alias de entidades, caché de consultas
-- y ajustes locales. Las seis tablas originales no se alteran salvo entities.

ALTER TABLE entities ADD COLUMN image_source_url TEXT;
ALTER TABLE entities ADD COLUMN image_author TEXT;
ALTER TABLE entities ADD COLUMN image_license TEXT;
ALTER TABLE entities ADD COLUMN aliases TEXT;

CREATE TABLE IF NOT EXISTS lookup_cache (
    source TEXT NOT NULL,
    query TEXT NOT NULL,
    lang TEXT NOT NULL DEFAULT 'es',
    response_json TEXT NOT NULL,
    fetched_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (source, query, lang)
);

CREATE TABLE IF NOT EXISTS app_settings (
    key TEXT PRIMARY KEY,
    value TEXT,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_entities_type ON entities(book_id, entity_type);