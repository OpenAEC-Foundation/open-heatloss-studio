//! The command line, the MCP server and the API (openaec/GIDS.md): a program next to the app, because an app with a window has
//! no console on Windows. Tauri puts every program in this folder in the installer.
use isso51_desktop_lib::tool;
use openaec_command::{Folders, Host};
use openaec_session::{js::Script, Session};

/// src/module/module.ts and all it imports, bundled by build.rs (openaec_bundle.rs).
const MODULE: &str = include_str!(concat!(env!("OUT_DIR"), "/module.js"));

/// Attributes whose fields say something each by itself (SEPARATE in frontend/src/module/schemas.ts).
const SEPARATE: &[&str] = &[
    "openaec::project::metadata",
    "openaec::heatloss::info",
    "openaec::heatloss::building",
    "openaec::heatloss::climate",
    "openaec::heatloss::ventilation",
    "openaec::heatloss::location",
    "openaec::heatloss::isso53Building",
    "openaec::heatloss::room",
    "openaec::heatloss::isso53Room",
    "openaec::heatloss::element",
    "openaec::heatloss::construction",
];

fn session(folders: Folders, file: Option<&str>) -> Result<Box<dyn Host>, String> {
    Ok(Box::new(Session::new(tool::APP, tool::commands(), Box::new(Script::new(MODULE, tool::call)?), SEPARATE, folders, file)?))
}

fn main() {
    std::process::exit(openaec_command::cli::main(&tool::tool(session), std::env::args().skip(1)))
}
