//! Mul's desktop runtime: llama.cpp's `llama-server` on 127.0.0.1 with a Qwen2.5 GGUF model.
//!
//! Both the server binary (official llama.cpp GitHub release) and the model (Hugging Face) are
//! downloaded once into the app-data folder, resumably, and verified against the SHA-256 the
//! source publishes. Nothing is sent anywhere: the server only listens on loopback.
use futures_util::StreamExt;
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::{
    path::{Path, PathBuf},
    sync::atomic::{AtomicBool, Ordering},
    time::Duration,
};
use tauri::{AppHandle, Emitter, Manager, Runtime};
use tokio::{io::AsyncWriteExt, process::Child, sync::Mutex};

static PAUSE: AtomicBool = AtomicBool::new(false);

#[derive(Default)]
pub struct MulState {
    server: Mutex<Option<(String, u16, Child)>>,
    downloading: Mutex<()>,
}

struct ModelSpec {
    repo: &'static str,
    files: &'static [&'static str],
}

fn model(size: &str) -> Result<ModelSpec, String> {
    Ok(match size {
        "light" => ModelSpec { repo: "Qwen/Qwen2.5-1.5B-Instruct-GGUF", files: &["qwen2.5-1.5b-instruct-q4_k_m.gguf"] },
        "default" => ModelSpec { repo: "Qwen/Qwen2.5-3B-Instruct-GGUF", files: &["qwen2.5-3b-instruct-q4_k_m.gguf"] },
        // The 7B Q4_K_M file is published in two parts; llama.cpp loads the set from the first.
        "smart" => ModelSpec {
            repo: "Qwen/Qwen2.5-7B-Instruct-GGUF",
            files: &["qwen2.5-7b-instruct-q4_k_m-00001-of-00002.gguf", "qwen2.5-7b-instruct-q4_k_m-00002-of-00002.gguf"],
        },
        _ => return Err(format!("unknown model size {size}")),
    })
}

fn dirs<R: Runtime>(app: &AppHandle<R>) -> Result<(PathBuf, PathBuf), String> {
    let base = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let models = base.join("models");
    let bin = base.join("llama");
    std::fs::create_dir_all(&models).map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&bin).map_err(|e| e.to_string())?;
    Ok((models, bin))
}

fn server_exe(bin: &Path) -> Option<PathBuf> {
    let name = if cfg!(windows) { "llama-server.exe" } else { "llama-server" };
    find_file(bin, name)
}

fn find_file(dir: &Path, name: &str) -> Option<PathBuf> {
    for entry in std::fs::read_dir(dir).ok()?.flatten() {
        let p = entry.path();
        if p.is_dir() {
            if let Some(f) = find_file(&p, name) {
                return Some(f);
            }
        } else if p.file_name().and_then(|n| n.to_str()) == Some(name) {
            return Some(p);
        }
    }
    None
}

fn downloaded(models: &Path, spec: &ModelSpec) -> bool {
    spec.files.iter().all(|f| models.join(f).exists())
}

fn client() -> reqwest::Client {
    reqwest::Client::builder().user_agent("Heuleum-Planner").connect_timeout(Duration::from_secs(20)).build().expect("http client")
}

#[derive(Serialize, Clone)]
struct Progress {
    progress: f64,
    text: String,
}

struct Reporter<'a, R: Runtime> {
    app: &'a AppHandle<R>,
    done: u64,
    total: u64,
    last: std::time::Instant,
}

impl<R: Runtime> Reporter<'_, R> {
    fn add(&mut self, n: u64, text: &str) {
        self.done += n;
        if self.last.elapsed() >= Duration::from_millis(250) {
            self.last = std::time::Instant::now();
            let progress = if self.total > 0 { (self.done as f64 / self.total as f64).min(1.0) } else { 0.0 };
            let _ = self.app.emit("heuleum:mul-progress", Progress { progress, text: text.into() });
        }
    }
}

/// Resumable download into `dest` via a `.part` file, verified against `sha256` when known.
async fn fetch<R: Runtime>(url: &str, dest: &Path, sha256: Option<String>, rep: &mut Reporter<'_, R>, label: &str) -> Result<(), String> {
    if dest.exists() {
        return Ok(());
    }
    let part = dest.with_extension("part");
    let have = tokio::fs::metadata(&part).await.map(|m| m.len()).unwrap_or(0);
    rep.add(have, label);
    let mut req = client().get(url);
    if have > 0 {
        req = req.header("Range", format!("bytes={have}-"));
    }
    let res = req.send().await.map_err(|e| e.to_string())?;
    if !res.status().is_success() {
        return Err(format!("download failed ({}) for {label}", res.status()));
    }
    let resumed = res.status() == reqwest::StatusCode::PARTIAL_CONTENT;
    let mut file = tokio::fs::OpenOptions::new()
        .create(true)
        .append(resumed)
        .write(true)
        .truncate(!resumed)
        .open(&part)
        .await
        .map_err(|e| e.to_string())?;
    if !resumed {
        rep.done -= have.min(rep.done);
    }
    let mut stream = res.bytes_stream();
    while let Some(chunk) = stream.next().await {
        if PAUSE.load(Ordering::SeqCst) {
            file.flush().await.ok();
            return Err("paused".into());
        }
        let chunk = chunk.map_err(|e| e.to_string())?;
        file.write_all(&chunk).await.map_err(|e| e.to_string())?;
        rep.add(chunk.len() as u64, label);
    }
    file.flush().await.map_err(|e| e.to_string())?;
    drop(file);
    if let Some(expected) = sha256 {
        let path = part.clone();
        let actual = tokio::task::spawn_blocking(move || -> Result<String, String> {
            let mut f = std::fs::File::open(&path).map_err(|e| e.to_string())?;
            let mut h = Sha256::new();
            std::io::copy(&mut f, &mut h).map_err(|e| e.to_string())?;
            Ok(hex::encode(h.finalize()))
        })
        .await
        .map_err(|e| e.to_string())??;
        if !actual.eq_ignore_ascii_case(expected.trim_matches('"')) {
            let _ = tokio::fs::remove_file(&part).await;
            return Err(format!("checksum mismatch for {label}"));
        }
    }
    tokio::fs::rename(&part, dest).await.map_err(|e| e.to_string())
}

/// Size and SHA-256 of a Hugging Face LFS file (from `x-linked-size` / `x-linked-etag`).
async fn hf_meta(url: &str) -> (u64, Option<String>) {
    let Ok(res) = client().head(url).send().await else { return (0, None) };
    let h = res.headers();
    let size = h.get("x-linked-size").and_then(|v| v.to_str().ok()).and_then(|v| v.parse().ok()).unwrap_or(0);
    let sha = h.get("x-linked-etag").and_then(|v| v.to_str().ok()).map(|v| v.trim_matches('"').to_string()).filter(|v| v.len() == 64);
    (size, sha)
}

fn release_asset_pattern() -> &'static [&'static str] {
    if cfg!(all(target_os = "macos", target_arch = "aarch64")) {
        &["bin-macos-arm64"]
    } else if cfg!(target_os = "macos") {
        &["bin-macos-x64"]
    } else if cfg!(target_os = "windows") {
        &["bin-win-vulkan-x64", "bin-win-cpu-x64"]
    } else {
        &["bin-ubuntu-x64"]
    }
}

/// Picks the platform's llama.cpp release asset: (url, size, sha256).
async fn llama_asset() -> Result<(String, u64, Option<String>), String> {
    #[derive(serde::Deserialize)]
    struct Asset {
        name: String,
        browser_download_url: String,
        size: u64,
        digest: Option<String>,
    }
    #[derive(serde::Deserialize)]
    struct Release {
        assets: Vec<Asset>,
    }
    let rel: Release = client()
        .get("https://api.github.com/repos/ggml-org/llama.cpp/releases/latest")
        .send()
        .await
        .map_err(|e| e.to_string())?
        .json()
        .await
        .map_err(|e| e.to_string())?;
    for pat in release_asset_pattern() {
        if let Some(a) = rel.assets.iter().find(|a| a.name.contains(pat) && a.name.ends_with(".zip")) {
            let sha = a.digest.as_ref().and_then(|d| d.strip_prefix("sha256:")).map(String::from);
            return Ok((a.browser_download_url.clone(), a.size, sha));
        }
    }
    Err("no llama.cpp build for this platform".into())
}

fn unzip(zip_path: &Path, dest: &Path) -> Result<(), String> {
    let f = std::fs::File::open(zip_path).map_err(|e| e.to_string())?;
    let mut z = zip::ZipArchive::new(f).map_err(|e| e.to_string())?;
    for i in 0..z.len() {
        let mut entry = z.by_index(i).map_err(|e| e.to_string())?;
        let Some(rel) = entry.enclosed_name() else { continue };
        let out = dest.join(rel);
        if entry.is_dir() {
            std::fs::create_dir_all(&out).map_err(|e| e.to_string())?;
            continue;
        }
        if let Some(p) = out.parent() {
            std::fs::create_dir_all(p).map_err(|e| e.to_string())?;
        }
        let mut w = std::fs::File::create(&out).map_err(|e| e.to_string())?;
        std::io::copy(&mut entry, &mut w).map_err(|e| e.to_string())?;
        #[cfg(unix)]
        if let Some(mode) = entry.unix_mode() {
            use std::os::unix::fs::PermissionsExt;
            let _ = std::fs::set_permissions(&out, std::fs::Permissions::from_mode(mode));
        }
    }
    Ok(())
}

#[derive(Serialize)]
pub struct Status {
    port: Option<u16>,
    downloaded: bool,
}

#[tauri::command]
pub async fn mul_status<R: Runtime>(app: AppHandle<R>, state: tauri::State<'_, MulState>, size: String) -> Result<Status, String> {
    let (models, bin) = dirs(&app)?;
    let spec = model(&size)?;
    let ready = downloaded(&models, &spec) && server_exe(&bin).is_some();
    if !ready {
        return Ok(Status { port: None, downloaded: false });
    }
    // Downloaded: make sure the server is up so Mul is ready on launch.
    let port = start(&app, &state, &size).await.ok();
    Ok(Status { port, downloaded: true })
}

#[tauri::command]
pub async fn mul_download<R: Runtime>(app: AppHandle<R>, state: tauri::State<'_, MulState>, size: String) -> Result<(), String> {
    let _guard = state.downloading.try_lock().map_err(|_| "already downloading")?;
    PAUSE.store(false, Ordering::SeqCst);
    let (models, bin) = dirs(&app)?;
    let spec = model(&size)?;

    let need_server = server_exe(&bin).is_none();
    let asset = if need_server { Some(llama_asset().await?) } else { None };
    let mut metas = Vec::new();
    for f in spec.files {
        let url = format!("https://huggingface.co/{}/resolve/main/{}", spec.repo, f);
        let (size, sha) = hf_meta(&url).await;
        metas.push((url, *f, size, sha));
    }
    let total = asset.as_ref().map(|a| a.1).unwrap_or(0) + metas.iter().map(|m| m.2).sum::<u64>();
    let mut rep = Reporter { app: &app, done: 0, total, last: std::time::Instant::now() - Duration::from_secs(1) };

    if let Some((url, _, sha)) = asset {
        let zip_path = bin.join("llama.zip");
        fetch(&url, &zip_path, sha, &mut rep, "llama.cpp").await?;
        let (z, d) = (zip_path.clone(), bin.clone());
        tokio::task::spawn_blocking(move || unzip(&z, &d)).await.map_err(|e| e.to_string())??;
        let _ = std::fs::remove_file(&zip_path);
        if server_exe(&bin).is_none() {
            return Err("llama-server missing from the release".into());
        }
    }
    for (url, file, _, sha) in metas {
        fetch(&url, &models.join(file), sha, &mut rep, file).await?;
    }
    let _ = app.emit("heuleum:mul-progress", Progress { progress: 1.0, text: "ready".into() });
    Ok(())
}

#[tauri::command]
pub fn mul_pause() {
    PAUSE.store(true, Ordering::SeqCst);
}

#[tauri::command]
pub async fn mul_start<R: Runtime>(app: AppHandle<R>, state: tauri::State<'_, MulState>, size: String) -> Result<u16, String> {
    start(&app, &state, &size).await
}

async fn start<R: Runtime>(app: &AppHandle<R>, state: &MulState, size: &str) -> Result<u16, String> {
    let mut guard = state.server.lock().await;
    if let Some((running, port, child)) = guard.as_mut() {
        if running == size && child.try_wait().map(|s| s.is_none()).unwrap_or(false) {
            return Ok(*port);
        }
        let _ = child.kill().await;
    }
    *guard = None;
    let (models, bin) = dirs(app)?;
    let spec = model(size)?;
    let exe = server_exe(&bin).ok_or("llama-server not downloaded")?;
    let port = std::net::TcpListener::bind("127.0.0.1:0").and_then(|l| l.local_addr()).map(|a| a.port()).map_err(|e| e.to_string())?;
    let mut cmd = tokio::process::Command::new(&exe);
    cmd.arg("-m")
        .arg(models.join(spec.files[0]))
        .args(["--host", "127.0.0.1", "--port", &port.to_string(), "-c", "8192", "--jinja", "-ngl", "99"])
        .current_dir(exe.parent().unwrap_or(&bin))
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .kill_on_drop(true);
    #[cfg(windows)]
    cmd.creation_flags(0x0800_0000);
    let child = cmd.spawn().map_err(|e| e.to_string())?;
    // Wait for the model to load (health turns 200).
    let url = format!("http://127.0.0.1:{port}/health");
    for _ in 0..240 {
        if let Ok(r) = client().get(&url).send().await {
            if r.status().is_success() {
                *guard = Some((size.to_string(), port, child));
                return Ok(port);
            }
        }
        tokio::time::sleep(Duration::from_millis(500)).await;
    }
    Err("llama-server did not start".into())
}

pub async fn shutdown(state: &MulState) {
    if let Some((_, _, mut child)) = state.server.lock().await.take() {
        let _ = child.kill().await;
    }
}
