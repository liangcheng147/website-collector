// Learn more about Tauri commands at https://tauri.app/develop/calling-rust/
mod bookmarks_html;
mod check;
mod commands;
mod config;
mod data;
mod favicon;
mod md;
mod settings;
mod verify;

#[tauri::command]
fn greet(name: &str) -> String {
    format!("Hello, {}! You've been greeted from Rust!", name)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .invoke_handler(tauri::generate_handler![
            greet,
            commands::get_data_dir,
            commands::get_data_location,
            commands::open_data_dir,
            commands::load_data,
            commands::save_data,
            commands::preview_import,
            commands::export_selected,
            commands::get_data_file_path,
            commands::check_site_cmd,
            commands::check_site_once_cmd,
            commands::check_sites_cmd,
            commands::check_connectivity_cmd,
            commands::fetch_site_title_cmd,
            commands::fetch_favicon_cmd,
            commands::read_favicon_cmd,
            commands::verify_site_webview_cmd,
            commands::export_md_to_file,
            commands::export_json_to_file,
            commands::import_md_from_file,
            commands::import_json_from_file,
            commands::import_bookmarks_html,
            commands::export_bookmarks_html_to_file,
            commands::list_backups,
            commands::create_backup,
            commands::restore_backup,
            commands::read_text_file,
            commands::minimize_window,
            commands::toggle_maximize_window,
            commands::close_window,
            commands::is_maximized,
            commands::get_settings,
            commands::set_settings,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
