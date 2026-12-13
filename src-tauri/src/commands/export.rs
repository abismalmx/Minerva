// Minerva — exportación del cuaderno a Markdown.
//
// El diálogo de guardado nativo puede elegir rutas fuera de `$APPDATA`,
// donde el plugin fs del frontend no tiene scope; por eso el diálogo y la
// escritura viven en el mismo comando Rust.

use tauri::AppHandle;

/// Abre el diálogo de guardado y escribe el Markdown. `None` si se cancela.
#[tauri::command]
pub async fn export_markdown(
    app: AppHandle,
    default_name: String,
    content: String,
) -> Result<Option<String>, String> {
    let selected = tauri::async_runtime::spawn_blocking(move || {
        use tauri_plugin_dialog::DialogExt;
        app.dialog()
            .file()
            .add_filter("Markdown", &["md"])
            .set_file_name(&default_name)
            .blocking_save_file()
    })
    .await
    .map_err(|e| format!("No se pudo abrir el diálogo de guardado: {e}"))?;

    let Some(selected) = selected else {
        return Ok(None);
    };
    let path = selected
        .into_path()
        .map_err(|e| format!("La ruta elegida no es válida: {e}"))?;
    std::fs::write(&path, content)
        .map_err(|e| format!("No se pudo guardar el archivo: {e}"))?;
    Ok(Some(path.to_string_lossy().into_owned()))
}