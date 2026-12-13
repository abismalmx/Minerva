-- Migración v8: etiquetas jerárquicas por libro.
-- Se guardan como JSON canónico (`["tema","tema/subtema"]`) dentro del
-- registro, de modo que sync las propaga sin un kind nuevo.

ALTER TABLE highlights ADD COLUMN tags TEXT NOT NULL DEFAULT '[]';
ALTER TABLE notes ADD COLUMN tags TEXT NOT NULL DEFAULT '[]';