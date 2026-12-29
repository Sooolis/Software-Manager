use crate::{clean_output, valid_id, winget};
use serde::{Deserialize, Serialize};
use unicode_width::{UnicodeWidthChar, UnicodeWidthStr};

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogApp {
    name: String,
    package_id: String,
    current: String,
    latest: Option<String>,
    source: String,
    update_available: bool,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PackageRef {
    package_id: String,
    source: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ResolvedVersion {
    package_id: String,
    source: String,
    latest: Option<String>,
}

fn columns(line: &str) -> Vec<(String, usize)> {
    let mut tokens = Vec::new();
    let mut start = None;
    for (i, c) in line.char_indices() {
        if c.is_whitespace() {
            if let Some(s) = start.take() {
                tokens.push((line[s..i].to_owned(), UnicodeWidthStr::width(&line[..s])));
            }
        } else if start.is_none() {
            start = Some(i);
        }
    }
    if let Some(s) = start {
        tokens.push((line[s..].to_owned(), UnicodeWidthStr::width(&line[..s])));
    }
    tokens
}

fn field(line: &str, start: usize, end: usize) -> String {
    let mut pos = 0;
    let mut value = String::new();
    for c in line.chars() {
        let width = UnicodeWidthChar::width(c).unwrap_or(0);
        if pos >= end {
            break;
        }
        if pos >= start {
            value.push(c);
        }
        pos += width;
    }
    value.trim().to_owned()
}

fn parse_catalog(text: &str) -> Result<Vec<CatalogApp>, String> {
    let lines: Vec<&str> = text.lines().collect();
    let separator = lines.iter().position(|l| {
        let l = l.trim();
        l.len() >= 5 && l.chars().all(|c| c == '-')
    });
    let Some(separator) = separator else {
        return Ok(Vec::new());
    };
    if separator == 0 {
        return Err("En-tête WinGet introuvable.".into());
    }
    let header = columns(lines[separator - 1]);
    let position = |names: &[&str]| {
        header
            .iter()
            .find(|(s, _)| names.iter().any(|n| s.eq_ignore_ascii_case(n)))
            .map(|(_, p)| *p)
    };
    let id = position(&["Id", "ID"]).ok_or("Colonne ID WinGet introuvable.")?;
    let version = position(&["Version"]).ok_or("Colonne Version WinGet introuvable.")?;
    let source = position(&["Source"]).ok_or("Colonne Source WinGet introuvable.")?;
    let available = position(&["Available", "Disponible"]);
    let mut apps = Vec::new();
    for line in &lines[separator + 1..] {
        let name = field(line, 0, id);
        let package_id = field(line, id, version);
        let current = field(line, version, available.unwrap_or(source));
        let source_name = field(line, source, usize::MAX);
        if name.is_empty()
            || !valid_id(&package_id)
            || !matches!(source_name.as_str(), "winget" | "msstore")
        {
            continue;
        }
        let latest = available
            .map(|p| field(line, p, source))
            .filter(|v| !v.is_empty());
        let known_current = !current.is_empty()
            && !current.eq_ignore_ascii_case("Unknown")
            && !current.eq_ignore_ascii_case("Inconnu");
        apps.push(CatalogApp {
            name,
            package_id,
            current,
            update_available: latest.is_some() && known_current,
            latest,
            source: source_name,
        });
    }
    Ok(apps)
}

#[tauri::command]
pub async fn scan_catalog() -> Result<Vec<CatalogApp>, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let output = winget(&["list", "--disable-interactivity"])?;
        let stdout = clean_output(&output.stdout);
        if !output.status.success() {
            let stderr = clean_output(&output.stderr);
            let detail = if stderr.trim().is_empty() {
                stdout
            } else {
                stderr
            };
            return Err(format!(
                "WinGet : {}",
                detail.trim().chars().take(500).collect::<String>()
            ));
        }
        parse_catalog(&stdout)
    })
    .await
    .map_err(|e| e.to_string())?
}

fn resolve_one(package: PackageRef) -> ResolvedVersion {
    let latest = if valid_id(&package.package_id)
        && matches!(package.source.as_str(), "winget" | "msstore")
    {
        winget(&[
            "show",
            "--id",
            &package.package_id,
            "--exact",
            "--source",
            &package.source,
            "--disable-interactivity",
        ])
        .ok()
        .filter(|o| o.status.success())
        .and_then(|o| {
            clean_output(&o.stdout).lines().find_map(|line| {
                let (key, value) = line.split_once(':')?;
                let value = value.trim();
                if key.trim().eq_ignore_ascii_case("Version")
                    && !value.is_empty()
                    && !value.eq_ignore_ascii_case("Unknown")
                    && !value.eq_ignore_ascii_case("Inconnu")
                {
                    Some(value.to_owned())
                } else {
                    None
                }
            })
        })
    } else {
        None
    };
    ResolvedVersion {
        package_id: package.package_id,
        source: package.source,
        latest,
    }
}

#[tauri::command]
pub async fn resolve_versions(packages: Vec<PackageRef>) -> Result<Vec<ResolvedVersion>, String> {
    if packages.len() > 6 {
        return Err("Six fiches maximum par recherche.".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        std::thread::scope(|scope| {
            let tasks: Vec<_> = packages
                .into_iter()
                .map(|p| scope.spawn(move || resolve_one(p)))
                .collect();
            tasks
                .into_iter()
                .filter_map(|task| task.join().ok())
                .collect()
        })
    })
    .await
    .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn parses_french_fixed_columns() {
        let text = format!(
            "{:<24}{:<30}{:<12}{:<14}{}\n{}\n{:<24}{:<30}{:<12}{:<14}{}\n{:<24}{:<30}{:<12}{:<14}{}\n",
            "Nom",
            "ID",
            "Version",
            "Disponible",
            "Source",
            "-".repeat(90),
            "Google Play Games",
            "Google.PlayGames",
            "26.12.154.2",
            "160.0.8193.0",
            "winget",
            "AudioRelay",
            "AsaphaHalifa.AudioRelay",
            "0.27.5",
            "",
            "winget"
        );
        let apps = parse_catalog(&text).unwrap();
        assert_eq!(apps.len(), 2);
        assert_eq!(apps[0].latest.as_deref(), Some("160.0.8193.0"));
        assert!(apps[0].update_available);
        assert!(!apps[1].update_available);
    }
    #[test]
    fn handles_wide_names() {
        assert_eq!(field("日本語  ID", 8, 10), "ID");
    }
    #[test]
    #[ignore = "Requires WinGet and its configured sources"]
    fn reads_real_catalog() {
        let output = winget(&["list", "--disable-interactivity"]).unwrap();
        assert!(output.status.success());
        let apps = parse_catalog(&clean_output(&output.stdout)).unwrap();
        assert!(!apps.is_empty(), "No catalog packages parsed");
        let updated = apps.iter().filter(|a| a.update_available).count();
        let mut resolved = apps.iter().filter(|a| a.latest.is_some()).count();
        let missing: Vec<_> = apps.iter().filter(|a| a.latest.is_none()).collect();
        for batch in missing.chunks(6) {
            resolved += std::thread::scope(|scope| {
                let tasks: Vec<_> = batch
                    .iter()
                    .map(|app| {
                        let package = PackageRef {
                            package_id: app.package_id.clone(),
                            source: app.source.clone(),
                        };
                        scope.spawn(move || resolve_one(package))
                    })
                    .collect();
                tasks
                    .into_iter()
                    .filter_map(|task| task.join().ok())
                    .filter(|r| r.latest.is_some())
                    .count()
            });
        }
        println!(
            "{} packages, {} updates, {} versions resolved",
            apps.len(),
            updated,
            resolved
        );
        assert!(resolved > 0);
    }
}
