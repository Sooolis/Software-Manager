use serde::Serialize;
mod app_update;
mod inventory;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct AvailableUpdate {
    name: String,
    package_id: String,
    current: String,
    latest: String,
    source: String,
}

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

fn parse_updates(text: &str) -> Vec<AvailableUpdate> {
    let mut table = false;
    let mut updates = Vec::new();
    for line in text.lines() {
        let line = line.trim();
        if line.len() >= 5 && line.chars().all(|c| c == '-') {
            table = true;
            continue;
        }
        if !table {
            continue;
        }
        // WinGet separates columns with at least two spaces.
        let mut fields = Vec::new();
        let mut start = 0;
        let bytes = line.as_bytes();
        let mut i = 0;
        while i < bytes.len() {
            if bytes[i] == b' ' {
                let gap = i;
                while i < bytes.len() && bytes[i] == b' ' {
                    i += 1;
                }
                if i - gap >= 2 {
                    fields.push(line[start..gap].trim());
                    start = i;
                }
            } else {
                i += 1;
            }
        }
        if start < line.len() {
            fields.push(line[start..].trim());
        }
        if fields.len() == 5 && valid_id(fields[1]) && matches!(fields[4], "winget" | "msstore") {
            updates.push(AvailableUpdate {
                name: fields[0].into(),
                package_id: fields[1].into(),
                current: fields[2].into(),
                latest: fields[3].into(),
                source: fields[4].into(),
            });
        }
    }
    updates
}

#[tauri::command]
async fn scan_updates() -> Result<Vec<AvailableUpdate>, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let output = winget(&["upgrade", "--disable-interactivity"])?;
        let stdout = clean_output(&output.stdout);
        let updates = parse_updates(&stdout);
        if !output.status.success() && updates.is_empty() {
            let error = clean_output(&output.stderr);
            return Err(if error.trim().is_empty() {
                stdout.trim().chars().take(500).collect()
            } else {
                error.trim().chars().take(500).collect()
            });
        }
        Ok(updates)
    })
    .await
    .map_err(|e| e.to_string())?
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
            scan_updates,
            install_update,
            inventory::scan_inventory,
            app_update::check_app_update,
            app_update::install_app_update
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn parses_table() {
        let text = "Name  Id  Version  Available  Source\n------------------------\nVisual Studio Code  Microsoft.VisualStudioCode  1.0  2.0  winget\n1 upgrades available.";
        let updates = parse_updates(text);
        assert_eq!(updates.len(), 1);
        assert_eq!(updates[0].package_id, "Microsoft.VisualStudioCode");
    }
}
