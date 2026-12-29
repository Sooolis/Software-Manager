use semver::Version;
use serde::{Deserialize, Serialize};
use std::io::Write;

const RELEASE_API: &str = "https://api.github.com/repos/Sooolis/Software-Manager/releases/latest";
const DOWNLOAD_BASE: &str = "https://github.com/Sooolis/Software-Manager/releases/download/";

#[derive(Deserialize)]
struct Release {
    tag_name: String,
    html_url: String,
    assets: Vec<Asset>,
}
#[derive(Deserialize)]
struct Asset {
    name: String,
    browser_download_url: String,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    version: String,
    current: String,
    available: bool,
    release_url: String,
}

fn client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .user_agent("VersionHub")
        .timeout(std::time::Duration::from_secs(180))
        .build()
        .map_err(|e| e.to_string())
}

async fn latest_release(client: &reqwest::Client) -> Result<(UpdateInfo, Option<String>), String> {
    let release: Release = client
        .get(RELEASE_API)
        .header("Accept", "application/vnd.github+json")
        .send()
        .await
        .map_err(|e| format!("GitHub est inaccessible : {e}"))?
        .error_for_status()
        .map_err(|e| format!("GitHub a renvoyé une erreur : {e}"))?
        .json()
        .await
        .map_err(|e| format!("Réponse GitHub invalide : {e}"))?;
    let version = Version::parse(release.tag_name.trim_start_matches('v'))
        .map_err(|_| "Version GitHub invalide.".to_string())?;
    let current = Version::parse(env!("CARGO_PKG_VERSION")).map_err(|e| e.to_string())?;
    let name = format!("VersionHub_{}_x64-setup.exe", version);
    let expected = format!("{DOWNLOAD_BASE}{}/{}", release.tag_name, name);
    let url = release
        .assets
        .into_iter()
        .find(|a| a.name == name && a.browser_download_url == expected)
        .map(|a| a.browser_download_url);
    Ok((
        UpdateInfo {
            version: version.to_string(),
            current: current.to_string(),
            available: version > current,
            release_url: release.html_url,
        },
        url,
    ))
}

#[tauri::command]
pub async fn check_app_update() -> Result<UpdateInfo, String> {
    let (info, _) = latest_release(&client()?).await?;
    Ok(info)
}

#[tauri::command]
pub async fn install_app_update(app: tauri::AppHandle) -> Result<(), String> {
    if !cfg!(all(windows, target_arch = "x86_64")) {
        return Err("Cet installateur est réservé à Windows x64.".into());
    }
    let client = client()?;
    let (info, url) = latest_release(&client).await?;
    if !info.available {
        return Err("VersionHub est déjà à jour.".into());
    }
    let url = url.ok_or("Installateur Windows introuvable dans la release.")?;
    let response = client
        .get(url)
        .send()
        .await
        .map_err(|e| e.to_string())?
        .error_for_status()
        .map_err(|e| e.to_string())?;
    const LIMIT: u64 = 150 * 1024 * 1024;
    if response.content_length().unwrap_or(0) > LIMIT {
        return Err("Installateur trop volumineux.".into());
    }
    let bytes = response.bytes().await.map_err(|e| e.to_string())?;
    if bytes.len() as u64 > LIMIT {
        return Err("Installateur trop volumineux.".into());
    }
    let path = std::env::temp_dir().join(format!(
        "VersionHub-{}-{}-setup.exe",
        info.version,
        std::process::id()
    ));
    let mut file = std::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&path)
        .map_err(|e| format!("Création du fichier impossible : {e}"))?;
    file.write_all(&bytes)
        .map_err(|e| format!("Écriture impossible : {e}"))?;
    drop(file);
    std::process::Command::new(&path)
        .spawn()
        .map_err(|e| format!("Lancement de l’installateur impossible : {e}"))?;
    app.exit(0);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    #[ignore = "Requires access to GitHub"]
    fn reads_latest_release() {
        tauri::async_runtime::block_on(async {
            let (info, installer) = latest_release(&client().unwrap()).await.unwrap();
            assert!(!info.version.is_empty());
            assert!(installer.is_some());
        });
    }
}
