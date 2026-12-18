// Minerva — esquema y migraciones de la base de datos local.
//
// La base de datos vive en `<app_data_dir>/minerva.db` y se crea y migra
// automáticamente la primera vez que el frontend abre la conexión
// `sqlite:minerva.db` (ver `tauri_plugin_sql::Builder::add_migrations`).

use tauri_plugin_sql::{Migration, MigrationKind};

/// Sentencia SQL de la migración inicial (esquema completo del PRD).
const INITIAL_SCHEMA: &str = include_str!("schema.sql");

/// Migración v2: capa de estudio (atribución de imágenes, alias, caché de
/// consultas y ajustes locales). Ver `MINERVA_PRD.md` §5.4.
const STUDY_LAYER: &str = include_str!("schema_v2.sql");

/// Migración v3: estanterías y asignación libro → estantería.
const SHELVES: &str = include_str!("schema_v3.sql");

/// Migración v4: capa de sincronización descentralizada (marcas LWW, outbox
/// y tombstones). La spec v2 reservaba v4 para bookmarks/stats; al ejecutarse
/// antes la sincronización, estos deben registrarse como v5.
const SYNC_LAYER: &str = include_str!("schema_v4.sql");

/// Migración v5: marcadores y estadísticas de lectura locales (spec v2 de
/// paridad Readest). Locales por dispositivo, fuera del journal de sync.
const PARITY_READING: &str = include_str!("schema_v5.sql");

/// Migración v6: ancla CFI de la ocurrencia concreta de una entidad. El
/// subrayado deja de marcar todas las apariciones del nombre en el libro.
const ENTITY_ANCHOR: &str = include_str!("schema_v6.sql");

/// Migración v7: marca LWW del resaltado. Permite sincronizar el cambio de
/// color sin crear un resaltado nuevo.
const HIGHLIGHT_UPDATED: &str = include_str!("schema_v7.sql");

/// Migración v8: etiquetas jerárquicas por libro en subrayados y notas.
const TAGS: &str = include_str!("schema_v8.sql");

/// Migraciones registradas para `DB_URL`.
///
/// `tauri-plugin-sql` delega la aplicación en el migrador de `sqlx`, que
/// registra las migraciones ya ejecutadas en la tabla `_sqlx_migrations`
/// y garantiza que cada una se aplique exactamente una vez.
pub fn migrations() -> Vec<Migration> {
    vec![
        Migration {
            version: 1,
            description: "initial_schema",
            sql: INITIAL_SCHEMA,
            kind: MigrationKind::Up,
        },
        Migration {
            version: 2,
            description: "study_layer",
            sql: STUDY_LAYER,
            kind: MigrationKind::Up,
        },
        Migration {
            version: 3,
            description: "shelves",
            sql: SHELVES,
            kind: MigrationKind::Up,
        },
        Migration {
            version: 4,
            description: "sync_layer",
            sql: SYNC_LAYER,
            kind: MigrationKind::Up,
        },
        Migration {
            version: 5,
            description: "parity_reading",
            sql: PARITY_READING,
            kind: MigrationKind::Up,
        },
        Migration {
            version: 6,
            description: "entity_anchor",
            sql: ENTITY_ANCHOR,
            kind: MigrationKind::Up,
        },
        Migration {
            version: 7,
            description: "highlight_updated_at",
            sql: HIGHLIGHT_UPDATED,
            kind: MigrationKind::Up,
        },
        Migration {
            version: 8,
            description: "tags",
            sql: TAGS,
            kind: MigrationKind::Up,
        },
    ]
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Tablas que el PRD exige en el esquema local.
    const REQUIRED_TABLES: [&str; 6] = [
        "books",
        "reading_progress",
        "highlights",
        "notes",
        "entities",
        "sync_meta",
    ];

    #[test]
    fn schema_defines_every_required_table() {
        for table in REQUIRED_TABLES {
            assert!(
                INITIAL_SCHEMA.contains(&format!("CREATE TABLE IF NOT EXISTS {table}")),
                "el esquema debe definir la tabla `{table}`"
            );
        }
    }

    #[test]
    fn migrations_are_registered_in_order_and_upward_only() {
        let migrations = migrations();

        assert_eq!(migrations.len(), 8);
        assert_eq!(migrations[0].version, 1);
        assert_eq!(migrations[0].description, "initial_schema");
        assert_eq!(migrations[0].sql, INITIAL_SCHEMA);
        assert_eq!(migrations[1].version, 2);
        assert_eq!(migrations[1].description, "study_layer");
        assert_eq!(migrations[1].sql, STUDY_LAYER);
        assert_eq!(migrations[2].version, 3);
        assert_eq!(migrations[2].description, "shelves");
        assert_eq!(migrations[2].sql, SHELVES);
        assert_eq!(migrations[3].version, 4);
        assert_eq!(migrations[3].description, "sync_layer");
        assert_eq!(migrations[3].sql, SYNC_LAYER);
        assert_eq!(migrations[4].version, 5);
        assert_eq!(migrations[4].description, "parity_reading");
        assert_eq!(migrations[4].sql, PARITY_READING);
        assert_eq!(migrations[5].version, 6);
        assert_eq!(migrations[5].description, "entity_anchor");
        assert_eq!(migrations[5].sql, ENTITY_ANCHOR);
        assert_eq!(migrations[6].version, 7);
        assert_eq!(migrations[6].description, "highlight_updated_at");
        assert_eq!(migrations[6].sql, HIGHLIGHT_UPDATED);
        assert_eq!(migrations[7].version, 8);
        assert_eq!(migrations[7].description, "tags");
        assert_eq!(migrations[7].sql, TAGS);
        for migration in &migrations {
            assert!(matches!(migration.kind, MigrationKind::Up));
        }
    }

    #[test]
    fn study_layer_adds_cache_settings_and_entity_attribution() {
        for table in ["lookup_cache", "app_settings"] {
            assert!(
                STUDY_LAYER.contains(&format!("CREATE TABLE IF NOT EXISTS {table}")),
                "la migración v2 debe definir la tabla `{table}`"
            );
        }
        for column in [
            "image_source_url",
            "image_author",
            "image_license",
            "aliases",
        ] {
            assert!(
                STUDY_LAYER.contains(&format!("ALTER TABLE entities ADD COLUMN {column}")),
                "la migración v2 debe añadir entities.{column}"
            );
        }
    }

    #[test]
    fn shelves_migration_defines_library_organization() {
        for table in ["shelves", "book_shelves"] {
            assert!(
                SHELVES.contains(&format!("CREATE TABLE IF NOT EXISTS {table}")),
                "la migración v3 debe definir la tabla `{table}`"
            );
        }
        assert!(
            SHELVES.contains("ON DELETE CASCADE"),
            "las asignaciones deben borrarse en cascada"
        );
    }

    #[test]
    fn sync_migration_defines_outbox_and_tombstones() {
        for table in ["sync_outbox", "sync_tombstones"] {
            assert!(
                SYNC_LAYER.contains(&format!("CREATE TABLE IF NOT EXISTS {table}")),
                "la migración v4 debe definir la tabla `{table}`"
            );
        }
        for column in ["updated_at"] {
            for table in ["books", "shelves", "book_shelves"] {
                assert!(
                    SYNC_LAYER.contains(&format!("ALTER TABLE {table} ADD COLUMN {column}")),
                    "la migración v4 debe añadir {table}.{column}"
                );
            }
        }
        assert!(
            SYNC_LAYER.contains("slot_key TEXT UNIQUE NOT NULL"),
            "el outbox debe coalescer por slot"
        );
    }

    #[test]
    fn parity_migration_defines_bookmarks_and_reading_stats() {
        for table in ["bookmarks", "reading_stats"] {
            assert!(
                PARITY_READING.contains(&format!("CREATE TABLE IF NOT EXISTS {table}")),
                "la migración v5 debe definir la tabla `{table}`"
            );
        }
        assert!(
            PARITY_READING.contains("ON DELETE CASCADE"),
            "marcadores y stats deben borrarse en cascada con el libro"
        );
    }

    #[test]
    fn entity_anchor_migration_adds_cfi_column() {
        assert!(
            ENTITY_ANCHOR.contains("ALTER TABLE entities ADD COLUMN cfi_anchor TEXT"),
            "la migración v6 debe añadir entities.cfi_anchor"
        );
    }

    #[test]
    fn highlight_updated_migration_adds_lww_column() {
        assert!(
            HIGHLIGHT_UPDATED.contains("ALTER TABLE highlights ADD COLUMN updated_at TEXT"),
            "la migración v7 debe añadir highlights.updated_at"
        );
    }

    #[test]
    fn tags_migration_adds_json_columns_to_highlights_and_notes() {
        for table in ["highlights", "notes"] {
            assert!(
                TAGS.contains(&format!(
                    "ALTER TABLE {table} ADD COLUMN tags TEXT NOT NULL DEFAULT '[]'"
                )),
                "la migración v8 debe añadir {table}.tags"
            );
        }
    }

    #[test]
    fn child_tables_cascade_on_book_deletion() {
        for table in ["reading_progress", "highlights", "notes", "entities"] {
            assert!(
                INITIAL_SCHEMA.contains(&format!("CREATE TABLE IF NOT EXISTS {table}")),
                "falta la tabla `{table}`"
            );
        }

        assert!(
            INITIAL_SCHEMA.contains("ON DELETE CASCADE"),
            "las tablas dependientes deben borrarse en cascada"
        );
    }
}
