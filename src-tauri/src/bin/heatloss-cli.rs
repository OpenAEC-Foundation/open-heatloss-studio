//! The command line, the MCP server and the API (openaec/GIDS.md): a program next to the app, because an app with a window has
//! no console on Windows. Tauri puts every program in this folder in the installer.
use isso51_desktop_lib::tool;
use openaec_command::{Folders, Front, Host};
use openaec_session::{js::Script, Session};
use serde_json::{json, Value};

/// src/module/module.ts and all it imports, bundled by build.rs (openaec_bundle.rs).
const MODULE: &str = include_str!(concat!(env!("OUT_DIR"), "/module.js"));

fn session(folders: Folders, file: Option<&str>) -> Result<Box<dyn Host>, String> {
    let session = Session::new(
        tool::APP,
        tool::commands(),
        Box::new(Script::new(MODULE, tool::call)?),
        folders,
        file,
    )?;
    Ok(Box::new(Heatloss(session)))
}

// These imports replace a whole project. Keep the old file in its own tab so a later
// file.save (including headless --stop) cannot write the import over that file.
struct Heatloss(Session);

impl Host for Heatloss {
    fn execute(&mut self, id: &str, params: &Value) -> Result<Value, String> {
        if !matches!(
            id,
            "project.import" | "project.importVabi" | "project.importUniec"
        ) {
            return self.0.execute(id, params);
        }
        let front = self.0.front();
        if front.path.is_none() && !front.unsaved {
            return self.0.execute(id, params);
        }
        let before = self
            .0
            .execute("document.inspect", &json!({"part": "project"}))?;
        let index = before["documents"]
            .as_array()
            .and_then(|tabs| tabs.iter().position(|tab| tab["shown"] == true));
        self.0.execute("file.new", &json!({}))?;
        let result = self.0.execute(id, params);
        if result.is_err() {
            self.0.execute("file.close", &json!({"discard": true}))?;
            if let Some(index) = index {
                self.0
                    .execute("document.select", &json!({"index": index}))?;
            }
        }
        result
    }

    fn front(&self) -> Front {
        self.0.front()
    }
    fn kept(&self) -> Vec<Value> {
        self.0.kept()
    }
    fn gave(&mut self, taken: &[bool]) {
        self.0.gave(taken);
    }
    fn save_all(&mut self) {
        self.0.save_all();
    }
    fn allow(&mut self, folders: Folders) {
        self.0.allow(folders);
    }
}

fn main() {
    std::process::exit(openaec_command::cli::main(
        &tool::tool(session),
        std::env::args().skip(1),
    ))
}
