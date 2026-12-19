//! Apple Reminders import (macOS). Reads incomplete reminders through Apple's own scripting
//! bridge (JavaScript for Automation); macOS asks the user for permission the first time.
use serde::{Deserialize, Serialize};

#[derive(Serialize, Deserialize)]
pub struct Reminder {
    id: String,
    title: String,
    notes: Option<String>,
    due: Option<String>,
    completed: bool,
    priority: i64,
    list: String,
}

#[cfg(target_os = "macos")]
const SCRIPT: &str = r#"
const app = Application('Reminders');
const out = [];
for (const list of app.lists()) {
  const name = list.name();
  const items = list.reminders.whose({ completed: false });
  const ids = items.id(), titles = items.name(), bodies = items.body(), dues = items.dueDate(), prios = items.priority();
  for (let i = 0; i < ids.length; i++) {
    out.push({ id: ids[i], title: titles[i], notes: bodies[i] || null, due: dues[i] ? dues[i].toISOString() : null, completed: false, priority: prios[i] || 0, list: name });
  }
}
JSON.stringify(out);
"#;

#[tauri::command]
pub async fn reminders_list() -> Result<Vec<Reminder>, String> {
    #[cfg(target_os = "macos")]
    {
        let out = tokio::process::Command::new("osascript")
            .args(["-l", "JavaScript", "-e", SCRIPT])
            .output()
            .await
            .map_err(|e| e.to_string())?;
        if !out.status.success() {
            return Err(String::from_utf8_lossy(&out.stderr).trim().to_string());
        }
        serde_json::from_slice(&out.stdout).map_err(|e| e.to_string())
    }
    #[cfg(not(target_os = "macos"))]
    Err("Reminders import needs macOS".into())
}
