pub mod engine;
pub mod libreoffice;
pub mod word;

use std::path::Path;

fn percent_decode(input: &str) -> Option<String> {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' {
            if i + 2 >= bytes.len() {
                return None;
            }
            let hi = (bytes[i + 1] as char).to_digit(16)?;
            let lo = (bytes[i + 2] as char).to_digit(16)?;
            out.push((hi * 16 + lo) as u8);
            i += 3;
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }
    String::from_utf8(out).ok()
}

fn output_path_header(request: &tauri::ipc::Request<'_>) -> Result<String, String> {
    let raw = request
        .headers()
        .get("x-output-path")
        .and_then(|value| value.to_str().ok())
        .ok_or_else(|| "Falta la cabecera x-output-path.".to_string())?;
    percent_decode(raw).ok_or_else(|| "La ruta de destino no es válida.".to_string())
}

fn raw_body<'a>(request: &'a tauri::ipc::Request<'_>) -> Result<&'a [u8], String> {
    match request.body() {
        tauri::ipc::InvokeBody::Raw(bytes) => Ok(bytes.as_slice()),
        _ => Err("El contenido debe enviarse como bytes binarios.".to_string()),
    }
}

#[derive(serde::Serialize)]
struct PdfEngineInfo {
    engine: String,
    label: String,
}

/// Comando Tauri: indica qué motor se usará para Word → PDF.
#[tauri::command]
async fn detect_pdf_engine() -> Result<PdfEngineInfo, libreoffice::ConvertError> {
    tauri::async_runtime::spawn_blocking(|| {
        engine::detect_engine().map(|kind| PdfEngineInfo {
            engine: kind.as_str().to_string(),
            label: kind.label().to_string(),
        })
    })
    .await
    .map_err(|err| libreoffice::ConvertError::Spawn(std::io::Error::other(err.to_string())))?
}

/// Comando Tauri: convierte un `.docx` local a PDF con Word o LibreOffice.
/// Se ejecuta en un hilo bloqueante para no congelar la interfaz.
#[tauri::command]
async fn convert_docx_to_pdf(
    input_path: String,
    output_path: String,
) -> Result<(), libreoffice::ConvertError> {
    tauri::async_runtime::spawn_blocking(move || {
        engine::convert_docx_to_pdf(Path::new(&input_path), Path::new(&output_path))
    })
    .await
    .map_err(|err| libreoffice::ConvertError::Spawn(std::io::Error::other(err.to_string())))?
}

/// Comando Tauri: recibe los bytes del `.docx` y devuelve los bytes del PDF.
#[tauri::command]
async fn convert_docx_bytes_to_pdf(
    request: tauri::ipc::Request<'_>,
) -> Result<tauri::ipc::Response, String> {
    let bytes = raw_body(&request)?.to_vec();
    let pdf = tauri::async_runtime::spawn_blocking(move || {
        engine::convert_docx_bytes_to_pdf(&bytes).map_err(|err| err.to_string())
    })
    .await
    .map_err(|err| format!("Error interno al convertir: {err}"))??;
    Ok(tauri::ipc::Response::new(pdf))
}

/// Comando Tauri: guarda bytes binarios en la ruta indicada por `x-output-path`.
#[tauri::command]
async fn save_file_bytes(request: tauri::ipc::Request<'_>) -> Result<(), String> {
    let output_path = output_path_header(&request)?;
    let bytes = raw_body(&request)?.to_vec();
    tauri::async_runtime::spawn_blocking(move || {
        std::fs::write(&output_path, &bytes)
            .map_err(|err| format!("No se pudo guardar el archivo en {output_path}: {err}"))
    })
    .await
    .map_err(|err| format!("Error interno al guardar: {err}"))?
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            detect_pdf_engine,
            convert_docx_to_pdf,
            convert_docx_bytes_to_pdf,
            save_file_bytes
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[cfg(test)]
mod tests {
    use super::percent_decode;

    #[test]
    fn percent_decodes_utf8_paths() {
        assert_eq!(
            percent_decode("C%3A%5CUsers%5CJos%C3%A9%5Cmi%20archivo.pdf").as_deref(),
            Some(r"C:\Users\José\mi archivo.pdf")
        );
        assert_eq!(percent_decode("simple.pdf").as_deref(), Some("simple.pdf"));
        assert_eq!(percent_decode("mal%2"), None);
        assert_eq!(percent_decode("mal%ZZ"), None);
    }
}
