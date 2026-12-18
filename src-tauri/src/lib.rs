// Minerva — núcleo de la aplicación de escritorio.
//
// Arquitectura: Tauri v2 (Rust) actúa como backend de confianza. El frontend
// React se comunica con Rust mediante comandos IPC y con los plugins oficiales
// (SQLite, sistema de archivos y diálogos).

pub mod commands;
pub mod db;

use commands::backup::{
    backup_data_dir, backup_delete, backup_list, backup_probe, backup_read,
    backup_restore_file, backup_store_file, backup_suggestions, backup_write,
};
use commands::books::{delete_book_files, hash_file, import_book, import_book_bytes, save_cover};
use commands::clipboard::read_clipboard_image;
use commands::export::export_markdown;
use commands::lookup::{
    fetch_article, lookup_merriam_word, lookup_wikipedia, lookup_word, save_entity_image, search_commons,
};
use commands::storage::{ensure_storage_layout, storage_paths};

/// Conexión lógica a la base de datos local.
///
/// `tauri-plugin-sql` resuelve las rutas relativas de SQLite contra el
/// directorio de configuración de la aplicación, que Minerva fija en
/// `<app_data_dir>` (ver `app.appDirectoriesOverride` en `tauri.conf.json`).
/// El archivo resultante es `<app_data_dir>/minerva.db`.
pub const DB_URL: &str = "sqlite:minerva.db";

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(
            tauri_plugin_sql::Builder::default()
                .add_migrations(DB_URL, db::migrations())
                .build(),
        )
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            ensure_storage_layout(app.handle())?;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            storage_paths,
            hash_file,
            import_book,
            import_book_bytes,
            save_cover,
            delete_book_files,
            read_clipboard_image,
            export_markdown,
            lookup_word,
            lookup_merriam_word,
            lookup_wikipedia,
            fetch_article,
            search_commons,
            save_entity_image,
            backup_suggestions,
            backup_probe,
            backup_list,
            backup_write,
            backup_read,
            backup_delete,
            backup_store_file,
            backup_restore_file,
            backup_data_dir
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
