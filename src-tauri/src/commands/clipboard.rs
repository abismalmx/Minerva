use base64::{engine::general_purpose::STANDARD, Engine as _};
#[cfg(any(target_os = "linux", target_os = "windows"))]
use std::process::Command;

const MAX_IMAGE_BYTES: usize = 5 * 1024 * 1024;
#[cfg(target_os = "linux")]
const IMAGE_TYPES: [&str; 4] = ["image/png", "image/jpeg", "image/webp", "image/gif"];
#[cfg(target_os = "windows")]
const PNG_SIGNATURE: [u8; 8] = [0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A];

/// Lee una imagen del portapapeles del escritorio para el botón Pegar del
/// editor. Ctrl+V sigue usando el evento de pegado nativo del WebView.
#[tauri::command]
pub fn read_clipboard_image() -> Option<String> {
    #[cfg(target_os = "linux")]
    {
        read_linux_clipboard_image()
    }
    #[cfg(target_os = "windows")]
    {
        read_windows_clipboard_image()
    }
    #[cfg(not(any(target_os = "linux", target_os = "windows")))]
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

/// Lee la imagen del portapapeles en Windows mediante PowerShell (GetImage a
/// PNG) para no añadir dependencias nativas; se oculta la consola al lanzarlo.
#[cfg(target_os = "windows")]
fn read_windows_clipboard_image() -> Option<String> {
    use std::os::windows::process::CommandExt;

    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    const SCRIPT: &str = r#"Add-Type -AssemblyName System.Windows.Forms; Add-Type -AssemblyName System.Drawing; $img = [System.Windows.Forms.Clipboard]::GetImage(); if ($null -eq $img) { exit 2 }; $ms = New-Object System.IO.MemoryStream; $img.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png); [Console]::Out.Write([Convert]::ToBase64String($ms.ToArray()))"#;

    let output = Command::new("powershell.exe")
        .args(["-NoProfile", "-NonInteractive", "-STA", "-Command", SCRIPT])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .ok()?;
    if !output.status.success() {
        return None;
    }
    let encoded = String::from_utf8(output.stdout).ok()?;
    let encoded = encoded.trim();
    if encoded.is_empty() {
        return None;
    }
    let decoded = STANDARD.decode(encoded).ok()?;
    if decoded.is_empty() || decoded.len() > MAX_IMAGE_BYTES {
        return None;
    }
    if !decoded.starts_with(&PNG_SIGNATURE) {
        return None;
    }
    Some(format!("data:image/png;base64,{encoded}"))
}
