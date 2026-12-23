// Minerva — consultas externas bajo demanda (RAE, Wikipedia, Commons).
//
// Red pura: sin base de datos (la caché la orquesta el frontend vía db.ts).
// Cada consulta nace de un clic explícito del usuario; nada automático.
// reqwest con rustls para no depender del OpenSSL del sistema.

use serde::Serialize;
use serde_json::Value;
use std::time::Duration;
use tauri::{AppHandle, Manager};

const USER_AGENT: &str = "Minerva/0.1 (lector EPUB local-first; sin telemetría)";
const TIMEOUT: Duration = Duration::from_secs(15);

fn client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .user_agent(USER_AGENT)
        .timeout(TIMEOUT)
        .build()
        .map_err(|e| format!("No se pudo iniciar el cliente de red: {e}"))
}

async fn get_json(url: &str) -> Result<Value, String> {
    get_json_with_key(url, None).await
}

async fn get_json_with_key(url: &str, api_key: Option<&str>) -> Result<Value, String> {
    let mut request = client()?.get(url);
    if let Some(key) = api_key.filter(|key| !key.trim().is_empty()) {
        request = request.header("X-API-Key", key.trim());
    }
    let response = request
        .send()
        .await
        .map_err(|e| format!("Sin conexión o servicio no disponible: {e}"))?;
    let status = response.status();
    let body: Value = response
        .json()
        .await
        .map_err(|e| format!("Respuesta no válida del servicio: {e}"))?;
    if status == reqwest::StatusCode::TOO_MANY_REQUESTS {
        let retry = body
            .get("retry_after")
            .and_then(Value::as_u64)
            .unwrap_or(60);
        return Err(format!("RATE_LIMIT:{retry}"));
    }
    if status == reqwest::StatusCode::NOT_FOUND {
        return Err(format!("NOT_FOUND:{}", body));
    }
    if !status.is_success() {
        return Err(format!("El servicio respondió {status}."));
    }
    Ok(body)
}

// ── RAE ──────────────────────────────────────────────────────────────────

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WordSense {
    pub description: String,
    pub category_labels: Vec<String>,
    pub examples: Vec<String>,
    pub synonyms: Vec<String>,
    pub fields: Vec<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WordMeaning {
    pub origin: Option<String>,
    pub senses: Vec<WordSense>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WordLookup {
    pub word: String,
    pub source: String,
    pub meanings: Vec<WordMeaning>,
    pub suggestions: Vec<String>,
}

fn strings(value: Option<&Value>) -> Vec<String> {
    value
        .and_then(Value::as_array)
        .map(|list| {
            list.iter()
                .filter_map(Value::as_str)
                .map(str::to_owned)
                .collect()
        })
        .unwrap_or_default()
}

fn normalize_rae(word: &str, body: &Value) -> WordLookup {
    let meanings = body
        .pointer("/data/meanings")
        .and_then(Value::as_array)
        .map(|list| {
            list.iter()
                .map(|meaning| WordMeaning {
                    origin: meaning
                        .pointer("/origin/raw")
                        .and_then(Value::as_str)
                        .map(str::to_owned),
                    senses: meaning
                        .get("senses")
                        .and_then(Value::as_array)
                        .map(|senses| {
                            senses
                                .iter()
                                .map(|sense| WordSense {
                                    description: sense
                                        .get("description")
                                        .and_then(Value::as_str)
                                        .unwrap_or("")
                                        .to_owned(),
                                    category_labels: strings(sense.get("category_labels")),
                                    examples: strings(sense.get("examples")),
                                    synonyms: strings(sense.get("synonyms")),
                                    fields: strings(sense.get("fields")),
                                })
                                .collect()
                        })
                        .unwrap_or_default(),
                })
                .collect()
        })
        .unwrap_or_default();
    WordLookup {
        word: word.to_owned(),
        source: "rae".into(),
        meanings,
        suggestions: Vec::new(),
    }
}

fn normalize_wiktionary(word: &str, body: &Value) -> WordLookup {
    let extract = body
        .get("extract")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_owned();
    WordLookup {
        word: word.to_owned(),
        source: "wiktionary".into(),
        meanings: vec![WordMeaning {
            origin: None,
            senses: vec![WordSense {
                description: extract,
                category_labels: Vec::new(),
                examples: Vec::new(),
                synonyms: Vec::new(),
                fields: Vec::new(),
            }],
        }],
        suggestions: Vec::new(),
    }
}

/// Definición de una palabra: RAE primero; si no existe, sugerencias; si el
/// servicio limita o falla, respaldo en Wikcionario. La clave Developer
/// opcional sube la cuota gratuita (100/día → 5.000/día).
#[tauri::command]
pub async fn lookup_word(word: String, api_key: Option<String>) -> Result<WordLookup, String> {
    let trimmed = word.trim().to_lowercase();
    if trimmed.is_empty() {
        return Err("La consulta está vacía.".into());
    }
    let encoded = percent_encoding::utf8_percent_encode(
        &trimmed,
        percent_encoding::NON_ALPHANUMERIC,
    )
    .to_string();
    let url = format!("https://rae-api.com/api/words/{encoded}");

    match get_json_with_key(&url, api_key.as_deref()).await {
        Ok(body) => Ok(normalize_rae(&trimmed, &body)),
        Err(message) if message.starts_with("NOT_FOUND:") => {
            let body: Value = serde_json::from_str(message.trim_start_matches("NOT_FOUND:"))
                .unwrap_or(Value::Null);
            Ok(WordLookup {
                word: trimmed,
                source: "rae".into(),
                meanings: Vec::new(),
                suggestions: strings(body.get("suggestions")),
            })
        }
        Err(message) => {
            let fallback = format!(
                "https://es.wiktionary.org/api/rest_v1/page/summary/{encoded}"
            );
            match get_json(&fallback).await {
                Ok(body) => Ok(normalize_wiktionary(&trimmed, &body)),
                Err(fallback_error) => Err(if fallback_error.starts_with("RATE_LIMIT:") {
                    fallback_error
                } else {
                    format!("{message} · Respaldo Wikcionario: {fallback_error}")
                }),
            }
        }
    }
}

/// Definiciones del Collegiate Dictionary de Merriam-Webster. Su API requiere
/// una clave personal configurada por el usuario y se llama solo al solicitar
/// la consulta desde la barra del lector.
#[tauri::command]
pub async fn lookup_merriam_word(word: String, api_key: String) -> Result<WordLookup, String> {
    let trimmed = word.trim().to_lowercase();
    let key = api_key.trim();
    if trimmed.is_empty() {
        return Err("La consulta está vacía.".into());
    }
    if key.is_empty() {
        return Err("MERRIAM_API_KEY_REQUIRED".into());
    }
    let encoded_word = percent_encoding::utf8_percent_encode(
        &trimmed,
        percent_encoding::NON_ALPHANUMERIC,
    );
    let encoded_key = percent_encoding::utf8_percent_encode(
        key,
        percent_encoding::NON_ALPHANUMERIC,
    );
    let url = format!(
        "https://www.dictionaryapi.com/api/v3/references/collegiate/json/{encoded_word}?key={encoded_key}"
    );
    let response = client()?
        .get(&url)
        .send()
        .await
        .map_err(|e| format!("Sin conexión o servicio no disponible: {e}"))?;
    let status = response.status();
    let body: Value = response
        .json()
        .await
        .map_err(|e| format!("Respuesta no válida de Merriam-Webster: {e}"))?;
    if status == reqwest::StatusCode::UNAUTHORIZED || status == reqwest::StatusCode::FORBIDDEN {
        return Err("La clave API de Merriam-Webster no es válida.".into());
    }
    if status == reqwest::StatusCode::TOO_MANY_REQUESTS {
        return Err("Merriam-Webster alcanzó el límite de consultas de esta clave.".into());
    }
    if !status.is_success() {
        return Err(format!("Merriam-Webster respondió {status}."));
    }

    let entries = body.as_array().cloned().unwrap_or_default();
    let suggestions = entries
        .iter()
        .filter_map(Value::as_str)
        .map(str::to_owned)
        .collect();
    let meanings = entries
        .iter()
        .filter(|entry| entry.is_object())
        .filter_map(|entry| {
            let senses: Vec<WordSense> = entry
                .get("shortdef")
                .and_then(Value::as_array)
                .into_iter()
                .flatten()
                .filter_map(Value::as_str)
                .map(|description| WordSense {
                    description: description.to_owned(),
                    category_labels: entry
                        .get("fl")
                        .and_then(Value::as_str)
                        .map(|label| vec![label.to_owned()])
                        .unwrap_or_default(),
                    examples: Vec::new(),
                    synonyms: Vec::new(),
                    fields: Vec::new(),
                })
                .collect();
            (!senses.is_empty()).then_some(WordMeaning { origin: None, senses })
        })
        .collect();

    Ok(WordLookup {
        word: trimmed,
        source: "merriam-webster".into(),
        meanings,
        suggestions,
    })
}

// ── Wikipedia ────────────────────────────────────────────────────────────

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WikiCandidate {
    pub title: String,
    pub description: Option<String>,
    pub thumbnail_url: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WikiLookup {
    pub kind: String,
    pub title: String,
    pub description: Option<String>,
    pub extract: Option<String>,
    pub thumbnail_url: Option<String>,
    pub page_url: Option<String>,
    pub candidates: Vec<WikiCandidate>,
}

fn wiki_candidate(page: &Value) -> WikiCandidate {
    WikiCandidate {
        title: page
            .get("title")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_owned(),
        description: page
            .get("description")
            .and_then(Value::as_str)
            .map(str::to_owned),
        thumbnail_url: page
            .pointer("/thumbnail/source")
            .and_then(Value::as_str)
            .map(str::to_owned),
    }
}

fn normalize_summary(query: &str, body: &Value) -> WikiLookup {
    let kind = body.get("type").and_then(Value::as_str).unwrap_or("standard");
    WikiLookup {
        kind: if kind == "disambiguation" {
            "disambiguation".into()
        } else {
            "summary".into()
        },
        title: body
            .get("title")
            .and_then(Value::as_str)
            .unwrap_or(query)
            .to_owned(),
        description: body
            .get("description")
            .and_then(Value::as_str)
            .map(str::to_owned),
        extract: body
            .get("extract")
            .and_then(Value::as_str)
            .map(str::to_owned),
        thumbnail_url: body
            .pointer("/thumbnail/source")
            .and_then(Value::as_str)
            .map(str::to_owned),
        page_url: body
            .pointer("/content_urls/desktop/page")
            .and_then(Value::as_str)
            .map(str::to_owned),
        candidates: Vec::new(),
    }
}

async fn wiki_candidates(query: &str, lang: &str) -> Result<Vec<WikiCandidate>, String> {
    let encoded =
        percent_encoding::utf8_percent_encode(query, percent_encoding::NON_ALPHANUMERIC)
            .to_string();
    let url = format!(
        "https://{lang}.wikipedia.org/w/rest.php/v1/search/title?q={encoded}&limit=8"
    );
    let body = get_json(&url).await?;
    Ok(body
        .get("pages")
        .and_then(Value::as_array)
        .map(|pages| pages.iter().map(wiki_candidate).collect())
        .unwrap_or_default())
}

/// Resumen de Wikipedia; desambiguación o inexistencia → candidatos.
#[tauri::command]
pub async fn lookup_wikipedia(query: String, lang: String) -> Result<WikiLookup, String> {
    let trimmed = query.trim();
    if trimmed.is_empty() {
        return Err("La consulta está vacía.".into());
    }
    let lang = if lang.trim().is_empty() { "es" } else { lang.trim() };
    let encoded =
        percent_encoding::utf8_percent_encode(trimmed, percent_encoding::NON_ALPHANUMERIC)
            .to_string();
    let url = format!("https://{lang}.wikipedia.org/api/rest_v1/page/summary/{encoded}");

    match get_json(&url).await {
        Ok(body) => {
            let summary = normalize_summary(trimmed, &body);
            if summary.kind == "disambiguation" {
                let candidates = wiki_candidates(trimmed, lang).await.unwrap_or_default();
                return Ok(WikiLookup {
                    kind: "candidates".into(),
                    candidates,
                    ..summary
                });
            }
            Ok(summary)
        }
        Err(message) if message.starts_with("NOT_FOUND:") => {
            let candidates = wiki_candidates(trimmed, lang).await?;
            Ok(WikiLookup {
                kind: "candidates".into(),
                title: trimmed.to_owned(),
                description: None,
                extract: None,
                thumbnail_url: None,
                page_url: None,
                candidates,
            })
        }
        Err(message) => Err(message),
    }
}

/// HTML del artículo de Wikipedia para la ventana de lectura interna.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ArticleHtml {
    pub title: String,
    pub html: String,
}

#[tauri::command]
pub async fn fetch_article(title: String, lang: String) -> Result<ArticleHtml, String> {
    let trimmed = title.trim();
    if trimmed.is_empty() {
        return Err("El título del artículo está vacío.".into());
    }
    let lang = if lang.trim().is_empty() { "es" } else { lang.trim() };
    if !lang.chars().all(|c| c.is_ascii_alphabetic() || c == '-') {
        return Err("Idioma no válido.".into());
    }
    let encoded =
        percent_encoding::utf8_percent_encode(trimmed, percent_encoding::NON_ALPHANUMERIC)
            .to_string();
    let url = format!(
        "https://{lang}.wikipedia.org/w/api.php?action=parse&page={encoded}&prop=text|displaytitle&format=json&formatversion=2"
    );
    let body = get_json(&url).await?;
    let parse = body
        .get("parse")
        .ok_or_else(|| "Wikipedia no devolvió el artículo.".to_string())?;
    let html = parse
        .get("text")
        .and_then(|v| v.as_str())
        .ok_or_else(|| "Wikipedia no devolvió el contenido.".to_string())?;
    let display = parse
        .get("displaytitle")
        .and_then(|v| v.as_str())
        .unwrap_or(trimmed);
    Ok(ArticleHtml {
        title: strip_html(display),
        html: html.to_owned(),
    })
}

// ── Commons (imágenes con atribución) ────────────────────────────────────

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImageCandidate {
    pub url: String,
    pub thumb_url: Option<String>,
    pub title: String,
    pub author: Option<String>,
    pub license: Option<String>,
    pub source_url: String,
}

fn strip_html(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    let mut inside = false;
    for ch in raw.chars() {
        match ch {
            '<' => inside = true,
            '>' => inside = false,
            _ if !inside => out.push(ch),
            _ => {}
        }
    }
    out.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// Candidatos de imagen para entidades (Wikipedia, web y Wikimedia Commons).
#[tauri::command]
pub async fn search_commons(query: String) -> Result<Vec<ImageCandidate>, String> {
    let trimmed = query.trim();
    if trimmed.is_empty() {
        return Err("La consulta está vacía.".into());
    }
    let encoded =
        percent_encoding::utf8_percent_encode(trimmed, percent_encoding::NON_ALPHANUMERIC)
            .to_string();

    let mut candidates: Vec<ImageCandidate> = Vec::new();

    // 1. Wikipedia Page Images API: imágenes autoritativas y retratos de entidades/conceptos
    let wiki_url = format!(
        "https://es.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch={encoded}&gsrlimit=8&prop=pageimages|description|info&piprop=thumbnail|original&pithumbsize=400&inprop=url&format=json"
    );
    if let Ok(body) = get_json(&wiki_url).await {
        if let Some(pages) = body.pointer("/query/pages").and_then(Value::as_object) {
            for page in pages.values() {
                let thumb = page.pointer("/thumbnail/source").and_then(Value::as_str);
                let orig = page.pointer("/original/source").and_then(Value::as_str);
                if let Some(img_url) = orig.or(thumb) {
                    let title = page
                        .get("title")
                        .and_then(Value::as_str)
                        .unwrap_or(trimmed)
                        .to_owned();
                    let author = page
                        .get("description")
                        .and_then(Value::as_str)
                        .map(str::to_owned)
                        .or_else(|| Some("Wikipedia".to_owned()));
                    let source_url = page
                        .get("fullurl")
                        .and_then(Value::as_str)
                        .unwrap_or("https://es.wikipedia.org")
                        .to_owned();

                    candidates.push(ImageCandidate {
                        url: img_url.to_owned(),
                        thumb_url: thumb.map(str::to_owned).or_else(|| Some(img_url.to_owned())),
                        title,
                        author,
                        license: Some("Wikimedia CC".into()),
                        source_url,
                    });
                }
            }
        }
    }

    // 2. Búsqueda web de imágenes (Bing Web Images) para personajes y temas contemporáneos
    let bing_url = format!("https://www.bing.com/images/search?q={encoded}&form=HDRSC2");
    if let Ok(client) = client() {
        if let Ok(res) = client
            .get(&bing_url)
            .header("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36")
            .send()
            .await
        {
            if let Ok(html) = res.text().await {
                // Desescapar para procesar limpiamente murl y turl
                let unescaped = html
                    .replace("&quot;", "\"")
                    .replace("&amp;", "&")
                    .replace("&#39;", "'");

                let mut pos = 0;
                let pattern = "\"murl\":\"";
                while let Some(idx) = unescaped[pos..].find(pattern) {
                    let start = pos + idx + pattern.len();
                    if let Some(end) = unescaped[start..].find('"') {
                        let murl = &unescaped[start..start + end];
                        // Extraer turl (miniatura ligera de Bing ~15KB) para no agotar la memoria GPU en móviles
                        let chunk = &unescaped[start + end..std::cmp::min(unescaped.len(), start + end + 600)];
                        let turl = if let Some(t_idx) = chunk.find("\"turl\":\"") {
                            let t_start = t_idx + "\"turl\":\"".len();
                            chunk[t_start..].find('"').map(|t_end| chunk[t_start..t_start + t_end].to_owned())
                        } else {
                            None
                        };

                        if murl.starts_with("https://") {
                            let thumb = turl.filter(|t| t.starts_with("https://")).unwrap_or_else(|| murl.to_owned());
                            let title = trimmed.to_owned();
                            if !candidates.iter().any(|c| c.url == murl) {
                                candidates.push(ImageCandidate {
                                    url: murl.to_owned(),
                                    thumb_url: Some(thumb),
                                    title,
                                    author: Some("Web".into()),
                                    license: None,
                                    source_url: murl.to_owned(),
                                });
                            }
                        }
                        pos = start + end + 1;
                    } else {
                        break;
                    }
                    if candidates.len() >= 32 {
                        break;
                    }
                }
            }
        }
    }

    // 3. Fallback a Wikimedia Commons si no hay suficientes candidatos
    if candidates.len() < 4 {
        let commons_url = format!(
            "https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrsearch={encoded}&gsrlimit=6&prop=imageinfo&iiprop=url|extmetadata&iiurlwidth=320&format=json"
        );
        if let Ok(body) = get_json(&commons_url).await {
            let pages = body
                .pointer("/query/pages")
                .and_then(Value::as_object)
                .cloned()
                .unwrap_or_default();
            for page in pages.values() {
                if let Some(info) = page.pointer("/imageinfo/0") {
                    if let Some(url) = info.get("url").and_then(Value::as_str) {
                        let meta = info.get("extmetadata");
                        let field = |name: &str| {
                            meta.and_then(|m| m.get(name))
                                .and_then(|f| f.get("value"))
                                .and_then(Value::as_str)
                                .map(strip_html)
                                .filter(|s| !s.is_empty())
                        };
                        candidates.push(ImageCandidate {
                            url: url.to_owned(),
                            thumb_url: info.get("thumburl").and_then(Value::as_str).map(str::to_owned),
                            title: page
                                .get("title")
                                .and_then(Value::as_str)
                                .unwrap_or("Imagen")
                                .to_owned(),
                            author: field("Artist"),
                            license: field("LicenseShortName"),
                            source_url: info
                                .get("descriptionurl")
                                .and_then(Value::as_str)
                                .unwrap_or("https://commons.wikimedia.org")
                                .to_owned(),
                        });
                    }
                }
            }
        }
    }

    if candidates.is_empty() {
        return Err("No se encontraron imágenes para esta consulta.".into());
    }

    Ok(candidates)
}

// ── Descarga de avatar con validación de seguridad (SSRF) ────────────────

fn image_host_allowed(url: &str) -> bool {
    let parsed = match reqwest::Url::parse(url) {
        Ok(parsed) => parsed,
        Err(_) => return false,
    };
    if parsed.scheme() != "https" {
        return false;
    }
    match parsed.host_str() {
        Some(host) => {
            let h = host.to_lowercase();
            // Prohibir acceso a localhost y redes privadas (prevención SSRF)
            if h == "localhost" || h.ends_with(".localhost") || h.ends_with(".local") {
                return false;
            }
            let wiki_host = h == "wikipedia.org"
                || h.ends_with(".wikipedia.org")
                || h == "wikimedia.org"
                || h.ends_with(".wikimedia.org");
            if !wiki_host {
                return false;
            }
            if let Ok(ip) = h.parse::<std::net::IpAddr>() {
                return match ip {
                    std::net::IpAddr::V4(v4) => !v4.is_loopback() && !v4.is_private() && !v4.is_link_local(),
                    std::net::IpAddr::V6(v6) => !v6.is_loopback(),
                };
            }
            true
        }
        None => false,
    }
}

fn image_extension(url: &str, bytes: &[u8]) -> Option<&'static str> {
    if bytes.starts_with(&[0xFF, 0xD8]) {
        return Some("jpg");
    }
    if bytes.starts_with(&[0x89, 0x50, 0x4E, 0x47]) {
        return Some("png");
    }
    if bytes.len() >= 12 && &bytes[..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        return Some("webp");
    }
    let _ = url;
    None
}

/// Tope de descarga de avatares: un record de sync remoto puede apuntar a un
/// original enorme; sin límite, .bytes() agotaría memoria y disco.
const MAX_AVATAR_DOWNLOAD_BYTES: u64 = 10 * 1024 * 1024;

fn avatar_size_ok(current: usize, incoming: usize) -> bool {
    (current as u64).saturating_add(incoming as u64) <= MAX_AVATAR_DOWNLOAD_BYTES
}

/// Cliente dedicado a imágenes con seguimiento de hasta 5 redirects (necesario
/// para CDNs de imágenes de la web).
fn image_client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .user_agent(USER_AGENT)
        .timeout(TIMEOUT)
        .redirect(reqwest::redirect::Policy::limited(5))
        .build()
        .map_err(|e| format!("No se pudo iniciar el cliente de red: {e}"))
}

/// Descarga una imagen de Wikimedia al almacén local de avatares.
#[tauri::command]
pub async fn save_entity_image(
    app: AppHandle,
    book_id: String,
    entity_id: String,
    url: String,
) -> Result<String, String> {
    crate::commands::books::validate_id(&book_id)?;
    crate::commands::books::validate_id(&entity_id)?;
    if !image_host_allowed(&url) {
        return Err("Solo se admiten imágenes de Wikipedia o Wikimedia Commons.".into());
    }
    let mut response = image_client()?
        .get(&url)
        .send()
        .await
        .map_err(|e| format!("No se pudo descargar la imagen: {e}"))?;
    if let Some(len) = response.content_length() {
        if len > MAX_AVATAR_DOWNLOAD_BYTES {
            return Err("La imagen supera el tamaño máximo permitido (10 MiB).".into());
        }
    }
    let mut bytes: Vec<u8> = Vec::new();
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|e| format!("No se pudo leer la imagen: {e}"))?
    {
        if !avatar_size_ok(bytes.len(), chunk.len()) {
            return Err("La imagen supera el tamaño máximo permitido (10 MiB).".into());
        }
        bytes.extend_from_slice(&chunk);
    }
    let ext = image_extension(&url, &bytes)
        .ok_or_else(|| "La imagen no es jpg, png ni webp.".to_owned())?;

    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("No se pudo resolver el directorio de datos: {e}"))?
        .join("entities")
        .join(&book_id);
    std::fs::create_dir_all(&dir)
        .map_err(|e| format!("No se pudo crear la carpeta de avatares: {e}"))?;
    let dest = dir.join(format!("{entity_id}.{ext}"));
    std::fs::write(&dest, &bytes)
        .map_err(|e| format!("No se pudo guardar el avatar: {e}"))?;
    Ok(dest.to_string_lossy().into_owned())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn rae_normalization_extracts_senses_and_origin() {
        let body = json!({
            "ok": true,
            "data": {
                "word": "episteme",
                "meanings": [{
                    "origin": { "raw": "Del gr. ἐπιστήμη." },
                    "senses": [{
                        "description": "Conocimiento exacto.",
                        "category_labels": ["sustantivo femenino"],
                        "synonyms": ["conocimiento"],
                        "fields": ["Filosofía"],
                        "examples": ["Ejemplo."]
                    }]
                }]
            }
        });
        let lookup = normalize_rae("episteme", &body);
        assert_eq!(lookup.source, "rae");
        assert_eq!(lookup.meanings.len(), 1);
        assert_eq!(
            lookup.meanings[0].origin.as_deref(),
            Some("Del gr. ἐπιστήμη.")
        );
        let sense = &lookup.meanings[0].senses[0];
        assert_eq!(sense.description, "Conocimiento exacto.");
        assert_eq!(sense.fields, vec!["Filosofía"]);
        assert_eq!(sense.synonyms, vec!["conocimiento"]);
    }

    #[test]
    fn wiktionary_fallback_wraps_extract() {
        let body = json!({ "extract": "Definición de respaldo." });
        let lookup = normalize_wiktionary("x", &body);
        assert_eq!(lookup.source, "wiktionary");
        assert_eq!(lookup.meanings[0].senses[0].description, "Definición de respaldo.");
    }

    #[test]
    fn disambiguation_summary_is_flagged() {
        let body = json!({ "type": "disambiguation", "title": "Mercurio" });
        assert_eq!(normalize_summary("Mercurio", &body).kind, "disambiguation");
        let body = json!({ "type": "standard", "title": "Episteme" });
        assert_eq!(normalize_summary("Episteme", &body).kind, "summary");
    }

    #[test]
    fn image_whitelist_rejects_foreign_hosts_and_schemes() {
        assert!(image_host_allowed("https://upload.wikimedia.org/x.jpg"));
        assert!(image_host_allowed("https://thumb.wikimedia.org/x.jpg"));
        assert!(image_host_allowed("https://es.wikipedia.org/x.jpg"));
        assert!(!image_host_allowed("https://evil.com/x.jpg"));
        assert!(!image_host_allowed("https://wikimedia.org.evil.com/x.jpg"));
        assert!(!image_host_allowed("http://upload.wikimedia.org/x.jpg"));
        assert!(!image_host_allowed("file:///etc/passwd"));
        assert!(!image_host_allowed("no es url"));
    }

    #[test]
    fn avatar_download_cap_blocks_oversized_accumulation() {
        let cap = MAX_AVATAR_DOWNLOAD_BYTES as usize;
        assert!(avatar_size_ok(0, cap));
        assert!(avatar_size_ok(cap - 1, 1));
        assert!(!avatar_size_ok(cap, 1));
        assert!(!avatar_size_ok(cap - 1, 2));
        assert!(!avatar_size_ok(usize::MAX, 1));
        assert!(avatar_size_ok(0, 0));
    }

    #[test]
    fn image_extension_uses_magic_not_url() {
        assert_eq!(image_extension("x.png", &[0xFF, 0xD8, 0xFF]), Some("jpg"));
        assert_eq!(
            image_extension("x.jpg", &[0x89, 0x50, 0x4E, 0x47]),
            Some("png")
        );
        assert_eq!(image_extension("x.jpg", b"basura"), None);
    }

    #[test]
    fn strip_html_cleans_attribution_fields() {
        assert_eq!(
            strip_html("<a href=\"x\">Juan</a> <i>Pérez</i>"),
            "Juan Pérez"
        );
    }
}
