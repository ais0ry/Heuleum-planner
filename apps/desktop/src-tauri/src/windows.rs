//! Secondary windows (created on demand from the same bundle with `?view=…`), the tray icon
//! and native window materials.
use tauri::{
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIcon, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, LogicalPosition, Manager, Runtime, WebviewUrl, WebviewWindow, WebviewWindowBuilder,
};

struct Spec {
    width: f64,
    height: f64,
    transparent: bool,
    on_top: bool,
    decorations: bool,
    skip_taskbar: bool,
    resizable: bool,
}

fn spec(label: &str) -> Option<Spec> {
    let s = |width, height, on_top, resizable| Spec { width, height, transparent: true, on_top, decorations: false, skip_taskbar: true, resizable };
    Some(match label {
        "island" => s(260.0, 44.0, true, false),
        "capture" => s(640.0, 180.0, true, false),
        "tray" => s(340.0, 460.0, true, false),
        "timer" => s(220.0, 80.0, true, false),
        "widget-today" => s(300.0, 360.0, false, true),
        "widget-next" => s(280.0, 120.0, false, true),
        "widget-habits" => s(280.0, 220.0, false, true),
        _ => return None,
    })
}

pub fn ensure<R: Runtime>(app: &AppHandle<R>, label: &str) -> tauri::Result<WebviewWindow<R>> {
    if let Some(w) = app.get_webview_window(label) {
        return Ok(w);
    }
    let Some(sp) = spec(label) else {
        return Err(tauri::Error::WindowNotFound);
    };
    let url = WebviewUrl::App(format!("index.html?view={label}").into());
    let w = WebviewWindowBuilder::new(app, label, url)
        .title("Heuleum")
        .inner_size(sp.width, sp.height)
        .transparent(sp.transparent)
        .decorations(sp.decorations)
        .always_on_top(sp.on_top)
        .skip_taskbar(sp.skip_taskbar)
        .resizable(sp.resizable)
        .shadow(false)
        .visible(false)
        .build()?;
    position(app, &w, label);
    Ok(w)
}

/// Island: top-centre of the primary monitor. Capture: upper third. Others: top-right.
fn position<R: Runtime>(app: &AppHandle<R>, w: &WebviewWindow<R>, label: &str) {
    let Ok(Some(monitor)) = app.primary_monitor() else { return };
    let scale = monitor.scale_factor();
    let size = monitor.size().to_logical::<f64>(scale);
    let sp = spec(label).unwrap_or(Spec { width: 300.0, height: 200.0, transparent: false, on_top: false, decorations: true, skip_taskbar: false, resizable: true });
    let (x, y) = match label {
        "island" => ((size.width - sp.width) / 2.0, 8.0),
        "capture" => ((size.width - sp.width) / 2.0, size.height * 0.22),
        "tray" => (size.width - sp.width - 12.0, 32.0),
        _ => (size.width - sp.width - 24.0, 48.0),
    };
    let _ = w.set_position(LogicalPosition::new(x, y));
}

#[tauri::command]
pub fn window_show<R: Runtime>(app: AppHandle<R>, label: String, show: bool) -> Result<(), String> {
    if label == "main" {
        let w = app.get_webview_window("main").ok_or("no main window")?;
        if show {
            w.show().map_err(|e| e.to_string())?;
            let _ = w.unminimize();
            w.set_focus().map_err(|e| e.to_string())?;
        } else {
            w.hide().map_err(|e| e.to_string())?;
        }
        return Ok(());
    }
    if !show {
        if let Some(w) = app.get_webview_window(&label) {
            w.hide().map_err(|e| e.to_string())?;
        }
        return Ok(());
    }
    let w = ensure(&app, &label).map_err(|e| e.to_string())?;
    w.show().map_err(|e| e.to_string())?;
    if label == "capture" || label == "tray" {
        w.set_focus().map_err(|e| e.to_string())?;
    }
    Ok(())
}

pub struct Tray<R: Runtime>(pub TrayIcon<R>);

/// Menu-bar countdown (macOS title) / tooltip (Windows) while a focus session runs.
#[tauri::command]
pub fn tray_set_status<R: Runtime>(app: AppHandle<R>, text: Option<String>) -> Result<(), String> {
    if let Some(tray) = app.try_state::<Tray<R>>() {
        #[cfg(target_os = "macos")]
        tray.0.set_title(text.as_deref()).map_err(|e| e.to_string())?;
        let tip = text.map(|t| format!("Heuleum · {t}")).unwrap_or_else(|| "Heuleum".into());
        tray.0.set_tooltip(Some(tip)).map_err(|e| e.to_string())?;
    }
    Ok(())
}

pub fn build_tray<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<()> {
    let show = MenuItem::with_id(app, "show", "Open Heuleum", true, None::<&str>)?;
    let capture = MenuItem::with_id(app, "capture", "Quick capture", true, None::<&str>)?;
    let focus = MenuItem::with_id(app, "focus", "Start focus", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&show, &capture, &focus, &PredefinedMenuItem::separator(app)?, &quit])?;

    #[cfg(target_os = "macos")]
    let icon = tauri::image::Image::from_bytes(include_bytes!("../icons/tray-template@2x.png"))?;
    #[cfg(not(target_os = "macos"))]
    let icon = tauri::image::Image::from_bytes(include_bytes!("../icons/tray.png"))?;

    let tray = TrayIconBuilder::with_id("heuleum");
    // macOS: a template image so the menu-bar icon follows light/dark menu bars.
    #[cfg(target_os = "macos")]
    let tray = tray.icon_templated(icon);
    #[cfg(not(target_os = "macos"))]
    let tray = tray.icon(icon);
    let tray = tray
        .tooltip("Heuleum")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "show" => {
                let _ = window_show(app.clone(), "main".into(), true);
            }
            "capture" => {
                let _ = window_show(app.clone(), "capture".into(), true);
            }
            "focus" => {
                let _ = app.emit("heuleum:main", serde_json::json!({ "action": "tab", "payload": "focus" }));
                let _ = window_show(app.clone(), "main".into(), true);
            }
            "quit" => {
                crate::focus::restore_hosts_now();
                app.exit(0);
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event {
                let app = tray.app_handle();
                let visible = app.get_webview_window("tray").map(|w| w.is_visible().unwrap_or(false)).unwrap_or(false);
                let _ = window_show(app.clone(), "tray".into(), !visible);
            }
        })
        .build(app)?;
    app.manage(Tray(tray));
    Ok(())
}

/// Native translucent materials behind the web content.
pub fn apply_material<R: Runtime>(w: &WebviewWindow<R>) {
    #[cfg(target_os = "macos")]
    {
        use window_vibrancy::{apply_vibrancy, NSVisualEffectMaterial, NSVisualEffectState};
        let _ = apply_vibrancy(w, NSVisualEffectMaterial::Sidebar, Some(NSVisualEffectState::FollowsWindowActiveState), None);
    }
    #[cfg(target_os = "windows")]
    {
        let _ = window_vibrancy::apply_mica(w, None);
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    let _ = w;
}
