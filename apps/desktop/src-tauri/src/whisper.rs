//! Optional native speech-to-text with whisper.cpp. If `whisper-cli` and a ggml model are present
//! in the app-data `whisper/` folder they are used; otherwise the app falls back to the in-app
//! Whisper model (transformers.js). Either way audio never leaves the device.
use tauri::{AppHandle, Manager, Runtime};

#[tauri::command]
pub async fn whisper_transcribe<R: Runtime>(app: AppHandle<R>, wav: Vec<u8>, lang: String) -> Result<String, String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?.join("whisper");
    let exe = dir.join(if cfg!(windows) { "whisper-cli.exe" } else { "whisper-cli" });
    let model = dir.join("ggml-base.bin");
    if !exe.exists() || !model.exists() {
        return Err("whisper not installed".into());
    }
    let lang = match lang.as_str() {
        "ru" | "ko" | "en" => lang,
        _ => "auto".into(),
    };
    let tmp = std::env::temp_dir().join(format!("heuleum-voice-{}.wav", std::process::id()));
    tokio::fs::write(&tmp, &wav).await.map_err(|e| e.to_string())?;
    let out = tokio::process::Command::new(&exe)
        .arg("-m")
        .arg(&model)
        .args(["-l", &lang, "-nt", "-np", "-f"])
        .arg(&tmp)
        .output()
        .await
        .map_err(|e| e.to_string());
    let _ = tokio::fs::remove_file(&tmp).await;
    let out = out?;
    if !out.status.success() {
        return Err("transcription failed".into());
    }
    Ok(String::from_utf8_lossy(&out.stdout).trim().to_string())
}
