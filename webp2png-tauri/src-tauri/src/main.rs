#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod convert;

fn main() {
  tauri::Builder::default()
    .plugin(tauri_plugin_dialog::init())
    .invoke_handler(tauri::generate_handler![convert::convert_paths])
    .run(tauri::generate_context!())
    .expect("error while running tauri application");
}
