//! ISSO 51 Tauri v2 desktop application.

pub mod commands;
mod openaec_agent;
mod openaec_update;
pub mod reports;
pub mod tool;

use tauri::{Emitter, Manager};
use tauri_plugin_fs::FsExt;

/// Tauri command: returns the file path passed as argv[1] when the app was
/// launched via a file association (double-click .ifcx in Explorer).
/// Returns None when launched without a file or when the arg doesn't look
/// like a supported project path.
///
/// Het resultaat verruimt in `run()` de fs-scope van de webview
/// (`allow_file`), dus de validatie is bewust strikt:
///   - alleen extensies die de open-file-flow (`AppShell` →
///     `file.open`) daadwerkelijk afhandelt: `.ifcx`, `.ifcenergy` en
///     `.json`-varianten (`.isso51.json`, legacy `.heatloss.json`),
///     case-insensitive;
///   - alleen een bestaand, regulier bestand — geen directory of
///     niet-bestaand pad — mag de scope verruimen.
#[tauri::command]
fn launched_with_file() -> Option<String> {
    let args: Vec<String> = std::env::args().collect();
    // argv[0] is the exe path; argv[1] (when present) from a file-association
    // is the absolute path the OS handed us. On Linux and macOS that starts with '/'.
    for arg in args.iter().skip(1) {
        let lower = arg.to_lowercase();
        let supported = [".ifcx", ".ifcenergy", ".json"].iter().any(|kind| lower.ends_with(kind));
        if !supported {
            continue;
        }
        match std::fs::metadata(arg) {
            Ok(meta) if meta.is_file() => return Some(arg.clone()),
            _ => continue,
        }
    }
    None
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // As an AppImage the app is one file, and so its command line too.
    if let Some(code) = openaec_command::cli::hand_over(tool::APP) {
        std::process::exit(code)
    }
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(openaec_agent::AgentState::default())
        .manage(openaec_update::Ready::default())
        .invoke_handler(tauri::generate_handler![
            openaec_agent::agent_start,
            openaec_agent::agent_reply,
            openaec_agent::agent_front,
            openaec_agent::agent_info,
            openaec_agent::agent_settings,
            openaec_agent::agent_folders,
            openaec_agent::document_read,
            openaec_agent::document_save,
            openaec_agent::host_read,
            openaec_agent::host_write,
            openaec_agent::host_call,
            openaec_update::update_check,
            openaec_update::update_prepare,
            openaec_update::update_now,
            openaec_update::launcher_look,
            commands::calculate,
            commands::calculate_v2,
            commands::import_ifc,
            launched_with_file,
        ])
        .setup(|app| {
            // Emit `open-file` event on startup if argv carries a project
            // path (Windows file-association double-click flow). Frontend
            // listens and runs the same `openProjectFile` pipeline as the
            // Bestand → Openen action.
            if let Some(path) = launched_with_file() {
                // Het argv-pad kan buiten de statische fs-scope liggen
                // (capabilities/default.json beperkt die tot Documents/
                // Desktop/Downloads — zie src-tauri/README.md). Runtime
                // allowlisten zodat de frontend `readTextFile` op dit pad
                // mag doen — zelfde mechaniek als de dialog-plugin gebruikt
                // voor user-gekozen paden.
                let _ = app.fs_scope().allow_file(&path);
                let handle = app.handle().clone();
                std::thread::spawn(move || {
                    // Tiny delay so the main window is mounted + the React
                    // event listener is attached before we emit.
                    std::thread::sleep(std::time::Duration::from_millis(400));
                    let _ = handle.emit("open-file", path);
                });
            }
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while running ISSO 51 application")
        .run(|app, event| {
            if let tauri::RunEvent::Exit = event {
                app.state::<openaec_agent::AgentState>().stop();
            }
        });
}
