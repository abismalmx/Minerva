-- Minerva — migración v6: ancla de la ocurrencia concreta de una entidad.
-- El subrayado deja de buscar el nombre por todo el libro: solo se marca
-- el pasaje seleccionado al guardar la entidad.

ALTER TABLE entities ADD COLUMN cfi_anchor TEXT;