-- Migración v7: marca LWW del resaltado para sincronizar cambios de color.
ALTER TABLE highlights ADD COLUMN updated_at TEXT;