// Minerva — importación y ciclo de vida de los archivos de libro.
//
// El SQL vive exclusivamente en el frontend (`src/lib/db.ts`); estos comandos
// solo tocan el sistema de archivos: huella SHA-256, copia al almacén local,
// portadas y borrado. Los ids llegan por IPC y se validan antes de construir
// rutas: nunca se confía en una ruta recibida del frontend.

use serde::Serialize;
use sha2::{Digest, Sha256};
use std::fs;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager};

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileFingerprint {
    pub file_hash: String,
    pub file_size_bytes: u64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportedFile {
    pub file_path: String,
    pub file_hash: String,
    pub file_size_bytes: u64,
}

/// Un id solo puede contener caracteres seguros para construir rutas.
pub(crate) fn validate_id(id: &str) -> Result<(), String> {
    if id.is_empty() || id.len() > 64 {
        return Err("Identificador no válido.".into());
    }
    if !id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') {
        return Err("Identificador no válido.".into());
    }
    Ok(())
}

fn sha256_hex(bytes: &[u8]) -> String {
    use std::fmt::Write as _;
    let digest = Sha256::digest(bytes);
    let mut out = String::with_capacity(64);
    for byte in digest {
        let _ = write!(out, "{byte:02x}");
    }
    out
}

fn validate_epub_bytes(bytes: &[u8]) -> Result<(), String> {
    if bytes.len() < 4 || &bytes[..4] != b"PK\x03\x04" {
        return Err("El archivo .epub está corrupto (no es un contenedor ZIP).".into());
    }
    Ok(())
}

fn validate_epub(path: &Path, bytes: &[u8]) -> Result<(), String> {
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_ascii_lowercase());
    if ext.as_deref() != Some("epub") {
        return Err("El archivo no es un .epub.".into());
    }
    validate_epub_bytes(bytes)
}

fn read_source(src_path: &str) -> Result<Vec<u8>, String> {
    let path = PathBuf::from(src_path);
    let bytes = fs::read(&path).map_err(|e| format!("No se pudo leer el archivo: {e}"))?;
    validate_epub(&path, &bytes)?;
    Ok(bytes)
}

fn app_data(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_data_dir()
        .map_err(|e| format!("No se pudo resolver el directorio de datos: {e}"))
}

/// Huella SHA-256 del archivo origen. El frontend la compara con su biblioteca
/// para detectar duplicados antes de copiar nada.
#[tauri::command]
pub fn hash_file(src_path: String) -> Result<FileFingerprint, String> {
    let bytes = read_source(&src_path)?;
    Ok(FileFingerprint {
        file_hash: sha256_hex(&bytes),
        file_size_bytes: bytes.len() as u64,
    })
}

fn import_into(books_dir: &Path, id: &str, bytes: &[u8]) -> Result<ImportedFile, String> {
    validate_id(id)?;
    fs::create_dir_all(books_dir)
        .map_err(|e| format!("No se pudo crear la carpeta de libros: {e}"))?;
    let dest = books_dir.join(format!("{id}.epub"));
    fs::write(&dest, bytes).map_err(|e| format!("No se pudo guardar el libro: {e}"))?;
    Ok(ImportedFile {
        file_path: dest.to_string_lossy().into_owned(),
        file_hash: sha256_hex(bytes),
        file_size_bytes: bytes.len() as u64,
    })
}

/// Copia el `.epub` origen al almacén local bajo el id generado por el frontend.
#[tauri::command]
pub fn import_book(app: AppHandle, src_path: String, id: String) -> Result<ImportedFile, String> {
    let bytes = read_source(&src_path)?;
    import_into(&app_data(&app)?.join("books"), &id, &bytes)
}

/// Android: el selector del sistema entrega un File al WebView (content://),
/// no una ruta que el backend pueda leer; el frontend envía los bytes.
#[tauri::command]
pub fn import_book_bytes(app: AppHandle, id: String, bytes: Vec<u8>) -> Result<ImportedFile, String> {
    validate_epub_bytes(&bytes)?;
    import_into(&app_data(&app)?.join("books"), &id, &bytes)
}

const COVER_EXTENSIONS: [&str; 3] = ["jpg", "png", "webp"];

fn cover_magic_ok(ext: &str, bytes: &[u8]) -> bool {
    match ext {
        "jpg" => bytes.starts_with(&[0xFF, 0xD8]),
        "png" => bytes.starts_with(&[0x89, 0x50, 0x4E, 0x47]),
        "webp" => bytes.len() >= 12 && &bytes[..4] == b"RIFF" && &bytes[8..12] == b"WEBP",
        _ => false,
    }
}

fn save_cover_into(
    covers_dir: &Path,
    book_id: &str,
    bytes: &[u8],
    ext: &str,
) -> Result<String, String> {
    validate_id(book_id)?;
    let ext = ext.to_ascii_lowercase();
    if !COVER_EXTENSIONS.contains(&ext.as_str()) {
        return Err("Formato de portada no admitido (usa jpg, png o webp).".into());
    }
    if bytes.is_empty() || !cover_magic_ok(&ext, bytes) {
        return Err("La imagen de portada está corrupta o no coincide con su formato.".into());
    }
    fs::create_dir_all(covers_dir)
        .map_err(|e| format!("No se pudo crear la carpeta de portadas: {e}"))?;
    let dest = covers_dir.join(format!("{book_id}.{ext}"));
    fs::write(&dest, bytes).map_err(|e| format!("No se pudo guardar la portada: {e}"))?;
    Ok(dest.to_string_lossy().into_owned())
}

/// Guarda la portada extraída del EPUB. Devuelve la ruta local absoluta.
#[tauri::command]
pub fn save_cover(
    app: AppHandle,
    book_id: String,
    bytes: Vec<u8>,
    ext: String,
) -> Result<String, String> {
    save_cover_into(&app_data(&app)?.join("covers"), &book_id, &bytes, &ext)
}

fn remove_if_exists(path: &Path) -> Result<(), String> {
    match fs::remove_file(path) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(format!("No se pudo borrar {}: {e}", path.display())),
    }
}

fn delete_book_files_in(data_dir: &Path, book_id: &str) -> Result<(), String> {
    validate_id(book_id)?;
    remove_if_exists(&data_dir.join("books").join(format!("{book_id}.epub")))?;

    let covers_dir = data_dir.join("covers");
    if covers_dir.is_dir() {
        let entries = fs::read_dir(&covers_dir)
            .map_err(|e| format!("No se pudo leer la carpeta de portadas: {e}"))?;
        for entry in entries {
            let path = entry
                .map_err(|e| format!("No se pudo leer la carpeta de portadas: {e}"))?
                .path();
            if path.file_stem().and_then(|s| s.to_str()) == Some(book_id) {
                remove_if_exists(&path)?;
            }
        }
    }

    let entity_dir = data_dir.join("entities").join(book_id);
    if entity_dir.is_dir() {
        fs::remove_dir_all(&entity_dir)
            .map_err(|e| format!("No se pudieron borrar los avatares del libro: {e}"))?;
    }
    Ok(())
}

/// Borra del disco el epub, la portada y los avatares de un libro.
/// La cascada de filas SQLite la hace el frontend (`deleteBook`).
#[tauri::command]
pub fn delete_book_files(app: AppHandle, book_id: String) -> Result<(), String> {
    delete_book_files_in(&app_data(&app)?, &book_id)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_root(tag: &str) -> PathBuf {
        let nonce = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let root = std::env::temp_dir().join(format!("minerva-test-{tag}-{nonce}"));
        fs::create_dir_all(&root).unwrap();
        root
    }

    const PNG_HEADER: [u8; 8] = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A];

    fn epub_bytes() -> Vec<u8> {
        let mut bytes = b"PK\x03\x04".to_vec();
        bytes.extend_from_slice(b"contenido epub de prueba");
        bytes
    }

    #[test]
    fn sha256_matches_known_vectors() {
        assert_eq!(
            sha256_hex(b""),
            "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
        );
        assert_eq!(
            sha256_hex(b"abc"),
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
    }

    #[test]
    fn validate_epub_checks_extension_and_zip_magic() {
        assert!(validate_epub(Path::new("libro.epub"), &epub_bytes()).is_ok());
        assert!(validate_epub(Path::new("libro.EPUB"), &epub_bytes()).is_ok());
        assert!(validate_epub(Path::new("libro.pdf"), &epub_bytes()).is_err());
        assert!(validate_epub(Path::new("libro.epub"), b"no es zip").is_err());
        assert!(validate_epub(Path::new("libro.epub"), b"PK").is_err());
    }

    #[test]
    fn import_copies_bytes_and_reports_fingerprint() {
        let root = temp_root("import");
        let books = root.join("books");
        let bytes = epub_bytes();

        let result = import_into(&books, "abc-123", &bytes).unwrap();

        assert_eq!(result.file_path, books.join("abc-123.epub").to_string_lossy());
        assert_eq!(result.file_hash, sha256_hex(&bytes));
        assert_eq!(result.file_size_bytes, bytes.len() as u64);
        assert_eq!(fs::read(&result.file_path).unwrap(), bytes);
        fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn import_rejects_unsafe_ids() {
        let root = temp_root("ids");
        let books = root.join("books");
        for id in ["../evil", "a/b", "", "a\\.b", &"x".repeat(65)] {
            assert!(import_into(&books, id, &epub_bytes()).is_err(), "id: {id}");
        }
        assert!(!books.exists() || fs::read_dir(&books).unwrap().count() == 0);
        fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn save_cover_validates_extension_magic_and_id() {
        let root = temp_root("cover");
        let covers = root.join("covers");

        let path = save_cover_into(&covers, "book-1", &PNG_HEADER, "png").unwrap();
        assert!(path.ends_with("book-1.png"));
        assert_eq!(fs::read(&path).unwrap(), PNG_HEADER);

        assert!(save_cover_into(&covers, "book-1", &PNG_HEADER, "gif").is_err());
        assert!(save_cover_into(&covers, "book-1", b"basura", "png").is_err());
        assert!(save_cover_into(&covers, "book-1", &[], "png").is_err());
        assert!(save_cover_into(&covers, "../evil", &PNG_HEADER, "png").is_err());
        fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn delete_removes_only_the_books_files_and_is_idempotent() {
        let root = temp_root("delete");
        let id = "book-9";
        fs::create_dir_all(root.join("books")).unwrap();
        fs::create_dir_all(root.join("covers")).unwrap();
        fs::create_dir_all(root.join("entities").join(id)).unwrap();
        fs::write(root.join("books").join(format!("{id}.epub")), epub_bytes()).unwrap();
        fs::write(root.join("covers").join(format!("{id}.png")), PNG_HEADER).unwrap();
        fs::write(root.join("covers").join("other.png"), PNG_HEADER).unwrap();
        fs::write(root.join("entities").join(id).join("avatar.jpg"), [0xFF, 0xD8]).unwrap();

        delete_book_files_in(&root, id).unwrap();

        assert!(!root.join("books").join(format!("{id}.epub")).exists());
        assert!(!root.join("covers").join(format!("{id}.png")).exists());
        assert!(!root.join("entities").join(id).exists());
        assert!(root.join("covers").join("other.png").exists());

        delete_book_files_in(&root, id).unwrap();
        assert!(delete_book_files_in(&root, "../evil").is_err());
        fs::remove_dir_all(&root).unwrap();
    }
}