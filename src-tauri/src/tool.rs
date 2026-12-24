//! What this tool is for the command line, assistants and the API (openaec/GIDS.md). What the commands do is in
//! src/module, in TypeScript.
use crate::commands;
use openaec_command::{cli::Tool, Command, Folders, Host};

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
    match name {
        "calculate" => answer(commands::calculate(read(input)?)),
        "calculate_v2" => answer(commands::calculate_v2(read(input)?)),
        "simplified_cooling" => answer(commands::simplified_cooling(read(input)?)),
        "tojuli_calculate" => answer(commands::tojuli_calculate(read(input)?)),
        "compute_beng" => answer(commands::compute_beng(read(input)?)),
        "import_uniec3" => answer(commands::import_uniec3(read(input)?)),
        "import_vabi" => answer(vabi(&read::<String>(input)?)),
        "get_schema" => commands::get_schema(read(input)?),
        _ => Err(format!("There is no {name} in Rust.")),
    }
}

fn read<T: serde::de::DeserializeOwned>(input: &str) -> Result<T, String> {
    serde_json::from_str(input).map_err(|e| e.to_string())
}

fn answer<T: serde::Serialize>(result: Result<T, String>) -> Result<String, String> {
    serde_json::to_string(&result?).map_err(|e| e.to_string())
}

/// A Vabi Elements project, as base64: the module read it, so the folders of an assistant count. SQLite wants a file.
fn vabi(base64: &str) -> Result<isso51_core::model::Project, String> {
    use base64::Engine;
    use std::sync::atomic::{AtomicU64, Ordering};
    static NEXT: AtomicU64 = AtomicU64::new(0);
    let bytes = base64::engine::general_purpose::STANDARD.decode(base64).map_err(|e| e.to_string())?;
    let file = std::env::temp_dir().join(format!("heatloss-{}-{}.vp", std::process::id(), NEXT.fetch_add(1, Ordering::Relaxed)));
    std::fs::write(&file, bytes).map_err(|e| e.to_string())?;
    let project = isso51_core::import::import_vabi_project(&file).map_err(|e| e.to_string());
    let _ = std::fs::remove_file(&file);
    project
}
