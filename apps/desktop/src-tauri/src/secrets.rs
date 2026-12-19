//! Device-only secrets (calendar tokens, the sync data key) in the OS keychain:
//! macOS Keychain, Windows Credential Manager, Secret Service on Linux.
//! Nothing here is ever synced.

const SERVICE: &str = "app.heuleum.planner";

fn entry(name: &str) -> Result<keyring::Entry, String> {
    keyring::Entry::new(SERVICE, name).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn secret_get(name: String) -> Result<Option<String>, String> {
    match entry(&name)?.get_password() {
        Ok(v) => Ok(Some(v)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

#[tauri::command]
pub fn secret_set(name: String, value: Option<String>) -> Result<(), String> {
    let e = entry(&name)?;
    match value {
        Some(v) => e.set_password(&v).map_err(|e| e.to_string()),
        None => match e.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(err) => Err(err.to_string()),
        },
    }
}
