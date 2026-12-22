// No console window next to the app in a release build.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use tauri::{plugin, Url, Wry};

/// The window may only ever show the app itself. Without this, dropping a file
/// outside the drop zone could replace the app with that file.
fn is_app(url: &Url) -> bool {
    match url.host_str() {
        // The packaged app: http://tauri.localhost on Windows, tauri://localhost elsewhere.
        Some("tauri.localhost") => true,
        Some("localhost") => url.scheme() == "tauri" || (cfg!(dev) && url.port() == Some(5173)),
        _ => false,
    }
}

fn main() {
    let stay_in_app = plugin::Builder::<Wry>::new("stay-in-app")
        .on_navigation(|_, url| is_app(url))
        .build();
    tauri::Builder::default()
        .plugin(stay_in_app)
        .run(tauri::generate_context!())
        .expect("Orchestrator could not start");
}
