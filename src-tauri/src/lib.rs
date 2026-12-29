mod app_update;
mod catalog;
mod inventory;

#[cfg(windows)]
fn winget(args: &[&str]) -> Result<std::process::Output, String> {
    use std::os::windows::process::CommandExt;
    std::process::Command::new("winget")
        .args(args)
        .creation_flags(0x08000000)
        .output()
        .map_err(|e| format!("WinGet est indisponible : {e}"))
}

#[cfg(not(windows))]
fn winget(_args: &[&str]) -> Result<std::process::Output, String> {
    Err("Cette fonction est disponible sous Windows avec WinGet.".into())
}

fn clean_output(bytes: &[u8]) -> String {
    let text = String::from_utf8_lossy(bytes);
    let mut result = String::new();
    let mut chars = text.chars().peekable();
    while let Some(c) = chars.next() {
        if c == '\u{1b}' && chars.peek() == Some(&'[') {
            chars.next();
            for next in chars.by_ref() {
                if ('@'..='~').contains(&next) {
                    break;
                }
            }
        } else if c != '\r' {
            result.push(c);
        }
    }
    result
}

fn valid_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 200
        && id
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || b".-_+".contains(&c))
}

#[tauri::command]
async fn install_update(package_id: String, source: String) -> Result<(), String> {
    if !valid_id(&package_id) || !matches!(source.as_str(), "winget" | "msstore") {
        return Err("Identifiant de paquet invalide.".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let output = winget(&[
            "upgrade",
            "--id",
            &package_id,
            "--exact",
            "--source",
            &source,
            "--disable-interactivity",
        ])?;
        if output.status.success() {
            Ok(())
        } else {
            let message = format!(
                "{} {}",
                clean_output(&output.stdout),
                clean_output(&output.stderr)
            );
            Err(format!(
                "WinGet a terminé avec le code {}. {}",
                output.status,
                message.trim().chars().take(700).collect::<String>()
            ))
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
            install_update,
            inventory::scan_inventory,
            catalog::scan_catalog,
            catalog::resolve_versions,
            app_update::check_app_update,
            app_update::install_app_update
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
