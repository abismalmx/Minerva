// Minerva — disposición del almacenamiento local.
//
// Todo el contenido de Minerva vive bajo el directorio de datos de la
// aplicación (`$APPDATA` en la terminología de Tauri), lo que garantiza que
// el usuario puede copiar una única carpeta para respaldar toda su
// biblioteca.

use serde::Serialize;
use std::fs;
use std::path::Path;
use tauri::{AppHandle, Manager};

/// Rutas absolutas de los directorios y archivos que usa Minerva.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StoragePaths {
    /// Raíz de datos de la aplicación (`$APPDATA`).
    pub data_dir: String,
    /// Carpeta que contiene las copias locales de los `.epub`.
    pub books_dir: String,
    /// Carpeta que contiene las portadas extraídas.
    pub covers_dir: String,
    /// Carpeta que contiene los avatares de personajes y conceptos.
    pub entities_dir: String,
    /// Archivo de base de datos SQLite local.
    pub database_file: String,
}

/// Resuelve las rutas de almacenamiento a partir del directorio de datos.
fn layout(data_dir: &Path) -> StoragePaths {
    StoragePaths {
        data_dir: data_dir.to_string_lossy().into_owned(),
        books_dir: data_dir.join("books").to_string_lossy().into_owned(),
        covers_dir: data_dir.join("covers").to_string_lossy().into_owned(),
        entities_dir: data_dir.join("entities").to_string_lossy().into_owned(),
        database_file: data_dir.join("minerva.db").to_string_lossy().into_owned(),
    }
}

/// Devuelve al frontend la disposición completa del almacenamiento local.
#[tauri::command]
pub fn storage_paths(app: AppHandle) -> Result<StoragePaths, String> {
    let data_dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("No se pudo resolver el directorio de datos: {e}"))?;

    Ok(layout(&data_dir))
}

/// Crea la estructura de carpetas de la aplicación si aún no existe.
///
/// Se ejecuta en el arranque de Tauri para que el frontend nunca tenga que
/// comprobar la existencia de un directorio antes de escribir.
pub fn ensure_storage_layout(app: &AppHandle) -> Result<(), Box<dyn std::error::Error>> {
    let data_dir = app.path().app_data_dir()?;
    let paths = layout(&data_dir);

    for dir in [
        &data_dir,
        Path::new(&paths.books_dir),
        Path::new(&paths.covers_dir),
        Path::new(&paths.entities_dir),
    ] {
        fs::create_dir_all(dir)?;
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    fn sample_data_dir() -> PathBuf {
        std::env::temp_dir().join("minerva-data")
    }

    #[test]
    fn layout_places_every_artifact_under_the_data_dir() {
        let data_dir = sample_data_dir();
        let paths = layout(&data_dir);

        assert_eq!(Path::new(&paths.data_dir), data_dir.as_path());
        assert_eq!(Path::new(&paths.books_dir), data_dir.join("books").as_path());
        assert_eq!(Path::new(&paths.covers_dir), data_dir.join("covers").as_path());
        assert_eq!(Path::new(&paths.entities_dir), data_dir.join("entities").as_path());
        assert_eq!(
            Path::new(&paths.database_file),
            data_dir.join("minerva.db").as_path()
        );
    }

    #[test]
    fn every_subdirectory_is_nested_inside_the_data_dir() {
        let data_dir = sample_data_dir();
        let paths = layout(&data_dir);

        for path in [
            &paths.books_dir,
            &paths.covers_dir,
            &paths.entities_dir,
            &paths.database_file,
        ] {
            assert!(
                Path::new(path).starts_with(&data_dir),
                "{path} debería estar dentro de {data_dir:?}"
            );
        }
    }
}
