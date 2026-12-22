use crate::libreoffice::{self, ConvertError, TempWorkspace, DEFAULT_TIMEOUT_SECS};
use crate::word;
use std::fs;
use std::path::Path;
use std::time::Duration;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum EngineKind {
    Word,
    LibreOffice,
}

impl EngineKind {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Word => "word",
            Self::LibreOffice => "libreoffice",
        }
    }

    pub fn label(self) -> &'static str {
        match self {
            Self::Word => "Microsoft Word",
            Self::LibreOffice => "LibreOffice",
        }
    }
}

/// Elige el motor de conversión.
/// Devuelve el motor y si la elección fue forzada por `PAPERWAVE_ENGINE`.
fn select_engine(
    word_available: bool,
    libreoffice_available: bool,
    preference: Option<&str>,
) -> Result<(EngineKind, bool), ConvertError> {
    let normalized = preference.map(|value| value.trim().to_ascii_lowercase());
    match normalized.as_deref() {
        Some("word") | Some("office") => {
            if word_available {
                Ok((EngineKind::Word, true))
            } else {
                Err(ConvertError::NoConverterAvailable)
            }
        }
        Some("libreoffice") | Some("soffice") | Some("lo") => {
            if libreoffice_available {
                Ok((EngineKind::LibreOffice, true))
            } else {
                Err(ConvertError::LibreOfficeNotFound)
            }
        }
        Some("auto") | Some("") | None => {
            if word_available {
                Ok((EngineKind::Word, false))
            } else if libreoffice_available {
                Ok((EngineKind::LibreOffice, false))
            } else {
                Err(ConvertError::NoConverterAvailable)
            }
        }
        Some(other) => Err(ConvertError::InvalidEngine(other.to_string())),
    }
}

fn env_preference() -> Option<String> {
    std::env::var("PAPERWAVE_ENGINE").ok()
}

/// Motor que se usaría ahora mismo: Microsoft Word si está instalado; si no, LibreOffice.
pub fn detect_engine() -> Result<EngineKind, ConvertError> {
    let preference = env_preference();
    let word_available = word::is_available();
    let libreoffice_available = libreoffice::find_soffice().is_ok();
    select_engine(word_available, libreoffice_available, preference.as_deref())
        .map(|(engine, _)| engine)
}

pub fn convert_docx_to_pdf(input: &Path, output: &Path) -> Result<(), ConvertError> {
    libreoffice::validate_request(input, output)?;
    let preference = env_preference();
    let word_available = word::is_available();
    let soffice = libreoffice::find_soffice().ok();
    let (engine, forced) = select_engine(word_available, soffice.is_some(), preference.as_deref())?;
    let timeout = Duration::from_secs(DEFAULT_TIMEOUT_SECS);

    match engine {
        EngineKind::Word => match word::convert_docx_to_pdf(input, output, timeout) {
            Ok(()) => Ok(()),
            Err(word_error) if !forced => match soffice {
                Some(path) => libreoffice::convert_with_soffice(input, output, &path, timeout),
                None => Err(word_error),
            },
            Err(error) => Err(error),
        },
        EngineKind::LibreOffice => {
            let path = soffice.ok_or(ConvertError::NoConverterAvailable)?;
            libreoffice::convert_with_soffice(input, output, &path, timeout)
        }
    }
}

pub fn convert_docx_bytes_to_pdf(bytes: &[u8]) -> Result<Vec<u8>, ConvertError> {
    if bytes.is_empty() {
        return Err(ConvertError::EmptyInput);
    }
    if !libreoffice::has_zip_signature(bytes) {
        return Err(ConvertError::InvalidDocx("documento.docx".to_string()));
    }
    let workspace = TempWorkspace::create()?;
    let input = workspace.root().join("documento.docx");
    fs::write(&input, bytes).map_err(ConvertError::TempDir)?;
    let output = workspace.root().join("resultado.pdf");
    convert_docx_to_pdf(&input, &output)?;
    fs::read(&output).map_err(|source| ConvertError::ReadOutput {
        path: output,
        source,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn prefers_word_when_both_are_available() {
        assert_eq!(
            select_engine(true, true, None).unwrap(),
            (EngineKind::Word, false)
        );
    }

    #[test]
    fn uses_libreoffice_when_word_is_missing() {
        assert_eq!(
            select_engine(false, true, None).unwrap(),
            (EngineKind::LibreOffice, false)
        );
        assert_eq!(
            select_engine(false, true, Some("auto")).unwrap(),
            (EngineKind::LibreOffice, false)
        );
    }

    #[test]
    fn errors_when_no_engine_is_available() {
        assert!(matches!(
            select_engine(false, false, None),
            Err(ConvertError::NoConverterAvailable)
        ));
    }

    #[test]
    fn honors_forced_engine() {
        assert_eq!(
            select_engine(true, true, Some(" libreoffice ")).unwrap(),
            (EngineKind::LibreOffice, true)
        );
        assert_eq!(
            select_engine(true, true, Some("WORD")).unwrap(),
            (EngineKind::Word, true)
        );
        assert!(matches!(
            select_engine(false, true, Some("word")),
            Err(ConvertError::NoConverterAvailable)
        ));
        assert!(matches!(
            select_engine(true, false, Some("libreoffice")),
            Err(ConvertError::LibreOfficeNotFound)
        ));
        assert!(matches!(
            select_engine(true, true, Some("inventado")),
            Err(ConvertError::InvalidEngine(_))
        ));
    }
}
