//! Heuleum desktop shell. The whole UI is the web app (apps/web); this crate adds what a browser
//! can't do: OS keychain, global hotkey, tray, island and widget windows, focus blocking,
//! the local llama.cpp runtime and native window materials.
mod focus;
mod mul;
mod oauth;
mod reminders;
mod secrets;
mod whisper;
mod windows;

use tauri::{Emitter, Manager, RunEvent, WindowEvent};

pub fn run() {
    let builder = tauri::Builder::default()
        // A second launch (or a heuleum:// link) focuses the running app instead.
        .plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            if let Some(url) = argv.iter().find(|a| a.starts_with("heuleum://")) {
                let _ = app.emit("heuleum:deep-link", url.clone());
            }
            let _ = windows::window_show(app.clone(), "main".into(), true);
        }))
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_autostart::init(tauri_plugin_autostart::MacosLauncher::LaunchAgent, Some(vec!["--hidden"])))
        .plugin(
            tauri_plugin_window_state::Builder::new()
                .with_denylist(&["island", "capture", "tray", "timer"])
                .build(),
        )
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_sql::Builder::new().build())
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_http::init());

    #[cfg(feature = "updater")]
    let builder = builder.plugin(tauri_plugin_updater::Builder::new().build());

    builder
        .manage(mul::MulState::default())
        .invoke_handler(tauri::generate_handler![
            secrets::secret_get,
            secrets::secret_set,
            windows::window_show,
            windows::tray_set_status,
            focus::focus_block_sites,
            focus::focus_unblock_sites,
            focus::focus_watch_apps,
            focus::focus_unwatch_apps,
            mul::mul_status,
            mul::mul_download,
            mul::mul_pause,
            mul::mul_start,
            whisper::whisper_transcribe,
            oauth::oauth_loopback_start,
            oauth::oauth_loopback_wait,
            reminders::reminders_list,
        ])
        .setup(|app| {
            let handle = app.handle().clone();
            focus::init(&handle);
            windows::build_tray(&handle)?;

            {
                use tauri_plugin_deep_link::DeepLinkExt;
                let h = handle.clone();
                app.deep_link().on_open_url(move |event| {
                    for url in event.urls() {
                        let _ = h.emit("heuleum:deep-link", url.to_string());
                    }
                });
            }

            if let Some(main) = app.get_webview_window("main") {
                windows::apply_material(&main);
                // Launched at login: start in the tray; otherwise show the window.
                if !std::env::args().any(|a| a == "--hidden") {
                    let _ = main.show();
                }
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            // Closing the main window keeps Heuleum running in the tray (Quit is in the tray menu).
            if let WindowEvent::CloseRequested { api, .. } = event {
                if window.label() == "main" {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .build(tauri::generate_context!())
        .expect("error while building Heuleum")
        .run(|app, event| {
            if let RunEvent::Exit = event {
                focus::restore_hosts_now();
                let state = app.state::<mul::MulState>();
                tauri::async_runtime::block_on(mul::shutdown(&state));
            }
        });
}
