use crate::data;
use crate::favicon;
use crate::zipw;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

/// 暂存目录序号：同一毫秒内并发的迁移也不能共用路径。
static STAGE_SEQ: AtomicU64 = AtomicU64::new(0);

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
        skipped: Vec::new(),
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
    /// 未迁移/跳过的项目与原因
    pub skipped: Vec<String>,
    pub site_count: usize,
    pub category_count: usize,
    pub tag_count: usize,
    pub backup_count: usize,
    pub kept_source: bool,
}

fn original_bytes(path: &Path) -> Result<Option<Vec<u8>>, String> {
    match fs::read(path) {
        Ok(bytes) => Ok(Some(bytes)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(format!("无法保留迁移前的 {}：{e}", path.display())),
    }
}

// 只在同目录临时文件写完后替换 JSON，写入失败不会截断原文件。
fn replace_json(path: &Path, bytes: &[u8]) -> Result<(), String> {
    use std::io::Write;
    let seq = STAGE_SEQ.fetch_add(1, Ordering::Relaxed);
    let tmp = path.with_extension(format!("migration-{}-{seq}.tmp", std::process::id()));
    let mut file = fs::File::create_new(&tmp).map_err(|e| e.to_string())?;
    let result = file.write_all(bytes).and_then(|_| file.sync_all());
    drop(file);
    result.and_then(|_| fs::rename(&tmp, path)).map_err(|e| {
        let _ = fs::remove_file(&tmp);
        format!("替换 {} 失败：{e}", path.display())
    })
}

// 只创建新文件，保留目标已有的图标和备份（包括锁定备份）。
fn copy_new(src: &Path, dst: &Path) -> Result<bool, String> {
    let mut input = fs::File::open(src).map_err(|e| e.to_string())?;
    let mut output = match fs::File::create_new(dst) {
        Ok(file) => file,
        Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists && dst.is_file() => return Ok(false),
        Err(e) => return Err(e.to_string()),
    };
    if let Err(e) = std::io::copy(&mut input, &mut output).and_then(|_| output.sync_all()) {
        drop(output);
        let _ = fs::remove_file(dst);
        return Err(format!("复制 {} 失败：{e}", src.display()));
    }
    Ok(true)
}

fn copy_dir_all(src: &Path, dst: &Path) -> Result<(), String> {
    copy_tree(src, dst, &mut Vec::new())
}

// 仅记录实际新增的文件；回滚时再次对照暂存副本，避免删除已被其他窗口修改的文件。
type AddedFiles = Vec<(PathBuf, PathBuf)>;

fn rollback_added(added: &AddedFiles, errors: &mut Vec<String>) {
    for (src, dst) in added.iter().rev() {
        match (fs::read(src), original_bytes(dst)) {
            (_, Ok(None)) => (),
            (Ok(a), Ok(Some(b))) if a == b => {
                if let Err(e) = fs::remove_file(dst) {
                    errors.push(format!("{}：{e}", dst.display()));
                }
            }
            _ => errors.push(format!("{} 内容已变化或无法读取，已保留", dst.display())),
        }
    }
}

fn copy_tree(src: &Path, dst: &Path, added: &mut AddedFiles) -> Result<(), String> {
    if !src.exists() {
        return Ok(());
    }
    fs::create_dir_all(dst).map_err(|e| format!("创建目录失败：{e}"))?;
    for entry in fs::read_dir(src).map_err(|e| format!("读取目录失败：{e}"))? {
        let entry = entry.map_err(|e| e.to_string())?;
        let from = entry.path();
        let to = dst.join(entry.file_name());
        if from.is_dir() {
            copy_tree(&from, &to, added)?;
        } else if from.is_file() && copy_new(&from, &to)? {
            added.push((from, to));
        }
    }
    Ok(())
}

/// 回退本次写入：仅当目标仍是本次写入的内容时才恢复；外部已修改则保留并报告具体路径。
/// 原内容写不回时留下可辨认的恢复副本，避免把用户数据变成无法追溯的失败。
fn restore_json(dst: &Path, before: &Option<Vec<u8>>, written: Option<&[u8]>, errors: &mut Vec<String>) {
    let current = match original_bytes(dst) {
        Ok(current) => current,
        Err(e) => {
            errors.push(e);
            return;
        }
    };
    if let (Some(expected), Some(now)) = (written, current.as_deref()) {
        if now != expected {
            errors.push(format!("{} 已在本次写入后被其他窗口修改，已保留", dst.display()));
            return;
        }
    }
    let result = match before {
        Some(bytes) => replace_json(dst, bytes),
        None => match fs::remove_file(dst) {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(format!("{}：{e}", dst.display())),
            _ => Ok(()),
        },
    };
    if let Err(e) = result {
        let Some(bytes) = before else {
            errors.push(e);
            return;
        };
        let recovery = recovery_path(dst);
        match fs::write(&recovery, bytes) {
            Ok(()) => errors.push(format!(
                "{} 恢复失败（{e}），原内容已保留在 {}",
                dst.display(),
                recovery.display()
            )),
            Err(write_err) => {
                errors.push(format!("{}：{e}；恢复副本写入失败：{write_err}", dst.display()))
            }
        }
    }
}

/// 恢复副本路径：与目标同目录，文件名带 `.restore-<pid>-<seq>`，便于用户辨认。
fn recovery_path(dst: &Path) -> PathBuf {
    let seq = STAGE_SEQ.fetch_add(1, Ordering::Relaxed);
    let stem = dst.file_stem().and_then(|s| s.to_str()).unwrap_or("restore");
    let ext = dst.extension().and_then(|e| e.to_str()).unwrap_or("json");
    dst.with_file_name(format!("{stem}.restore-{}-{seq}.{ext}", std::process::id()))
}

/// 还原活动目录偏好；失败时留下可辨认的恢复副本，并把失败返回给调用方。
fn restore_preference(
    app_data_dir: &Path,
    previous: &Option<(crate::config::DataMode, Option<PathBuf>)>,
) -> Result<(), String> {
    let result = match previous {
        Some((mode, dir)) => crate::config::write_data_preference(app_data_dir, *mode, dir.as_deref()),
        None => crate::config::clear_data_override(app_data_dir),
    };
    if let Err(e) = result {
        // 没有原偏好可恢复时（原本就是默认位置）不留下无意义的副本。
        if previous.is_none() {
            return Err(e);
        }
        let recovery = recovery_path(&crate::config::preference_file_path(app_data_dir));
        let text = serde_json::to_string(&serde_json::json!({
            "mode": previous.as_ref().map(|(mode, _)| *mode),
            "dir": previous
                .as_ref()
                .and_then(|(_, dir)| dir.as_ref())
                .map(|p| p.to_string_lossy().to_string()),
        }))
        .ok();
        if let Some(text) = text {
            if fs::write(&recovery, text).is_ok() {
                return Err(format!("{e}；原偏好已保留在 {}", recovery.display()));
            }
        }
        return Err(e);
    }
    Ok(())
}

fn report_rollback(reason: String, errors: Vec<String>) -> String {
    if errors.is_empty() { reason } else { format!("{reason}；回退未完成：{}", errors.join("；")) }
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

fn verify_library(
    data: &crate::data::AppData,
    source: &crate::data::AppData,
    target: &crate::data::AppData,
    mode: &str,
) -> Result<(), String> {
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

    if mode == "use-target" {
        // 直接使用目标：站点集合与字段必须与目标完全一致
        let expected: std::collections::HashMap<&str, &crate::data::Site> =
            target.sites.iter().map(|s| (s.id.as_str(), s)).collect();
        let actual: std::collections::HashMap<&str, &crate::data::Site> =
            data.sites.iter().map(|s| (s.id.as_str(), s)).collect();
        if expected.len() != actual.len() {
            return Err("迁移校验失败：直接使用目标后记录数不一致".to_string());
        }
        for (id, site) in expected {
            let Some(actual_site) = actual.get(id) else {
                return Err(format!("迁移校验失败：目标站点 {id} 丢失"));
            };
            if crate::data::site_signature(site) != crate::data::site_signature(actual_site) {
                return Err(format!("迁移校验失败：目标站点 {id} 内容被改动"));
            }
        }
        return Ok(());
    }

    // 合并：目标记录必须全部保留，源站点的规范化网址必须都能在结果中找到
    let staged_ids: std::collections::HashSet<&str> = data.sites.iter().map(|s| s.id.as_str()).collect();
    for site in &target.sites {
        if !staged_ids.contains(site.id.as_str()) {
            return Err(format!("迁移校验失败：目标站点 {} 在合并后丢失", site.id));
        }
    }
    let staged_urls: std::collections::HashSet<String> =
        data.sites.iter().map(|s| crate::data::normalize_url(&s.url)).collect();
    for site in &source.sites {
        if !staged_urls.contains(&crate::data::normalize_url(&site.url)) {
            return Err(format!("迁移校验失败：源站点 {} 未进入合并结果", site.id));
        }
    }
    if data.sites.len() < target.sites.len() {
        return Err("迁移校验失败：合并后记录数少于目标".to_string());
    }
    Ok(())
}

/// 独占创建目标目录：并发窗口已创建时明确报错，绝不复用或覆盖。
fn create_target_dir_exclusive(target_dir: &Path) -> Result<(), String> {
    match fs::create_dir(target_dir) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => Err(format!(
            "目标目录 {} 已被其他窗口创建，已中止迁移",
            target_dir.display()
        )),
        Err(e) => Err(format!("无法创建目标目录：{e}")),
    }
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
    // 目标已有库但读不出来时必须报错，不能默认成空库后覆盖
    let target_library = crate::data::data_file_path(&target_dir);
    let target_exists = target_dir.exists();
    let target_data = if target_library.exists() {
        crate::data::read_library(&target_dir)
            .map_err(|e| format!("目标收藏库无法解析，已中止迁移：{e}"))?
    } else {
        crate::data::AppData::default()
    };
    // 切换失败时恢复原活动路径
    let previous_preference = crate::config::read_data_preference(app_data_dir);
    let target_library_backup = original_bytes(&target_library)?;
    let target_settings = target_dir.join("settings.json");
    let migrate_settings = mode != "use-target" && source_dir.join("settings.json").is_file();
    let settings_backup = if migrate_settings {
        original_bytes(&target_settings).map_err(|e| format!("目标设置读取失败：{e}"))?
    } else { None };

    // 1. 操作前备份源库（失败则中止，不进入暂存）
    crate::data::create_snapshot_in(&source_dir, app_data_dir)
        .map_err(|e| format!("迁移前备份失败，已中止：{e}"))?;

    // 2. 暂存目录：与目标同级，避免跨盘 rename 失败
    let parent = target_dir.parent().unwrap_or_else(|| Path::new("."));
    let stage = parent.join(format!(
        ".migrate-stage-{}-{}-{}",
        std::process::id(),
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0),
        STAGE_SEQ.fetch_add(1, Ordering::Relaxed)
    ));
    remove_dir_if_exists(&stage)?;
    fs::create_dir_all(&stage).map_err(|e| format!("创建暂存目录失败：{e}"))?;
    let result = (|| -> Result<(), String> {
        // 3. 合并或保留目标库
        let mut merged = target_data.clone();
        if mode == "merge" {
            crate::data::merge_into(&mut merged, &source_data);
        }
        // use-target 直接使用目标库，绝不把源库内容写进去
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

    #[cfg(test)]
    tests::test_hooks::run(&target_dir);

    // 6.5 正式替换前复查：预检后目标被其他窗口修改时中止，避免覆盖新数据
    if target_library.exists() {
        let now = original_bytes(&target_library)?;
        if now != target_library_backup {
            let _ = remove_dir_if_exists(&stage);
            return Err("目标收藏库在迁移期间已被其他窗口修改，已中止".to_string());
        }
    }
    if migrate_settings {
        let now = original_bytes(&target_settings).map_err(|e| format!("目标设置读取失败：{e}"))?;
        if now != settings_backup {
            let _ = remove_dir_if_exists(&stage);
            return Err("目标设置在迁移期间已被其他窗口修改，已中止".to_string());
        }
    }

    // 7. 目标已有库时先快照，再替换；失败回滚目标库与偏好
    if target_library.exists() {
        if let Err(e) = crate::data::create_snapshot_in(&target_dir, app_data_dir) {
            let _ = remove_dir_if_exists(&stage);
            return Err(format!("目标备份失败，已中止：{e}"));
        }
    }
    let preference_changed = std::cell::Cell::new(false);
    let mut replaced = false;
    let mut settings_replaced = false;
    let mut created_dir = false;
    let mut written_library: Option<Vec<u8>> = None;
    let mut written_settings: Option<Vec<u8>> = None;
    let mut added = Vec::new();
    let replace_result = (|| -> Result<(), String> {
        if !target_exists {
            create_target_dir_exclusive(&target_dir)?;
            created_dir = true;
        }
        {
            // 合并结果必须落盘：始终替换目标库文件
            let from = stage.join("websites.json");
            let bytes = fs::read(&from).map_err(|e| e.to_string())?;
            replace_json(&target_library, &bytes)?;
            written_library = Some(bytes);
            replaced = true;
            let settings_from = stage.join("settings.json");
            if migrate_settings {
                let bytes = fs::read(&settings_from).map_err(|e| e.to_string())?;
                replace_json(&target_settings, &bytes)?;
                written_settings = Some(bytes);
                settings_replaced = true;
            }
            for name in ["favicons", crate::data::BACKUP_DIR_NAME] {
                let from = stage.join(name);
                if from.exists() {
                    copy_tree(&from, &target_dir.join(name), &mut added)?;
                }
            }
        }
        Ok(())
    })();
    let rollback = |reason| {
        let mut errors = Vec::new();
        if replaced {
            restore_json(&target_library, &target_library_backup, written_library.as_deref(), &mut errors);
        }
        if settings_replaced {
            restore_json(&target_settings, &settings_backup, written_settings.as_deref(), &mut errors);
        }
        rollback_added(&added, &mut errors);
        if created_dir {
            // 只清理空目录，保留并发写入的文件。
            for name in ["favicons", crate::data::BACKUP_DIR_NAME] {
                let _ = fs::remove_dir(target_dir.join(name));
            }
            let _ = fs::remove_dir(&target_dir);
        }
        if preference_changed.get() {
            if let Err(e) = restore_preference(app_data_dir, &previous_preference) {
                errors.push(e);
            }
        }
        let _ = remove_dir_if_exists(&stage);
        report_rollback(reason, errors)
    };
    replace_result.map_err(&rollback)?;

    // 8. 切换活动目录：先读目标验证，再写偏好，再复读；失败还原原路径与目标
    let switched = crate::data::read_library(&target_dir)
        .map_err(|e| rollback(format!("切换前目标库校验失败：{e}")))?;
    verify_library(&switched, &source_data, &target_data, mode).map_err(&rollback)?;
    if let Err(e) = crate::config::write_data_preference(
        app_data_dir,
        crate::config::DataMode::Custom,
        Some(&target_dir),
    ) {
        return Err(rollback(format!("切换活动目录失败：{e}")));
    }
    preference_changed.set(true);
    // 偏好必须真正指向目标；复读失败则还原
    let preference_ok = crate::config::read_data_preference(app_data_dir)
        .map(|(mode, dir)| mode == crate::config::DataMode::Custom && dir.as_deref() == Some(target_dir.as_path()))
        .unwrap_or(false);
    let recheck = crate::data::read_library(&target_dir);
    if !preference_ok || recheck.is_err() {
        return Err(rollback("切换后校验失败".to_string()));
    }
    let _ = remove_dir_if_exists(&stage);

    Ok(MigrationReport {
        source_dir: source_dir.to_string_lossy().to_string(),
        target_dir: target_dir.to_string_lossy().to_string(),
        mode: mode.to_string(),
        moved_items: vec!["library".to_string(), "settings".to_string(), "icons".to_string(), "backups".to_string()],
        skipped: Vec::new(),
        site_count: switched.sites.len(),
        category_count: switched.categories.len(),
        tag_count: switched.tags.len(),
        backup_count: crate::data::list_backups_in(&target_dir, app_data_dir).len(),
        kept_source: true,
    })
}

/// 迁移包输入：仅解压白名单到隔离临时目录并校验，通过后复用迁移流程。
#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct MigrationPackagePreview {
    pub app_version: String,
    pub data_version: u64,
    pub site_count: usize,
    pub category_count: usize,
    pub tag_count: usize,
    pub backup_count: usize,
    pub includes_icons: bool,
    pub includes_backups: bool,
    pub temp_dir: String,
    pub warnings: Vec<String>,
}

const MAX_PACKAGE_BYTES: u64 = 512 * 1024 * 1024;
const MAX_ENTRY_BYTES: u64 = 64 * 1024 * 1024;
const MAX_ENTRIES: usize = 50_000;

fn is_whitelisted(name: &str) -> bool {
    if name == "manifest.json" || name == "data/websites.json" || name == "settings.json" {
        return true;
    }
    if let Some(rest) = name.strip_prefix("favicons/") {
        return !rest.is_empty() && !rest.contains('/');
    }
    if let Some(rest) = name.strip_prefix("backups/") {
        return !rest.is_empty()
            && !rest.contains('/')
            && (rest.starts_with("backup-") || rest.starts_with("manual-") || rest.starts_with("snapshot-"));
    }
    false
}

fn safe_name(name: &str) -> Result<(), String> {
    if name.is_empty() || name.contains('\\') || name.starts_with('/') {
        return Err(format!("拒绝迁移包条目：{name}"));
    }
    if name.split('/').any(|part| part == ".." || part == "." || part.is_empty()) {
        return Err(format!("拒绝迁移包路径越界：{name}"));
    }
    Ok(())
}

/// 读取 ZIP 条目（支持 stored 与 deflate 需要外部库，这里仅 stored）。
fn read_zip_entries(bytes: &[u8]) -> Result<Vec<(String, Vec<u8>)>, String> {
    let names = crate::zipw::entry_names(bytes)?;
    let mut out = Vec::with_capacity(names.len());
    let mut pos = bytes.len().checked_sub(22).ok_or_else(|| "ZIP 太短".to_string())?;
    while pos > 0 && bytes[pos..].len() >= 4 && bytes[pos..pos + 4] != crate::zipw::EOCD_SIG.to_le_bytes() {
        pos -= 1;
    }
    let count = u16::from_le_bytes([bytes[pos + 10], bytes[pos + 11]]) as usize;
    let mut offset = u32::from_le_bytes([bytes[pos + 16], bytes[pos + 17], bytes[pos + 18], bytes[pos + 19]]) as usize;
    let _ = count;
    for _ in 0..names.len() {
        if bytes.get(offset..offset + 4) != Some(&crate::zipw::CENTRAL_SIG.to_le_bytes()) {
            return Err("ZIP 中央目录损坏".to_string());
        }
        let method = u16::from_le_bytes([bytes[offset + 10], bytes[offset + 11]]);
        if method != 0 {
            return Err("不支持压缩格式，请使用本软件导出的迁移包".to_string());
        }
        let size = u32::from_le_bytes([bytes[offset + 24], bytes[offset + 25], bytes[offset + 26], bytes[offset + 27]]) as usize;
        let name_len = u16::from_le_bytes([bytes[offset + 28], bytes[offset + 29]]) as usize;
        let extra_len = u16::from_le_bytes([bytes[offset + 30], bytes[offset + 31]]) as usize;
        let comment_len = u16::from_le_bytes([bytes[offset + 32], bytes[offset + 33]]) as usize;
        let local_offset = u32::from_le_bytes([bytes[offset + 42], bytes[offset + 43], bytes[offset + 44], bytes[offset + 45]]) as usize;
        let name = std::str::from_utf8(&bytes[offset + 46..offset + 46 + name_len])
            .map_err(|_| "ZIP 条目名不是 UTF-8".to_string())?
            .to_string();
        if bytes.get(local_offset..local_offset + 4) != Some(&crate::zipw::LOCAL_SIG.to_le_bytes()) {
            return Err("ZIP 本地头损坏".to_string());
        }
        let local_name_len = u16::from_le_bytes([bytes[local_offset + 26], bytes[local_offset + 27]]) as usize;
        let local_extra_len = u16::from_le_bytes([bytes[local_offset + 28], bytes[local_offset + 29]]) as usize;
        let data_start = local_offset + 30 + local_name_len + local_extra_len;
        let data = bytes
            .get(data_start..data_start + size)
            .ok_or_else(|| "ZIP 条目数据越界".to_string())?
            .to_vec();
        out.push((name, data));
        offset += 46 + name_len + extra_len + comment_len;
    }
    Ok(out)
}

/// 隔离解包并校验迁移包；不触碰现有库，返回预览与临时目录。
pub fn inspect_migration_package(path: &Path) -> Result<MigrationPackagePreview, String> {
    let meta = fs::metadata(path).map_err(|e| format!("读取迁移包失败：{e}"))?;
    if meta.len() > MAX_PACKAGE_BYTES {
        return Err("迁移包体积超过 512 MB，已拒绝".to_string());
    }
    let bytes = fs::read(path).map_err(|e| format!("读取迁移包失败：{e}"))?;
    let entries = read_zip_entries(&bytes)?;
    if entries.len() > MAX_ENTRIES {
        return Err("迁移包条目过多，已拒绝".to_string());
    }
    let mut manifest: Option<serde_json::Value> = None;
    let mut library: Option<Vec<u8>> = None;
    let mut settings: Option<Vec<u8>> = None;
    let mut icon_count = 0usize;
    let mut backup_count = 0usize;
    let mut total = 0u64;
    for (name, data) in &entries {
        safe_name(name)?;
        if !is_whitelisted(name) {
            return Err(format!("迁移包包含未允许的文件：{name}"));
        }
        let size = data.len() as u64;
        total += size;
        if total > MAX_PACKAGE_BYTES || size > MAX_ENTRY_BYTES {
            return Err("迁移包条目体积异常，已拒绝".to_string());
        }
        match name.as_str() {
            "manifest.json" => manifest = Some(
                serde_json::from_slice(data).map_err(|e| format!("清单解析失败：{e}"))?,
            ),
            "data/websites.json" => library = Some(data.clone()),
            "settings.json" => settings = Some(data.clone()),
            _ => {}
        }
        if name.starts_with("favicons/") {
            icon_count += 1;
        }
        if name.starts_with("backups/") {
            backup_count += 1;
        }
    }
    let manifest = manifest.ok_or_else(|| "迁移包缺少 manifest.json".to_string())?;
    if manifest.get("format").and_then(|v| v.as_str()) != Some("website-collector-migration") {
        return Err("不支持的迁移包格式".to_string());
    }
    let data_version = manifest.get("dataVersion").and_then(|v| v.as_u64()).unwrap_or(0);
    if data_version != 1 {
        return Err(format!("不支持的数据版本：{data_version}"));
    }
    let library_bytes = library.ok_or_else(|| "迁移包缺少 data/websites.json".to_string())?;
    let library_version = serde_json::from_slice::<serde_json::Value>(&library_bytes)
        .ok()
        .and_then(|v| v.get("version").and_then(|x| x.as_u64()).map(|x| x as u32))
        .unwrap_or(0);
    if library_version > crate::data::SUPPORTED_DATA_VERSION {
        return Err(format!(
            "迁移包收藏库版本 {library_version} 高于当前支持版本 {}，请升级应用",
            crate::data::SUPPORTED_DATA_VERSION
        ));
    }
    let mut library_data: crate::data::AppData = serde_json::from_slice(&library_bytes)
        .map_err(|e| format!("迁移包收藏库无法解析：{e}"))?;
    crate::data::repair_ids(&mut library_data);
    let app_version = manifest
        .get("appVersion")
        .and_then(|v| v.as_str())
        .unwrap_or("unknown")
        .to_string();
    if settings.is_some() {
        let text = String::from_utf8(settings.unwrap()).map_err(|e| e.to_string())?;
        let parsed: crate::settings::Settings = serde_json::from_str(&text)
            .map_err(|e| format!("迁移包设置无法解析：{e}"))?;
        let _ = parsed;
    }
    let temp_dir = std::env::temp_dir().join(format!(
        "website-collector-migration-{}-{}",
        std::process::id(),
        SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0)
    ));
    fs::create_dir_all(&temp_dir).map_err(|e| format!("创建隔离目录失败：{e}"))?;
    for (name, data) in &entries {
        let target = temp_dir.join(name);
        if let Some(parent) = target.parent() {
            fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        fs::write(&target, data).map_err(|e| format!("解压失败：{e}"))?;
    }
    let mut warnings = Vec::new();
    if icon_count == 0 {
        warnings.push("迁移包未包含图标".to_string());
    }
    Ok(MigrationPackagePreview {
        app_version,
        data_version,
        site_count: library_data.sites.len(),
        category_count: library_data.categories.len(),
        tag_count: library_data.tags.len(),
        backup_count,
        includes_icons: icon_count > 0,
        includes_backups: backup_count > 0,
        temp_dir: temp_dir.to_string_lossy().to_string(),
        warnings,
    })
}

/// 应用已校验的迁移包：合并到当前库，迁移图标与备份，源包不动。
pub fn apply_migration_package(
    data_dir: &Path,
    app_data_dir: &Path,
    temp_dir: &Path,
) -> Result<MigrationReport, String> {
    // 1. 清单与版本先确认
    let manifest_path = temp_dir.join("manifest.json");
    let manifest: serde_json::Value = serde_json::from_slice(
        &fs::read(&manifest_path).map_err(|e| format!("读取迁移包清单失败：{e}"))?,
    )
    .map_err(|e| format!("迁移包清单无法解析：{e}"))?;
    if manifest.get("format").and_then(|v| v.as_str()) != Some("website-collector-migration") {
        return Err("不支持的迁移包格式".to_string());
    }
    if manifest.get("dataVersion").and_then(|v| v.as_u64()) != Some(1) {
        return Err("不支持的数据版本".to_string());
    }
    // 2. 源库与当前库
    let extracted = temp_dir.join("data").join("websites.json");
    let incoming_bytes = fs::read(&extracted).map_err(|e| format!("读取迁移包失败：{e}"))?;
    let incoming_version = serde_json::from_slice::<serde_json::Value>(&incoming_bytes)
        .ok()
        .and_then(|v| v.get("version").and_then(|x| x.as_u64()).map(|x| x as u32))
        .unwrap_or(0);
    if incoming_version > crate::data::SUPPORTED_DATA_VERSION {
        return Err(format!(
            "迁移包收藏库版本 {incoming_version} 高于当前支持版本 {}，请升级应用；已停止写入",
            crate::data::SUPPORTED_DATA_VERSION
        ));
    }
    let mut incoming: crate::data::AppData = serde_json::from_slice(&incoming_bytes)
    .map_err(|e| format!("迁移包收藏库无法解析：{e}"))?;
    crate::data::repair_ids(&mut incoming);
    let library_path = data::data_file_path(data_dir);
    let library_backup = original_bytes(&library_path)?;
    let settings_path = data_dir.join("settings.json");
    let settings_backup = original_bytes(&settings_path).map_err(|e| format!("当前设置读取失败：{e}"))?;
    let current = crate::data::read_library(data_dir)?;
    // 原本没有库时无需快照；有库时先留一份操作前快照
    if library_path.exists() {
        crate::data::create_snapshot_in(data_dir, app_data_dir)
            .map_err(|e| format!("应用前备份失败，已中止：{e}"))?;
    }

    let mut merged = current.clone();
    crate::data::merge_into(&mut merged, &incoming);

    // 3. 暂存：库、图标、备份、设置全部先落到暂存并校验
    let parent = data_dir.parent().unwrap_or_else(|| Path::new("."));
    let stage = parent.join(format!(
        ".pkg-stage-{}-{}-{}",
        std::process::id(),
        SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0),
        STAGE_SEQ.fetch_add(1, Ordering::Relaxed)
    ));
    remove_dir_if_exists(&stage)?;
    fs::create_dir_all(&stage).map_err(|e| format!("创建暂存目录失败：{e}"))?;
    let mut skipped: Vec<String> = Vec::new();
    let stage_result = (|| -> Result<(), String> {
        crate::data::save_data(&stage, &merged)?;
        let staged = crate::data::read_library(&stage)?;
        verify_library(&staged, &incoming, &current, "merge")?;

        let icons_src = temp_dir.join("favicons");
        if icons_src.exists() {
            copy_dir_all(&icons_src, &stage.join("favicons"))?;
        }

        let backups_src = temp_dir.join("backups");
        if backups_src.exists() {
            let backups_dst = stage.join(crate::data::BACKUP_DIR_NAME);
            fs::create_dir_all(&backups_dst).map_err(|e| format!("创建暂存备份目录失败：{e}"))?;
            for entry in fs::read_dir(&backups_src).map_err(|e| format!("读取迁移包备份失败：{e}"))?.flatten() {
                let from = entry.path();
                if !from.is_file() { continue; }
                let name = entry.file_name().to_string_lossy().to_string();
                let mut target = backups_dst.join(&name);
                if target.exists() {
                    if crate::data::backup_is_locked(&target) {
                        skipped.push(format!("备份 {name} 已锁定，跳过"));
                        continue;
                    }
                    let stem = target.file_stem().and_then(|s| s.to_str()).unwrap_or("backup");
                    let ext = target.extension().and_then(|s| s.to_str()).unwrap_or("json");
                    target = backups_dst.join(format!("{stem}-pkg-{}.{ext}", STAGE_SEQ.fetch_add(1, Ordering::Relaxed)));
                    skipped.push(format!("备份 {name} 重名，已另存为 {}", target.file_name().unwrap_or_default().to_string_lossy()));
                }
                fs::copy(&from, &target).map_err(|e| format!("复制备份 {name} 失败：{e}"))?;
            }
        }

        let settings_src = temp_dir.join("settings.json");
        if settings_src.exists() {
            let incoming_settings: crate::settings::Settings = serde_json::from_slice(
                &fs::read(&settings_src).map_err(|e| format!("读取迁移包设置失败：{e}"))?,
            )
            .map_err(|e| format!("迁移包设置无法解析：{e}"))?;
            let current_settings = crate::settings::load_settings(data_dir);
            let sanitized = sanitize_settings(&incoming_settings, &current_settings);
            let text = serde_json::to_vec_pretty(&sanitized).map_err(|e| e.to_string())?;
            fs::write(stage.join("settings.json"), text).map_err(|e| format!("写入暂存设置失败：{e}"))?;
        }

        let probe = stage.join(format!(".write_probe_{}", std::process::id()));
        fs::write(&probe, b"").map_err(|e| format!("暂存目录不可写：{e}"))?;
        let _ = fs::remove_file(&probe);
        Ok(())
    })();
    if let Err(e) = stage_result {
        let _ = remove_dir_if_exists(&stage);
        return Err(e);
    }

    // 4. 落盘：库、图标、备份、设置；失败还原原库与设置
    let mut added = Vec::new();
    let mut library_replaced = false;
    let mut settings_replaced = false;
    let mut written_library: Option<Vec<u8>> = None;
    let mut written_settings: Option<Vec<u8>> = None;
    let apply_result = (|| -> Result<data::AppData, String> {
        let bytes = fs::read(stage.join("websites.json")).map_err(|e| e.to_string())?;
        replace_json(&library_path, &bytes)?;
        written_library = Some(bytes);
        library_replaced = true;
        let icons_stage = stage.join("favicons");
        if icons_stage.exists() {
            copy_tree(&icons_stage, &favicon::favicon_dir(data_dir), &mut added)?;
        }
        let backups_stage = stage.join(crate::data::BACKUP_DIR_NAME);
        if backups_stage.exists() {
            let root = data::backup_root(data_dir, app_data_dir);
            fs::create_dir_all(&root).map_err(|e| format!("创建备份目录失败：{e}"))?;
            for entry in fs::read_dir(&backups_stage).map_err(|e| format!("读取暂存备份失败：{e}"))? {
                let entry = entry.map_err(|e| e.to_string())?;
                let from = entry.path();
                if !from.is_file() { continue; }
                let name = entry.file_name().to_string_lossy().to_string();
                #[cfg(test)]
                if tests::pkg_hooks::should_fail(&root, &name) {
                    return Err(format!("模拟备份 {name} 写入失败"));
                }
                let target = root.join(entry.file_name());
                if !copy_new(&from, &target)? {
                    if crate::data::backup_is_locked(&target) {
                        skipped.push(format!("备份 {} 已锁定，跳过", entry.file_name().to_string_lossy()));
                        continue;
                    }
                    let stem = target.file_stem().and_then(|s| s.to_str()).unwrap_or("backup");
                    let ext = target.extension().and_then(|s| s.to_str()).unwrap_or("json");
                    let alt = loop {
                        let candidate = root.join(format!("{stem}-pkg-{}.{ext}", STAGE_SEQ.fetch_add(1, Ordering::Relaxed)));
                        if copy_new(&from, &candidate)? { break candidate; }
                    };
                    skipped.push(format!("备份 {} 重名，已另存为 {}", entry.file_name().to_string_lossy(), alt.file_name().unwrap_or_default().to_string_lossy()));
                    added.push((from, alt));
                    continue;
                }
                added.push((from, target));
            }
        }
        let settings_stage = stage.join("settings.json");
        if settings_stage.exists() {
            let bytes = fs::read(&settings_stage).map_err(|e| e.to_string())?;
            replace_json(&settings_path, &bytes)?;
            written_settings = Some(bytes);
            settings_replaced = true;
        }
        let after = crate::data::read_library(data_dir)?;
        verify_library(&after, &incoming, &current, "merge")?;
        Ok(after)
    })();
    let after = apply_result.map_err(|e| {
        let mut errors = Vec::new();
        if library_replaced {
            restore_json(&library_path, &library_backup, written_library.as_deref(), &mut errors);
        }
        if settings_replaced {
            restore_json(&settings_path, &settings_backup, written_settings.as_deref(), &mut errors);
        }
        rollback_added(&added, &mut errors);
        report_rollback(e, errors)
    });
    let _ = remove_dir_if_exists(&stage);
    let after = after?;

    Ok(MigrationReport {
        source_dir: temp_dir.to_string_lossy().to_string(),
        target_dir: data_dir.to_string_lossy().to_string(),
        mode: "package".to_string(),
        moved_items: vec!["library".to_string(), "settings".to_string(), "icons".to_string(), "backups".to_string()],
        skipped,
        site_count: after.sites.len(),
        category_count: after.categories.len(),
        tag_count: after.tags.len(),
        backup_count: data::list_backups_in(data_dir, app_data_dir).len(),
        kept_source: true,
    })
}

/// 设置迁移只保留可迁移偏好；开机项、托盘、全局快捷键、上次视图等机器相关项沿用当前值。
fn sanitize_settings(
    incoming: &crate::settings::Settings,
    current: &crate::settings::Settings,
) -> crate::settings::Settings {
    let mut s = incoming.clone();
    s.auto_start = current.auto_start;
    s.start_hidden = current.start_hidden;
    s.tray_enabled = current.tray_enabled;
    s.quick_add_shortcut = current.quick_add_shortcut.clone();
    s.last_view = current.last_view.clone();
    s
}

#[cfg(test)]
mod tests {
    use super::*;

    /// 仅测试用的注入点：目标预检之后、正式写入之前执行，用于模拟并发窗口。
    pub(crate) mod test_hooks {
        use crate::migrate::comparable;
        use std::path::Path;
        use std::sync::Mutex;

        static HOOKS: Mutex<Vec<(String, Box<dyn FnOnce() + Send>)>> = Mutex::new(Vec::new());

        pub fn push(target: &Path, hook: impl FnOnce() + Send + 'static) {
            if let Ok(mut hooks) = HOOKS.lock() {
                // 与 execute_migration 内部一致：用规范化路径匹配，避免 `\\?\` 前缀差异。
                hooks.push((comparable(target), Box::new(hook)));
            }
        }

        pub(crate) fn run(target: &Path) {
            let mut matched = match HOOKS.lock() {
                Ok(mut hooks) => {
                    let key = comparable(target);
                    let (matched, rest): (Vec<_>, Vec<_>) =
                        hooks.drain(..).partition(|(path, _)| path == &key);
                    *hooks = rest;
                    matched
                }
                Err(_) => return,
            };
            for (_, hook) in matched.drain(..) {
                hook();
            }
        }
    }

    /// 仅测试用的注入点：让指定备份文件在写入迁移目标时失败，模拟写入中途故障。
    pub(crate) mod pkg_hooks {
        use crate::migrate::comparable;
        use std::path::Path;
        use std::sync::Mutex;

        static FAIL_BACKUP: Mutex<Vec<(String, String)>> = Mutex::new(Vec::new());

        pub fn fail_backup(root: &Path, name: &str) {
            if let Ok(mut slots) = FAIL_BACKUP.lock() {
                slots.push((comparable(root), name.to_string()));
            }
        }

        pub(crate) fn should_fail(root: &Path, name: &str) -> bool {
            let mut slots = match FAIL_BACKUP.lock() {
                Ok(slots) => slots,
                Err(_) => return false,
            };
            let key = comparable(root);
            let Some(pos) = slots.iter().position(|(r, n)| *r == key && n == name) else {
                return false;
            };
            slots.remove(pos);
            true
        }
    }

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

    fn write_library_prefixed(dir: &Path, prefix: &str, sites: usize) {
        fs::create_dir_all(dir).unwrap();
        let list: Vec<String> = (0..sites)
            .map(|i| format!(r#"{{"id":"{prefix}{i}","name":"{prefix}-{i}","url":"https://{prefix}{i}.dev","note":"{prefix} note"}}"#))
            .collect();
        fs::write(
            dir.join("websites.json"),
            format!(r#"{{"version":1,"categories":[],"sites":[{}],"recycleBin":[],"tags":[]}}"#, list.join(",")),
        )
        .unwrap();
    }

    #[test]
    fn execute_merge_combines_two_non_empty_libraries_and_keeps_source() {
        let source = tmp_dir("merge_a");
        let app = tmp_dir("merge_app");
        let target = tmp_dir("merge_b");
        write_library_prefixed(&source, "a", 2);
        write_library_prefixed(&target, "b", 2);

        let report = execute_migration(&source, &target, &app, "merge").unwrap();
        assert_eq!(report.site_count, 4, "A+B 合并后应为 4 条");
        let merged = crate::data::read_library(&target).unwrap();
        let ids: std::collections::HashSet<&str> = merged.sites.iter().map(|s| s.id.as_str()).collect();
        assert!(ids.contains("a0") && ids.contains("a1"), "源站点必须进入目标");
        assert!(ids.contains("b0") && ids.contains("b1"), "目标站点必须保留");
        // 重启可读：重新读一次并校验条数
        assert_eq!(crate::data::read_library(&target).unwrap().sites.len(), 4);
        // 源仍为 A
        let source_after = crate::data::read_library(&source).unwrap();
        assert_eq!(source_after.sites.len(), 2);
        assert!(source_after.sites.iter().all(|s| s.id.starts_with('a')));
        let _ = fs::remove_dir_all(&source);
        let _ = fs::remove_dir_all(&app);
        let _ = fs::remove_dir_all(&target);
    }

    #[test]
    fn execute_merge_dedupes_same_url_and_keeps_target_content() {
        let source = tmp_dir("dup_a");
        let app = tmp_dir("dup_app");
        let target = tmp_dir("dup_b");
        write_library_prefixed(&target, "b", 1);
        // 源站点与目标同 URL、不同 ID
        fs::create_dir_all(&source).unwrap();
        fs::write(
            source.join("websites.json"),
            r#"{"version":1,"categories":[],"sites":[{"id":"a0","name":"A","url":"https://b0.dev","note":"source"}],"recycleBin":[],"tags":[]}"#,
        )
        .unwrap();

        execute_migration(&source, &target, &app, "merge").unwrap();
        let merged = crate::data::read_library(&target).unwrap();
        assert_eq!(merged.sites.len(), 1, "同 URL 不应重复新增");
        assert_eq!(merged.sites[0].id, "b0", "应保留目标记录");
        assert_eq!(merged.sites[0].note, "b note", "目标备注不应被源覆盖");
        let _ = fs::remove_dir_all(&source);
        let _ = fs::remove_dir_all(&app);
        let _ = fs::remove_dir_all(&target);
    }

    #[test]
    fn execute_merge_same_count_different_content_keeps_both() {
        let source = tmp_dir("same_a");
        let app = tmp_dir("same_app");
        let target = tmp_dir("same_b");
        write_library_prefixed(&source, "a", 2);
        write_library_prefixed(&target, "b", 2);
        execute_migration(&source, &target, &app, "merge").unwrap();
        let merged = crate::data::read_library(&target).unwrap();
        assert_eq!(merged.sites.len(), 4, "同数量不同内容必须都保留");
        let _ = fs::remove_dir_all(&source);
        let _ = fs::remove_dir_all(&app);
        let _ = fs::remove_dir_all(&target);
    }

    #[test]
    fn execute_migration_target_corrupt_keeps_bytes_and_preference() {
        let source = tmp_dir("corrupt_a");
        let app = tmp_dir("corrupt_app");
        let target = tmp_dir("corrupt_b");
        write_library_prefixed(&source, "a", 1);
        fs::write(target.join("websites.json"), b"{broken").unwrap();
        let before = fs::read(target.join("websites.json")).unwrap();
        let err = execute_migration(&source, &target, &app, "merge").unwrap_err();
        assert!(err.contains("无法解析"), "目标损坏必须报错：{err}");
        assert_eq!(fs::read(target.join("websites.json")).unwrap(), before, "目标原字节必须保留");
        assert!(crate::config::read_data_preference(&app).is_none(), "失败不得切换偏好");
        let _ = fs::remove_dir_all(&source);
        let _ = fs::remove_dir_all(&app);
        let _ = fs::remove_dir_all(&target);
    }

    #[test]
    fn copy_assets_preserves_existing_files() {
        let src = tmp_dir("assets_source");
        let dst = tmp_dir("assets_dest");
        fs::write(src.join("backup.json"), b"new").unwrap();
        fs::write(dst.join("backup.json"), b"original").unwrap();
        copy_dir_all(&src, &dst).unwrap();
        assert_eq!(fs::read(dst.join("backup.json")).unwrap(), b"original");
        let _ = fs::remove_dir_all(src);
        let _ = fs::remove_dir_all(dst);
    }

    #[test]
    fn execute_migration_switch_failure_restores_target_and_preference() {
        let source = tmp_dir("switch_a");
        let app = tmp_dir("switch_app");
        let target = tmp_dir("switch_b");
        // 源：库、设置、同名图标、新增图标、新增备份
        fs::create_dir_all(source.join("favicons")).unwrap();
        fs::write(source.join("favicons/new.png"), b"source-icon").unwrap();
        fs::write(source.join("favicons/extra.png"), b"extra-icon").unwrap();
        fs::write(source.join("settings.json"), b"{\"theme\":\"dark\"}").unwrap();
        write_library_prefixed(&source, "a", 1);
        fs::create_dir_all(source.join(crate::data::BACKUP_DIR_NAME)).unwrap();
        fs::write(
            source.join(crate::data::BACKUP_DIR_NAME).join("backup-20260101-000000-001.json"),
            b"source-backup",
        )
        .unwrap();
        // 目标：库、不同设置、同名图标、锁定备份、无关文件
        fs::create_dir_all(target.join("favicons")).unwrap();
        let same_icon = target.join("favicons/new.png");
        fs::write(&same_icon, b"target-icon").unwrap();
        fs::write(target.join("settings.json"), b"{\"zoom\":125}").unwrap();
        write_library_prefixed(&target, "b", 1);
        let unrelated = target.join("unrelated.txt");
        fs::write(&unrelated, b"keep-me").unwrap();
        let target_backups = target.join(crate::data::BACKUP_DIR_NAME);
        fs::create_dir_all(&target_backups).unwrap();
        let locked = target_backups.join("backup-20260202-000000-999.json");
        fs::write(&locked, b"locked-backup").unwrap();
        fs::write(locked.with_extension("json.lock"), b"").unwrap();

        let library_before = fs::read(target.join("websites.json")).unwrap();
        let settings_before = fs::read(target.join("settings.json")).unwrap();
        let icon_before = fs::read(&same_icon).unwrap();
        let locked_before = fs::read(&locked).unwrap();
        let unrelated_before = fs::read(&unrelated).unwrap();
        // 让偏好文件写入失败：data-dir.json 是目录
        fs::create_dir_all(app.join("data-dir.json")).unwrap();

        let err = execute_migration(&source, &target, &app, "merge").unwrap_err();
        assert!(err.contains("切换"), "切换失败必须报错：{err}");
        assert_eq!(fs::read(target.join("websites.json")).unwrap(), library_before, "切换失败必须逐字节还原目标库");
        assert_eq!(fs::read(target.join("settings.json")).unwrap(), settings_before, "设置必须逐字节还原");
        assert_eq!(fs::read(&same_icon).unwrap(), icon_before, "同名图标不得被源覆盖");
        assert_eq!(fs::read(&locked).unwrap(), locked_before, "锁定备份不得被覆盖");
        assert_eq!(fs::read(&unrelated).unwrap(), unrelated_before, "无关文件不得被改动");
        assert!(!target.join("favicons/extra.png").exists(), "本次新增图标必须撤回");
        assert!(
            !target_backups.join("backup-20260101-000000-001.json").exists(),
            "本次新增备份必须撤回"
        );
        assert!(
            crate::data::list_backups_in(&target, &app).iter().any(|b| b.kind == "snapshot"),
            "程序主动创建的安全快照必须保留"
        );
        assert!(crate::config::read_data_preference(&app).is_none(), "切换失败不得留下新偏好");
        assert_eq!(crate::data::read_library(&source).unwrap().sites.len(), 1, "源 A 仍可读");
        let _ = fs::remove_dir_all(&source);
        let _ = fs::remove_dir_all(&app);
        let _ = fs::remove_dir_all(&target);
    }

    #[test]
    fn execute_migration_aborts_when_target_appears_during_migration() {
        let source = tmp_dir("race_source");
        let app = tmp_dir("race_app");
        let parent = tmp_dir("race_parent");
        let target = parent.join("late-data");
        write_library(&source, 1);
        let created = target.clone();
        test_hooks::push(&target, move || {
            fs::create_dir_all(&created).unwrap();
            fs::write(created.join("sentinel.txt"), b"other-window").unwrap();
        });

        let err = execute_migration(&source, &target, &app, "merge").unwrap_err();
        assert!(err.contains("其他窗口") || err.contains("已中止"), "并发创建必须中止迁移：{err}");
        assert_eq!(fs::read(target.join("sentinel.txt")).unwrap(), b"other-window", "并发创建的文件不得被改动");
        assert!(!target.join("websites.json").exists(), "不得写入并发创建的目标目录");
        assert!(crate::config::read_data_preference(&app).is_none(), "失败不得留下新偏好");
        assert_eq!(crate::data::read_library(&source).unwrap().sites.len(), 1, "源 A 仍可读");
        let _ = fs::remove_dir_all(&source);
        let _ = fs::remove_dir_all(&app);
        let _ = fs::remove_dir_all(&parent);
    }

    #[test]
    fn execute_migration_aborts_if_target_library_changed_after_precheck() {
        let source = tmp_dir("changed_source");
        let app = tmp_dir("changed_app");
        let target = tmp_dir("changed_target");
        write_library_prefixed(&source, "a", 1);
        write_library_prefixed(&target, "b", 1);
        let other_window = br#"{"version":1,"categories":[],"sites":[{"id":"b0","name":"B","url":"https://b0.dev","note":"other-window"}],"recycleBin":[],"tags":[]}"#.to_vec();
        let changed_target = target.clone();
        let expected = other_window.clone();
        test_hooks::push(&target, move || {
            fs::write(changed_target.join("websites.json"), &expected).unwrap();
        });

        let err = execute_migration(&source, &target, &app, "merge").unwrap_err();
        assert!(err.contains("其他窗口") || err.contains("已中止"), "目标被并发更新必须中止：{err}");
        assert_eq!(fs::read(target.join("websites.json")).unwrap(), other_window, "并发写入的新内容不得被覆盖或回退");
        assert!(crate::config::read_data_preference(&app).is_none(), "失败不得留下新偏好");
        assert_eq!(crate::data::read_library(&source).unwrap().sites.len(), 1, "源 A 仍可读");
        let _ = fs::remove_dir_all(&source);
        let _ = fs::remove_dir_all(&app);
        let _ = fs::remove_dir_all(&target);
    }

    #[test]
    fn restore_json_keeps_file_changed_after_our_write() {
        let dir = tmp_dir("restore_keep");
        let dst = dir.join("websites.json");
        fs::write(&dst, b"other-window").unwrap();
        let mut errors = Vec::new();
        restore_json(&dst, &Some(b"original".to_vec()), Some(b"ours"), &mut errors);
        assert_eq!(fs::read(&dst).unwrap(), b"other-window", "外部修改不得被回退覆盖");
        assert!(
            errors.iter().any(|e| e.contains("已保留") && e.contains("websites.json")),
            "必须报告具体路径：{errors:?}"
        );
        let _ = fs::remove_dir_all(&dir);
    }

    #[cfg(windows)]
    #[test]
    fn restore_failure_keeps_recovery_copy_and_reports_incomplete_rollback() {
        let dir = tmp_dir("recover_copy");
        let dst = dir.join("settings.json");
        fs::write(&dst, b"ours").unwrap();
        let mut perms = fs::metadata(&dst).unwrap().permissions();
        perms.set_readonly(true);
        fs::set_permissions(&dst, perms).unwrap();
        let mut errors = Vec::new();
        restore_json(&dst, &Some(b"{\"zoom\":125}".to_vec()), Some(b"ours"), &mut errors);
        assert!(!errors.is_empty(), "恢复失败必须报错");
        let copies: Vec<PathBuf> = fs::read_dir(&dir)
            .unwrap()
            .flatten()
            .map(|e| e.path())
            .filter(|p| p.file_name().map(|n| n.to_string_lossy().contains(".restore-")).unwrap_or(false))
            .collect();
        assert_eq!(copies.len(), 1, "恢复失败必须留下可辨认的恢复副本");
        assert_eq!(fs::read(&copies[0]).unwrap(), b"{\"zoom\":125}", "恢复副本必须是原内容");
        let report = report_rollback("测试失败".to_string(), errors);
        assert!(report.contains("回退未完成"), "必须标明回退未完成：{report}");
        assert!(!report.contains("已还原"), "不能提示已还原：{report}");
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn restore_preference_failure_is_reported_with_recovery_copy() {
        let app = tmp_dir("pref_fail_app");
        let dir = tmp_dir("pref_fail_dir");
        // data-dir.json 是目录，恢复写入必然失败
        fs::create_dir_all(app.join("data-dir.json")).unwrap();
        let previous = Some((crate::config::DataMode::Custom, Some(dir.clone())));
        let err = restore_preference(&app, &previous).unwrap_err();
        assert!(err.contains("保存数据目录") || err.contains("data-dir.json"), "必须报告恢复失败：{err}");
        let copies: Vec<PathBuf> = fs::read_dir(&app)
            .unwrap()
            .flatten()
            .map(|e| e.path())
            .filter(|p| p.file_name().map(|n| n.to_string_lossy().contains(".restore-")).unwrap_or(false))
            .collect();
        assert_eq!(copies.len(), 1, "原偏好无法写回时必须留下可辨认副本");
        let report = report_rollback("切换后校验失败".to_string(), vec![err]);
        assert!(report.contains("回退未完成"), "必须标明回退未完成：{report}");
        let _ = fs::remove_dir_all(&app);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn execute_use_target_does_not_change_target_favorites() {
        let source = tmp_dir("use_a");
        let app = tmp_dir("use_app2");
        let target = tmp_dir("use_b");
        write_library_prefixed(&source, "a", 2);
        write_library_prefixed(&target, "b", 2);
        execute_migration(&source, &target, &app, "use-target").unwrap();
        let after = crate::data::read_library(&target).unwrap();
        assert_eq!(after.sites.len(), 2, "直接使用目标不得新增源站点");
        assert!(after.sites.iter().all(|s| s.id.starts_with('b')), "目标站点集合不得变化");
        assert!(after.sites.iter().all(|s| s.note == "b note"), "目标备注不得变化");
        let _ = fs::remove_dir_all(&source);
        let _ = fs::remove_dir_all(&app);
        let _ = fs::remove_dir_all(&target);
    }

    #[test]
    fn apply_package_merges_and_sanitizes_settings() {
        let data = tmp_dir("pkg_apply_data");
        let app = tmp_dir("pkg_apply_app");
        let pkg = tmp_dir("pkg_apply_pkg");
        write_library_prefixed(&data, "b", 1);
        fs::write(data.join("settings.json"), r#"{"theme":"dark","autoStart":true,"startHidden":true,"trayEnabled":true,"quickAddShortcut":"Ctrl+Alt+X"}"#).unwrap();
        fs::create_dir_all(pkg.join("data")).unwrap();
        fs::write(pkg.join("data/websites.json"), r#"{"version":1,"categories":[],"sites":[{"id":"a0","name":"A","url":"https://a0.dev"}],"recycleBin":[],"tags":[]}"#).unwrap();
        fs::write(pkg.join("manifest.json"), r#"{"format":"website-collector-migration","dataVersion":1}"#).unwrap();
        fs::write(pkg.join("settings.json"), r#"{"theme":"paper","autoStart":false,"startHidden":false,"trayEnabled":false,"quickAddShortcut":"Ctrl+Alt+Y"}"#).unwrap();

        let report = apply_migration_package(&data, &app, &pkg).unwrap();
        assert_eq!(report.site_count, 2, "A+B 合并");
        let after = crate::data::read_library(&data).unwrap();
        assert_eq!(after.sites.len(), 2);
        let settings = crate::settings::load_settings(&data);
        assert_eq!(settings.theme, "paper", "可迁移偏好应生效");
        assert!(settings.auto_start, "开机项必须沿用当前机器");
        assert!(settings.start_hidden, "启动隐藏必须沿用当前机器");
        assert!(settings.tray_enabled, "托盘必须沿用当前机器");
        assert_eq!(settings.quick_add_shortcut, "Ctrl+Alt+X", "全局快捷键必须沿用当前机器");
        let _ = fs::remove_dir_all(&data);
        let _ = fs::remove_dir_all(&app);
        let _ = fs::remove_dir_all(&pkg);
    }

    #[test]
    fn apply_package_renames_same_name_backup_and_skips_locked() {
        let data = tmp_dir("pkg_bak_data");
        let app = tmp_dir("pkg_bak_app");
        let pkg = tmp_dir("pkg_bak_pkg");
        write_library_prefixed(&data, "b", 1);
        let root = data.join(crate::data::BACKUP_DIR_NAME);
        fs::create_dir_all(&root).unwrap();
        let same = root.join("backup-20260101-000000-000.json");
        fs::write(&same, b"old").unwrap();
        let locked = root.join("backup-20260102-000000-000.json");
        fs::write(&locked, b"locked").unwrap();
        fs::write(locked.with_extension("json.lock"), b"").unwrap();

        fs::create_dir_all(pkg.join("data")).unwrap();
        fs::write(pkg.join("data/websites.json"), r#"{"version":1,"categories":[],"sites":[],"recycleBin":[],"tags":[]}"#).unwrap();
        fs::write(pkg.join("manifest.json"), r#"{"format":"website-collector-migration","dataVersion":1}"#).unwrap();
        fs::create_dir_all(pkg.join("backups")).unwrap();
        fs::write(pkg.join("backups/backup-20260101-000000-000.json"), b"new").unwrap();
        fs::write(pkg.join("backups/backup-20260102-000000-000.json"), b"incoming").unwrap();

        let report = apply_migration_package(&data, &app, &pkg).unwrap();
        assert_eq!(fs::read(&same).unwrap(), b"old", "同名备份不得覆盖");
        assert_eq!(fs::read(&locked).unwrap(), b"locked", "锁定备份不得覆盖");
        assert!(report.skipped.iter().any(|s| s.contains("重名")), "重名应记录");
        assert!(report.skipped.iter().any(|s| s.contains("锁定")), "锁定应记录");
        let renamed = fs::read_dir(&root).unwrap().flatten()
            .filter(|e| e.file_name().to_string_lossy().contains("-pkg-"))
            .count();
        assert_eq!(renamed, 1, "重名备份应另存一份");
        let _ = fs::remove_dir_all(&data);
        let _ = fs::remove_dir_all(&app);
        let _ = fs::remove_dir_all(&pkg);
    }

    #[test]
    fn apply_package_settings_unwritable_restores_library() {
        let data = tmp_dir("pkg_set_data");
        let app = tmp_dir("pkg_set_app");
        let pkg = tmp_dir("pkg_set_pkg");
        write_library_prefixed(&data, "b", 1);
        let before = fs::read(data.join("websites.json")).unwrap();
        // settings.json 是目录，写入会失败
        fs::create_dir_all(data.join("settings.json")).unwrap();
        fs::create_dir_all(pkg.join("data")).unwrap();
        fs::write(pkg.join("data/websites.json"), r#"{"version":1,"categories":[],"sites":[{"id":"a0","name":"A","url":"https://a0.dev"}],"recycleBin":[],"tags":[]}"#).unwrap();
        fs::write(pkg.join("manifest.json"), r#"{"format":"website-collector-migration","dataVersion":1}"#).unwrap();
        fs::write(pkg.join("settings.json"), r#"{"theme":"paper"}"#).unwrap();

        let err = apply_migration_package(&data, &app, &pkg).unwrap_err();
        assert!(err.contains("设置"), "设置写入失败应报错：{err}");
        assert_eq!(fs::read(data.join("websites.json")).unwrap(), before, "失败必须还原原库");
        let _ = fs::remove_dir_all(&data);
        let _ = fs::remove_dir_all(&app);
        let _ = fs::remove_dir_all(&pkg);
    }

    #[test]
    fn apply_package_icon_failure_restores_library() {
        let data = tmp_dir("pkg_icon_data");
        let app = tmp_dir("pkg_icon_app");
        let pkg = tmp_dir("pkg_icon_pkg");
        write_library_prefixed(&data, "b", 1);
        let before = fs::read(data.join("websites.json")).unwrap();
        // favicons 是文件，复制目录会失败
        fs::write(data.join("favicons"), b"x").unwrap();
        fs::create_dir_all(pkg.join("data")).unwrap();
        fs::write(pkg.join("data/websites.json"), r#"{"version":1,"categories":[],"sites":[{"id":"a0","name":"A","url":"https://a0.dev"}],"recycleBin":[],"tags":[]}"#).unwrap();
        fs::write(pkg.join("manifest.json"), r#"{"format":"website-collector-migration","dataVersion":1}"#).unwrap();
        fs::create_dir_all(pkg.join("favicons")).unwrap();
        fs::write(pkg.join("favicons/a.png"), b"png").unwrap();

        let err = apply_migration_package(&data, &app, &pkg).unwrap_err();
        assert!(err.contains("目录") || err.contains("失败"), "图标复制失败应报错：{err}");
        assert_eq!(fs::read(data.join("websites.json")).unwrap(), before, "失败必须还原原库");
        let _ = fs::remove_dir_all(&data);
        let _ = fs::remove_dir_all(&app);
        let _ = fs::remove_dir_all(&pkg);
    }

    #[test]
    fn apply_package_midwrite_failure_removes_created_assets() {
        let data = tmp_dir("pkg_mid_empty_data");
        let app = tmp_dir("pkg_mid_empty_app");
        let pkg = tmp_dir("pkg_mid_empty_pkg");
        fs::create_dir_all(&data).unwrap();
        fs::create_dir_all(pkg.join("data")).unwrap();
        fs::write(pkg.join("data/websites.json"), r#"{"version":1,"categories":[],"sites":[{"id":"a0","name":"A","url":"https://a0.dev"}],"recycleBin":[],"tags":[]}"#).unwrap();
        fs::write(pkg.join("manifest.json"), r#"{"format":"website-collector-migration","dataVersion":1}"#).unwrap();
        fs::create_dir_all(pkg.join("favicons")).unwrap();
        fs::write(pkg.join("favicons/a.png"), b"png").unwrap();
        fs::create_dir_all(pkg.join("backups")).unwrap();
        fs::write(pkg.join("backups/backup-20260101-000000-001.json"), b"one").unwrap();
        fs::write(pkg.join("backups/backup-20260101-000000-002.json"), b"two").unwrap();
        // 注入：第一份备份已写入后，第二份写入失败
        pkg_hooks::fail_backup(&data.join(crate::data::BACKUP_DIR_NAME), "backup-20260101-000000-002.json");

        let err = apply_migration_package(&data, &app, &pkg).unwrap_err();
        assert!(err.contains("模拟"), "应报告注入的写入失败：{err}");
        assert!(!data.join("websites.json").exists(), "原本无库时必须撤回本次创建的库");
        assert!(!data.join("favicons/a.png").exists(), "本次新增图标必须撤回");
        assert!(
            !data.join(crate::data::BACKUP_DIR_NAME).join("backup-20260101-000000-001.json").exists(),
            "已写入的第一份备份必须撤回"
        );
        assert!(crate::data::read_library(&data).unwrap().sites.is_empty(), "回退后不应有残留站点");
        let _ = fs::remove_dir_all(&data);
        let _ = fs::remove_dir_all(&app);
        let _ = fs::remove_dir_all(&pkg);
    }

    #[test]
    fn apply_package_midwrite_failure_rolls_back_renamed_backup_and_keeps_locked() {
        let data = tmp_dir("pkg_mid_data");
        let app = tmp_dir("pkg_mid_app");
        let pkg = tmp_dir("pkg_mid_pkg");
        write_library_prefixed(&data, "b", 1);
        fs::write(data.join("settings.json"), b"{\"zoom\":125}").unwrap();
        let library_before = fs::read(data.join("websites.json")).unwrap();
        let root = data.join(crate::data::BACKUP_DIR_NAME);
        fs::create_dir_all(&root).unwrap();
        let same_name = root.join("backup-20260202-000000-101.json");
        fs::write(&same_name, b"existing").unwrap();
        let locked = root.join("backup-20260303-000000-303.json");
        fs::write(&locked, b"locked").unwrap();
        fs::write(locked.with_extension("json.lock"), b"").unwrap();

        fs::create_dir_all(pkg.join("data")).unwrap();
        fs::write(pkg.join("data/websites.json"), r#"{"version":1,"categories":[],"sites":[{"id":"a0","name":"A","url":"https://a0.dev"}],"recycleBin":[],"tags":[]}"#).unwrap();
        fs::write(pkg.join("manifest.json"), r#"{"format":"website-collector-migration","dataVersion":1}"#).unwrap();
        fs::create_dir_all(pkg.join("favicons")).unwrap();
        fs::write(pkg.join("favicons/a.png"), b"png").unwrap();
        fs::create_dir_all(pkg.join("backups")).unwrap();
        fs::write(pkg.join("backups/backup-20260202-000000-101.json"), b"incoming-same").unwrap();
        fs::write(pkg.join("backups/backup-20260303-000000-303.json"), b"incoming-locked").unwrap();
        fs::write(pkg.join("backups/backup-20260404-000000-404.json"), b"incoming-new").unwrap();
        // 注入：第三份（全新）备份写入失败
        pkg_hooks::fail_backup(&root, "backup-20260404-000000-404.json");

        let err = apply_migration_package(&data, &app, &pkg).unwrap_err();
        assert!(err.contains("模拟"), "应报告注入的写入失败：{err}");
        assert_eq!(fs::read(data.join("websites.json")).unwrap(), library_before, "旧库必须恢复原字节");
        assert_eq!(fs::read(data.join("settings.json")).unwrap(), b"{\"zoom\":125}", "设置不得被改动");
        assert_eq!(fs::read(&same_name).unwrap(), b"existing", "同名备份原文件不得被覆盖");
        assert_eq!(fs::read(&locked).unwrap(), b"locked", "锁定备份不得被改动");
        assert!(!root.join("backup-20260404-000000-404.json").exists(), "失败备份不得留下");
        let renamed: Vec<_> = fs::read_dir(&root)
            .unwrap()
            .flatten()
            .filter(|e| e.file_name().to_string_lossy().contains("-pkg-"))
            .collect();
        assert!(renamed.is_empty(), "重名另存的备份必须撤回");
        assert!(!data.join("favicons/a.png").exists(), "本次新增图标必须撤回");
        assert_eq!(crate::data::read_library(&data).unwrap().sites.len(), 1, "旧库仍可读");
        let _ = fs::remove_dir_all(&data);
        let _ = fs::remove_dir_all(&app);
        let _ = fs::remove_dir_all(&pkg);
    }

    #[test]
    fn apply_package_rejects_unknown_version() {
        let data = tmp_dir("pkg_ver_data");
        let app = tmp_dir("pkg_ver_app");
        let pkg = tmp_dir("pkg_ver_pkg");
        write_library_prefixed(&data, "b", 1);
        let before = fs::read(data.join("websites.json")).unwrap();
        fs::create_dir_all(pkg.join("data")).unwrap();
        fs::write(pkg.join("data/websites.json"), r#"{"version":1,"categories":[],"sites":[],"recycleBin":[],"tags":[]}"#).unwrap();
        fs::write(pkg.join("manifest.json"), r#"{"format":"website-collector-migration","dataVersion":99}"#).unwrap();
        assert!(apply_migration_package(&data, &app, &pkg).is_err());
        assert_eq!(fs::read(data.join("websites.json")).unwrap(), before);
        let _ = fs::remove_dir_all(&data);
        let _ = fs::remove_dir_all(&app);
        let _ = fs::remove_dir_all(&pkg);
    }

    #[test]
    fn migration_package_rejects_future_library_version() {
        let data = tmp_dir("pkg_future_data");
        let app = tmp_dir("pkg_future_app");
        let pkg = tmp_dir("pkg_future_pkg");
        write_library_prefixed(&data, "b", 1);
        let before = fs::read(data.join("websites.json")).unwrap();
        fs::create_dir_all(pkg.join("data")).unwrap();
        fs::write(pkg.join("data/websites.json"), br#"{"version":99,"categories":[],"sites":[],"recycleBin":[],"tags":[]}"#).unwrap();
        fs::write(pkg.join("manifest.json"), r#"{"format":"website-collector-migration","dataVersion":1}"#).unwrap();
        let err = apply_migration_package(&data, &app, &pkg).unwrap_err();
        assert!(err.contains("高于当前支持版本"), "未来版本必须拒绝：{err}");
        assert_eq!(fs::read(data.join("websites.json")).unwrap(), before, "未来版本不得覆盖原库");
        let _ = fs::remove_dir_all(&data);
        let _ = fs::remove_dir_all(&app);
        let _ = fs::remove_dir_all(&pkg);
    }

    #[test]
    fn migration_package_preview_validates_and_stays_isolated() {
        let dir = tmp_dir("pkg_valid");
        let library = br#"{"version":1,"categories":[],"sites":[{"id":"s1","name":"A","url":"https://a.dev"}],"recycleBin":[],"tags":[]}"#.to_vec();
        let manifest = br#"{"appVersion":"0.5.0","dataVersion":1,"format":"website-collector-migration","includesIcons":false,"includesBackups":false}"#.to_vec();
        let pkg = dir.join("pkg.zip");
        crate::zipw::write_zip(
            &pkg,
            &[
                crate::zipw::Entry { name: "manifest.json", data: &manifest },
                crate::zipw::Entry { name: "data/websites.json", data: &library },
            ],
        )
        .unwrap();
        let preview = inspect_migration_package(&pkg).unwrap();
        assert_eq!(preview.site_count, 1);
        assert_eq!(preview.data_version, 1);
        assert!(preview.temp_dir.contains("website-collector-migration-"));
        assert!(std::path::Path::new(&preview.temp_dir).join("data/websites.json").exists());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn migration_package_rejects_traversal_and_unknown_entries() {
        let dir = tmp_dir("pkg_bad");
        let manifest = br#"{"appVersion":"0.5.0","dataVersion":1,"format":"website-collector-migration"}"#.to_vec();
        let library = br#"{"version":1,"categories":[],"sites":[],"recycleBin":[],"tags":[]}"#.to_vec();

        let traversal = dir.join("traversal.zip");
        crate::zipw::write_zip(
            &traversal,
            &[
                crate::zipw::Entry { name: "manifest.json", data: &manifest },
                crate::zipw::Entry { name: "data/websites.json", data: &library },
                crate::zipw::Entry { name: "../evil.json", data: b"{}" },
            ],
        )
        .unwrap();
        assert!(inspect_migration_package(&traversal).unwrap_err().contains("越界"));

        let unknown = dir.join("unknown.zip");
        crate::zipw::write_zip(
            &unknown,
            &[
                crate::zipw::Entry { name: "manifest.json", data: &manifest },
                crate::zipw::Entry { name: "data/websites.json", data: &library },
                crate::zipw::Entry { name: "evil.exe", data: b"x" },
            ],
        )
        .unwrap();
        assert!(inspect_migration_package(&unknown).unwrap_err().contains("未允许"));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn migration_package_rejects_unsupported_versions_and_keeps_library() {
        let dir = tmp_dir("pkg_version");
        let library = br#"{"version":1,"categories":[],"sites":[],"recycleBin":[],"tags":[]}"#.to_vec();
        for (label, manifest) in [
            ("version", br#"{"appVersion":"0.5.0","dataVersion":99,"format":"website-collector-migration"}"#.to_vec()),
            ("format", br#"{"appVersion":"0.5.0","dataVersion":1,"format":"other"}"#.to_vec()),
        ] {
            let pkg = dir.join(format!("{label}.zip"));
            crate::zipw::write_zip(
                &pkg,
                &[
                    crate::zipw::Entry { name: "manifest.json", data: &manifest },
                    crate::zipw::Entry { name: "data/websites.json", data: &library },
                ],
            )
            .unwrap();
            assert!(inspect_migration_package(&pkg).is_err(), "{label} 应被拒绝");
        }
        let _ = fs::remove_dir_all(&dir);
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
    fn ambiguous_choice_switches_and_keeps_both_sources() {
        let source = tmp_dir("amb_source");
        let app = tmp_dir("amb_app");
        let target = tmp_dir("amb_target");
        write_library(&source, 2);
        write_library(&target, 4);
        assert_eq!(inspect_migration(&source, &target, &app).status, "needs-choice");
        // 选择目标库后，源与目标都保留，偏好指向目标
        let report = execute_migration(&source, &target, &app, "use-target").unwrap();
        assert_eq!(report.site_count, 4);
        assert_eq!(crate::data::read_library(&source).unwrap().sites.len(), 2);
        assert_eq!(crate::data::read_library(&target).unwrap().sites.len(), 4);
        let resolved = crate::config::resolve_location(&source, &app);
        assert_eq!(resolved.dir, normalize_path(&target));
        let _ = fs::remove_dir_all(&source);
        let _ = fs::remove_dir_all(&app);
        let _ = fs::remove_dir_all(&target);
    }

    #[test]
    fn migration_target_is_file_is_blocked_without_writes() {
        let source = tmp_dir("file_source");
        let app = tmp_dir("file_app");
        let parent = tmp_dir("file_parent");
        let target = parent.join("not-a-dir");
        fs::write(&target, b"x").unwrap();
        write_library(&source, 1);
        let plan = inspect_migration(&source, &target, &app);
        assert_eq!(plan.status, "blocked");
        assert!(plan.blocking.iter().any(|b| b.contains("写入权限")));
        let err = execute_migration(&source, &target, &app, "merge").unwrap_err();
        assert!(err.contains("写入权限"));
        assert_eq!(fs::read(&target).unwrap(), b"x", "目标文件不得被覆盖");
        assert_eq!(crate::data::read_library(&source).unwrap().sites.len(), 1);
        assert!(crate::config::read_data_preference(&app).is_none());
        let _ = fs::remove_dir_all(&source);
        let _ = fs::remove_dir_all(&app);
        let _ = fs::remove_dir_all(&parent);
    }

    #[test]
    fn failed_migration_leaves_no_stage_leftovers() {
        let source = tmp_dir("stage_source");
        let app = tmp_dir("stage_app");
        let parent = tmp_dir("stage_parent");
        let target = parent.join("no-parent").join("data");
        write_library(&source, 1);
        let _ = execute_migration(&source, &target, &app, "merge");
        let leftovers = fs::read_dir(&parent)
            .unwrap()
            .flatten()
            .filter(|e| e.file_name().to_string_lossy().starts_with(".migrate-stage-"))
            .count();
        assert_eq!(leftovers, 0, "失败不得留下暂存目录");
        assert!(!target.exists());
        let _ = fs::remove_dir_all(&source);
        let _ = fs::remove_dir_all(&app);
        let _ = fs::remove_dir_all(&parent);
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
