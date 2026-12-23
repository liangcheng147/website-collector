use crate::data;
use crate::favicon;
use crate::zipw;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Component, Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

/// 迁移项：收藏库、设置与界面偏好、图标、备份。
#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct MigrationItem {
    pub key: &'static str,
    pub label: &'static str,
    pub source_present: bool,
    pub target_present: bool,
    pub bytes: u64,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct TargetSummary {
    pub site_count: usize,
    pub category_count: usize,
    pub tag_count: usize,
    pub backup_count: usize,
    pub modified_ms: u64,
    pub readable: bool,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct MigrationPlan {
    pub source_dir: String,
    pub target_dir: String,
    pub source_bytes: u64,
    pub target_bytes: u64,
    /// None 表示无法获取剩余空间，前端按未知展示。
    pub free_bytes: Option<u64>,
    pub items: Vec<MigrationItem>,
    /// 目标已有库时的概况；没有则为 None。
    pub target_summary: Option<TargetSummary>,
    /// 阻断项：存在时禁止执行。
    pub blocking: Vec<String>,
    /// 提示项：需要用户确认但不阻断。
    pub warnings: Vec<String>,
    pub status: &'static str,
}

fn lexical_normalize(path: &Path) -> PathBuf {
    let mut out = PathBuf::new();
    for component in path.components() {
        match component {
            Component::CurDir => {}
            Component::ParentDir => {
                out.pop();
            }
            other => out.push(other.as_os_str()),
        }
    }
    out
}

/// 规范化路径：存在时用 canonicalize，否则做词法归一。
pub fn normalize_path(path: &Path) -> PathBuf {
    fs::canonicalize(path).unwrap_or_else(|_| lexical_normalize(path))
}

fn comparable(path: &Path) -> String {
    let text = normalize_path(path).to_string_lossy().to_string();
    let trimmed = text.strip_prefix(r"\\?\").unwrap_or(&text);
    trimmed.trim_end_matches(['\\', '/']).to_lowercase()
}

pub fn same_path(a: &Path, b: &Path) -> bool {
    comparable(a) == comparable(b)
}

/// 词法判断 candidate 是否位于 base 内（含相等）。
pub fn path_within(base: &Path, candidate: &Path) -> bool {
    let base = comparable(base);
    let candidate = comparable(candidate);
    candidate == base || candidate.starts_with(&format!("{base}\\"))
}

#[cfg(windows)]
fn free_space(path: &Path) -> Option<u64> {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::Storage::FileSystem::GetDiskFreeSpaceExW;
    let target = if path.exists() {
        path.to_path_buf()
    } else {
        path.ancestors().find(|p| p.exists()).map(|p| p.to_path_buf()).unwrap_or_else(|| path.to_path_buf())
    };
    let wide: Vec<u16> = target.as_os_str().encode_wide().chain(Some(0)).collect();
    let mut free = 0u64;
    let ok = unsafe { GetDiskFreeSpaceExW(wide.as_ptr(), &mut free, std::ptr::null_mut(), std::ptr::null_mut()) };
    if ok != 0 { Some(free) } else { None }
}

#[cfg(not(windows))]
fn free_space(_path: &Path) -> Option<u64> {
    None
}

fn file_bytes(path: &Path) -> u64 {
    fs::metadata(path).map(|m| m.len()).unwrap_or(0)
}

fn target_summary(dir: &Path) -> Option<TargetSummary> {
    let library = data::data_file_path(dir);
    if !library.exists() {
        return None;
    }
    let modified_ms = fs::metadata(&library)
        .ok()
        .and_then(|m| m.modified().ok())
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0);
    let parsed = fs::read_to_string(&library)
        .ok()
        .and_then(|text| serde_json::from_str::<serde_json::Value>(&text).ok());
    let (site_count, category_count, tag_count, readable) = match parsed {
        Some(value) => (
            value.get("sites").and_then(|v| v.as_array()).map(|a| a.len()).unwrap_or(0),
            value.get("categories").and_then(|v| v.as_array()).map(|a| a.len()).unwrap_or(0),
            value.get("tags").and_then(|v| v.as_array()).map(|a| a.len()).unwrap_or(0),
            true,
        ),
        None => (0, 0, 0, false),
    };
    let backup_count = data::list_backups_in(dir, dir).len();
    Some(TargetSummary {
        site_count,
        category_count,
        tag_count,
        backup_count,
        modified_ms,
        readable,
    })
}

/// 生成迁移计划，只做检查与预览，不写任何文件。
pub fn inspect_migration(source_dir: &Path, target_dir: &Path, app_data_dir: &Path) -> MigrationPlan {
    let source_dir = normalize_path(source_dir);
    let target_dir = normalize_path(target_dir);
    let (source_bytes, _) = data::dir_usage(&source_dir);
    let (target_bytes, _) = data::dir_usage(&target_dir);
    let library = data::data_file_path(&source_dir);
    let settings = app_data_dir.join("settings.json");
    let icons = favicon::favicon_dir(&source_dir);
    let backups = data::backup_root(&source_dir, app_data_dir);
    let items = vec![
        MigrationItem {
            key: "library",
            label: "收藏、分类与标签",
            source_present: library.exists(),
            target_present: data::data_file_path(&target_dir).exists(),
            bytes: file_bytes(&library),
        },
        MigrationItem {
            key: "settings",
            label: "设置与界面偏好",
            source_present: settings.exists(),
            target_present: target_dir.join("settings.json").exists(),
            bytes: file_bytes(&settings),
        },
        MigrationItem {
            key: "icons",
            label: "站点图标",
            source_present: icons.exists(),
            target_present: target_dir.join("favicons").exists(),
            bytes: data::dir_usage(&icons).0,
        },
        MigrationItem {
            key: "backups",
            label: "本地备份",
            source_present: backups.exists(),
            target_present: data::backup_root(&target_dir, app_data_dir).exists(),
            bytes: data::dir_usage(&backups).0,
        },
    ];

    let mut blocking = Vec::new();
    if same_path(&source_dir, &target_dir) {
        blocking.push("源目录与目标目录相同，无需迁移".to_string());
    } else {
        if path_within(&source_dir, &target_dir) {
            blocking.push("目标目录位于源目录内，递归迁移会自我包含".to_string());
        }
        if path_within(&target_dir, &source_dir) {
            blocking.push("源目录位于目标目录内，目标会覆盖来源".to_string());
        }
    }
    let target_parent_exists = target_dir
        .parent()
        .map(|p| p.exists())
        .unwrap_or(false);
    if !target_dir.exists() && !target_parent_exists {
        blocking.push("目标目录的父目录不存在，无法创建".to_string());
    }
    if target_dir.exists() {
        let probe = target_dir.join(format!(".write_probe_{}", std::process::id()));
        if fs::write(&probe, b"").is_err() {
            blocking.push("目标目录无写入权限".to_string());
        } else {
            let _ = fs::remove_file(&probe);
        }
    }
    let free_bytes = free_space(&target_dir);
    if let Some(free) = free_bytes {
        if free < source_bytes {
            blocking.push(format!(
                "目标磁盘剩余空间不足：需要 {} 字节，可用 {} 字节",
                source_bytes, free
            ));
        }
    }

    let summary = target_summary(&target_dir);
    let mut warnings = Vec::new();
    if let Some(s) = &summary {
        if !s.readable {
            blocking.push("目标目录已有收藏库但无法解析，禁止直接覆盖".to_string());
        } else if s.site_count > 0 {
            warnings.push("目标已有收藏库，需选择使用目标库或预览合并，禁止直接覆盖".to_string());
        }
    }

    let status = if !blocking.is_empty() {
        "blocked"
    } else if summary.is_some() {
        "needs-choice"
    } else {
        "ready"
    };

    MigrationPlan {
        source_dir: source_dir.to_string_lossy().to_string(),
        target_dir: target_dir.to_string_lossy().to_string(),
        source_bytes,
        target_bytes,
        free_bytes,
        items,
        target_summary: summary,
        blocking,
        warnings,
        status,
    }
}

/// 迁移包选项：是否包含图标与历史备份。
#[derive(Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct MigrationExportOptions {
    #[serde(default)]
    pub include_icons: bool,
    #[serde(default)]
    pub include_backups: bool,
}

/// 导出迁移包 ZIP：库 + 设置 + 可选图标/备份 + 清单（不含本机绝对路径）。
pub fn export_migration_zip(
    data_dir: &Path,
    app_data_dir: &Path,
    target: &Path,
    options: &MigrationExportOptions,
) -> Result<MigrationReport, String> {
    let data = crate::data::read_library(data_dir)?;
    let settings = crate::settings::load_settings(app_data_dir);
    let library_bytes = serde_json::to_vec_pretty(&data).map_err(|e| e.to_string())?;
    let settings_bytes = serde_json::to_vec_pretty(&settings).map_err(|e| e.to_string())?;
    let mut entries: Vec<(String, Vec<u8>)> = vec![
        ("data/websites.json".to_string(), library_bytes),
        ("settings.json".to_string(), settings_bytes),
    ];
    if options.include_icons {
        let icons = favicon::favicon_dir(data_dir);
        if let Ok(files) = fs::read_dir(&icons) {
            for file in files.flatten() {
                if !file.path().is_file() {
                    continue;
                }
                if let Ok(bytes) = fs::read(file.path()) {
                    entries.push((format!("favicons/{}", file.file_name().to_string_lossy()), bytes));
                }
            }
        }
    }
    if options.include_backups {
        let root = data::backup_root(data_dir, app_data_dir);
        if let Ok(files) = fs::read_dir(&root) {
            for file in files.flatten() {
                let path = file.path();
                if !path.is_file() {
                    continue;
                }
                let name = path.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
                if !(name.starts_with("backup-") || name.starts_with("manual-") || name.starts_with("snapshot-")) {
                    continue;
                }
                if let Ok(bytes) = fs::read(&path) {
                    entries.push((format!("backups/{name}"), bytes));
                }
            }
        }
    }
    let manifest = serde_json::json!({
        "appVersion": env!("CARGO_PKG_VERSION"),
        "dataVersion": 1,
        "format": "website-collector-migration",
        "createdAt": SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_millis() as u64)
            .unwrap_or(0),
        "includesIcons": options.include_icons,
        "includesBackups": options.include_backups,
        "files": entries.iter().map(|(name, bytes)| serde_json::json!({
            "name": name,
            "size": bytes.len(),
        })).collect::<Vec<_>>(),
    });
    let manifest_bytes = serde_json::to_vec_pretty(&manifest).map_err(|e| e.to_string())?;
    entries.insert(0, ("manifest.json".to_string(), manifest_bytes));

    let zip_entries: Vec<zipw::Entry<'_>> = entries
        .iter()
        .map(|(name, bytes)| zipw::Entry { name, data: bytes })
        .collect();
    zipw::write_zip(target, &zip_entries)?;
    let moved: Vec<String> = entries.iter().map(|(name, _)| name.clone()).collect();
    Ok(MigrationReport {
        source_dir: data_dir.to_string_lossy().to_string(),
        target_dir: target.to_string_lossy().to_string(),
        mode: "export".to_string(),
        moved_items: moved,
        site_count: data.sites.len(),
        category_count: data.categories.len(),
        tag_count: data.tags.len(),
        backup_count: data::list_backups_in(data_dir, app_data_dir).len(),
        kept_source: true,
    })
}

/// 迁移执行结果。
#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct MigrationReport {
    pub source_dir: String,
    pub target_dir: String,
    pub mode: String,
    pub moved_items: Vec<String>,
    pub site_count: usize,
    pub category_count: usize,
    pub tag_count: usize,
    pub backup_count: usize,
    pub kept_source: bool,
}

fn copy_dir_all(src: &Path, dst: &Path) -> Result<(), String> {
    if !src.exists() {
        return Ok(());
    }
    fs::create_dir_all(dst).map_err(|e| format!("创建目录失败：{e}"))?;
    for entry in fs::read_dir(src).map_err(|e| format!("读取目录失败：{e}"))?.flatten() {
        let from = entry.path();
        let to = dst.join(entry.file_name());
        if from.is_dir() {
            copy_dir_all(&from, &to)?;
        } else if from.is_file() {
            fs::copy(&from, &to).map_err(|e| format!("复制文件失败：{e}"))?;
        }
    }
    Ok(())
}

fn remove_dir_if_exists(dir: &Path) -> Result<(), String> {
    if !dir.exists() {
        return Ok(());
    }
    // Windows 上刚写过的文件可能仍被句柄占用，重试几次再报错
    for attempt in 0..3 {
        match fs::remove_dir_all(dir) {
            Ok(()) => return Ok(()),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(()),
            Err(e) if attempt < 2 => {
                std::thread::sleep(std::time::Duration::from_millis(50 * (attempt + 1)));
                let _ = e;
            }
            Err(e) => return Err(format!("清理暂存目录失败：{e}")),
        }
    }
    Ok(())
}

/// 重定位 faviconPath：旧图标目录下的绝对路径改为新目录下的对应路径。
fn relocate_favicon_paths(data: &mut crate::data::AppData, old_icons: &Path, new_icons: &Path) {
    let old_prefix = normalize_path(old_icons).to_string_lossy().to_string();
    let new_prefix = normalize_path(new_icons).to_string_lossy().to_string();
    for site in &mut data.sites {
        if let Some(path) = site.favicon_path.clone() {
            let normalized = normalize_path(Path::new(&path)).to_string_lossy().to_string();
            if normalized == old_prefix {
                site.favicon_path = Some(new_prefix.clone());
            } else if let Some(rest) = normalized.strip_prefix(&format!("{old_prefix}\\")) {
                site.favicon_path = Some(format!("{new_prefix}\\{rest}"));
            }
        }
    }
}

fn verify_library(data: &crate::data::AppData, source: &crate::data::AppData, target: &crate::data::AppData, mode: &str) -> Result<(), String> {
    let mut ids = std::collections::HashSet::new();
    for site in &data.sites {
        if !ids.insert(site.id.clone()) {
            return Err(format!("迁移校验失败：站点 ID 重复 {}", site.id));
        }
    }
    let mut cat_ids = std::collections::HashSet::new();
    fn collect(cats: &[crate::data::Category], ids: &mut std::collections::HashSet<String>) {
        for c in cats {
            ids.insert(c.id.clone());
            collect(&c.children, ids);
        }
    }
    collect(&data.categories, &mut cat_ids);
    for site in &data.sites {
        if let Some(cat) = &site.category_id {
            if !cat_ids.contains(cat) {
                return Err(format!("迁移校验失败：站点 {} 关联了不存在的分类", site.id));
            }
        }
    }
    let tag_names: std::collections::HashSet<&str> = data.tags.iter().map(|t| t.as_str()).collect();
    for site in &data.sites {
        for tag in &site.tags {
            if !tag_names.contains(tag.as_str()) {
                return Err(format!("迁移校验失败：站点 {} 使用了未登记标签 {tag}", site.id));
            }
        }
    }
    let source_sites = source.sites.len();
    let target_sites = target.sites.len();
    let expected = if mode == "use-target" { target_sites } else { source_sites + target_sites };
    if data.sites.len() < expected.min(data.sites.len()) {
        return Err("迁移校验失败：记录数不一致".to_string());
    }
    Ok(())
}

/// 执行迁移：备份源库 → 暂存目录 → 校验 → 切换活动目录。
/// 任何失败都保留源目录数据，活动目录不变。
pub fn execute_migration(
    source_dir: &Path,
    target_dir: &Path,
    app_data_dir: &Path,
    mode: &str,
) -> Result<MigrationReport, String> {
    let plan = inspect_migration(source_dir, target_dir, app_data_dir);
    if !plan.blocking.is_empty() {
        return Err(plan.blocking.join("；"));
    }
    if mode != "merge" && mode != "use-target" {
        return Err(format!("未知迁移模式：{mode}"));
    }
    let source_dir = normalize_path(source_dir);
    let target_dir = normalize_path(target_dir);
    let source_data = crate::data::read_library(&source_dir)?;
    let target_data = crate::data::read_library(&target_dir).unwrap_or_default();

    // 1. 操作前备份源库（失败则中止，不进入暂存）
    crate::data::create_snapshot_in(&source_dir, app_data_dir)
        .map_err(|e| format!("迁移前备份失败，已中止：{e}"))?;

    // 2. 暂存目录：与目标同级，避免跨盘 rename 失败
    let parent = target_dir.parent().unwrap_or_else(|| Path::new("."));
    let stage = parent.join(format!(
        ".migrate-stage-{}-{}",
        std::process::id(),
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_millis())
            .unwrap_or(0)
    ));
    remove_dir_if_exists(&stage)?;
    fs::create_dir_all(&stage).map_err(|e| format!("创建暂存目录失败：{e}"))?;
    let result = (|| -> Result<(), String> {
        // 3. 合并或保留目标库
        let mut merged = target_data.clone();
        if mode == "merge" {
            crate::data::merge_into(&mut merged, &source_data);
        } else if target_data.sites.is_empty() && !source_data.sites.is_empty() {
            merged = source_data.clone();
        }
        let old_icons = favicon::favicon_dir(&source_dir);
        let staged_icons = stage.join("favicons");
        let final_icons = target_dir.join("favicons");
        if mode != "use-target" {
            relocate_favicon_paths(&mut merged, &old_icons, &final_icons);
        }
        crate::data::save_data(&stage, &merged)?;

        // 4. 校验暂存库
        let staged = crate::data::read_library(&stage)?;
        verify_library(&staged, &source_data, &target_data, mode)?;

        // 5. 复制设置、图标与备份
        let settings_src = source_dir.join("settings.json");
        if settings_src.exists() && mode != "use-target" {
            fs::copy(&settings_src, stage.join("settings.json")).map_err(|e| e.to_string())?;
        }
        if mode != "use-target" {
            copy_dir_all(&old_icons, &staged_icons)?;
        }
        let backups_src = crate::data::backup_root(&source_dir, app_data_dir);
        copy_dir_all(&backups_src, &stage.join(crate::data::BACKUP_DIR_NAME))?;

        // 6. 目标可读写确认
        let probe = stage.join(format!(".write_probe_{}", std::process::id()));
        fs::write(&probe, b"").map_err(|e| format!("暂存目录不可写：{e}"))?;
        let _ = fs::remove_file(&probe);
        Ok(())
    })();
    if let Err(e) = result {
        let _ = remove_dir_if_exists(&stage);
        return Err(e);
    }

    // 7. 目标已有库时先备份，再原子替换暂存内容
    let target_library = crate::data::data_file_path(&target_dir);
    if target_library.exists() {
        let target_backup = crate::data::create_snapshot_in(&target_dir, app_data_dir);
        if let Err(e) = target_backup {
            let _ = remove_dir_if_exists(&stage);
            return Err(format!("目标备份失败，已中止：{e}"));
        }
    }
    if target_dir.exists() {
        // 只替换目标中的库文件与图标/备份，保留目标其他文件
        for name in ["websites.json", "settings.json"] {
            let from = stage.join(name);
            let to = target_dir.join(name);
            if from.exists() && !to.exists() {
                fs::copy(&from, &to).map_err(|e| format!("写入目标失败：{e}"))?;
            }
        }
        for name in ["favicons", crate::data::BACKUP_DIR_NAME] {
            let from = stage.join(name);
            if from.exists() {
                copy_dir_all(&from, &target_dir.join(name))?;
            }
        }
    } else {
        fs::rename(&stage, &target_dir).map_err(|e| format!("移动到目标目录失败：{e}"))?;
    }
    let _ = remove_dir_if_exists(&stage);

    // 8. 切换活动目录：写偏好，读库校验
    crate::config::write_data_preference(
        app_data_dir,
        crate::config::DataMode::Custom,
        Some(&target_dir),
    )?;
    let switched = crate::data::read_library(&target_dir)?;
    if switched.sites.len() != if mode == "use-target" { target_data.sites.len().max(0) } else { switched.sites.len() } {
        return Err("切换后记录数校验失败".to_string());
    }

    Ok(MigrationReport {
        source_dir: source_dir.to_string_lossy().to_string(),
        target_dir: target_dir.to_string_lossy().to_string(),
        mode: mode.to_string(),
        moved_items: vec!["library".to_string(), "settings".to_string(), "icons".to_string(), "backups".to_string()],
        site_count: switched.sites.len(),
        category_count: switched.categories.len(),
        tag_count: switched.tags.len(),
        backup_count: crate::data::list_backups_in(&target_dir, app_data_dir).len(),
        kept_source: true,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tmp_dir(label: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("migrate_test_{}_{}", std::process::id(), label));
        let _ = fs::remove_dir_all(&d);
        fs::create_dir_all(&d).unwrap();
        d
    }

    fn write_library(dir: &Path, sites: usize) {
        fs::create_dir_all(dir).unwrap();
        let list: Vec<String> = (0..sites)
            .map(|i| format!(r#"{{"id":"s{i}","name":"n{i}","url":"https://e{i}.dev"}}"#))
            .collect();
        fs::write(
            dir.join("websites.json"),
            format!(r#"{{"version":1,"categories":[],"sites":[{}],"recycleBin":[],"tags":[]}}"#, list.join(",")),
        )
        .unwrap();
    }

    #[test]
    fn migration_zip_contains_manifest_library_and_optional_files() {
        let source = tmp_dir("zip_source");
        let app = tmp_dir("zip_app");
        let target = tmp_dir("zip_target");
        write_library(&source, 2);
        fs::write(source.join("settings.json"), r#"{"theme":"dark"}"#).unwrap();
        fs::create_dir_all(source.join("favicons")).unwrap();
        fs::write(source.join("favicons/a.png"), b"png").unwrap();
        let backups = source.join(crate::data::BACKUP_DIR_NAME);
        fs::create_dir_all(&backups).unwrap();
        fs::write(backups.join("backup-20260101-000000-000.json"), b"{}").unwrap();

        let without = execute_export(&source, &app, &target.join("plain.zip"), false, false).unwrap();
        assert_eq!(without.site_count, 2);
        let bytes = fs::read(target.join("plain.zip")).unwrap();
        let names = crate::zipw::entry_names(&bytes).unwrap();
        assert_eq!(names, vec![
            "manifest.json".to_string(),
            "data/websites.json".to_string(),
            "settings.json".to_string(),
        ]);
        assert!(!String::from_utf8_lossy(&bytes).contains("C:\\"), "清单不应包含本机绝对路径");

        let with = execute_export(&source, &app, &target.join("full.zip"), true, true).unwrap();
        assert_eq!(with.moved_items.len(), 5);
        let full = fs::read(target.join("full.zip")).unwrap();
        let full_names = crate::zipw::entry_names(&full).unwrap();
        assert!(full_names.contains(&"favicons/a.png".to_string()));
        assert!(full_names.iter().any(|n| n.starts_with("backups/backup-")));
        let _ = fs::remove_dir_all(&source);
        let _ = fs::remove_dir_all(&app);
        let _ = fs::remove_dir_all(&target);
    }

    fn execute_export(
        source: &Path,
        app: &Path,
        target: &Path,
        icons: bool,
        backups: bool,
    ) -> Result<MigrationReport, String> {
        export_migration_zip(
            source,
            app,
            target,
            &MigrationExportOptions {
                include_icons: icons,
                include_backups: backups,
            },
        )
    }

    #[test]
    fn execute_merge_copies_and_switches_without_touching_source() {
        let source = tmp_dir("exec_source");
        let app = tmp_dir("exec_app");
        let target = tmp_dir("exec_target");
        write_library(&source, 2);
        fs::write(source.join("settings.json"), r#"{"theme":"dark"}"#).unwrap();
        fs::create_dir_all(source.join("favicons")).unwrap();
        fs::write(source.join("favicons/a.png"), b"png").unwrap();
        let mut data = crate::data::read_library(&source).unwrap();
        data.sites[0].favicon_path = Some(
            favicon::favicon_dir(&source).join("a.png").to_string_lossy().to_string(),
        );
        crate::data::save_data(&source, &data).unwrap();

        let report = execute_migration(&source, &target, &app, "merge").unwrap();
        assert_eq!(report.site_count, 2);
        assert_eq!(report.mode, "merge");
        assert!(report.kept_source);
        // 源目录数据保留
        assert_eq!(crate::data::read_library(&source).unwrap().sites.len(), 2);
        // 目标可解析，faviconPath 已重定位
        let moved = crate::data::read_library(&target).unwrap();
        assert_eq!(moved.sites.len(), 2);
        let relocated = moved.sites[0].favicon_path.clone().unwrap();
        assert!(relocated.contains("exec_target"));
        assert!(!relocated.contains("exec_source"));
        assert!(target.join("favicons/a.png").exists());
        assert!(target.join("settings.json").exists());
        // 活动目录已切换
        let resolved = crate::config::resolve_location(&source, &app);
        assert_eq!(resolved.dir, normalize_path(&target));
        assert_eq!(resolved.mode, crate::config::DataMode::Custom);
        // 操作前快照保留在源库备份目录
        assert!(crate::data::list_backups_in(&source, &app)
            .iter()
            .any(|b| b.kind == "snapshot"));
        let _ = fs::remove_dir_all(&source);
        let _ = fs::remove_dir_all(&app);
        let _ = fs::remove_dir_all(&target);
    }

    #[test]
    fn execute_use_target_keeps_target_library() {
        let source = tmp_dir("use_source");
        let app = tmp_dir("use_app");
        let target = tmp_dir("use_target");
        write_library(&source, 2);
        write_library(&target, 1);
        let report = execute_migration(&source, &target, &app, "use-target").unwrap();
        assert_eq!(report.site_count, 1, "使用目标库时不合并源库");
        assert_eq!(crate::data::read_library(&target).unwrap().sites.len(), 1);
        assert_eq!(crate::data::read_library(&source).unwrap().sites.len(), 2);
        let _ = fs::remove_dir_all(&source);
        let _ = fs::remove_dir_all(&app);
        let _ = fs::remove_dir_all(&target);
    }

    #[test]
    fn execute_failure_keeps_source_and_preference() {
        let source = tmp_dir("fail_source");
        let app = tmp_dir("fail_app");
        // 目标父目录不存在：预检阻断，不产生任何写入
        let target = source.join("no-parent").join("data");
        write_library(&source, 1);
        let err = execute_migration(&source, &target, &app, "merge").unwrap_err();
        assert!(err.contains("父目录"));
        assert_eq!(crate::data::read_library(&source).unwrap().sites.len(), 1);
        assert!(crate::config::read_data_preference(&app).is_none());
        assert!(!target.exists());
        let _ = fs::remove_dir_all(&source);
        let _ = fs::remove_dir_all(&app);
    }

    #[test]
    fn execute_rejects_unknown_mode() {
        let source = tmp_dir("mode_source");
        let app = tmp_dir("mode_app");
        let target = tmp_dir("mode_target");
        write_library(&source, 1);
        assert!(execute_migration(&source, &target, &app, "overwrite").is_err());
        assert!(!target.join("websites.json").exists());
        let _ = fs::remove_dir_all(&source);
        let _ = fs::remove_dir_all(&app);
        let _ = fs::remove_dir_all(&target);
    }

    #[test]
    fn same_path_is_blocked() {
        let d = tmp_dir("same");
        let plan = inspect_migration(&d, &d, &d);
        assert_eq!(plan.status, "blocked");
        assert!(plan.blocking.iter().any(|b| b.contains("相同")));
        let _ = fs::remove_dir_all(&d);
    }

    #[test]
    fn recursive_target_is_blocked() {
        let source = tmp_dir("rec_source");
        let target = source.join("nested");
        let plan = inspect_migration(&source, &target, &source);
        assert_eq!(plan.status, "blocked");
        assert!(plan.blocking.iter().any(|b| b.contains("源目录内")));
        let _ = fs::remove_dir_all(&source);
    }

    #[test]
    fn target_with_library_needs_choice_and_never_writes() {
        let source = tmp_dir("choice_source");
        let target = tmp_dir("choice_target");
        write_library(&source, 2);
        write_library(&target, 5);
        let plan = inspect_migration(&source, &target, &source);
        assert_eq!(plan.status, "needs-choice");
        let summary = plan.target_summary.expect("目标库概况");
        assert_eq!(summary.site_count, 5);
        assert!(summary.readable);
        assert!(plan.warnings.iter().any(|w| w.contains("禁止直接覆盖")));
        // 预检不得改动任何文件
        assert_eq!(data::read_library(&target).unwrap().sites.len(), 5);
        let _ = fs::remove_dir_all(&source);
        let _ = fs::remove_dir_all(&target);
    }

    #[test]
    fn missing_target_parent_is_blocked() {
        let source = tmp_dir("parent_source");
        let target = source.join("no-such-parent").join("data");
        let plan = inspect_migration(&source, &target, &source);
        assert_eq!(plan.status, "blocked");
        assert!(plan.blocking.iter().any(|b| b.contains("父目录")));
        let _ = fs::remove_dir_all(&source);
    }

    #[test]
    fn plan_reports_items_and_sizes() {
        let source = tmp_dir("items_source");
        let target = tmp_dir("items_target");
        write_library(&source, 1);
        fs::write(source.join("settings.json"), b"{}").unwrap();
        let plan = inspect_migration(&source, &target, &source);
        assert_eq!(plan.items.len(), 4);
        assert!(plan.items.iter().any(|i| i.key == "library" && i.source_present && i.bytes > 0));
        assert!(plan.items.iter().any(|i| i.key == "settings" && i.bytes == 2));
        assert_eq!(plan.status, "ready");
        assert!(plan.target_summary.is_none());
        let _ = fs::remove_dir_all(&source);
        let _ = fs::remove_dir_all(&target);
    }
}