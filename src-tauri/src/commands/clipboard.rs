use base64::{engine::general_purpose::STANDARD, Engine as _};
use std::process::Command;

const MAX_IMAGE_BYTES: usize = 5 * 1024 * 1024;
const IMAGE_TYPES: [&str; 4] = ["image/png", "image/jpeg", "image/webp", "image/gif"];

/// Lee una imagen del portapapeles de Linux para el botón Pegar del editor.
/// Ctrl+V sigue usando el evento de pegado nativo del WebView.
#[tauri::command]
pub fn read_clipboard_image() -> Option<String> {
    #[cfg(target_os = "linux")]
    {
        read_linux_clipboard_image()
    }
    #[cfg(not(target_os = "linux"))]
    {
        None
    }
}

#[cfg(target_os = "linux")]
fn read_linux_clipboard_image() -> Option<String> {
    let targets = Command::new("wl-paste")
        .arg("--list-types")
        .output()
        .ok()
        .filter(|output| output.status.success())
        .map(|output| String::from_utf8_lossy(&output.stdout).into_owned())
        .or_else(|| {
            Command::new("xclip")
                .args(["-selection", "clipboard", "-t", "TARGETS", "-o"])
                .output()
                .ok()
                .filter(|output| output.status.success())
                .map(|output| String::from_utf8_lossy(&output.stdout).into_owned())
        })?;

    for mime in IMAGE_TYPES {
        if !targets.lines().any(|target| target.trim() == mime) {
            continue;
        }
        let bytes = Command::new("wl-paste")
            .args(["--no-newline", "--type", mime])
            .output()
            .ok()
            .filter(|output| output.status.success())
            .map(|output| output.stdout)
            .or_else(|| {
                Command::new("xclip")
                    .args(["-selection", "clipboard", "-t", mime, "-o"])
                    .output()
                    .ok()
                    .filter(|output| output.status.success())
                    .map(|output| output.stdout)
            })?;
        if bytes.is_empty() || bytes.len() > MAX_IMAGE_BYTES {
            return None;
        }
        return Some(format!("data:{mime};base64,{}", STANDARD.encode(bytes)));
    }
    None
}
