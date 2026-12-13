// Minerva — respaldo automático de la biblioteca completa.
//
// Las copias deben sobrevivir a una desinstalación, así que viven fuera del
// directorio de datos de la aplicación y la carpeta la elige el usuario:
// selector nativo en escritorio y lista de carpetas del dispositivo en
// Android (el picker de Android solo devuelve archivos, no carpetas).
//
// Cada copia es un JSON con todos los registros (libros, notas, resaltados,
// entidades, progreso, estanterías, marcadores y estadísticas) más los `.epub`
// y las imágenes, que se guardan una sola vez por nombre en `assets/`.
//
// Los comandos no guardan estado: la ruta elegida llega desde el frontend,
// que la persiste en `app_settings`.

use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;
use tauri::{AppHandle, Manager};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupLocation {
    /// Carpeta raíz de los respaldos.
    pub root: String,
    /// `true` si la carpeta sobrevive a desinstalar la aplicación.
    pub persistent: bool,
    /// `true` si se puede escribir de verdad en ella ahora mismo.
    pub writable: bool,
    /// Nombre corto para la lista de opciones.
    pub label: String,
    /// Explicación legible de la ubicación elegida (o de su ausencia).
    pub detail: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupEntry {
    pub name: String,
    pub path: String,
    pub bytes: u64,
    pub modified_ms: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupListing {
    pub root: String,
    pub persistent: bool,
    pub detail: Option<String>,
    pub snapshots: Vec<BackupEntry>,
    pub asset_count: u64,
    pub asset_bytes: u64,
}

/// Escribe y borra un archivo de prueba: no deja rastro ni crea carpetas.
fn test_write(dir: &Path) -> bool {
    let probe = dir.join(".escritura-minerva");
    match fs::write(&probe, b"ok") {
        Ok(()) => {
            let _ = fs::remove_file(&probe);
            true
        }
        Err(_) => false,
    }
}

/// Comprueba si un directorio se puede escribir sin crearlo todavía: una
/// carpeta que aún no existe se valida contra su ancestro más cercano.
fn writable(dir: &Path) -> bool {
    if dir.exists() {
        return test_write(dir);
    }
    let mut ancestor = dir.parent();
    while let Some(path) = ancestor {
        if path.exists() {
            return test_write(path);
        }
        ancestor = path.parent();
    }
    false
}

fn data_dir(app: &AppHandle) -> Option<PathBuf> {
    app.path().app_data_dir().ok()
}

/// Un respaldo deja de servir si cae dentro de los datos de la app.
fn is_persistent(app: &AppHandle, dir: &Path) -> bool {
    match data_dir(app) {
        Some(data) => !dir.starts_with(&data),
        None => true,
    }
}

fn location_for(app: &AppHandle, dir: &Path, label: &str, detail: Option<String>) -> BackupLocation {
    BackupLocation {
        root: dir.to_string_lossy().into_owned(),
        persistent: is_persistent(app, dir),
        writable: writable(dir),
        label: label.to_string(),
        detail,
    }
}

/// Carpetas candidatas del dispositivo, de la más duradera a la menos.
fn candidates(app: &AppHandle) -> Vec<BackupLocation> {
    let mut out: Vec<BackupLocation> = Vec::new();

    #[cfg(target_os = "android")]
    {
        let external = std::env::var("EXTERNAL_STORAGE")
            .unwrap_or_else(|_| "/storage/emulated/0".to_string());
        let base = PathBuf::from(external);
        out.push(location_for(
            app,
            &base.join("Minerva").join("Respaldos"),
            "Minerva",
            Some("Almacenamiento interno del dispositivo".to_string()),
        ));
        out.push(location_for(
            app,
            &base.join("Documents").join("Minerva").join("Respaldos"),
            "Documentos",
            Some("Carpeta Documentos del dispositivo".to_string()),
        ));
        out.push(location_for(
            app,
            &base.join("Download").join("Minerva").join("Respaldos"),
            "Descargas",
            Some("Carpeta Descargas del dispositivo".to_string()),
        ));
    }

    #[cfg(not(target_os = "android"))]
    {
        if let Ok(dir) = app.path().document_dir() {
            out.push(location_for(
                app,
                &dir.join("Minerva").join("Respaldos"),
                "Documentos",
                Some("Documentos del equipo".to_string()),
            ));
        }
        if let Ok(dir) = app.path().home_dir() {
            out.push(location_for(
                app,
                &dir.join("Minerva").join("Respaldos"),
                "Carpeta personal",
                Some("Carpeta personal del usuario".to_string()),
            ));
        }
    }

    if let Some(dir) = data_dir(app) {
        out.push(location_for(
            app,
            &dir.join("backups"),
            "Interna",
            Some("Carpeta interna de Minerva · se pierde al desinstalar".to_string()),
        ));
    }

    out
}

/// Resuelve la raíz: la elegida por el usuario o, si no hay, la primera
/// candidata escribible.
fn resolve(app: &AppHandle, root: Option<String>) -> Result<PathBuf, String> {
    if let Some(root) = root {
        let trimmed = root.trim();
        if !trimmed.is_empty() {
            let dir = PathBuf::from(trimmed);
            if dir.is_absolute() && writable(&dir) {
                return Ok(dir);
            }
            return Err(format!(
                "No se puede escribir en «{trimmed}». Elige otra carpeta en el respaldo."
            ));
        }
    }
    candidates(app)
        .into_iter()
        .find(|candidate| candidate.writable)
        .map(|candidate| PathBuf::from(candidate.root))
        .ok_or_else(|| "No hay ninguna carpeta escribible para los respaldos.".to_string())
}

fn snapshots_dir(root: &Path) -> PathBuf {
    root.join("copias")
}

fn assets_dir(root: &Path) -> PathBuf {
    root.join("assets")
}

fn kind_dir(kind: &str) -> Result<&'static str, String> {
    match kind {
        "books" => Ok("libros"),
        "covers" => Ok("portadas"),
        "entities" => Ok("entidades"),
        other => Err(format!("Tipo de archivo desconocido: {other}")),
    }
}

/// Un nombre de archivo válido: sin rutas, sin `..`, con longitud razonable.
fn valid_name(name: &str) -> Result<(), String> {
    if name.is_empty() || name.len() > 140 {
        return Err("Nombre de respaldo no válido.".to_string());
    }
    if name.contains('/') || name.contains('\\') || name.contains("..") {
        return Err("Nombre de respaldo no válido.".to_string());
    }
    Ok(())
}

fn entry_for(path: &Path) -> Option<BackupEntry> {
    let meta = fs::metadata(path).ok()?;
    let modified_ms = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0);
    Some(BackupEntry {
        name: path.file_name()?.to_string_lossy().into_owned(),
        path: path.to_string_lossy().into_owned(),
        bytes: meta.len(),
        modified_ms,
    })
}

fn list_snapshots(root: &Path) -> Vec<BackupEntry> {
    let dir = snapshots_dir(root);
    let mut out: Vec<BackupEntry> = fs::read_dir(&dir)
        .map(|entries| {
            entries
                .flatten()
                .map(|entry| entry.path())
                .filter(|path| path.extension().map(|ext| ext == "json").unwrap_or(false))
                .filter_map(|path| entry_for(&path))
                .collect()
        })
        .unwrap_or_default();
    out.sort_by(|a, b| b.name.cmp(&a.name));
    out
}

fn asset_totals(root: &Path) -> (u64, u64) {
    let mut count = 0u64;
    let mut bytes = 0u64;
    let base = assets_dir(root);
    for kind in ["libros", "portadas", "entidades"] {
        let dir = base.join(kind);
        let Ok(entries) = fs::read_dir(&dir) else { continue };
        for entry in entries.flatten() {
            let Ok(meta) = entry.metadata() else { continue };
            if meta.is_file() {
                count += 1;
                bytes += meta.len();
            }
        }
    }
    (count, bytes)
}

/// Carpetas ofrecidas al usuario para guardar el respaldo.
#[tauri::command]
pub fn backup_suggestions(app: AppHandle) -> Vec<BackupLocation> {
    candidates(&app)
}

/// Comprueba una carpeta concreta (la que elija el usuario).
#[tauri::command]
pub fn backup_probe(app: AppHandle, root: String) -> BackupLocation {
    let dir = PathBuf::from(root.trim());
    location_for(&app, &dir, "Elegida", Some("Carpeta elegida por ti".to_string()))
}

/// Copias disponibles, de la más reciente a la más antigua.
#[tauri::command]
pub fn backup_list(app: AppHandle, root: Option<String>) -> Result<BackupListing, String> {
    let dir = resolve(&app, root)?;
    let (asset_count, asset_bytes) = asset_totals(&dir);
    Ok(BackupListing {
        root: dir.to_string_lossy().into_owned(),
        persistent: is_persistent(&app, &dir),
        detail: Some("Carpeta de respaldos".to_string()),
        snapshots: list_snapshots(&dir),
        asset_count,
        asset_bytes,
    })
}

/// Escribe una copia. La retención escalonada (unas treinta copias al mes) la
/// aplica el frontend con `pruneAutomatic`, que es donde vive la política.
#[tauri::command]
pub fn backup_write(
    app: AppHandle,
    root: Option<String>,
    name: String,
    content: String,
) -> Result<BackupEntry, String> {
    let mut file = name.clone();
    if !file.ends_with(".json") {
        file.push_str(".json");
    }
    valid_name(&file)?;

    let dir = resolve(&app, root)?;
    let snapshots = snapshots_dir(&dir);
    fs::create_dir_all(&snapshots)
        .map_err(|e| format!("No se pudo crear la carpeta de copias: {e}"))?;

    // Escritura atómica: un corte a mitad no deja una copia corrupta.
    let target = snapshots.join(&file);
    let temp = snapshots.join(format!("{file}.tmp"));
    fs::write(&temp, content.as_bytes())
        .map_err(|e| format!("No se pudo escribir la copia: {e}"))?;
    fs::rename(&temp, &target).map_err(|e| format!("No se pudo cerrar la copia: {e}"))?;

    entry_for(&target).ok_or_else(|| "La copia se escribió pero no se pudo leer.".to_string())
}

/// Contenido de una copia concreta (para restaurar).
#[tauri::command]
pub fn backup_read(
    app: AppHandle,
    root: Option<String>,
    name: String,
) -> Result<String, String> {
    let file = if name.ends_with(".json") { name } else { format!("{name}.json") };
    valid_name(&file)?;
    let dir = resolve(&app, root)?;
    let path = snapshots_dir(&dir).join(&file);
    fs::read_to_string(&path).map_err(|e| format!("No se pudo leer la copia: {e}"))
}

/// Borra una copia concreta.
#[tauri::command]
pub fn backup_delete(
    app: AppHandle,
    root: Option<String>,
    name: String,
) -> Result<(), String> {
    let file = if name.ends_with(".json") { name } else { format!("{name}.json") };
    valid_name(&file)?;
    let dir = resolve(&app, root)?;
    let path = snapshots_dir(&dir).join(&file);
    fs::remove_file(&path).map_err(|e| format!("No se pudo borrar la copia: {e}"))
}

/// Copia un archivo al almacén de respaldos (una vez por nombre y tipo).
#[tauri::command]
pub fn backup_store_file(
    app: AppHandle,
    root: Option<String>,
    kind: String,
    name: String,
    src: String,
) -> Result<u64, String> {
    valid_name(&name)?;
    let folder = kind_dir(&kind)?;
    let dir = resolve(&app, root)?.join("assets").join(folder);
    fs::create_dir_all(&dir).map_err(|e| format!("No se pudo crear el almacén: {e}"))?;
    let target = dir.join(&name);

    if let (Ok(existing), Ok(source)) = (fs::metadata(&target), fs::metadata(&src)) {
        if existing.len() == source.len() {
            return Ok(existing.len());
        }
    }

    fs::copy(&src, &target)
        .map_err(|e| format!("No se pudo copiar el archivo al respaldo: {e}"))?;
    Ok(fs::metadata(&target).map(|m| m.len()).unwrap_or(0))
}

/// Devuelve un archivo del almacén de respaldos a su ruta de trabajo.
#[tauri::command]
pub fn backup_restore_file(
    app: AppHandle,
    root: Option<String>,
    kind: String,
    name: String,
    dest: String,
) -> Result<String, String> {
    valid_name(&name)?;
    let folder = kind_dir(&kind)?;
    let source = resolve(&app, root)?.join("assets").join(folder).join(&name);
    if !source.exists() {
        return Err(format!("El respaldo no contiene {name}."));
    }
    if let Some(parent) = Path::new(&dest).parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("No se pudo preparar el destino: {e}"))?;
    }
    fs::copy(&source, &dest).map_err(|e| format!("No se pudo restaurar el archivo: {e}"))?;
    Ok(dest)
}

/// Directorio de datos de la aplicación (para completar rutas de restauración).
#[tauri::command]
pub fn backup_data_dir(app: AppHandle) -> Result<String, String> {
    data_dir(&app)
        .map(|dir| dir.to_string_lossy().into_owned())
        .ok_or_else(|| "No se pudo resolver el directorio de datos.".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_with_separators_are_rejected() {
        assert!(valid_name("respaldo-20260101-101010.json").is_ok());
        assert!(valid_name("../fuera.json").is_err());
        assert!(valid_name("a/b.json").is_err());
        assert!(valid_name("").is_err());
    }

    #[test]
    fn each_kind_maps_to_its_own_folder() {
        assert_eq!(kind_dir("books").unwrap(), "libros");
        assert_eq!(kind_dir("covers").unwrap(), "portadas");
        assert_eq!(kind_dir("entities").unwrap(), "entidades");
        assert!(kind_dir("otro").is_err());
    }
}