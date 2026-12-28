// Learn more about Tauri commands at https://tauri.app/develop/calling-rust/
mod bookmarks_html;
mod browser;
mod check;
mod commands;
mod config;
mod csv;
mod data;
mod favicon;
mod md;
mod maintenance;
mod migrate;
mod settings;
mod verify;
mod window_state;
mod zipw;

use tauri::{Emitter, Manager};

#[tauri::command]
fn greet(name: &str) -> String {
    format!("Hello, {}! You've been greeted from Rust!", name)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _argv, _cwd| {
            let _ = commands::focus_main_window(app);
        }))
        .plugin(tauri_plugin_autostart::init(tauri_plugin_autostart::MacosLauncher::LaunchAgent, None))
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .manage(commands::BootState::default())
        .manage(commands::CloseState::default())
        .manage(commands::TrayState::default())
        .manage(browser::State::default())
        .manage(commands::GlobalShortcutState::default())
        .setup(|app| {
            // 原生看门狗：前端脚本失败或卡住时，5 秒后仍要保证窗口可见，
            // 让用户看到首帧/骨架/错误态，而不是永久停在隐藏窗口。
            let handle = app.handle().clone();
            if let Some(win) = app.get_webview_window("main") {
                let event_handle = handle.clone();
                win.on_window_event(move |event| match event {
                    tauri::WindowEvent::Moved(_) | tauri::WindowEvent::Resized(_) => {
                        commands::save_window_state_snapshot(&event_handle);
                    }
                    tauri::WindowEvent::CloseRequested { api, .. } => {
                        let close_state = event_handle.state::<commands::CloseState>();
                        if close_state.force.load(std::sync::atomic::Ordering::SeqCst) {
                            commands::save_window_state_now(&event_handle);
                        } else {
                            api.prevent_close();
                            let _ = event_handle.emit("app-close-requested", ());
                        }
                    }
                    _ => {}
                });
            }
            browser::initialize(app.handle());
            if let Err(e) = commands::setup_tray(app) {
                eprintln!("tray setup failed: {e}");
            }
            if let Err(e) = commands::setup_global_shortcut(app) {
                eprintln!("global shortcut setup failed: {e}");
            }
            std::thread::spawn(move || {
                std::thread::sleep(std::time::Duration::from_secs(5));
                let state = handle.state::<commands::BootState>();
                let _ = commands::reveal_main_window(&handle, &state);
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            greet,
            commands::get_data_dir,
            commands::read_snapshot,
            commands::browser_settings,
            commands::configure_browser,
            commands::get_data_location,
            commands::reconnect_data_dir,
            commands::resolve_data_dir,
            commands::open_data_dir,
            commands::set_data_dir,
            commands::clear_data_dir,
            commands::load_data,
            commands::save_data,
            commands::get_data_stamp,
            commands::save_data_checked,
            commands::submit_action,
            commands::preview_import,
            commands::preview_csv_import,
            commands::export_selected,
            commands::export_csv_to_file,
            commands::export_json_data_to_file,
            commands::export_html_data_to_file,
            commands::get_data_file_path,
            commands::check_site_cmd,
            commands::check_site_once_cmd,
            commands::check_sites_cmd,
            commands::check_connectivity_cmd,
            commands::fetch_site_title_cmd,
            commands::fetch_favicon_cmd,
            commands::read_favicon_cmd,
            commands::verify_site_webview_cmd,
            commands::cancel_site_verification_cmd,
            commands::export_md_to_file,
            commands::export_json_to_file,
            commands::import_md_from_file,
            commands::import_json_from_file,
            commands::import_bookmarks_html,
            commands::export_bookmarks_html_to_file,
            commands::list_backups,
            commands::create_backup,
            commands::restore_backup,
            commands::preview_restore,
            commands::restore_missing_from_backup,
            commands::get_data_usage,
            commands::preview_migration,
            commands::execute_migration,
            commands::export_migration_package,
            commands::inspect_migration_package_cmd,
            commands::apply_migration_package,
            commands::inspect_integrity,
            commands::repair_integrity,
            commands::clean_orphan_icons,
            commands::clear_check_history,
            commands::set_backup_dir,
            commands::open_backup_dir,
            commands::set_backup_lock,
            commands::delete_backup,
            commands::preview_backup,
            commands::export_backup,
            commands::set_backup_note,
            commands::reveal_backup,
            commands::read_text_file,
            commands::mark_boot_started,
            commands::show_main_window,
            commands::focus_main_window_cmd,
            commands::refresh_tray_menu,
            commands::is_tray_available,
            commands::hide_main_window,
            commands::set_autostart,
            commands::is_autostart_enabled,
            commands::open_quick_add,
            commands::close_quick_add,
            commands::set_global_shortcut,
            commands::is_global_shortcut_registered,
            commands::restore_window_state,
            commands::exit_app,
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
