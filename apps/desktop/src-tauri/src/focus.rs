//! Focus-mode blocking.
//!
//! Sites: entries are added to the system hosts file between marker lines and removed when the
//! session ends. A marker file records that a block is active, so if the app crashes or is killed
//! the block is lifted on the next launch (and on quit).
//!
//! Editing the hosts file needs admin rights:
//!  - macOS / Linux: on first use we install a tiny root-owned helper plus a sudoers rule that lets
//!    only this user run only that helper. That is the one admin prompt. The helper accepts nothing
//!    but validated domain names and only ever writes `0.0.0.0` lines inside its own marker block.
//!  - Windows: each change runs an elevated PowerShell step (a UAC prompt), see DECISIONS.md.
//!
//! Apps: we don't kill anything. While a session runs, a watcher checks running processes and,
//! if a blocked app is open, brings Heuleum forward with a gentle reminder.
use std::{
    path::PathBuf,
    process::Command,
    sync::{Mutex, OnceLock},
    time::Duration,
};
use sysinfo::{ProcessRefreshKind, ProcessesToUpdate, System};
use tauri::{AppHandle, Emitter, Manager, Runtime};

const BEGIN: &str = "# >>> heuleum focus";
const END: &str = "# <<< heuleum focus";
#[cfg(unix)]
const HELPER: &str = "/usr/local/libexec/heuleum-hosts";

static MARKER: OnceLock<PathBuf> = OnceLock::new();
static WATCH: Mutex<Option<tauri::async_runtime::JoinHandle<()>>> = Mutex::new(None);

pub fn init<R: Runtime>(app: &AppHandle<R>) {
    if let Ok(dir) = app.path().app_data_dir() {
        let _ = std::fs::create_dir_all(&dir);
        let _ = MARKER.set(dir.join("focus-block.active"));
    }
    // Crash recovery: a block left behind by a previous run is lifted now.
    restore_hosts_now();
}

fn marker() -> Option<&'static PathBuf> {
    MARKER.get()
}

pub fn valid_domain(d: &str) -> bool {
    let d = d.trim();
    !d.is_empty()
        && d.len() <= 253
        && d.contains('.')
        && d.chars().all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-')
        && !d.starts_with('.')
        && !d.starts_with('-')
}

fn clean(domains: &[String]) -> Vec<String> {
    let mut out: Vec<String> = domains
        .iter()
        .map(|d| {
            let d = d.trim().to_lowercase();
            let d = d.trim_start_matches("https://").trim_start_matches("http://");
            let d = d.split('/').next().unwrap_or("").trim_start_matches("www.").to_string();
            d
        })
        .filter(|d| valid_domain(d))
        .collect();
    out.sort();
    out.dedup();
    out
}

/// The hosts-file block for these domains (pure; unit-tested). Used directly on Windows;
/// the Unix helper script writes the same format.
#[cfg_attr(unix, allow(dead_code))]
pub fn hosts_block(domains: &[String]) -> String {
    let mut s = format!("{BEGIN}\n");
    for d in domains {
        for host in [d.clone(), format!("www.{d}")] {
            s.push_str(&format!("0.0.0.0 {host}\n:: {host}\n"));
        }
    }
    s.push_str(END);
    s.push('\n');
    s
}

/// Removes our block from hosts-file text (pure; unit-tested).
#[cfg_attr(unix, allow(dead_code))]
pub fn strip_block(hosts: &str) -> String {
    let mut out = String::new();
    let mut inside = false;
    for line in hosts.lines() {
        if line.trim() == BEGIN {
            inside = true;
            continue;
        }
        if line.trim() == END {
            inside = false;
            continue;
        }
        if !inside {
            out.push_str(line);
            out.push('\n');
        }
    }
    out
}

// ---------- macOS / Linux helper ----------
#[cfg(unix)]
fn helper_script() -> String {
    format!(
        r#"#!/bin/sh
# Heuleum focus helper. Installed once; runs as root via a sudoers rule limited to this file.
# Usage: heuleum-hosts block domain...   |   heuleum-hosts unblock
set -eu
HOSTS=/etc/hosts
BEGIN='{BEGIN}'
END='{END}'
TMP=$(mktemp)
awk -v b="$BEGIN" -v e="$END" '$0==b{{skip=1;next}} $0==e{{skip=0;next}} !skip' "$HOSTS" > "$TMP"
if [ "${{1:-}}" = "block" ]; then
  shift
  echo "$BEGIN" >> "$TMP"
  for d in "$@"; do
    case "$d" in
      *[!A-Za-z0-9.-]*|''|.*|-*) continue ;;
    esac
    printf '0.0.0.0 %s\n:: %s\n0.0.0.0 www.%s\n:: www.%s\n' "$d" "$d" "$d" "$d" >> "$TMP"
  done
  echo "$END" >> "$TMP"
fi
cat "$TMP" > "$HOSTS"
rm -f "$TMP"
if command -v dscacheutil >/dev/null 2>&1; then dscacheutil -flushcache; killall -HUP mDNSResponder 2>/dev/null || true; fi
if command -v resolvectl >/dev/null 2>&1; then resolvectl flush-caches 2>/dev/null || true; fi
"#
    )
}

#[cfg(unix)]
fn helper_ready() -> bool {
    Command::new("sudo").args(["-n", "-l", HELPER]).output().map(|o| o.status.success()).unwrap_or(false)
}

#[cfg(unix)]
fn install_helper() -> Result<(), String> {
    let user = std::env::var("USER").map_err(|_| "unknown user")?;
    if !user.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-' || c == '.') {
        return Err("unexpected user name".into());
    }
    let tmp = std::env::temp_dir().join("heuleum-hosts");
    std::fs::write(&tmp, helper_script()).map_err(|e| e.to_string())?;
    let rule = format!("{user} ALL=(root) NOPASSWD: {HELPER}\n");
    let rule_tmp = std::env::temp_dir().join("heuleum-sudoers");
    std::fs::write(&rule_tmp, rule).map_err(|e| e.to_string())?;
    let script = format!(
        "mkdir -p /usr/local/libexec && install -o root -m 0755 '{}' '{HELPER}' && visudo -cf '{}' && install -o root -m 0440 '{}' /etc/sudoers.d/heuleum-hosts",
        tmp.display(),
        rule_tmp.display(),
        rule_tmp.display()
    );
    #[cfg(target_os = "macos")]
    let status = Command::new("osascript")
        .args(["-e", &format!("do shell script \"{}\" with administrator privileges", script.replace('"', "\\\""))])
        .status();
    #[cfg(not(target_os = "macos"))]
    let status = Command::new("pkexec").args(["sh", "-c", &script]).status();
    let _ = std::fs::remove_file(&tmp);
    let _ = std::fs::remove_file(&rule_tmp);
    match status {
        Ok(s) if s.success() => Ok(()),
        _ => Err("admin permission was not granted".into()),
    }
}

#[cfg(unix)]
fn run_helper(args: &[String]) -> Result<(), String> {
    if !helper_ready() {
        install_helper()?;
    }
    let ok = Command::new("sudo").arg("-n").arg(HELPER).args(args).status().map(|s| s.success()).unwrap_or(false);
    if ok { Ok(()) } else { Err("could not update the hosts file".into()) }
}

// ---------- Windows ----------
#[cfg(windows)]
fn run_helper(args: &[String]) -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    let hosts = r"C:\Windows\System32\drivers\etc\hosts";
    let current = std::fs::read_to_string(hosts).unwrap_or_default();
    let mut next = strip_block(&current);
    if args.first().map(|s| s.as_str()) == Some("block") {
        next.push_str(&hosts_block(&args[1..].to_vec()));
    }
    // Write the new content to a temp file, then copy it over the hosts file elevated.
    let tmp = std::env::temp_dir().join("heuleum-hosts.txt");
    std::fs::write(&tmp, next).map_err(|e| e.to_string())?;
    let inner = format!("Copy-Item -LiteralPath '{}' -Destination '{hosts}' -Force; ipconfig /flushdns | Out-Null", tmp.display());
    let status = Command::new("powershell")
        .creation_flags(0x0800_0000) // CREATE_NO_WINDOW
        .args([
            "-NoProfile",
            "-Command",
            &format!("Start-Process powershell -Verb RunAs -Wait -WindowStyle Hidden -ArgumentList '-NoProfile','-Command',\"{}\"", inner.replace('"', "`\"")),
        ])
        .status();
    let _ = std::fs::remove_file(&tmp);
    match status {
        Ok(s) if s.success() => Ok(()),
        _ => Err("admin permission was not granted".into()),
    }
}

#[tauri::command]
pub async fn focus_block_sites(domains: Vec<String>) -> Result<(), String> {
    let list = clean(&domains);
    if list.is_empty() {
        return Ok(());
    }
    let mut args = vec!["block".to_string()];
    args.extend(list);
    tokio::task::spawn_blocking(move || run_helper(&args)).await.map_err(|e| e.to_string())??;
    if let Some(m) = marker() {
        let _ = std::fs::write(m, "1");
    }
    Ok(())
}

#[tauri::command]
pub async fn focus_unblock_sites() -> Result<(), String> {
    tokio::task::spawn_blocking(|| run_helper(&["unblock".to_string()])).await.map_err(|e| e.to_string())??;
    if let Some(m) = marker() {
        let _ = std::fs::remove_file(m);
    }
    Ok(())
}

/// Lifts a block if one is recorded as active. Blocking call; used on launch and on quit.
pub fn restore_hosts_now() {
    if let Some(m) = marker() {
        if m.exists() && run_helper(&["unblock".to_string()]).is_ok() {
            let _ = std::fs::remove_file(m);
        }
    }
}

#[tauri::command]
pub fn focus_watch_apps<R: Runtime>(app: AppHandle<R>, apps: Vec<String>, task: String) {
    focus_unwatch_apps();
    let names: Vec<String> = apps.iter().map(|a| a.trim().to_lowercase()).filter(|a| !a.is_empty()).collect();
    if names.is_empty() {
        return;
    }
    let handle = tauri::async_runtime::spawn(async move {
        let mut sys = System::new();
        let mut last_nudge = std::time::Instant::now() - Duration::from_secs(600);
        loop {
            tokio::time::sleep(Duration::from_secs(3)).await;
            sys.refresh_processes_specifics(ProcessesToUpdate::All, true, ProcessRefreshKind::nothing());
            let hit = sys.processes().values().find_map(|p| {
                let n = p.name().to_string_lossy().to_lowercase();
                names.iter().find(|b| n.contains(b.as_str())).cloned()
            });
            if let Some(name) = hit {
                // At most one reminder a minute; never a modal, never a kill.
                if last_nudge.elapsed() >= Duration::from_secs(60) {
                    last_nudge = std::time::Instant::now();
                    let _ = app.emit("heuleum:focus-blocked-app", serde_json::json!({ "app": name, "task": task }));
                    if let Some(w) = app.get_webview_window("main") {
                        let _ = w.show();
                        let _ = w.set_focus();
                    }
                }
            }
        }
    });
    if let Ok(mut g) = WATCH.lock() {
        *g = Some(handle);
    }
}

#[tauri::command]
pub fn focus_unwatch_apps() {
    if let Ok(mut g) = WATCH.lock() {
        if let Some(h) = g.take() {
            h.abort();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cleans_and_validates_domains() {
        let got = clean(&["https://www.YouTube.com/watch".into(), "reddit.com".into(), "bad domain".into(), "x;rm".into(), "localhost".into()]);
        assert_eq!(got, vec!["reddit.com".to_string(), "youtube.com".to_string()]);
    }

    #[test]
    fn block_round_trips() {
        let original = "127.0.0.1 localhost\n";
        let blocked = format!("{original}{}", hosts_block(&["x.com".into()]));
        assert!(blocked.contains("0.0.0.0 www.x.com"));
        assert_eq!(strip_block(&blocked), original);
    }
}

#[cfg(all(test, unix))]
mod helper_tests {
    use super::*;

    /// Runs the real helper script against a scratch hosts file.
    #[test]
    fn helper_blocks_and_restores() {
        let dir = std::env::temp_dir().join(format!("heuleum-helper-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let hosts = dir.join("hosts");
        let original = "127.0.0.1 localhost\n::1 localhost\n";
        std::fs::write(&hosts, original).unwrap();
        let script = helper_script().replace("HOSTS=/etc/hosts", &format!("HOSTS={}", hosts.display()));
        let path = dir.join("helper.sh");
        std::fs::write(&path, script).unwrap();
        let run = |args: &[&str]| Command::new("sh").arg(&path).args(args).status().unwrap().success();

        assert!(run(&["block", "youtube.com", "evil;rm -rf", "x.com"]));
        let blocked = std::fs::read_to_string(&hosts).unwrap();
        assert!(blocked.starts_with(original));
        assert!(blocked.contains("0.0.0.0 www.youtube.com"));
        assert!(blocked.contains("0.0.0.0 x.com"));
        assert!(!blocked.contains("evil"));
        // Blocking again replaces the block rather than stacking it.
        assert!(run(&["block", "x.com"]));
        assert_eq!(std::fs::read_to_string(&hosts).unwrap().matches(BEGIN).count(), 1);
        assert!(run(&["unblock"]));
        assert_eq!(std::fs::read_to_string(&hosts).unwrap(), original);
        let _ = std::fs::remove_dir_all(&dir);
    }
}
