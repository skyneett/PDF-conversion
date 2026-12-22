use crate::libreoffice::{
    combine_logs, validate_request, wait_with_timeout, ConvertError, TempWorkspace, WaitError,
};
use std::fs;
use std::path::Path;
use std::time::Duration;

#[cfg(windows)]
use std::{
    env,
    path::PathBuf,
    process::{Command, Stdio},
};

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

const WORD_SCRIPT: &str = r#"param(
    [Parameter(Mandatory = $true)][string]$InputPath,
    [Parameter(Mandatory = $true)][string]$OutputPath,
    [Parameter(Mandatory = $true)][string]$PidFile
)
$ErrorActionPreference = 'Stop'
$startedWordPid = $null
$word = $null
$doc = $null
$exitCode = 0
$before = @(Get-Process WINWORD -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Id)
try {
    $word = New-Object -ComObject Word.Application
    $word.Visible = $false
    $word.DisplayAlerts = 0
    $word.AutomationSecurity = 3
    $fresh = @(Get-Process WINWORD -ErrorAction SilentlyContinue | Where-Object { $before -notcontains $_.Id })
    if ($fresh.Count -gt 0) {
        $startedWordPid = $fresh[0].Id
        Set-Content -LiteralPath $PidFile -Value $startedWordPid -Encoding ASCII
    }
    $doc = $word.Documents.Open($InputPath)
    $doc.ExportAsFixedFormat($OutputPath, 17)
    $doc.Close(0)
    $doc = $null
} catch {
    [Console]::Error.WriteLine($_.Exception.Message)
    $exitCode = 1
    if ($doc) { try { $doc.Close(0) } catch {} }
} finally {
    if ($word) {
        try { $word.Quit() } catch {}
        try { [void][System.Runtime.InteropServices.Marshal]::FinalReleaseComObject($word) } catch {}
    }
    [GC]::Collect()
    [GC]::WaitForPendingFinalizers()
    [GC]::Collect()
    if ($startedWordPid) {
        for ($attempt = 0; $attempt -lt 20; $attempt++) {
            if (-not (Get-Process -Id $startedWordPid -ErrorAction SilentlyContinue)) { break }
            Start-Sleep -Milliseconds 150
        }
        if (Get-Process -Id $startedWordPid -ErrorAction SilentlyContinue) {
            Stop-Process -Id $startedWordPid -Force -ErrorAction SilentlyContinue
        }
    }
}
exit $exitCode
"#;

/// Detecta si Microsoft Word está instalado (solo Windows).
#[cfg(windows)]
pub(crate) fn is_available() -> bool {
    if let Some(override_path) = env::var_os("PAPERWAVE_WORD") {
        if PathBuf::from(override_path).is_file() {
            return true;
        }
    }
    for candidate in word_candidates() {
        if candidate.is_file() {
            return true;
        }
    }
    Command::new("reg")
        .args(["query", r"HKCR\Word.Application\CLSID"])
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .map(|status| status.success())
        .unwrap_or(false)
}

#[cfg(not(windows))]
pub(crate) fn is_available() -> bool {
    false
}

#[cfg(windows)]
fn word_candidates() -> Vec<PathBuf> {
    let mut candidates = Vec::new();
    let relative = [
        r"Microsoft Office\root\Office16\WINWORD.EXE",
        r"Microsoft Office\root\Office15\WINWORD.EXE",
        r"Microsoft Office\Office16\WINWORD.EXE",
        r"Microsoft Office\Office15\WINWORD.EXE",
    ];
    for var in ["ProgramFiles", "ProgramFiles(x86)"] {
        if let Some(base) = env::var_os(var) {
            for rel in relative {
                candidates.push(Path::new(&base).join(rel));
            }
        }
    }
    candidates
}

/// Convierte un `.docx` a PDF con Microsoft Word vía automatización COM.
#[cfg(windows)]
pub(crate) fn convert_docx_to_pdf(
    input: &Path,
    output: &Path,
    timeout: Duration,
) -> Result<(), ConvertError> {
    use std::os::windows::process::CommandExt;

    validate_request(input, output)?;
    let workspace = TempWorkspace::create()?;
    let root = workspace.root();
    let out_dir = root.join("out");
    let logs_dir = root.join("logs");
    fs::create_dir_all(&out_dir).map_err(ConvertError::TempDir)?;
    fs::create_dir_all(&logs_dir).map_err(ConvertError::TempDir)?;

    let input_copy = root.join("documento.docx");
    fs::copy(input, &input_copy).map_err(ConvertError::TempDir)?;
    let produced = out_dir.join("resultado.pdf");
    let script_path = root.join("convert-word.ps1");
    fs::write(&script_path, WORD_SCRIPT).map_err(ConvertError::TempDir)?;
    let pid_file = root.join("word.pid");
    let stdout_path = logs_dir.join("stdout.log");
    let stderr_path = logs_dir.join("stderr.log");
    let stdout_file = fs::File::create(&stdout_path).map_err(ConvertError::TempDir)?;
    let stderr_file = fs::File::create(&stderr_path).map_err(ConvertError::TempDir)?;

    let mut command = Command::new("powershell.exe");
    command
        .args([
            "-NoProfile",
            "-NonInteractive",
            "-ExecutionPolicy",
            "Bypass",
        ])
        .arg("-File")
        .arg(&script_path)
        .arg("-InputPath")
        .arg(&input_copy)
        .arg("-OutputPath")
        .arg(&produced)
        .arg("-PidFile")
        .arg(&pid_file)
        .stdin(Stdio::null())
        .stdout(Stdio::from(stdout_file))
        .stderr(Stdio::from(stderr_file))
        .creation_flags(CREATE_NO_WINDOW);

    let mut child = command.spawn().map_err(ConvertError::WordSpawn)?;
    let status = match wait_with_timeout(&mut child, timeout) {
        Ok(status) => status,
        Err(WaitError::Timeout) => {
            let _ = child.kill();
            let _ = child.wait();
            kill_word_from_pid_file(&pid_file);
            return Err(ConvertError::WordTimeout(timeout.as_secs()));
        }
        Err(WaitError::Io(err)) => {
            let _ = child.kill();
            let _ = child.wait();
            kill_word_from_pid_file(&pid_file);
            return Err(ConvertError::WordSpawn(err));
        }
    };

    let details = combine_logs(&stdout_path, &stderr_path);
    if !status.success() {
        kill_word_from_pid_file(&pid_file);
        return Err(ConvertError::WordFailed {
            code: status.code(),
            details,
        });
    }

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

    fs::copy(&produced, output).map_err(|source| ConvertError::Copy {
        from: produced.clone(),
        to: output.to_path_buf(),
        source,
    })?;
    Ok(())
}

#[cfg(not(windows))]
pub(crate) fn convert_docx_to_pdf(
    _input: &Path,
    _output: &Path,
    _timeout: Duration,
) -> Result<(), ConvertError> {
    Err(ConvertError::NoConverterAvailable)
}

#[cfg(windows)]
fn kill_word_from_pid_file(pid_file: &Path) {
    use std::os::windows::process::CommandExt;

    let Ok(text) = fs::read_to_string(pid_file) else {
        return;
    };
    let Ok(pid) = text.trim().parse::<u32>() else {
        return;
    };
    let _ = Command::new("taskkill")
        .args(["/PID", &pid.to_string(), "/F"])
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .creation_flags(CREATE_NO_WINDOW)
        .status();
}

#[cfg(all(test, windows))]
mod tests {
    use super::*;
    use crate::libreoffice::DEFAULT_TIMEOUT_SECS;
    use std::time::{SystemTime, UNIX_EPOCH};

    #[test]
    fn converts_docx_with_word_when_available() {
        if !is_available() {
            eprintln!("Microsoft Word no está instalado; test omitido.");
            return;
        }
        let manifest_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
        let input = manifest_dir
            .join("tests")
            .join("fixtures")
            .join("paperwave-simple.docx");
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let out_dir =
            env::temp_dir().join(format!("paperwave-word-{}-{nanos}", std::process::id()));
        fs::create_dir_all(&out_dir).unwrap();
        let output = out_dir.join("salida word.pdf");

        let result =
            convert_docx_to_pdf(&input, &output, Duration::from_secs(DEFAULT_TIMEOUT_SECS));
        assert!(result.is_ok(), "Word falló: {:?}", result.err());
        let bytes = fs::read(&output).unwrap();
        assert!(bytes.starts_with(b"%PDF-"));
        assert!(bytes.len() > 1000);
        let _ = fs::remove_dir_all(&out_dir);
    }
}
