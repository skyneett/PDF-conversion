use std::{
    env, fmt, fs,
    io::{self, Read},
    path::{Path, PathBuf},
    process::{Child, Command, ExitStatus, Stdio},
    thread,
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};

pub const DEFAULT_TIMEOUT_SECS: u64 = 120;
const POLL_INTERVAL: Duration = Duration::from_millis(100);
const MAX_LOG_CHARS: usize = 1200;

#[derive(Debug)]
pub enum ConvertError {
    LibreOfficeNotFound,
    NoConverterAvailable,
    InvalidEngine(String),
    InputNotFound(PathBuf),
    UnsupportedInput(PathBuf),
    InvalidDocx(String),
    OutputDirNotFound(PathBuf),
    InvalidOutput(PathBuf),
    TempDir(io::Error),
    Spawn(io::Error),
    WordSpawn(io::Error),
    EmptyInput,
    ReadOutput {
        path: PathBuf,
        source: io::Error,
    },
    Timeout(u64),
    WordTimeout(u64),
    WordFailed {
        code: Option<i32>,
        details: String,
    },
    ProcessFailed {
        code: Option<i32>,
        details: String,
    },
    MissingOutput {
        expected: PathBuf,
        details: String,
    },
    Copy {
        from: PathBuf,
        to: PathBuf,
        source: io::Error,
    },
}

impl fmt::Display for ConvertError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::LibreOfficeNotFound => write!(
                f,
                "No se encontró LibreOffice. Instálalo (gratis) o define la variable PAPERWAVE_SOFFICE con la ruta de soffice."
            ),
            Self::NoConverterAvailable => write!(
                f,
                "No se encontró Microsoft Word ni LibreOffice. Instala LibreOffice (gratis) o Microsoft Word para convertir Word a PDF."
            ),
            Self::InvalidEngine(value) => write!(
                f,
                "Valor no válido en PAPERWAVE_ENGINE: {value}. Usa word, libreoffice o auto."
            ),
            Self::InputNotFound(path) => {
                write!(f, "No existe el archivo de entrada: {}", path.display())
            }
            Self::UnsupportedInput(path) => write!(
                f,
                "Este comando solo convierte documentos .docx: {}",
                path.display()
            ),
            Self::InvalidDocx(name) => write!(
                f,
                "El archivo no parece un Word .docx válido: {name}"
            ),
            Self::OutputDirNotFound(path) => {
                write!(f, "La carpeta de destino no existe: {}", path.display())
            }
            Self::InvalidOutput(path) => {
                write!(f, "Ruta de salida no válida: {}", path.display())
            }
            Self::TempDir(err) => write!(f, "No se pudo preparar la carpeta temporal: {err}"),
            Self::Spawn(err) => write!(f, "No se pudo ejecutar LibreOffice: {err}"),
            Self::WordSpawn(err) => write!(f, "No se pudo ejecutar Microsoft Word: {err}"),
            Self::EmptyInput => write!(f, "El archivo Word está vacío."),
            Self::ReadOutput { path, source } => {
                write!(f, "No se pudo leer el PDF generado ({}): {source}", path.display())
            }
            Self::Timeout(secs) => write!(
                f,
                "LibreOffice tardó más de {secs} segundos y se canceló la conversión."
            ),
            Self::WordTimeout(secs) => write!(
                f,
                "Microsoft Word tardó más de {secs} segundos y se canceló la conversión."
            ),
            Self::ProcessFailed { code, details } => write!(
                f,
                "LibreOffice falló al convertir (código {}): {details}",
                code.map(|c| c.to_string()).unwrap_or_else(|| "desconocido".to_string())
            ),
            Self::WordFailed { code, details } => write!(
                f,
                "Microsoft Word falló al convertir (código {}): {details}",
                code.map(|c| c.to_string()).unwrap_or_else(|| "desconocido".to_string())
            ),
            Self::MissingOutput { expected, details } => write!(
                f,
                "El conversor terminó pero no generó el PDF esperado ({}): {details}",
                expected.display()
            ),
            Self::Copy { from, to, source } => write!(
                f,
                "No se pudo guardar el PDF en {} (origen {}): {source}",
                to.display(),
                from.display()
            ),
        }
    }
}

impl std::error::Error for ConvertError {}

impl serde::Serialize for ConvertError {
    fn serialize<S>(&self, serializer: S) -> Result<S::Ok, S::Error>
    where
        S: serde::Serializer,
    {
        serializer.serialize_str(&self.to_string())
    }
}

/// Convierte un `.docx` a PDF usando LibreOffice headless.
///
/// Busca LibreOffice instalado (o la ruta indicada en `PAPERWAVE_SOFFICE`),
/// convierte en una carpeta temporal aislada con timeout y copia el resultado
/// a `output`. La carpeta temporal se limpia siempre, incluso si hay error.
pub fn convert_docx_to_pdf(input: &Path, output: &Path) -> Result<(), ConvertError> {
    convert_docx_to_pdf_with_timeout(input, output, Duration::from_secs(DEFAULT_TIMEOUT_SECS))
}

pub fn convert_docx_to_pdf_with_timeout(
    input: &Path,
    output: &Path,
    timeout: Duration,
) -> Result<(), ConvertError> {
    validate_request(input, output)?;
    let soffice = find_soffice()?;
    convert_with_soffice(input, output, &soffice, timeout)
}

/// Convierte los bytes de un `.docx` a PDF y devuelve el PDF en memoria.
/// Usado por el frontend de escritorio para no exponer rutas de entrada.
pub fn convert_docx_bytes_to_pdf(bytes: &[u8]) -> Result<Vec<u8>, ConvertError> {
    if bytes.is_empty() {
        return Err(ConvertError::EmptyInput);
    }
    if !has_zip_signature(bytes) {
        return Err(ConvertError::InvalidDocx("documento.docx".to_string()));
    }
    let soffice = find_soffice()?;
    let workspace = TempWorkspace::create()?;
    let input = workspace.root.join("documento.docx");
    fs::write(&input, bytes).map_err(ConvertError::TempDir)?;
    let produced = run_soffice(
        &input,
        &workspace,
        &soffice,
        Duration::from_secs(DEFAULT_TIMEOUT_SECS),
    )?;
    fs::read(&produced).map_err(|source| ConvertError::ReadOutput {
        path: produced,
        source,
    })
}

/// Busca `soffice.com` (Windows) / `soffice` (macOS/Linux).
pub fn find_soffice() -> Result<PathBuf, ConvertError> {
    if let Some(override_path) = env::var_os("PAPERWAVE_SOFFICE") {
        let candidate = PathBuf::from(override_path);
        if candidate.is_file() {
            return Ok(candidate);
        }
    }

    for candidate in platform_candidates() {
        if candidate.is_file() {
            return Ok(candidate);
        }
    }

    if let Some(path) = find_in_path() {
        return Ok(path);
    }

    Err(ConvertError::LibreOfficeNotFound)
}

fn executable_names() -> &'static [&'static str] {
    #[cfg(windows)]
    {
        &["soffice.com", "soffice.exe"]
    }
    #[cfg(not(windows))]
    {
        &["soffice", "libreoffice"]
    }
}

fn find_in_path() -> Option<PathBuf> {
    let path = env::var_os("PATH")?;
    for dir in env::split_paths(&path) {
        for name in executable_names() {
            let candidate = dir.join(name);
            if candidate.is_file() {
                return Some(candidate);
            }
        }
    }
    None
}

#[cfg(target_os = "windows")]
fn platform_candidates() -> Vec<PathBuf> {
    let mut candidates = Vec::new();
    for var in ["ProgramFiles", "ProgramFiles(x86)"] {
        if let Some(base) = env::var_os(var) {
            candidates.push(
                Path::new(&base)
                    .join("LibreOffice")
                    .join("program")
                    .join("soffice.com"),
            );
        }
    }
    if let Some(local) = env::var_os("LOCALAPPDATA") {
        candidates.push(
            Path::new(&local)
                .join("Programs")
                .join("LibreOffice")
                .join("program")
                .join("soffice.com"),
        );
    }
    candidates
}

#[cfg(target_os = "macos")]
fn platform_candidates() -> Vec<PathBuf> {
    vec![PathBuf::from(
        "/Applications/LibreOffice.app/Contents/MacOS/soffice",
    )]
}

#[cfg(all(not(target_os = "windows"), not(target_os = "macos")))]
fn platform_candidates() -> Vec<PathBuf> {
    vec![
        PathBuf::from("/usr/bin/soffice"),
        PathBuf::from("/usr/bin/libreoffice"),
        PathBuf::from("/usr/lib/libreoffice/program/soffice"),
        PathBuf::from("/snap/bin/libreoffice"),
    ]
}

pub(crate) fn has_zip_signature(bytes: &[u8]) -> bool {
    bytes.starts_with(b"PK\x03\x04") || bytes.starts_with(b"PK\x05\x06")
}

pub(crate) fn validate_request(input: &Path, output: &Path) -> Result<(), ConvertError> {
    if !input.is_file() {
        return Err(ConvertError::InputNotFound(input.to_path_buf()));
    }
    let is_docx = input
        .extension()
        .and_then(|ext| ext.to_str())
        .map(|ext| ext.eq_ignore_ascii_case("docx"))
        .unwrap_or(false);
    if !is_docx {
        return Err(ConvertError::UnsupportedInput(input.to_path_buf()));
    }
    let mut header = [0u8; 4];
    let header_ok = fs::File::open(input)
        .and_then(|mut file| file.read_exact(&mut header))
        .is_ok();
    if !header_ok || !has_zip_signature(&header) {
        return Err(ConvertError::InvalidDocx(input.display().to_string()));
    }
    if output.as_os_str().is_empty() {
        return Err(ConvertError::InvalidOutput(output.to_path_buf()));
    }
    if let Some(parent) = output.parent() {
        if !parent.as_os_str().is_empty() && !parent.is_dir() {
            return Err(ConvertError::OutputDirNotFound(parent.to_path_buf()));
        }
    }
    Ok(())
}

pub(crate) fn convert_with_soffice(
    input: &Path,
    output: &Path,
    soffice: &Path,
    timeout: Duration,
) -> Result<(), ConvertError> {
    let workspace = TempWorkspace::create()?;
    let produced = run_soffice(input, &workspace, soffice, timeout)?;
    fs::copy(&produced, output).map_err(|source| ConvertError::Copy {
        from: produced.clone(),
        to: output.to_path_buf(),
        source,
    })?;
    Ok(())
}

fn run_soffice(
    input: &Path,
    workspace: &TempWorkspace,
    soffice: &Path,
    timeout: Duration,
) -> Result<PathBuf, ConvertError> {
    let out_dir = workspace.out_dir();
    let stdout_path = workspace.logs_dir().join("stdout.log");
    let stderr_path = workspace.logs_dir().join("stderr.log");
    let stdout_file = fs::File::create(&stdout_path).map_err(ConvertError::TempDir)?;
    let stderr_file = fs::File::create(&stderr_path).map_err(ConvertError::TempDir)?;

    let mut command = Command::new(soffice);
    command
        .arg(format!("-env:UserInstallation={}", workspace.profile_uri()))
        .arg("--headless")
        .arg("--norestore")
        .arg("--convert-to")
        .arg("pdf:writer_pdf_Export")
        .arg("--outdir")
        .arg(&out_dir)
        .arg(input)
        .stdin(Stdio::null())
        .stdout(Stdio::from(stdout_file))
        .stderr(Stdio::from(stderr_file));

    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.creation_flags(CREATE_NO_WINDOW);
    }

    let mut child = command.spawn().map_err(ConvertError::Spawn)?;
    let status = match wait_with_timeout(&mut child, timeout) {
        Ok(status) => status,
        Err(WaitError::Timeout) => {
            let _ = child.kill();
            let _ = child.wait();
            return Err(ConvertError::Timeout(timeout.as_secs()));
        }
        Err(WaitError::Io(err)) => {
            let _ = child.kill();
            let _ = child.wait();
            return Err(ConvertError::Spawn(err));
        }
    };

    let details = combine_logs(&stdout_path, &stderr_path);
    if !status.success() {
        return Err(ConvertError::ProcessFailed {
            code: status.code(),
            details,
        });
    }

    let stem = input
        .file_stem()
        .ok_or_else(|| ConvertError::UnsupportedInput(input.to_path_buf()))?;
    let produced = out_dir.join(format!("{}.pdf", stem.to_string_lossy()));
    let metadata = fs::metadata(&produced).map_err(|_| ConvertError::MissingOutput {
        expected: produced.clone(),
        details: details.clone(),
    })?;
    if metadata.len() == 0 {
        return Err(ConvertError::MissingOutput {
            expected: produced,
            details,
        });
    }

    Ok(produced)
}

pub(crate) enum WaitError {
    Timeout,
    Io(io::Error),
}

pub(crate) fn wait_with_timeout(
    child: &mut Child,
    timeout: Duration,
) -> Result<ExitStatus, WaitError> {
    let deadline = Instant::now() + timeout;
    loop {
        match child.try_wait() {
            Ok(Some(status)) => return Ok(status),
            Ok(None) => {}
            Err(err) => return Err(WaitError::Io(err)),
        }
        let now = Instant::now();
        if now >= deadline {
            return Err(WaitError::Timeout);
        }
        thread::sleep((deadline - now).min(POLL_INTERVAL));
    }
}

pub(crate) struct TempWorkspace {
    root: PathBuf,
}

impl TempWorkspace {
    pub(crate) fn create() -> Result<Self, ConvertError> {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let root = env::temp_dir().join(format!("paperwave-{}-{nanos}", std::process::id()));
        fs::create_dir_all(root.join("out")).map_err(ConvertError::TempDir)?;
        fs::create_dir_all(root.join("logs")).map_err(ConvertError::TempDir)?;
        Ok(Self { root })
    }

    pub(crate) fn root(&self) -> &Path {
        &self.root
    }

    fn out_dir(&self) -> PathBuf {
        self.root.join("out")
    }

    fn logs_dir(&self) -> PathBuf {
        self.root.join("logs")
    }

    fn profile_uri(&self) -> String {
        file_uri(&self.root.join("profile"))
    }
}

impl Drop for TempWorkspace {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.root);
    }
}

fn file_uri(path: &Path) -> String {
    let raw = path.to_string_lossy().replace('\\', "/");
    let mut encoded = String::with_capacity(raw.len() + 8);
    for ch in raw.chars() {
        match ch {
            '%' => encoded.push_str("%25"),
            ' ' => encoded.push_str("%20"),
            '#' => encoded.push_str("%23"),
            '?' => encoded.push_str("%3F"),
            _ => encoded.push(ch),
        }
    }
    if encoded.starts_with('/') {
        format!("file://{encoded}")
    } else {
        format!("file:///{encoded}")
    }
}

fn read_log_tail(path: &Path) -> String {
    let bytes = fs::read(path).unwrap_or_default();
    let text = String::from_utf8_lossy(&bytes);
    let trimmed = text.trim();
    let count = trimmed.chars().count();
    if count <= MAX_LOG_CHARS {
        trimmed.to_string()
    } else {
        trimmed.chars().skip(count - MAX_LOG_CHARS).collect()
    }
}

pub(crate) fn combine_logs(stdout_path: &Path, stderr_path: &Path) -> String {
    let stdout = read_log_tail(stdout_path);
    let stderr = read_log_tail(stderr_path);
    let combined = match (stdout.is_empty(), stderr.is_empty()) {
        (true, true) => String::new(),
        (false, true) => stdout,
        (true, false) => stderr,
        (false, false) => format!("{stdout} | {stderr}"),
    };
    if combined.is_empty() {
        "sin salida del conversor".to_string()
    } else {
        combined
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn unique_temp_dir(tag: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let dir = env::temp_dir().join(format!(
            "paperwave-unit-{tag}-{}-{nanos}",
            std::process::id()
        ));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn rejects_missing_input() {
        let dir = unique_temp_dir("missing");
        let err =
            convert_docx_to_pdf(&dir.join("no-existe.docx"), &dir.join("out.pdf")).unwrap_err();
        assert!(matches!(err, ConvertError::InputNotFound(_)));
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn rejects_non_docx_input() {
        let dir = unique_temp_dir("ext");
        let input = dir.join("notas.txt");
        fs::write(&input, b"hola").unwrap();
        let err = convert_docx_to_pdf(&input, &dir.join("out.pdf")).unwrap_err();
        assert!(matches!(err, ConvertError::UnsupportedInput(_)));
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn rejects_fake_docx_without_zip_signature() {
        let dir = unique_temp_dir("fake");
        let input = dir.join("falso.docx");
        fs::write(&input, b"esto no es un zip").unwrap();
        let err = convert_docx_to_pdf(&input, &dir.join("out.pdf")).unwrap_err();
        assert!(matches!(err, ConvertError::InvalidDocx(_)));
        let err = convert_docx_bytes_to_pdf(b"esto no es un zip").unwrap_err();
        assert!(matches!(err, ConvertError::InvalidDocx(_)));
        let err = convert_docx_bytes_to_pdf(&[]).unwrap_err();
        assert!(matches!(err, ConvertError::EmptyInput));
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn rejects_missing_output_dir() {
        let dir = unique_temp_dir("outdir");
        let input = dir.join("doc.docx");
        fs::write(&input, b"PK\x03\x04datos").unwrap();
        let err = convert_docx_to_pdf(&input, &dir.join("no-existe").join("out.pdf")).unwrap_err();
        assert!(matches!(err, ConvertError::OutputDirNotFound(_)));
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn file_uri_prefixes_paths() {
        #[cfg(windows)]
        assert_eq!(
            file_uri(Path::new(r"C:\Users\a b\x")),
            "file:///C:/Users/a%20b/x"
        );
        #[cfg(not(windows))]
        assert_eq!(file_uri(Path::new("/tmp/a b")), "file:///tmp/a%20b");
    }

    #[test]
    fn wait_with_timeout_returns_error_on_slow_process() {
        #[cfg(windows)]
        let mut command = {
            let mut c = Command::new("cmd");
            c.args(["/c", "ping", "-n", "10", "127.0.0.1"]);
            c
        };
        #[cfg(not(windows))]
        let mut command = {
            let mut c = Command::new("sh");
            c.args(["-c", "sleep 5"]);
            c
        };
        command
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null());
        let mut child = command.spawn().unwrap();
        let result = wait_with_timeout(&mut child, Duration::from_millis(300));
        assert!(matches!(result, Err(WaitError::Timeout)));
        let _ = child.kill();
        let _ = child.wait();
    }
}
