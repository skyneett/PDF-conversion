use std::env;
use std::path::Path;
use std::process::ExitCode;

/// Utilidad de línea de comandos para pruebas de fidelidad:
/// `cargo run --example convert_docx -- entrada.docx salida.pdf`
fn main() -> ExitCode {
    let mut args = env::args().skip(1);
    let (Some(input), Some(output)) = (args.next(), args.next()) else {
        eprintln!("Uso: convert_docx <entrada.docx> <salida.pdf>");
        return ExitCode::from(2);
    };

    match paperwave_lib::engine::convert_docx_to_pdf(Path::new(&input), Path::new(&output)) {
        Ok(()) => ExitCode::SUCCESS,
        Err(err) => {
            eprintln!("{err}");
            ExitCode::FAILURE
        }
    }
}
