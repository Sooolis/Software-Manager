use serde::Serialize;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InstalledApp {
    id: String,
    name: String,
    version: String,
    publisher: String,
}

#[cfg(windows)]
fn read_inventory() -> Result<Vec<InstalledApp>, String> {
    use winreg::{RegKey, enums::*};
    let path = r"Software\Microsoft\Windows\CurrentVersion\Uninstall";
    let roots = [
        (HKEY_LOCAL_MACHINE, "machine64", KEY_READ | KEY_WOW64_64KEY),
        (HKEY_LOCAL_MACHINE, "machine32", KEY_READ | KEY_WOW64_32KEY),
        (HKEY_CURRENT_USER, "user", KEY_READ),
    ];
    let mut apps = Vec::new();
    for (hive, scope, flags) in roots {
        let root = RegKey::predef(hive);
        let Ok(uninstall) = root.open_subkey_with_flags(path, flags) else {
            continue;
        };
        for entry in uninstall.enum_keys().flatten() {
            let Ok(key) = uninstall.open_subkey_with_flags(&entry, flags) else {
                continue;
            };
            if key.get_value::<u32, _>("SystemComponent").unwrap_or(0) == 1
                || key.get_value::<String, _>("ParentKeyName").is_ok()
            {
                continue;
            }
            let name = key
                .get_value::<String, _>("DisplayName")
                .unwrap_or_default();
            if name.trim().is_empty() {
                continue;
            }
            apps.push(InstalledApp {
                id: format!("{scope}:{entry}"),
                name: name.trim().to_owned(),
                version: key.get_value("DisplayVersion").unwrap_or_default(),
                publisher: key.get_value("Publisher").unwrap_or_default(),
            });
        }
    }
    apps.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    Ok(apps)
}

#[cfg(not(windows))]
fn read_inventory() -> Result<Vec<InstalledApp>, String> {
    Err("L’inventaire des applications nécessite Windows.".into())
}

#[tauri::command]
pub async fn scan_inventory() -> Result<Vec<InstalledApp>, String> {
    tauri::async_runtime::spawn_blocking(read_inventory)
        .await
        .map_err(|e| e.to_string())?
}

#[cfg(all(test, windows))]
mod tests {
    use super::*;

    #[test]
    fn reads_installed_applications() {
        let apps = read_inventory().expect("Windows inventory should be readable");
        assert!(!apps.is_empty());
        assert!(
            apps.iter()
                .all(|app| !app.name.is_empty() && !app.id.is_empty())
        );
    }
}
