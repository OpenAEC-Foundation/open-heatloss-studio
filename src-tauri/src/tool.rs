//! What this tool is for the command line, assistants and the API (openaec/GIDS.md). What the commands do is in
//! src/module, in TypeScript.
use crate::commands;
use base64::{engine::general_purpose::STANDARD, Engine};
use openaec_command::{cli::Tool, Command, Folders, Host};
use std::path::PathBuf;

pub const APP: &str = "heatloss";

/// The same list as the screen has.
pub fn commands() -> Vec<Command> {
    serde_json::from_str(include_str!("../../frontend/src/module/commands.json")).expect("src/module/commands.json is a list of commands")
}

/// `headless` is a session without a window; only the program next to the app has one (src/bin).
pub fn tool(headless: fn(Folders, Option<&str>) -> Result<Box<dyn Host>, String>) -> Tool {
    Tool { app: APP, name: "Open Heatloss Studio", version: env!("CARGO_PKG_VERSION"), commands: commands(), headless, program: &["isso51-desktop"] }
}

/// What the tool does in Rust, for `host.call(name, input)` in the module: in the app and without a window. The browser
/// version asks the API for the same (frontend/src/lib/browserCalls.ts). Both are JSON.
pub fn call(name: &str, input: &str) -> Result<String, String> {
    // Without this a fault in here is the end of the whole program: the engine without a window cannot pass a panic on.
    std::panic::catch_unwind(|| run(name, input)).unwrap_or_else(|_| Err(format!("{name} went wrong. The project is as it was.")))
}

fn run(name: &str, input: &str) -> Result<String, String> {
    match name {
        "calculate" => answer(commands::calculate(read(input)?)),
        "calculate_v2" => answer(commands::calculate_v2(read(input)?)),
        "simplified_cooling" => answer(commands::simplified_cooling(read(input)?)),
        "tojuli_calculate" => answer(commands::tojuli_calculate(read(input)?)),
        "compute_beng" => answer(commands::compute_beng(read(input)?)),
        "import_uniec3" => answer(commands::import_uniec3(read(input)?)),
        "import_vabi" => answer(vabi(&read::<String>(input)?)),
        "get_schema" => commands::get_schema(read(input)?),
        "report_pdf" => answer(crate::reports::generate_report_pdf_bytes(read(input)?).map(|pdf| STANDARD.encode(pdf))),
        "svg_png" => answer(crate::reports::picture::png(&read(input)?)),
        "library_read" => library_read(),
        "library_write" => library_write(input),
        _ => Err(format!("There is no {name} in Rust.")),
    }
}

fn read<T: serde::de::DeserializeOwned>(input: &str) -> Result<T, String> {
    serde_json::from_str(input).map_err(|e| e.to_string())
}

fn answer<T: serde::Serialize>(result: Result<T, String>) -> Result<String, String> {
    serde_json::to_string(&result?).map_err(|e| e.to_string())
}

/// The library of the user: the materials and constructions of their own. It belongs to the app, not to a project, and is in one
/// file for the window and the command line.
fn library() -> Result<PathBuf, String> {
    Ok(openaec_command::settings_dir(APP).ok_or("There is no settings folder.")?.join("library.json"))
}

fn library_read() -> Result<String, String> {
    match std::fs::read_to_string(library()?) {
        Ok(text) => Ok(text),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok("null".into()),
        Err(error) => Err(format!("The library cannot be read: {error}")),
    }
}

/// In one go, so a crash halfway leaves the old one.
fn library_write(input: &str) -> Result<String, String> {
    let file = library()?;
    let new = file.with_extension(format!("{}.tmp", std::process::id()));
    let write = || {
        std::fs::create_dir_all(file.parent().expect("a file has a folder"))?;
        std::fs::write(&new, input)?;
        std::fs::rename(&new, &file)
    };
    write().map_err(|e| format!("The library cannot be saved: {e}"))?;
    Ok("null".into())
}

/// A Vabi Elements project, as base64: the module read it, so the folders of an assistant count. SQLite wants a file.
fn vabi(base64: &str) -> Result<isso51_core::model::Project, String> {
    use std::sync::atomic::{AtomicU64, Ordering};
    static NEXT: AtomicU64 = AtomicU64::new(0);
    let bytes = STANDARD.decode(base64).map_err(|e| e.to_string())?;
    let file = std::env::temp_dir().join(format!("heatloss-{}-{}.vp", std::process::id(), NEXT.fetch_add(1, Ordering::Relaxed)));
    std::fs::write(&file, bytes).map_err(|e| e.to_string())?;
    let project = isso51_core::import::import_vabi_project(&file).map_err(|e| e.to_string());
    let _ = std::fs::remove_file(&file);
    project
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Wherever a line in a table ends, also in the middle of a character of more than one byte.
    #[test]
    fn a_report_takes_every_text_in_a_table() {
        for n in 0..12 {
            let cell = format!("{}19.7 dm³/s (71 m³/h) per m² bij −10 °C", "x".repeat(n));
            let row = vec![cell; 8];
            let report = serde_json::json!({ "template": "standaard_rapport", "project": "P", "sections": [{ "title": "Tabel", "level": 1, "content": [{ "type": "table", "headers": row, "rows": [row] }] }] });
            assert!(call("report_pdf", &report.to_string()).unwrap().starts_with("\"JVBERi"));
        }
    }
}
