use paperwave_lib::libreoffice::{convert_docx_bytes_to_pdf, convert_docx_to_pdf, find_soffice};
use std::path::PathBuf;
use std::time::{SystemTime, UNIX_EPOCH};

#[test]
fn converts_real_docx_to_pdf_when_libreoffice_available() {
    if find_soffice().is_err() {
        eprintln!("LibreOffice no está instalado; test de integración omitido.");
        return;
    }

    let manifest_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    let input = manifest_dir
        .join("tests")
        .join("fixtures")
        .join("paperwave-simple.docx");
    assert!(input.is_file(), "falta el fixture {}", input.display());

    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let out_dir = std::env::temp_dir().join(format!("paperwave-it-{}-{nanos}", std::process::id()));
    std::fs::create_dir_all(&out_dir).unwrap();
    let output = out_dir.join("salida con espacios.pdf");

    let result = convert_docx_to_pdf(&input, &output);
    assert!(result.is_ok(), "la conversión falló: {:?}", result.err());

    let bytes = std::fs::read(&output).unwrap();
    assert!(bytes.starts_with(b"%PDF-"), "la salida no es un PDF");
    assert!(bytes.len() > 1000, "PDF demasiado pequeño: {}", bytes.len());

    let _ = std::fs::remove_dir_all(&out_dir);
}

#[test]
fn converts_docx_bytes_to_pdf_bytes_when_libreoffice_available() {
    if find_soffice().is_err() {
        eprintln!("LibreOffice no está instalado; test de integración omitido.");
        return;
    }

    let manifest_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    let input = manifest_dir
        .join("tests")
        .join("fixtures")
        .join("paperwave-simple.docx");
    let docx = std::fs::read(&input).unwrap();

    let pdf = convert_docx_bytes_to_pdf(&docx).expect("la conversión de bytes falló");
    assert!(pdf.starts_with(b"%PDF-"), "la salida no es un PDF");
    assert!(pdf.len() > 1000, "PDF demasiado pequeño: {}", pdf.len());
}
