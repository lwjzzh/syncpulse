// Prevents additional console window on Windows in release
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::sync::Mutex;
use tauri::{
    menu::{Menu, MenuItem},
    tray::TrayIconBuilder,
    Manager, WindowEvent,
};
use tauri_plugin_shell::{process::CommandChild, ShellExt};

struct SidecarState(Mutex<Option<CommandChild>>);

#[tauri::command]
fn get_lan_runtime_info() -> serde_json::Value {
    serde_json::json!({
        "mode": "lan-only",
        "runtime": "tauri-v2-windows",
        "sidecar": "syncthing"
    })
}

fn main() {
    tauri::Builder::default()
        .manage(SidecarState(Mutex::new(None)))
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            Some(vec!["--silent"]),
        ))
        .invoke_handler(tauri::generate_handler![get_lan_runtime_info])
        .on_window_event(|window, event| {
            // Clicking the window close button hides SyncPulse quietly to the Windows system tray
            if let WindowEvent::CloseRequested { api, .. } = event {
                let _ = window.hide();
                api.prevent_close();
            }
        })
        .setup(|app| {
            // 1. Windows system tray so SyncPulse stays quietly alive in the background
            let show_item = MenuItem::with_id(app, "show", "打开云脉同步", true, None::<&str>)?;
            let quit_item = MenuItem::with_id(app, "quit", "退出后台同步", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show_item, &quit_item])?;

            TrayIconBuilder::new()
                .menu(&menu)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "show" => {
                        if let Some(window) = app.get_webview_window("main") {
                            let _ = window.show();
                            let _ = window.set_focus();
                        }
                    }
                    "quit" => {
                        // Cleanly terminate bundled Syncthing sidecar before exiting
                        if let Some(state) = app.try_state::<SidecarState>() {
                            if let Ok(mut guard) = state.0.lock() {
                                if let Some(child) = guard.take() {
                                    let _ = child.kill();
                                }
                            }
                        }
                        app.exit(0);
                    }
                    _ => {}
                })
                .build(app)?;

            // 2. Launch bundled LAN-only Syncthing sidecar (no global relay / no WAN discovery)
            if let Ok(sidecar_cmd) = app.shell().sidecar("syncthing") {
                if let Ok((_rx, child)) = sidecar_cmd
                    .args(["serve", "--no-browser", "--no-restart", "--no-upgrade"])
                    .spawn()
                {
                    if let Some(state) = app.try_state::<SidecarState>() {
                        if let Ok(mut guard) = state.0.lock() {
                            *guard = Some(child);
                        }
                    }
                }
            }

            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("failed to run SyncPulse Tauri desktop app");
}
