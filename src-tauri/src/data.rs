use serde::{Deserialize, Serialize};
use std::fs;
use std::collections::hash_map::DefaultHasher;
use std::hash::{Hash, Hasher};
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

/// 自动备份标记：本地自然周期 + 文件指纹，跨重启不重复。
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
struct AutoBackupMarker {
    period: String,
    fingerprint: u64,
}

fn marker_path(root: &Path) -> PathBuf {
    root.join(".last-auto")
}

fn read_auto_marker(root: &Path) -> Option<AutoBackupMarker> {
    let text = fs::read_to_string(marker_path(root)).ok()?;
    serde_json::from_str(&text).ok()
}

fn write_auto_marker(root: &Path, marker: &AutoBackupMarker) -> Result<(), String> {
    fs::create_dir_all(root).map_err(|e| e.to_string())?;
    let text = serde_json::to_string(marker).map_err(|e| e.to_string())?;
    fs::write(marker_path(root), text).map_err(|e| e.to_string())
}

/// 本地自然周期键：daily=YYYY-MM-DD，weekly=ISO 周，monthly=YYYY-MM。
fn local_period_key(frequency: &str) -> String {
    use chrono::Local;
    let now = Local::now();
    match frequency {
        "weekly" => now.format("%G-W%V").to_string(),
        "monthly" => now.format("%Y-%m").to_string(),
        _ => now.format("%Y-%m-%d").to_string(),
    }
}

fn file_fingerprint(path: &Path) -> Option<u64> {
    let bytes = fs::read(path).ok()?;
    let mut hasher = DefaultHasher::new();
    bytes.hash(&mut hasher);
    Some(hasher.finish())
}

/// 是否应创建自动备份：内容有变化且本周期尚未备份时创建，跨重启不重复。
/// 返回 `(是否备份, 新标记)`。
fn should_auto_backup(
    root: &Path,
    file: &Path,
    new_fingerprint: u64,
    period: &str,
) -> (bool, AutoBackupMarker) {
    let old_fingerprint = file_fingerprint(file);
    let content_changed = old_fingerprint != Some(new_fingerprint);
    let marker = read_auto_marker(root);
    let period_due = marker.as_ref().map(|m| m.period != period).unwrap_or(true);
    (
        content_changed && period_due,
        AutoBackupMarker {
            period: period.to_string(),
            fingerprint: new_fingerprint,
        },
    )
}

pub(crate) fn bytes_fingerprint(bytes: &[u8]) -> u64 {
    let mut hasher = DefaultHasher::new();
    bytes.hash(&mut hasher);
    hasher.finish()
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Category { pub id: String, pub name: String, #[serde(default)] pub children: Vec<Category> }

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Site {
    pub id: String, pub name: String, pub url: String,
    pub category_id: Option<String>,
    #[serde(default)] pub tags: Vec<String>,
    #[serde(default)] pub status: String,
    pub last_check: Option<String>,
    #[serde(default)] pub note: String,
    /// 本地缓存的 favicon 绝对路径，旧数据缺失时为 None。
    #[serde(default)] pub favicon_path: Option<String>,
    #[serde(flatten)] pub activity: Activity,
    /// Legacy count. Current verdicts depend on a single task's evidence.
    #[serde(default)] pub consecutive_failures: u32,
    /// 最近 5 轮检测详情，新的在前。
    #[serde(default)] pub check_history: Vec<CheckHistory>,
    /// 忽略自动/全部检测；主动单条复检不受影响。
    #[serde(default)] pub check_ignored: bool,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct CheckHistory {
    pub at: String,
    pub status: String,
    #[serde(default)] pub reason: Option<String>,
    #[serde(default)] pub http_status: Option<u16>,
    #[serde(default)] pub response_ms: Option<u64>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct TrashedSite { pub site: Site, pub deleted_at: String }

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct AppData {
    pub version: u32,
    #[serde(default)] pub categories: Vec<Category>,
    #[serde(default)] pub sites: Vec<Site>,
    #[serde(default)] pub recycle_bin: Vec<TrashedSite>,
    #[serde(default)] pub tags: Vec<String>,
    /// 标签颜色映射；旧库缺失时为空，未设置的标签使用主题默认色。
    #[serde(default)] pub tag_colors: std::collections::HashMap<String, String>,
    /// 已忽略的重复组签名；旧库缺失时为空，成员或 URL 变化会生成新签名并重新提示。
    #[serde(default)] pub ignored_duplicate_keys: Vec<String>,
}


/// Keep old site JSON readable, including sites in the recycle bin.
#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(default, rename_all = "camelCase")]
pub struct Activity {
    pub starred: bool,
    pub created_at: Option<String>,
    pub updated_at: Option<String>,
    pub last_visit: Option<String>,
    pub visits: u64,
    pub failures: u32,
    pub check_reason: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub check_evidence: Option<CheckEvidence>,
    pub response_ms: Option<u64>,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(default, rename_all = "camelCase")]
pub struct CheckEvidence {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub redirect_entry: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub trusted_entry: Option<String>,
    pub verdict: Option<String>,
    pub confirmed_at: Option<String>,
    pub page_reason: Option<String>,
    pub homepage_kind: Option<String>,
    pub homepage_browser_kind: Option<String>,
    pub homepage_browser_status: Option<u16>,
    pub homepage_browser_reason: Option<String>,
    pub homepage_engine: Option<String>,
    pub browser_engine: Option<String>,
    pub attempts: Option<u16>,
    pub homepage_attempts: Option<u16>,
    pub kind: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub challenge_provider: Option<String>,
    pub reachable: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub page_status: Option<u16>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub browser_kind: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub browser_ms: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub browser_redirected: Option<bool>,
    pub homepage_status: Option<u16>,
    pub browser_status: Option<u16>,
    pub browser_reason: Option<String>,
    pub redirected: bool,
    pub first_failure_at: Option<String>,
    pub last_failure_at: Option<String>,
}

fn category_ids(cats: &[Category], ids: &mut std::collections::HashSet<String>) {
    for c in cats {
        ids.insert(c.id.clone());
        category_ids(&c.children, ids);
    }
}

fn fresh_id(ids: &mut std::collections::HashSet<String>, prefix: &str) -> String {
    let mut next = ids.len();
    loop {
        let id = format!("{}{}", prefix, next);
        if ids.insert(id.clone()) { return id; }
        next += 1;
    }
}

/// Ambiguous old category references stay on the first occurrence. Do not drop sites.
pub fn repair_ids(data: &mut AppData) -> bool {
    use std::collections::HashSet;
    fn fix_tree(list: &mut [Category], used: &mut HashSet<String>, seen: &mut HashSet<String>) -> bool {
        let mut changed = false;
        for c in list {
            if c.id.is_empty() || c.id == "__uncategorized__" || !seen.insert(c.id.clone()) {
                c.id = fresh_id(used, "auto");
                changed = true;
            }
            changed |= fix_tree(&mut c.children, used, seen);
        }
        changed
    }
    let mut used = HashSet::new();
    category_ids(&data.categories, &mut used);
    let mut changed = fix_tree(&mut data.categories, &mut used, &mut HashSet::new());
    let mut seen = HashSet::new();
    let mut sites: HashSet<_> = data.sites.iter().chain(data.recycle_bin.iter().map(|t| &t.site))
        .map(|s| s.id.clone()).collect();
    for site in data.sites.iter_mut().chain(data.recycle_bin.iter_mut().map(|t| &mut t.site)) {
        if site.id.is_empty() || site.id.contains(',') || !seen.insert(site.id.clone()) {
            site.id = fresh_id(&mut sites, "site");
            changed = true;
        }
        if site.category_id.as_ref().is_some_and(|id| !used.contains(id)) {
            site.category_id = None;
            changed = true;
        }
        if site.status.is_empty() { site.status = "unknown".into(); }
    }
    changed
}

/// 当前受支持的数据格式版本；更高版本必须升级应用，禁止降级覆盖。
pub const SUPPORTED_DATA_VERSION: u32 = 1;

/// 读取原始 JSON 的版本号；无法解析时返回 None（由后续解析报错处理）。
fn raw_data_version(text: &str) -> Option<u32> {
    serde_json::from_str::<serde_json::Value>(text)
        .ok()
        .and_then(|v| v.get("version").and_then(|x| x.as_u64()).map(|x| x as u32))
}

pub(crate) fn ensure_supported_version(text: &str) -> Result<(), String> {
    if let Some(version) = raw_data_version(text) {
        if version > SUPPORTED_DATA_VERSION {
            return Err(format!(
                "收藏库版本 {version} 高于当前支持版本 {SUPPORTED_DATA_VERSION}，请升级应用；已保留原文件并停止写入"
            ));
        }
    }
    Ok(())
}

pub fn read_library(dir: &Path) -> Result<AppData, String> {
    read_library_with_source(dir).map(|(data, _)| data)
}

pub(crate) fn read_library_with_source(dir: &Path) -> Result<(AppData, Option<String>), String> {
    let text = match fs::read_to_string(data_file_path(dir)) {
        Ok(text) => text,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound =>
            return Ok((AppData { version: SUPPORTED_DATA_VERSION, ..Default::default() }, None)),
        Err(e) => return Err(e.to_string()),
    };
    ensure_supported_version(&text)?;
    let mut data: AppData = serde_json::from_str(&text).map_err(|e| format!("收藏文件无法解析，已保留原文件：{e}"))?;
    repair_ids(&mut data);
    migrate_check_results(&mut data);
    Ok((data, Some(text)))
}

fn migrate_check_results(data: &mut AppData) {
    // Legacy entries without evidence need an explicit recheck.
    for site in data.sites.iter_mut().chain(data.recycle_bin.iter_mut().map(|item| &mut item.site)) {
        if site.status == "dead" && site.activity.check_evidence.is_none() {
            site.status = "suspect".into();
            site.activity.check_reason = Some("旧版结果，等待复核".into());
            site.activity.failures = 0;
            site.consecutive_failures = 0;
        }
    }
}

// Back up the previous on-disk state once per UTC day, even across restarts.
#[allow(dead_code)] // 兼容包装：默认目录语义，测试与旧调用使用
pub fn save_library(dir: &Path, data: &AppData, importing: bool) -> Result<(), String> {
    save_library_in(dir, dir, data, importing)
}

/// 保存到指定活动目录，并按需备份到指定应用数据目录下的生效备份目录。
pub fn save_library_in(
    dir: &Path,
    app_data_dir: &Path,
    data: &AppData,
    importing: bool,
) -> Result<(), String> {
    let root = backup_root(dir, app_data_dir);
    let path = data_file_path(dir);
    let exists = path
        .try_exists()
        .map_err(|e| format!("无法访问数据文件，已停止写入：{e}"))?;
    if exists {
        // 先校验现有库可解析：损坏时保留原文件并停止写入
        read_library(dir)?;
        let settings = crate::settings::load_settings(dir);
        let period = local_period_key(&settings.backup_frequency);
        let new_fingerprint = serde_json::to_vec_pretty(data)
            .map(|bytes| bytes_fingerprint(&bytes))
            .unwrap_or(0);
        let (changed, marker) = should_auto_backup(&root, &path, new_fingerprint, &period);
        if importing {
            create_backup_with_source_in(dir, app_data_dir, BackupKind::Auto, "import")?;
            backup_data_file(dir)?;
        } else if changed {
            create_auto_backup_in(dir, app_data_dir)?;
        }
        write_auto_marker(&root, &marker)?;
    }
    save_data(dir, data)
}

pub fn data_file_path(app_data_dir: &Path) -> PathBuf {
    app_data_dir.join("websites.json")
}

/// 写入前确认目录可用：目录失联或不可写时拒绝写入，避免在错误位置新建空库。
pub fn ensure_writable(dir: &Path) -> Result<(), String> {
    if !dir.try_exists().map_err(|e| e.to_string())? {
        let parent_ok = dir
            .parent()
            .map(|p| p.try_exists().unwrap_or(false))
            .unwrap_or(false);
        if !parent_ok {
            return Err(format!("数据目录不可用，已停止写入：{}", dir.display()));
        }
        fs::create_dir_all(dir).map_err(|e| format!("数据目录不可写，已停止写入：{e}"))?;
    }
    let probe = dir.join(format!(".write_probe_{}", std::process::id()));
    fs::write(&probe, b"").map_err(|e| format!("数据目录不可写，已停止写入：{e}"))?;
    let _ = fs::remove_file(&probe);
    Ok(())
}

pub fn save_data(app_data_dir: &Path, data: &AppData) -> Result<(), String> {
    if data.version > SUPPORTED_DATA_VERSION { return Err("不支持的收藏库版本，已停止写入".into()); }
    ensure_writable(app_data_dir)?;
    let path = data_file_path(app_data_dir);
    // 目标已是未来版本时禁止降级覆盖
    if let Ok(text) = fs::read_to_string(&path) {
        ensure_supported_version(&text)?;
    }
    if let Some(parent) = path.parent() { fs::create_dir_all(parent).map_err(|e| e.to_string())?; }
    let json = serde_json::to_string_pretty(data).map_err(|e| e.to_string())?;
    let tmp = path.with_extension("json.tmp");
    fs::write(&tmp, &json).map_err(|e| e.to_string())?;
    fs::rename(&tmp, &path).map_err(|e| {
        let _ = fs::remove_file(&tmp);
        e.to_string()
    })
}

pub fn backup_data_file(app_data_dir: &Path) -> Result<(), String> {
    let p = data_file_path(app_data_dir);
    if p.exists() { fs::copy(&p, p.with_extension("json.bak")).map_err(|e| e.to_string())?; }
    Ok(())
}

pub fn export_json_to_path(data: &AppData, path: &Path) -> Result<(), String> {
    let json = serde_json::to_string_pretty(data).map_err(|e| e.to_string())?;
    fs::write(path, json).map_err(|e| e.to_string())
}

#[cfg(test)]
pub fn import_json_from_path(app_data_dir: &Path, path: &Path) -> Result<AppData, String> {
    let text = fs::read_to_string(path).map_err(|e| e.to_string())?;
    import_json_text(app_data_dir, &text)
}

pub fn import_json_text(app_data_dir: &Path, text: &str) -> Result<AppData, String> {
    ensure_supported_version(text)?;
    let mut incoming: AppData = serde_json::from_str(text).map_err(|e| format!("JSON 解析失败：{}", e))?;
    repair_ids(&mut incoming);
    migrate_check_results(&mut incoming);
    backup_data_file(app_data_dir)?;
    save_data(app_data_dir, &incoming)?;
    Ok(incoming)
}

/// 本地备份目录/文件命名与保留策略。
pub const BACKUP_DIR_NAME: &str = "backups";
pub const BACKUP_FILE_PREFIX: &str = "backup-";
pub const BACKUP_FILE_SUFFIX: &str = ".json";
/// 最多保留的自动备份份数，超出删除最旧。手动、操作前快照与锁定备份不计入。
pub const MAX_BACKUPS: usize = 30;

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct BackupInfo {
    pub path: String,
    pub file_name: String,
    pub size: u64,
    /// 创建时间（Unix 毫秒）。由文件名时间戳解析，保证排序稳定、跨语言易格式化。
    pub created_at: i64,
    /// 分类：auto / manual / snapshot / unknown。
    pub kind: &'static str,
    /// 是否已锁定；锁定后自动轮换与删除都不处理，必须先解锁。
    pub locked: bool,
    /// 备份时的站点数；无法解析时为 0。
    pub site_count: usize,
    /// 操作来源：auto / manual / import / restore / migration / operation。
    pub source: String,
    /// 用户备注。
    pub note: String,
}

fn sidecar(path: &Path, ext: &str) -> PathBuf {
    path.with_extension(format!(
        "{}.{}",
        path.extension().and_then(|e| e.to_str()).unwrap_or("json"),
        ext
    ))
}

fn read_sidecar(path: &Path, ext: &str) -> String {
    fs::read_to_string(sidecar(path, ext)).unwrap_or_default()
}

fn write_sidecar(path: &Path, ext: &str, text: &str) -> Result<(), String> {
    fs::write(sidecar(path, ext), text).map_err(|e| format!("写入备份元数据失败：{e}"))
}

fn library_site_count(path: &Path) -> usize {
    fs::read_to_string(path)
        .ok()
        .and_then(|text| serde_json::from_str::<serde_json::Value>(&text).ok())
        .and_then(|value| {
            value
                .get("sites")
                .and_then(|s| s.as_array())
                .map(|a| a.len())
        })
        .unwrap_or(0)
}

fn backup_dir(data_dir: &Path) -> PathBuf { data_dir.join(BACKUP_DIR_NAME) }

/// 独立备份目录的偏好文件，写在应用数据目录，不随活动库位置变化。
pub const BACKUP_DIR_FILE_NAME: &str = "backup-dir.json";

fn backup_override_file(app_data_dir: &Path) -> PathBuf {
    app_data_dir.join(BACKUP_DIR_FILE_NAME)
}

#[derive(Serialize, Deserialize)]
struct BackupDirOverride {
    dir: String,
}

/// 读取用户指定的独立备份目录；缺失或损坏时返回 None（使用默认目录）。
pub fn read_backup_dir_override(app_data_dir: &Path) -> Option<PathBuf> {
    let text = fs::read_to_string(backup_override_file(app_data_dir)).ok()?;
    let parsed: BackupDirOverride = serde_json::from_str(&text).ok()?;
    let dir = parsed.dir.trim();
    if dir.is_empty() { None } else { Some(PathBuf::from(dir)) }
}

/// 设置独立备份目录（None 恢复默认）；先确认目标可写再保存偏好。
pub fn set_backup_dir_override(app_data_dir: &Path, dir: Option<&Path>) -> Result<PathBuf, String> {
    match dir {
        None => {
            match fs::remove_file(backup_override_file(app_data_dir)) {
                Ok(()) => {}
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
                Err(e) => return Err(format!("清除备份目录失败：{e}")),
            }
            Ok(backup_dir(app_data_dir))
        }
        Some(target) => {
            fs::create_dir_all(target).map_err(|e| format!("创建备份目录失败：{e}"))?;
            let probe = target.join(format!(".write_probe_{}", std::process::id()));
            fs::write(&probe, b"").map_err(|e| format!("备份目录不可写：{e}"))?;
            let _ = fs::remove_file(&probe);
            fs::create_dir_all(app_data_dir).map_err(|e| format!("创建应用数据目录失败：{e}"))?;
            let text = serde_json::to_string(&BackupDirOverride {
                dir: target.to_string_lossy().to_string(),
            }).map_err(|e| e.to_string())?;
            fs::write(backup_override_file(app_data_dir), text).map_err(|e| format!("保存备份目录失败：{e}"))?;
            Ok(target.to_path_buf())
        }
    }
}

/// 生效的备份目录：自定义独立目录优先，否则为活动数据目录下的 backups/。
pub fn backup_root(data_dir: &Path, app_data_dir: &Path) -> PathBuf {
    read_backup_dir_override(app_data_dir).unwrap_or_else(|| backup_dir(data_dir))
}

/// 递归统计目录占用（字节数、文件数）；目录不存在返回 0。
pub fn dir_usage(dir: &Path) -> (u64, u64) {
    let mut bytes = 0u64;
    let mut files = 0u64;
    let Ok(entries) = fs::read_dir(dir) else { return (0, 0); };
    for entry in entries.flatten() {
        let path = entry.path();
        let Ok(meta) = entry.metadata() else { continue; };
        if meta.is_dir() {
            let (b, f) = dir_usage(&path);
            bytes += b;
            files += f;
        } else if meta.is_file() {
            bytes += meta.len();
            files += 1;
        }
    }
    (bytes, files)
}

/// Howard Hinnant 的 civil↔days 换算，仅用 std，避免引入时间依赖。
fn days_from_civil(y: i64, m: u32, d: u32) -> i64 {
    let y = if m <= 2 { y - 1 } else { y };
    let era = if y >= 0 { y } else { y - 399 } / 400;
    let yoe = (y - era * 400) as u64;
    let mp = if m > 2 { m - 3 } else { m + 9 } as u64;
    let doy = (153 * mp + 2) / 5 + d as u64 - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146_097 + doe as i64 - 719_468
}

fn civil_from_days(days: i64) -> (i64, u32, u32) {
    let z = days + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe as i64 + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = (doy - (153 * mp + 2) / 5 + 1) as u32;
    let m = if mp < 10 { mp + 3 } else { mp - 9 } as u32;
    (if m <= 2 { y + 1 } else { y }, m, d)
}

/// 文件名时间戳 `YYYYMMDD-HHMMSS-mmm`（UTC，毫秒）；不引入时区依赖，前端按本地时区展示。
fn now_millis() -> i64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as i64).unwrap_or(0)
}

fn backup_stem() -> String {
    let ms = now_millis();
    let secs = ms.div_euclid(1000);
    let days = secs.div_euclid(86_400);
    let sod = secs.rem_euclid(86_400);
    let (y, m, d) = civil_from_days(days);
    format!(
        "{:04}{:02}{:02}-{:02}{:02}{:02}-{:03}",
        y, m, d, sod / 3600, (sod % 3600) / 60, sod % 60, ms.rem_euclid(1000)
    )
}

fn is_backup_file_name(name: &std::ffi::OsStr) -> bool {
    let s = name.to_string_lossy();
    BACKUP_KIND_PREFIXES.iter().any(|prefix| {
        s.starts_with(&format!("{prefix}-")) && s.ends_with(BACKUP_FILE_SUFFIX)
    })
}

/// 备份分类：自动、手动、操作前快照；未知历史文件保守保留。
#[derive(Serialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum BackupKind {
    Auto,
    Manual,
    Snapshot,
    Unknown,
}

impl BackupKind {
    pub fn as_str(&self) -> &'static str {
        match self {
            BackupKind::Auto => "auto",
            BackupKind::Manual => "manual",
            BackupKind::Snapshot => "snapshot",
            BackupKind::Unknown => "unknown",
        }
    }
}

/// 文件名前缀到分类；`backup-` 为旧版自动备份命名。
const BACKUP_KIND_PREFIXES: [&str; 3] = ["backup", "manual", "snapshot"];

fn kind_of_name(name: &str) -> BackupKind {
    if name.starts_with("backup-") {
        BackupKind::Auto
    } else if name.starts_with("manual-") {
        BackupKind::Manual
    } else if name.starts_with("snapshot-") {
        BackupKind::Snapshot
    } else {
        BackupKind::Unknown
    }
}

fn lock_path(path: &Path) -> PathBuf {
    path.with_extension(format!(
        "{}.lock",
        path.extension().and_then(|e| e.to_str()).unwrap_or("json")
    ))
}

fn is_locked(path: &Path) -> bool {
    lock_path(path).exists()
}

/// 备份是否已锁定（供迁移包应用时跳过锁定备份）。
pub fn backup_is_locked(path: &Path) -> bool {
    is_locked(path)
}

/// 解析备份文件名，返回 `(创建时间毫秒, 同毫秒序号)`。
/// 支持 `<kind>-<ts>.json`、`<kind>-<ts>-<mmm>.json` 与可选的 `-NN` 冲突后缀。
fn parse_backup_name(name: &str) -> Option<(i64, u32)> {
    let (_, rest) = name.split_once('-')?;
    let dot = rest.find(BACKUP_FILE_SUFFIX)?;
    let body = &rest[..dot];
    if body.len() < 15 || body.as_bytes()[8] != b'-' { return None; }
    let ascii_digits = |s: &str| !s.is_empty() && s.bytes().all(|b| b.is_ascii_digit());
    if !(ascii_digits(&body[0..8]) && ascii_digits(&body[9..15])) { return None; }
    let year = body[0..4].parse::<i64>().ok()?;
    let month = body[4..6].parse::<u32>().ok()?;
    let day = body[6..8].parse::<u32>().ok()?;
    let hour = body[9..11].parse::<u32>().ok()?;
    let minute = body[11..13].parse::<u32>().ok()?;
    let second = body[13..15].parse::<u32>().ok()?;
    if !(1..=12).contains(&month) || !(1..=31).contains(&day) || hour > 23 || minute > 59 || second > 59 {
        return None;
    }
    let mut millis = days_from_civil(year, month, day) * 86_400_000
        + (hour * 3600 + minute * 60 + second) as i64 * 1000;
    let mut seq = 0u32;
    let tail = &body[15..];
    if let Some(t) = tail.strip_prefix('-') {
        let parts: Vec<&str> = t.split('-').collect();
        match parts.as_slice() {
            // 兼容旧命名：`-NN`
            [only] if only.len() == 3 && ascii_digits(only) => millis += only.parse::<i64>().ok()?,
            [only] if ascii_digits(only) => seq = only.parse::<u32>().ok()?,
            [ms, n] if ms.len() == 3 && ascii_digits(ms) && ascii_digits(n) => {
                millis += ms.parse::<i64>().ok()?;
                seq = n.parse::<u32>().ok()?;
            }
            _ => return None,
        }
    } else if !tail.is_empty() {
        return None;
    }
    Some((millis, seq))
}

/// 在同一时间戳基础上递增序号；即使旧文件已被保留策略删除也不复用序号，
/// 保证按 (时间, 序号) 排序始终与创建顺序一致。
#[allow(dead_code)] // 兼容包装：默认自动备份命名
fn unique_backup_path(dir: &Path) -> PathBuf {
    unique_backup_path_for_head(dir, &format!("{}{}", BACKUP_FILE_PREFIX, backup_stem()))
}

fn unique_backup_path_for_kind(dir: &Path, kind: BackupKind) -> PathBuf {
    let prefix = match kind {
        BackupKind::Manual => "manual-",
        BackupKind::Snapshot => "snapshot-",
        _ => BACKUP_FILE_PREFIX,
    };
    unique_backup_path_for_head(dir, &format!("{prefix}{}", backup_stem()))
}

/// `unique_backup_path` 的核心：按目录内同 head 的最大序号 +1 选择路径。
/// 拆出 head 参数便于测试用固定时间戳确定性验证序号递增。
fn unique_backup_path_for_head(dir: &Path, head: &str) -> PathBuf {
    let mut max_seq: Option<u32> = None;
    if let Ok(entries) = fs::read_dir(dir) {
        for entry in entries.flatten() {
            let os_name = entry.file_name();
            let name = os_name.to_string_lossy();
            if !name.starts_with(head) { continue; }
            if let Some((_, existing)) = parse_backup_name(&name) {
                max_seq = Some(max_seq.map_or(existing, |current: u32| current.max(existing)));
            }
        }
    }
    match max_seq {
        // 无任何同毫秒文件：使用 base 名。
        None => dir.join(format!("{}{}", head, BACKUP_FILE_SUFFIX)),
        // 有命中（含 base，其序号为 0）：取最大值 +1，避免选到已存在路径。
        Some(seq) => dir.join(format!("{}-{:02}{}", head, seq + 1, BACKUP_FILE_SUFFIX)),
    }
}

fn copy_atomic(src: &Path, dst: &Path) -> Result<(), String> {
    if let Some(parent) = dst.parent() { fs::create_dir_all(parent).map_err(|e| e.to_string())?; }
    let tmp = dst.with_extension("json.tmp");
    fs::copy(src, &tmp).map_err(|e| e.to_string())?;
    fs::rename(&tmp, dst).map_err(|e| {
        let _ = fs::remove_file(&tmp);
        e.to_string()
    })
}

fn backup_info(path: &Path) -> Option<BackupInfo> {
    let meta = fs::metadata(path).ok()?;
    let name = path.file_name()?.to_string_lossy().to_string();
    let created_at = parse_backup_name(&name)
        .map(|(millis, _)| millis)
        .or_else(|| meta.modified().ok()?.duration_since(UNIX_EPOCH).ok().map(|d| d.as_millis() as i64))?;
    Some(BackupInfo {
        path: path.to_string_lossy().to_string(),
        file_name: name.clone(),
        size: meta.len(),
        created_at,
        kind: kind_of_name(&name).as_str(),
        locked: is_locked(path),
        site_count: library_site_count(path),
        source: {
            let value = read_sidecar(path, "source");
            if value.is_empty() {
                kind_of_name(&name).as_str().to_string()
            } else {
                value
            }
        },
        note: read_sidecar(path, "note"),
    })
}

fn scan_backups(dir: &Path) -> Vec<BackupInfo> {
    let Ok(entries) = fs::read_dir(dir) else { return Vec::new(); };
    entries
        .flatten()
        .filter(|e| e.path().is_file())
        .filter(|e| is_backup_file_name(&e.file_name()))
        .filter_map(|e| backup_info(&e.path()))
        .collect()
}

fn sort_newest_first(list: &mut [BackupInfo]) {
    // 同毫秒多份按序号排序；序号由目录内已有最大值递增，删除后不复用。
    list.sort_by(|a, b| {
        let ka = parse_backup_name(&a.file_name).unwrap_or((a.created_at, 0));
        let kb = parse_backup_name(&b.file_name).unwrap_or((b.created_at, 0));
        kb.0.cmp(&ka.0).then_with(|| kb.1.cmp(&ka.1))
    });
}

/// 列出备份目录中的备份，按创建时间倒序；目录不存在返回空数组。
#[allow(dead_code)] // 兼容包装：默认备份目录
pub fn list_backups(app_data_dir: &Path) -> Vec<BackupInfo> {
    list_backups_in(app_data_dir, app_data_dir)
}

pub fn list_backups_in(data_dir: &Path, app_data_dir: &Path) -> Vec<BackupInfo> {
    let mut out = scan_backups(&backup_root(data_dir, app_data_dir));
    sort_newest_first(&mut out);
    out
}

fn prune_old_backups(dir: &Path, data_dir: &Path) {
    // 策略读取自活动库所在目录的设置，而不是应用数据目录
    let keep = crate::settings::load_settings(data_dir)
        .backup_limit
        .clamp(2, 100);
    // 只轮换自动备份；手动、操作前快照、未知历史文件与锁定文件一律保留。
    let mut auto: Vec<BackupInfo> = scan_backups(dir)
        .into_iter()
        .filter(|info| info.kind == BackupKind::Auto.as_str() && !info.locked)
        .collect();
    sort_newest_first(&mut auto);
    for info in auto.into_iter().skip(keep) {
        let _ = fs::remove_file(&info.path);
    }
}

/// 手动备份：把当前数据文件原子复制到生效备份目录，并应用自动轮换。
/// 当前数据文件不存在时报错，避免生成无意义的空备份。
#[allow(dead_code)] // 兼容包装：默认备份目录
pub fn create_backup(app_data_dir: &Path) -> Result<BackupInfo, String> {
    create_backup_in(app_data_dir, app_data_dir)
}

/// 手动备份（用户点击）：分类为 manual，不计入自动清理。
pub fn create_backup_in(data_dir: &Path, app_data_dir: &Path) -> Result<BackupInfo, String> {
    create_backup_kind_in(data_dir, app_data_dir, BackupKind::Manual)
}

/// 自动备份（UTC 日界首次修改前）：分类为 auto，参与自动轮换。
pub fn create_auto_backup_in(data_dir: &Path, app_data_dir: &Path) -> Result<BackupInfo, String> {
    create_backup_kind_in(data_dir, app_data_dir, BackupKind::Auto)
}

/// 操作前快照（恢复/导入前）：分类为 snapshot，不计入自动清理。
pub fn create_snapshot_in(data_dir: &Path, app_data_dir: &Path) -> Result<BackupInfo, String> {
    create_backup_kind_in(data_dir, app_data_dir, BackupKind::Snapshot)
}

fn create_backup_kind_in(
    data_dir: &Path,
    app_data_dir: &Path,
    kind: BackupKind,
) -> Result<BackupInfo, String> {
    create_backup_with_source_in(data_dir, app_data_dir, kind, kind.as_str())
}

fn create_backup_with_source_in(
    data_dir: &Path,
    app_data_dir: &Path,
    kind: BackupKind,
    source: &str,
) -> Result<BackupInfo, String> {
    let src = data_file_path(data_dir);
    if !src.exists() {
        return Err("当前数据文件不存在，无法备份".to_string());
    }
    let dir = backup_root(data_dir, app_data_dir);
    fs::create_dir_all(&dir).map_err(|e| format!("创建备份目录失败：{e}"))?;
    let target = unique_backup_path_for_kind(&dir, kind);
    copy_atomic(&src, &target)?;
    let _ = write_sidecar(&target, "source", source);
    prune_old_backups(&dir, data_dir);
    backup_info(&target).ok_or_else(|| "备份已写入但读取信息失败".to_string())
}

/// 操作前快照并记录来源（导入、恢复、迁移等）。
#[allow(dead_code)] // 供后续恢复/迁移卡直接调用
pub fn create_snapshot_with_source_in(
    data_dir: &Path,
    app_data_dir: &Path,
    source: &str,
) -> Result<BackupInfo, String> {
    create_backup_with_source_in(data_dir, app_data_dir, BackupKind::Snapshot, source)
}

/// 预览备份内容：记录数、分类数、标签数与可解析性。
pub fn preview_backup(path: &Path) -> Result<serde_json::Value, String> {
    let text = fs::read_to_string(path).map_err(|e| format!("读取备份失败：{e}"))?;
    let value: serde_json::Value =
        serde_json::from_str(&text).map_err(|e| format!("备份内容解析失败：{e}"))?;
    let count = |key: &str| value.get(key).and_then(|v| v.as_array()).map(|a| a.len()).unwrap_or(0);
    Ok(serde_json::json!({
        "siteCount": count("sites"),
        "categoryCount": count("categories"),
        "tagCount": count("tags"),
        "recycleCount": count("recycleBin"),
    }))
}

/// 导出备份到用户选择的文件路径。
pub fn export_backup_to(path: &Path, target: &Path) -> Result<(), String> {
    if let Some(parent) = target.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    fs::copy(path, target).map_err(|e| format!("导出备份失败：{e}"))?;
    Ok(())
}

/// 设置备份备注；空字符串表示清除。
pub fn set_backup_note_in(
    data_dir: &Path,
    app_data_dir: &Path,
    path: &Path,
    note: &str,
) -> Result<BackupInfo, String> {
    let root = backup_root(data_dir, app_data_dir);
    let canonical_root = fs::canonicalize(&root).map_err(|e| format!("备份目录不可用：{}", e))?;
    let canonical = fs::canonicalize(path).map_err(|e| format!("备份文件不存在：{}", e))?;
    if !crate::favicon::path_is_within(&canonical_root, &canonical) {
        return Err("操作失败：目标不在备份目录内".to_string());
    }
    let trimmed = note.trim();
    if trimmed.is_empty() {
        let _ = fs::remove_file(sidecar(&canonical, "note"));
    } else {
        write_sidecar(&canonical, "note", trimmed)?;
    }
    backup_info(&canonical).ok_or_else(|| "备份信息读取失败".to_string())
}

/// 锁定或解锁备份；锁定后自动轮换和删除都不处理，必须先解锁。
pub fn set_backup_lock_in(
    data_dir: &Path,
    app_data_dir: &Path,
    path: &Path,
    locked: bool,
) -> Result<BackupInfo, String> {
    let root = backup_root(data_dir, app_data_dir);
    let canonical_root = fs::canonicalize(&root).map_err(|e| format!("备份目录不可用：{}", e))?;
    let canonical = fs::canonicalize(path).map_err(|e| format!("备份文件不存在：{}", e))?;
    if !crate::favicon::path_is_within(&canonical_root, &canonical) {
        return Err("操作失败：目标不在备份目录内".to_string());
    }
    let marker = lock_path(&canonical);
    if locked {
        fs::write(&marker, b"").map_err(|e| format!("锁定备份失败：{e}"))?;
    } else {
        match fs::remove_file(&marker) {
            Ok(()) => {}
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
            Err(e) => return Err(format!("解锁备份失败：{e}")),
        }
    }
    backup_info(&canonical).ok_or_else(|| "备份信息读取失败".to_string())
}

/// 删除单个备份；锁定备份必须先解锁，未知文件与目录外路径一律拒绝。
pub fn delete_backup_in(
    data_dir: &Path,
    app_data_dir: &Path,
    path: &Path,
) -> Result<(), String> {
    let root = backup_root(data_dir, app_data_dir);
    let canonical_root = fs::canonicalize(&root).map_err(|e| format!("备份目录不可用：{}", e))?;
    let canonical = fs::canonicalize(path).map_err(|e| format!("备份文件不存在：{}", e))?;
    if !crate::favicon::path_is_within(&canonical_root, &canonical) {
        return Err("删除失败：目标不在备份目录内".to_string());
    }
    if is_locked(&canonical) {
        return Err("删除失败：备份已锁定，请先解锁".to_string());
    }
    fs::remove_file(&canonical).map_err(|e| format!("删除备份失败：{e}"))
}

/// 恢复备份：先校验目标真实位于生效备份目录内（拒绝 `../` 穿越与目录外绝对路径），
/// 再把当前数据快照进备份目录，最后用校验通过的备份内容原子覆盖当前数据文件。
#[allow(dead_code)] // 兼容包装：默认备份目录
pub fn restore_backup(app_data_dir: &Path, target: &Path) -> Result<AppData, String> {
    restore_backup_in(app_data_dir, app_data_dir, target)
}

/// 恢复差异预览：当前值、备份值与具体新增/缺失/修改/重复。
#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct RestoreCounts {
    pub sites: usize,
    pub categories: usize,
    pub tags: usize,
    pub starred: usize,
    pub recycle: usize,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct RestoreDiff {
    pub change: &'static str,
    pub kind: &'static str,
    pub id: String,
    pub name: String,
    pub url: String,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct RestorePreview {
    pub current: RestoreCounts,
    pub backup: RestoreCounts,
    pub added: Vec<RestoreDiff>,
    pub missing: Vec<RestoreDiff>,
    pub modified: Vec<RestoreDiff>,
    pub duplicates: Vec<RestoreDiff>,
    pub category_missing: Vec<RestoreDiff>,
}

fn count_categories(cats: &[Category]) -> usize {
    cats.iter().map(|c| 1 + count_categories(&c.children)).sum()
}

fn collect_categories(cats: &[Category], out: &mut Vec<(String, String)>) {
    for c in cats {
        out.push((c.id.clone(), c.name.clone()));
        collect_categories(&c.children, out);
    }
}

fn counts(data: &AppData) -> RestoreCounts {
    RestoreCounts {
        sites: data.sites.len(),
        categories: count_categories(&data.categories),
        tags: data.tags.len(),
        starred: data.sites.iter().filter(|s| s.activity.starred).count(),
        recycle: data.recycle_bin.len(),
    }
}

pub(crate) fn site_signature(site: &Site) -> String {
    serde_json::json!({
        "name": site.name,
        "url": site.url,
        "categoryId": site.category_id,
        "tags": site.tags,
        "status": site.status,
        "lastCheck": site.last_check,
        "note": site.note,
        "starred": site.activity.starred,
        "faviconPath": site.favicon_path,
    })
    .to_string()
}

fn diff(change: &'static str, kind: &'static str, site: &Site) -> RestoreDiff {
    RestoreDiff {
        change,
        kind,
        id: site.id.clone(),
        name: site.name.clone(),
        url: site.url.clone(),
    }
}

/// 生成恢复预览，不写入任何数据。
pub fn restore_preview(current: &AppData, backup: &AppData) -> RestorePreview {
    let current_by_id: std::collections::HashMap<&str, &Site> =
        current.sites.iter().map(|s| (s.id.as_str(), s)).collect();
    let current_urls: std::collections::HashSet<String> =
        current.sites.iter().map(|s| normalize_url(&s.url)).collect();
    let backup_urls: std::collections::HashSet<String> =
        backup.sites.iter().map(|s| normalize_url(&s.url)).collect();
    let mut added = Vec::new();
    let mut missing = Vec::new();
    let mut modified = Vec::new();
    let mut duplicates = Vec::new();
    let mut category_missing = Vec::new();
    let mut known_categories = std::collections::HashSet::new();
    let mut categories = Vec::new();
    collect_categories(&backup.categories, &mut categories);
    known_categories.extend(categories.iter().map(|(id, _)| id.clone()));
    for site in &backup.sites {
        if let Some(cat) = &site.category_id {
            if !known_categories.contains(cat) {
                category_missing.push(diff("category-missing", "site", site));
            }
        }
        match current_by_id.get(site.id.as_str()) {
            Some(existing) => {
                if site_signature(existing) != site_signature(site) {
                    modified.push(diff("modified", "site", site));
                }
            }
            None => {
                if current_urls.contains(&normalize_url(&site.url)) {
                    duplicates.push(diff("duplicate", "site", site));
                } else {
                    added.push(diff("added", "site", site));
                }
            }
        }
    }
    let backup_ids: std::collections::HashSet<&str> = backup.sites.iter().map(|s| s.id.as_str()).collect();
    for site in &current.sites {
        if !backup_ids.contains(site.id.as_str()) && !backup_urls.contains(&normalize_url(&site.url)) {
            missing.push(diff("missing", "site", site));
        }
    }
    RestorePreview {
        current: counts(current),
        backup: counts(backup),
        added,
        missing,
        modified,
        duplicates,
        category_missing,
    }
}

/// 仅找回缺失项：保留当前新增与已有内容，不覆盖同名/同链接/同 ID 记录。
pub fn restore_missing_only(current: &AppData, backup: &AppData) -> AppData {
    let mut result = current.clone();
    let mut category_ids = std::collections::HashSet::new();
    let mut categories = Vec::new();
    collect_categories(&result.categories, &mut categories);
    category_ids.extend(categories.iter().map(|(id, _)| id.clone()));

    fn add_missing_categories(
        target: &mut Vec<Category>,
        source: &[Category],
        known: &mut std::collections::HashSet<String>,
    ) {
        for c in source {
            if !known.contains(&c.id) {
                known.insert(c.id.clone());
                target.push(c.clone());
            } else if let Some(existing) = target.iter_mut().find(|e| e.id == c.id) {
                let mut children = existing.children.clone();
                add_missing_categories(&mut children, &c.children, known);
                existing.children = children;
            }
        }
    }
    add_missing_categories(&mut result.categories, &backup.categories, &mut category_ids);

    let existing_ids: std::collections::HashSet<String> = result.sites.iter().map(|s| s.id.clone()).collect();
    let mut existing_urls: std::collections::HashSet<String> =
        result.sites.iter().map(|s| normalize_url(&s.url)).collect();
    for site in &backup.sites {
        if existing_ids.contains(&site.id) {
            continue;
        }
        let url = normalize_url(&site.url);
        if existing_urls.contains(&url) {
            continue;
        }
        let mut site = site.clone();
        if let Some(cat) = &site.category_id {
            if !category_ids.contains(cat) {
                site.category_id = None;
            }
        }
        existing_urls.insert(url);
        result.sites.push(site);
    }
    for tag in &backup.tags {
        if !result.tags.contains(tag) {
            result.tags.push(tag.clone());
        }
    }
    for (tag, color) in &backup.tag_colors {
        result.tag_colors.entry(tag.clone()).or_insert_with(|| color.clone());
    }
    let recycle_ids: std::collections::HashSet<String> =
        result.recycle_bin.iter().map(|t| t.site.id.clone()).collect();
    for item in &backup.recycle_bin {
        if !existing_ids.contains(&item.site.id) && !recycle_ids.contains(&item.site.id) {
            result.recycle_bin.push(item.clone());
        }
    }
    migrate_check_results(&mut result);
    result
}

pub fn restore_backup_in(
    data_dir: &Path,
    app_data_dir: &Path,
    target: &Path,
) -> Result<AppData, String> {
    let dir = backup_root(data_dir, app_data_dir);
    let canonical_dir = fs::canonicalize(&dir).map_err(|e| format!("备份目录不可用：{}", e))?;
    let canonical_target = fs::canonicalize(target).map_err(|e| format!("备份文件不存在：{}", e))?;
    if !crate::favicon::path_is_within(&canonical_dir, &canonical_target) {
        return Err("恢复失败：目标不在备份目录内".to_string());
    }
    if is_locked(&canonical_target) {
        return Err("恢复失败：备份已锁定，请先解锁".to_string());
    }
    let text = fs::read_to_string(&canonical_target).map_err(|e| format!("读取备份失败：{}", e))?;
    restore_backup_text(data_dir, app_data_dir, &text)
}

pub fn restore_backup_text(data_dir: &Path, app_data_dir: &Path, text: &str) -> Result<AppData, String> {
    let dir = backup_root(data_dir, app_data_dir);
    ensure_supported_version(text)?;
    let mut incoming: AppData = serde_json::from_str(text).map_err(|e| format!("备份内容解析失败：{}", e))?;
    repair_ids(&mut incoming);
    migrate_check_results(&mut incoming);
    let current = data_file_path(data_dir);
    if current.exists() {
        // 操作前快照：即使当前库损坏也先另存原始文件，便于排查与救援
        let snapshot = unique_backup_path_for_kind(&dir, BackupKind::Snapshot);
        copy_atomic(&current, &snapshot)?;
        let _ = write_sidecar(&snapshot, "source", "restore");
        prune_old_backups(&dir, data_dir);
    }
    save_data(data_dir, &incoming)?;
    Ok(incoming)
}

fn default_port(scheme: &str) -> Option<&'static str> {
    match scheme {
        "http" | "ws" => Some("80"),
        "https" | "wss" => Some("443"),
        "ftp" => Some("21"),
        _ => None,
    }
}

fn split_host_port(authority: &str) -> (&str, Option<&str>) {
    if let Some(rest) = authority.strip_prefix('[') {
        if let Some(i) = rest.find(']') {
            let host = &authority[..i + 2];
            let tail = &authority[i + 2..];
            return (host, tail.strip_prefix(':'));
        }
    }
    match authority.rfind(':') {
        Some(i) => (&authority[..i], Some(&authority[i + 1..])),
        None => (authority, None),
    }
}

/// 解析开头合法的 scheme（首字符 ASCII 字母，其余为字母/数字/`+`/`-`/`.`，且必须紧跟 `://`）。
/// 规则与前端 `/^([a-zA-Z][a-zA-Z0-9+.-]*):\/\//` 一致；不符合时整体走「无 scheme」回退路径。
fn split_scheme(before_hash: &str) -> Option<(&str, &str)> {
    let idx = before_hash.find("://")?;
    let candidate = &before_hash[..idx];
    let mut chars = candidate.chars();
    match chars.next() {
        Some(c) if c.is_ascii_alphabetic()
            && chars.all(|c| c.is_ascii_alphanumeric() || matches!(c, '+' | '-' | '.')) =>
        {
            Some((candidate, &before_hash[idx + 3..]))
        }
        _ => None,
    }
}

/// 统一 URL 归一化：scheme/host 小写、空端口视为无端口、去默认端口、折叠多余斜杠并去尾斜杠、丢弃 fragment。
/// 与前端 `src/store/app.ts` 的 `normalizeUrl` 保持同语义。
/// 主机归一化：ASCII 仅小写；国际化域名转 punycode，避免「例子.测试」与「xn--...」被判为两站。
fn normalize_host(host: &str) -> String {
    if host.starts_with('[') || host.is_ascii() {
        return host.to_lowercase();
    }
    let probe = format!("http://{}/", host);
    match url::Url::parse(&probe) {
        Ok(parsed) => parsed
            .host_str()
            .map(|h| h.to_lowercase())
            .unwrap_or_else(|| host.to_lowercase()),
        Err(_) => host.to_lowercase(),
    }
}

pub fn normalize_url(url: &str) -> String {
    let trimmed = url.trim();
    let before_hash = match trimmed.find('#') {
        Some(i) => &trimmed[..i],
        None => trimmed,
    };
    let (scheme, rest) = match split_scheme(before_hash) {
        Some((s, r)) => (s.to_lowercase(), r),
        None => return before_hash.to_lowercase().trim_end_matches('/').to_string(),
    };

    let (authority, path_and_query) = match rest.find(['/', '?']) {
        Some(i) => (&rest[..i], &rest[i..]),
        None => (rest, ""),
    };
    let authority = match authority.rfind('@') {
        Some(i) => &authority[i + 1..],
        None => authority,
    };
    let (host, port) = split_host_port(authority);
    let host = normalize_host(host);
    // `host:` 等价于 `host`：空端口按无端口处理（与前端一致）。
    let port = port.filter(|p| !p.is_empty());
    let port_str = match port {
        Some(p) if default_port(&scheme) == Some(p) => String::new(),
        Some(p) => format!(":{}", p),
        None => String::new(),
    };

    let (path_raw, query) = match path_and_query.find('?') {
        Some(i) => (&path_and_query[..i], &path_and_query[i..]),
        None => (path_and_query, ""),
    };
    let query = if query == "?" { "" } else { query };

    let mut path = String::with_capacity(path_raw.len());
    let mut prev_slash = false;
    for ch in path_raw.chars() {
        if ch == '/' {
            if !prev_slash { path.push('/'); }
            prev_slash = true;
        } else {
            path.push(ch);
            prev_slash = false;
        }
    }
    while path.len() > 1 && path.ends_with('/') {
        path.pop();
    }
    if path == "/" {
        path.clear();
    }

    format!("{}://{}{}{}{}", scheme, host, port_str, path, query)
}

pub fn merge_into(current: &mut AppData, incoming: &AppData) {
    let mut cat_id_map: std::collections::HashMap<String, String> = std::collections::HashMap::new();
    let mut next = std::collections::HashSet::new();
    category_ids(&current.categories, &mut next);
    fn find_or_create(
        list: &mut Vec<Category>,
        incoming_cat: &Category,
        map: &mut std::collections::HashMap<String, String>,
        next: &mut std::collections::HashSet<String>,
    ) {
        let matched = list.iter().position(|c| c.name == incoming_cat.name);
        let id = if let Some(i) = matched {
            let id = list[i].id.clone();
            for child in &incoming_cat.children {
                find_or_create(&mut list[i].children, child, map, next);
            }
            id
        } else {
            let id = fresh_id(next, "auto");
            let mut node = Category { id: id.clone(), name: incoming_cat.name.clone(), children: vec![] };
            for child in &incoming_cat.children {
                find_or_create(&mut node.children, child, map, next);
            }
            list.push(node);
            id
        };
        map.insert(incoming_cat.id.clone(), id);
    }
    for c in &incoming.categories {
        find_or_create(&mut current.categories, c, &mut cat_id_map, &mut next);
    }
    let mut urls: std::collections::HashMap<_,_> = current.sites.iter().enumerate()
        .map(|(i, s)| (normalize_url(&s.url), i)).collect();
    for s in &incoming.sites {
        let target_cat = s.category_id.as_ref().and_then(|id| cat_id_map.get(id)).cloned();
        let norm = normalize_url(&s.url);
        if let Some(&idx) = urls.get(&norm) {
            let existing = &mut current.sites[idx];
            // 导入合并策略：名称/分类按 incoming 更新，标签并入 existing（并集、去重），
            // 备注保持 existing 原值（设计文档要求已存在站点保留现有 note）。
            // 手动「合并到所选」（`store/app.ts` 的 `mergeDuplicateGroup`）为标签并集 + 备注追加。
            existing.name = s.name.clone();
            if target_cat.is_some() { existing.category_id = target_cat.clone(); }
            for t in &s.tags {
                if !existing.tags.contains(t) {
                    existing.tags.push(t.clone());
                }
            }
        } else {
            urls.insert(norm, current.sites.len());
            current.sites.push(Site {
                id: s.id.clone(), name: s.name.clone(), url: s.url.clone(),
                category_id: target_cat, tags: s.tags.clone(),
                status: "unknown".into(), last_check: None,
                note: s.note.clone(),
                favicon_path: s.favicon_path.clone(), activity: s.activity.clone(),
                consecutive_failures: s.consecutive_failures,
                check_history: s.check_history.clone(),
                check_ignored: s.check_ignored,
            });
        }
    }
    for (k, v) in &incoming.tag_colors {
        current.tag_colors.entry(k.clone()).or_insert_with(|| v.clone());
    }
    let mut seen = std::collections::HashSet::new();
    let mut tags = Vec::new();
    for t in current.tags.iter().chain(incoming.tags.iter()) {
        if seen.insert(t.clone()) { tags.push(t.clone()); }
    }
    for s in &current.sites {
        for t in &s.tags {
            if seen.insert(t.clone()) { tags.push(t.clone()); }
        }
    }
    current.tags = tags;
    repair_ids(current);
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn tmp_dir(label: &str) -> std::path::PathBuf {
        let d = std::env::temp_dir().join(format!("bookmark_test_{}_{}", std::process::id(), label));
        let _ = fs::remove_dir_all(&d);
        fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn custom_backup_dir_is_independent_and_used_end_to_end() {
        let data = tmp_dir("bk_data");
        let app = tmp_dir("bk_app");
        let custom = tmp_dir("bk_custom");
        let mut a = AppData::default();
        merge_into(&mut a, &crate::md::import_from_md("# A\n- [A](https://a.dev)"));
        save_data(&data, &a).unwrap();

        set_backup_dir_override(&app, Some(&custom)).unwrap();
        assert_eq!(backup_root(&data, &app), custom);
        let info = create_backup_in(&data, &app).unwrap();
        assert!(info.path.starts_with(&custom.to_string_lossy().to_string()));
        assert!(data.join(BACKUP_DIR_NAME).exists() == false, "默认备份目录不应被写入");
        assert_eq!(list_backups_in(&data, &app).len(), 1);

        let restored = restore_backup_in(&data, &app, Path::new(&info.path)).unwrap();
        assert_eq!(restored.sites.len(), 1);

        set_backup_dir_override(&app, None).unwrap();
        assert_eq!(backup_root(&data, &app), backup_dir(&data));
        assert!(read_backup_dir_override(&app).is_none());
        let _ = fs::remove_dir_all(&data);
        let _ = fs::remove_dir_all(&app);
        let _ = fs::remove_dir_all(&custom);
    }

    #[test]
    fn custom_backup_dir_rejects_unwritable_target() {
        let app = tmp_dir("bk_bad_app");
        let file = app.join("not-a-dir");
        fs::write(&file, b"x").unwrap();
        assert!(set_backup_dir_override(&app, Some(&file)).is_err());
        assert!(read_backup_dir_override(&app).is_none());
        let _ = fs::remove_dir_all(&app);
    }

    #[test]
    fn dir_usage_counts_nested_files() {
        let d = tmp_dir("usage");
        fs::create_dir_all(d.join("backups")).unwrap();
        fs::write(d.join("websites.json"), b"12345").unwrap();
        fs::write(d.join("backups/backup-1.json"), b"1234567").unwrap();
        let (bytes, files) = dir_usage(&d);
        assert_eq!(bytes, 12);
        assert_eq!(files, 2);
        assert_eq!(dir_usage(&d.join("missing")), (0, 0));
        let _ = fs::remove_dir_all(&d);
    }

    #[test]
    fn repeated_imports_and_daily_backup() {
        let d = tmp_dir("daily");
        let mut a = AppData::default();
        merge_into(&mut a, &crate::md::import_from_md("# A\n## Nested\n- [A](https://a.dev)"));
        a.sites[0].activity.starred = true;
        save_library(&d, &a, false).unwrap();
        merge_into(&mut a, &crate::md::import_from_md("# B\n- [B](https://b.dev)"));
        assert_ne!(a.sites[0].id, a.sites[1].id);
        assert_ne!(a.sites[0].category_id, a.sites[1].category_id);
        save_library(&d, &a, false).unwrap();
        save_library(&d, &a, false).unwrap();
        assert_eq!(list_backups(&d).len(), 1);
        assert!(read_library(&d).unwrap().sites[0].activity.starred);
    }

    #[test]
    fn load_missing_file_returns_empty() {
        let d = tmp_dir("missing");
        let data = read_library(&d).unwrap();
        assert!(data.categories.is_empty() && data.sites.is_empty());
    }

    #[test]
    fn ignored_duplicate_keys_roundtrip_and_legacy_default() {
        let d = tmp_dir("ignored_dupes");
        // 旧库没有该字段：读取为空，不报错
        fs::write(
            data_file_path(&d),
            r#"{"version":1,"categories":[],"sites":[],"recycleBin":[],"tags":[]}"#,
        )
        .unwrap();
        let legacy = read_library(&d).unwrap();
        assert!(legacy.ignored_duplicate_keys.is_empty());

        let mut data = AppData::default();
        data.version = 1;
        data.ignored_duplicate_keys = vec!["sig-a".into(), "sig-b".into()];
        save_data(&d, &data).unwrap();
        let loaded = read_library(&d).unwrap();
        assert_eq!(loaded.ignored_duplicate_keys, vec!["sig-a".to_string(), "sig-b".to_string()]);

        // 合并保留当前忽略状态
        let mut current = loaded.clone();
        let mut incoming = AppData::default();
        incoming.version = 1;
        incoming.sites.push(Site {
            id: "x".into(), name: "X".into(), url: "https://x.dev".into(), category_id: None,
            tags: vec![], status: "ok".into(), last_check: None, note: "".into(), favicon_path: None,
            activity: Activity::default(), consecutive_failures: 0, check_history: vec![], check_ignored: false,
        });
        merge_into(&mut current, &incoming);
        assert_eq!(current.ignored_duplicate_keys, vec!["sig-a".to_string(), "sig-b".to_string()]);
        let _ = fs::remove_dir_all(&d);
    }

    #[test]
    fn future_version_library_is_read_only() {
        let d = tmp_dir("future_version");
        let future = br#"{"version":99,"categories":[],"sites":[],"recycleBin":[],"tags":[],"futureField":1}"#;
        fs::write(data_file_path(&d), future).unwrap();
        let err = read_library(&d).unwrap_err();
        assert!(err.contains("高于当前支持版本"), "应提示升级：{err}");
        let err = save_data(&d, &AppData::default()).unwrap_err();
        assert!(err.contains("高于当前支持版本"), "应拒绝降级写入：{err}");
        assert_eq!(fs::read(data_file_path(&d)).unwrap(), future, "未来版本原字节必须保留");
        let _ = fs::remove_dir_all(&d);
    }

    #[test]
    fn import_future_version_json_is_rejected() {
        let d = tmp_dir("future_import");
        save_data(&d, &backup_sample("A")).unwrap();
        let before = fs::read(data_file_path(&d)).unwrap();
        let future = d.join("future.json");
        fs::write(&future, br#"{"version":99,"categories":[],"sites":[],"recycleBin":[],"tags":[]}"#).unwrap();
        assert!(import_json_from_path(&d, &future).is_err());
        assert_eq!(fs::read(data_file_path(&d)).unwrap(), before, "未来版本导入不得覆盖原库");
        let _ = fs::remove_dir_all(&d);
    }

    #[test]
    fn import_json_text_rejects_future_version_with_unknown_fields() {
        let d = tmp_dir("future_import_fields");
        save_data(&d, &backup_sample("A")).unwrap();
        let before = fs::read(data_file_path(&d)).unwrap();
        let before_data = read_library(&d).unwrap();
        let err = import_json_text(&d, r#"{"version":2,"categories":[],"sites":[],"recycleBin":[],"tags":[],"unknownField":{"a":1}}"#).unwrap_err();
        assert!(err.contains("高于当前支持版本"), "version=2 必须拒绝：{err}");
        assert_eq!(fs::read(data_file_path(&d)).unwrap(), before, "拒绝后原字节不变");
        assert_eq!(
            serde_json::to_value(read_library(&d).unwrap()).unwrap(),
            serde_json::to_value(before_data).unwrap(),
            "拒绝后内存库不变"
        );
        let _ = fs::remove_dir_all(&d);
    }

    #[test]
    fn restore_future_version_backup_is_rejected() {
        let d = tmp_dir("future_restore");
        save_data(&d, &backup_sample("A")).unwrap();
        let before = fs::read(data_file_path(&d)).unwrap();
        let root = d.join(BACKUP_DIR_NAME);
        fs::create_dir_all(&root).unwrap();
        let backup = root.join("backup-20260101-000000-000.json");
        fs::write(&backup, br#"{"version":99,"categories":[],"sites":[],"recycleBin":[],"tags":[]}"#).unwrap();
        assert!(restore_backup(&d, &backup).is_err());
        assert_eq!(fs::read(data_file_path(&d)).unwrap(), before, "未来版本备份不得覆盖原库");
        let _ = fs::remove_dir_all(&d);
    }

    #[test]
    fn full_roundtrip_preserves_all_business_fields() {
        let d = tmp_dir("full_roundtrip");
        let mut data = AppData::default();
        data.version = 1;
        data.categories = vec![Category {
            id: "c1".into(), name: "开发".into(),
            children: vec![Category { id: "c2".into(), name: "前端".into(), children: vec![] }],
        }];
        data.tags = vec!["前端".into(), "文档".into()];
        data.tag_colors.insert("前端".into(), "blue".into());
        data.tag_colors.insert("文档".into(), "green".into());
        data.ignored_duplicate_keys = vec!["sig-1".into()];
        data.sites.push(Site {
            id: "s1".into(), name: "文档".into(), url: "https://docs.example.org/guide".into(),
            category_id: Some("c2".into()), tags: vec!["前端".into(), "文档".into()],
            status: "ok".into(), last_check: Some("2026-12-20T08:00:00.000Z".into()),
            note: "主站".into(), favicon_path: Some("C:/data/favicons/abc.png".into()),
            activity: Activity {
                starred: true, created_at: Some("2026-01-01T00:00:00.000Z".into()),
                updated_at: Some("2026-12-20T08:00:00.000Z".into()),
                last_visit: Some("2026-12-21T08:00:00.000Z".into()),
                visits: 7, failures: 0, check_reason: None, response_ms: Some(42),
                ..Default::default()
            },
            consecutive_failures: 0,
            check_history: vec![CheckHistory {
                at: "2026-12-20T08:00:00.000Z".into(), status: "ok".into(),
                reason: None, http_status: Some(200), response_ms: Some(42),
            }],
            check_ignored: false,
        });
        data.sites.push(Site {
            id: "s2".into(), name: "受限".into(), url: "https://restricted.example.org".into(),
            category_id: None, tags: vec![], status: "restricted".into(),
            last_check: Some("2026-12-19T08:00:00.000Z".into()), note: "".into(),
            favicon_path: None, activity: Activity { failures: 2, ..Default::default() },
            consecutive_failures: 2, check_history: vec![], check_ignored: true,
        });
        data.recycle_bin.push(TrashedSite {
            site: Site {
                id: "s3".into(), name: "回收".into(), url: "https://trash.example.org".into(),
                category_id: None, tags: vec![], status: "unknown".into(), last_check: None,
                note: "".into(), favicon_path: None, activity: Default::default(),
                consecutive_failures: 0, check_history: vec![], check_ignored: false,
            },
            deleted_at: "2026-12-18T08:00:00.000Z".into(),
        });
        save_data(&d, &data).unwrap();
        // 模拟重启后重新读取
        let loaded = read_library(&d).unwrap();
        assert_eq!(loaded.categories[0].children[0].id, "c2");
        assert_eq!(loaded.tag_colors.get("前端").map(String::as_str), Some("blue"));
        assert_eq!(loaded.ignored_duplicate_keys, vec!["sig-1".to_string()]);
        let s1 = &loaded.sites[0];
        assert_eq!(s1.category_id.as_deref(), Some("c2"));
        assert!(s1.activity.starred);
        assert_eq!(s1.last_check.as_deref(), Some("2026-12-20T08:00:00.000Z"));
        assert_eq!(s1.activity.visits, 7);
        assert_eq!(s1.check_history[0].response_ms, Some(42));
        let s2 = &loaded.sites[1];
        assert!(s2.check_ignored);
        assert_eq!(s2.consecutive_failures, 2);
        assert_eq!(loaded.recycle_bin[0].site.id, "s3");
        assert_eq!(loaded.recycle_bin[0].deleted_at, "2026-12-18T08:00:00.000Z");
        let _ = fs::remove_dir_all(&d);
    }

    #[test]
    fn perf_disk_roundtrip_1k_5k_10k() {
        if std::env::var("RUN_PERF").ok().as_deref() != Some("1") {
            return
        }
        for n in [1000usize, 5000, 10000] {
            let d = tmp_dir(&format!("perf_{n}"));
            let mut data = AppData::default();
            data.version = 1;
            data.categories = vec![Category { id: "c0".into(), name: "分类 0".into(), children: vec![] }];
            data.tags = vec!["标签 0".into()];
            data.sites = (0..n)
                .map(|i| Site {
                    id: format!("s{i}"),
                    name: format!("站点 {i}"),
                    url: format!("https://site{i}.example.org/path/{i}"),
                    category_id: Some("c0".into()),
                    tags: vec!["标签 0".into()],
                    status: "ok".into(),
                    last_check: Some("2026-12-01T00:00:00.000Z".into()),
                    note: String::new(),
                    favicon_path: None,
                    activity: Activity { starred: i % 97 == 0, ..Default::default() },
                    consecutive_failures: 0,
                    check_history: vec![],
                    check_ignored: false,
                })
                .collect();
            let t0 = std::time::Instant::now();
            save_data(&d, &data).unwrap();
            let save_ms = t0.elapsed().as_millis();
            let t1 = std::time::Instant::now();
            let loaded = read_library(&d).unwrap();
            let load_ms = t1.elapsed().as_millis();
            assert_eq!(loaded.sites.len(), n);
            println!("PERF_DISK size={n} save_ms={save_ms} load_ms={load_ms}");
            let _ = fs::remove_dir_all(&d);
        }
    }

    #[test]
    fn save_then_load_roundtrip() {
        let d = tmp_dir("roundtrip");
        let mut data = AppData { version: 1, categories: vec![], sites: vec![], recycle_bin: vec![], tags: vec![], tag_colors: Default::default(), ignored_duplicate_keys: Vec::new() };
        data.sites.push(Site {
            id: "s1".into(), name: "React".into(), url: "https://react.dev".into(),
            category_id: None, tags: vec!["框架".into()], status: "ok".into(), last_check: None,
            note: "".into(),
            favicon_path: None, activity: Default::default(), consecutive_failures: 0, check_history: Vec::new(), check_ignored: false
        });
        save_data(&d, &data).unwrap();
        let loaded = read_library(&d).unwrap();
        assert_eq!(loaded.sites.len(), 1);
assert_eq!(loaded.sites[0].name, "React");
    }

    #[test]
    fn atomic_save_no_tmp_leftover() {
        let d = tmp_dir("atomic");
        let data = AppData { version: 1, categories: vec![], sites: vec![], recycle_bin: vec![], tags: vec![], tag_colors: Default::default(), ignored_duplicate_keys: Vec::new() };
        save_data(&d, &data).unwrap();
        let loaded = read_library(&d).unwrap();
        assert_eq!(loaded.version, 1);
        let tmp = data_file_path(&d).with_extension("json.tmp");
        assert!(!tmp.exists(), "atomic write should clean up .tmp file");
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn corrupt_file_blocks_loading_and_preserves_original() {
        let d = tmp_dir("corrupt");
        let p = data_file_path(&d);
        fs::write(&p, "{ not valid json").unwrap();
        assert!(read_library(&d).is_err());
        assert_eq!(fs::read_to_string(p).unwrap(), "{ not valid json");
    }

    #[test]
    fn export_import_json_roundtrip() {
        let d = tmp_dir("json_rt");
        let data = AppData { version: 1, categories: vec![], sites: vec![], recycle_bin: vec![], tags: vec![], tag_colors: Default::default(), ignored_duplicate_keys: Vec::new() };
        let out = d.join("backup.json");
        export_json_to_path(&data, &out).unwrap();
        assert!(out.exists());
        let back = import_json_from_path(&d, &out).unwrap();
        assert_eq!(back.version, 1);
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn import_json_backs_up_and_replaces() {
        let d = tmp_dir("json_bak");
        let mut data = AppData { version: 1, categories: vec![], sites: vec![], recycle_bin: vec![], tags: vec![], tag_colors: Default::default(), ignored_duplicate_keys: Vec::new() };
        data.sites.push(Site { id: "s1".into(), name: "A".into(), url: "https://a.dev".into(), category_id: None, tags: vec![], status: "ok".into(), last_check: None, note: "".into(), favicon_path: None, activity: Default::default(), consecutive_failures: 0, check_history: Vec::new(), check_ignored: false });
        save_data(&d, &data).unwrap();
        let mut fresh = AppData { version: 1, categories: vec![], sites: vec![], recycle_bin: vec![], tags: vec![], tag_colors: Default::default(), ignored_duplicate_keys: Vec::new() };
        fresh.sites.push(Site { id: "s2".into(), name: "B".into(), url: "https://b.dev".into(), category_id: None, tags: vec![], status: "unknown".into(), last_check: None, note: "".into(), favicon_path: None, activity: Default::default(), consecutive_failures: 0, check_history: Vec::new(), check_ignored: false });
        let in_path = d.join("in.json");
        export_json_to_path(&fresh, &in_path).unwrap();
        let back = import_json_from_path(&d, &in_path).unwrap();
        assert_eq!(back.sites.len(), 1);
        assert_eq!(back.sites[0].id, "s2");
        assert!(data_file_path(&d).with_extension("json.bak").exists(), "覆盖导入应自动备份 .bak");
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn site_note_roundtrip() {
        let d = tmp_dir("note_rt");
        let mut data = AppData { version: 1, categories: vec![], sites: vec![], recycle_bin: vec![], tags: vec![], tag_colors: Default::default(), ignored_duplicate_keys: Vec::new() };
        data.sites.push(Site {
            id: "s1".into(), name: "React".into(), url: "https://react.dev".into(),
            category_id: None, tags: vec![], status: "ok".into(), last_check: None,
            note: "官方文档".into(),
            favicon_path: None, activity: Default::default(), consecutive_failures: 0, check_history: Vec::new(), check_ignored: false
        });
        save_data(&d, &data).unwrap();
        let loaded = read_library(&d).unwrap();
        assert_eq!(loaded.sites[0].note, "官方文档");
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn legacy_json_without_note_loads_empty() {
        let d = tmp_dir("legacy_note");
        let p = data_file_path(&d);
        std::fs::write(&p, r#"{"version":1,"categories":[],"sites":[{"id":"s1","name":"A","url":"https://a.dev","categoryId":null,"tags":[],"status":"ok","lastCheck":null}],"recycleBin":[],"tags":[]}"#).unwrap();
        let data = read_library(&d).unwrap();
        assert_eq!(data.sites[0].note, "");
        assert_eq!(data.sites[0].favicon_path, None, "旧数据缺少 faviconPath 时应为 None");
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn site_favicon_path_roundtrip() {
        let d = tmp_dir("favicon_rt");
        let mut data = AppData { version: 1, categories: vec![], sites: vec![], recycle_bin: vec![], tags: vec![], tag_colors: Default::default(), ignored_duplicate_keys: Vec::new() };
        data.sites.push(Site {
            id: "s1".into(), name: "React".into(), url: "https://react.dev".into(),
            category_id: None, tags: vec![], status: "ok".into(), last_check: None,
            note: "".into(), favicon_path: Some("C:/data/favicons/abc.png".into()), activity: Default::default(), consecutive_failures: 0, check_history: Vec::new(), check_ignored: false
        });
        save_data(&d, &data).unwrap();
        let loaded = read_library(&d).unwrap();
        assert_eq!(loaded.sites[0].favicon_path.as_deref(), Some("C:/data/favicons/abc.png"));
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn normalize_url_unifies_case_default_port_and_slashes() {
        assert_eq!(normalize_url("HTTPS://Example.com///"), normalize_url("https://example.com"));
        assert_eq!(normalize_url("https://GitHub.com/"), "https://github.com");
        assert_eq!(normalize_url("https://Example.COM/path/"), "https://example.com/path");
        assert_eq!(normalize_url("http://example.com:80"), "http://example.com");
        assert_eq!(normalize_url("https://example.com:443/a//b/"), "https://example.com/a/b");
        assert_eq!(normalize_url("https://example.com:8443"), "https://example.com:8443");
        // 国际化域名与 punycode 归一化为同一主机
        assert_eq!(normalize_url("https://例子.测试/路径"), normalize_url("https://xn--fsqu00a.xn--0zwm56d/路径"));
    }

    #[test]
    fn normalize_url_empty_port_equals_no_port_and_scheme_rules_match_frontend() {
        // 与前端 `normalizeUrl` 的等价性回归：空端口视为无端口。
        assert_eq!(normalize_url("https://a.dev:/path"), normalize_url("https://a.dev/path"));
        assert_eq!(normalize_url("https://a.dev:/path"), "https://a.dev/path");
        assert_eq!(normalize_url("https://[::1]:/path"), normalize_url("https://[::1]/path"));
        // scheme 非法（首字符非字母 / 含下划线）时整体走「无 scheme」回退路径。
        assert_eq!(normalize_url("1http://x"), "1http://x");
        assert_eq!(normalize_url("a_b://x"), "a_b://x");
    }

    #[test]
    fn merge_treats_case_and_trailing_slash_variants_as_same_url() {
        let mut current = AppData { version: 1, categories: vec![], sites: vec![], recycle_bin: vec![], tags: vec![], tag_colors: Default::default(), ignored_duplicate_keys: Vec::new() };
        current.sites.push(Site { id: "s1".into(), name: "A".into(), url: "https://a.dev".into(), category_id: None, tags: vec![], status: "ok".into(), last_check: None, note: "已有备注".into(), favicon_path: None, activity: Default::default(), consecutive_failures: 0, check_history: Vec::new(), check_ignored: false });
        let mut incoming = AppData { version: 1, categories: vec![], sites: vec![], recycle_bin: vec![], tags: vec![], tag_colors: Default::default(), ignored_duplicate_keys: Vec::new() };
        incoming.sites.push(Site { id: "x".into(), name: "A2".into(), url: "HTTPS://A.dev/".into(), category_id: None, tags: vec![], status: "unknown".into(), last_check: None, note: "incoming".into(), favicon_path: None, activity: Default::default(), consecutive_failures: 0, check_history: Vec::new(), check_ignored: false });
        merge_into(&mut current, &incoming);
        assert_eq!(current.sites.len(), 1, "大小写/尾斜杠不同的等价 URL 应合并而非新增");
        assert_eq!(current.sites[0].name, "A2", "名称更新为导入值");
        assert_eq!(current.sites[0].note, "已有备注", "保留现有备注");
    }

    #[test]
    fn check_meta_roundtrip_and_legacy_defaults() {
        let d = tmp_dir("check_meta");
        let mut data = AppData { version: 1, ..Default::default() };
        data.sites.push(Site {
            id: "s1".into(), name: "A".into(), url: "https://a.dev".into(),
            category_id: None, tags: vec![], status: "dead".into(),
            last_check: Some("2026-01-01T00:00:00.000Z".into()), note: "".into(),
            favicon_path: None, activity: Default::default(),
            consecutive_failures: 2,
            check_history: vec![CheckHistory {
                at: "2026-01-01T00:00:00.000Z".into(), status: "dead".into(),
                reason: Some("timeout".into()), http_status: None, response_ms: Some(100),
            }],
            check_ignored: true,
        });
        save_data(&d, &data).unwrap();
        let loaded = read_library(&d).unwrap();
        assert_eq!(loaded.sites[0].status, "suspect");
        assert_eq!(loaded.sites[0].consecutive_failures, 0);
        let mut legacy = data.clone();
        let mut trash = legacy.sites[0].clone();
        trash.id = "old-trash".into();
        legacy.recycle_bin.push(TrashedSite { site: trash, deleted_at: "2025-01-01".into() });
        let text = serde_json::to_string(&legacy).unwrap();
        for restored in [
            import_json_text(&d, &text).unwrap(),
            restore_backup_text(&d, &d, &text).unwrap(),
            restore_missing_only(&AppData::default(), &legacy),
        ] {
            assert_eq!(restored.sites[0].status, "suspect");
            assert_eq!(restored.recycle_bin[0].site.status, "suspect");
            assert_eq!(restored.sites[0].check_history.len(), 1);
        }
        let old: CheckEvidence = serde_json::from_str(r#"{"kind":"dns"}"#).unwrap();
        assert!(old.browser_kind.is_none() && old.page_status.is_none());
        data.sites[0].activity.check_evidence = Some(CheckEvidence {
            kind: "dns".into(), reachable: Some(false),
            browser_kind: Some("connect".into()), browser_ms: Some(1500),
            verdict: Some("outage".into()), attempts: Some(2),
            homepage_engine: Some("Playwright · Edge".into()),
            homepage_browser_status: Some(502),
            first_failure_at: Some("2025-12-30T00:00:00Z".into()),
            last_failure_at: Some("2026-01-01T00:00:00Z".into()),
            ..Default::default()
        });
        data.sites[0].consecutive_failures = 3;
        save_data(&d, &data).unwrap();
        let loaded = read_library(&d).unwrap();
        assert_eq!(loaded.sites[0].status, "dead");
        assert_eq!(loaded.sites[0].consecutive_failures, 3);
        assert_eq!(loaded.sites[0].activity.check_evidence.as_ref().unwrap().kind, "dns");
        let evidence = loaded.sites[0].activity.check_evidence.as_ref().unwrap();
        assert_eq!(evidence.browser_kind.as_deref(), Some("connect"));
        assert_eq!(evidence.browser_ms, Some(1500));
        assert_eq!(evidence.verdict.as_deref(), Some("outage"));
        assert_eq!(evidence.attempts, Some(2));
        assert_eq!(evidence.homepage_browser_status, Some(502));
        assert_eq!(evidence.homepage_engine.as_deref(), Some("Playwright · Edge"));
        assert_eq!(loaded.sites[0].check_history.len(), 1);
        assert!(loaded.sites[0].check_ignored);
        let legacy: Site = serde_json::from_str(r#"{"id":"s1","name":"A","url":"https://a.dev","categoryId":null,"tags":[],"status":"ok","lastCheck":null,"note":""}"#).unwrap();
        assert_eq!(legacy.consecutive_failures, 0);
        assert!(legacy.check_history.is_empty());
        assert!(!legacy.check_ignored);
        let _ = fs::remove_dir_all(&d);
    }

    #[test]
    fn merge_preserves_independent_tags_and_tag_colors() {
        let mut current = AppData { version: 1, ..Default::default() };
        current.tags = vec!["独立".into()];
        current.tag_colors.insert("独立".into(), "red".into());
        let mut incoming = AppData { version: 1, tags: vec!["导入".into()], ..Default::default() };
        incoming.tag_colors.insert("导入".into(), "blue".into());
        merge_into(&mut current, &incoming);
        assert!(current.tags.contains(&"独立".to_string()), "零引用标签不能丢");
        assert!(current.tags.contains(&"导入".to_string()));
        assert_eq!(current.tag_colors.get("独立").map(String::as_str), Some("red"));
        assert_eq!(current.tag_colors.get("导入").map(String::as_str), Some("blue"));
    }

    #[test]
    fn tag_colors_roundtrip_and_missing_defaults_empty() {
        let d = tmp_dir("tag_colors");
        let mut data = AppData { version: 1, ..Default::default() };
        data.tags = vec!["独立".into()];
        data.tag_colors.insert("独立".into(), "purple".into());
        save_data(&d, &data).unwrap();
        let loaded = read_library(&d).unwrap();
        assert_eq!(loaded.tag_colors.get("独立").map(String::as_str), Some("purple"));
        let legacy = AppData { version: 1, ..Default::default() };
        assert!(legacy.tag_colors.is_empty());
        let _ = fs::remove_dir_all(&d);
    }

    #[test]
    fn merge_unions_incoming_tags_and_keeps_existing_note() {
        let mut current = AppData { version: 1, categories: vec![], sites: vec![], recycle_bin: vec![], tags: vec![], tag_colors: Default::default(), ignored_duplicate_keys: Vec::new() };
        current.sites.push(Site { id: "s1".into(), name: "A".into(), url: "https://a.dev".into(), category_id: None, tags: vec!["框架".into()], status: "ok".into(), last_check: None, note: "已有备注".into(), favicon_path: None, activity: Default::default(), consecutive_failures: 0, check_history: Vec::new(), check_ignored: false });
        let mut incoming = AppData { version: 1, categories: vec![], sites: vec![], recycle_bin: vec![], tags: vec![], tag_colors: Default::default(), ignored_duplicate_keys: Vec::new() };
        incoming.sites.push(Site { id: "x".into(), name: "A2".into(), url: "https://a.dev/".into(), category_id: None, tags: vec!["工具".into(), "框架".into()], status: "unknown".into(), last_check: None, note: "incoming".into(), favicon_path: None, activity: Default::default(), consecutive_failures: 0, check_history: Vec::new(), check_ignored: false });
        merge_into(&mut current, &incoming);
        assert_eq!(current.sites.len(), 1);
        assert_eq!(current.sites[0].tags, vec!["框架".to_string(), "工具".to_string()], "标签取并集");
        assert_eq!(current.sites[0].note, "已有备注", "导入合并不覆盖现有备注");
    }

    fn backup_sample(site_name: &str) -> AppData {
        let mut data = AppData { version: 1, categories: vec![], sites: vec![], recycle_bin: vec![], tags: vec![], tag_colors: Default::default(), ignored_duplicate_keys: Vec::new() };
        data.sites.push(Site {
            id: "s1".into(), name: site_name.into(), url: "https://a.dev".into(),
            category_id: None, tags: vec![], status: "ok".into(), last_check: None,
            note: "".into(), favicon_path: None, activity: Default::default(), consecutive_failures: 0, check_history: Vec::new(), check_ignored: false
        });
        data
    }

    fn read_backup_json(path: &Path) -> AppData {
        serde_json::from_str(&fs::read_to_string(path).unwrap()).unwrap()
    }

    #[test]
    fn backup_list_empty_when_dir_missing() {
        let d = tmp_dir("bk_list_missing");
        assert!(list_backups(&d).is_empty());
    }

    #[test]
    fn backup_list_ignores_non_backup_files() {
        let d = tmp_dir("bk_list_filter");
        save_data(&d, &backup_sample("A")).unwrap();
        create_backup(&d).unwrap();
        let dir = d.join("backups");
        fs::write(dir.join("notes.txt"), b"x").unwrap();
        fs::create_dir_all(dir.join("backup-dir.json")).unwrap();
        let list = list_backups(&d);
        assert_eq!(list.len(), 1, "只统计 backup-*.json 普通文件");
    }

    #[test]
    fn backup_create_copies_file_and_lists_desc() {
        let d = tmp_dir("bk_create");
        save_data(&d, &backup_sample("A")).unwrap();
        let first = create_backup(&d).unwrap();
        let second = create_backup(&d).unwrap();
        assert_ne!(first.path, second.path, "同秒创建也不应覆盖");
        let list = list_backups(&d);
        assert_eq!(list.len(), 2);
        assert_eq!(list[0].file_name, second.file_name, "最新备份应排在最前");
        assert_eq!(list[1].file_name, first.file_name);
        for info in &list {
            assert!(Path::new(&info.path).exists());
            assert_eq!(info.size, fs::metadata(data_file_path(&d)).unwrap().len());
            assert!(info.created_at > 0);
        }
        assert_eq!(read_backup_json(Path::new(&second.path)).sites[0].name, "A");
    }

    #[test]
    fn backup_create_fails_without_data_file() {
        let d = tmp_dir("bk_nodata");
        let err = create_backup(&d).unwrap_err();
        assert!(err.contains("不存在"));
        assert!(list_backups(&d).is_empty());
    }

    #[test]
    fn backup_restore_replaces_data_and_snapshots_current() {
        let d = tmp_dir("bk_restore");
        save_data(&d, &backup_sample("A")).unwrap();
        let bk = create_backup(&d).unwrap();
        save_data(&d, &backup_sample("B")).unwrap();
        let restored = restore_backup(&d, Path::new(&bk.path)).unwrap();
        assert_eq!(restored.sites[0].name, "A");
        assert_eq!(read_library(&d).unwrap().sites[0].name, "A", "恢复后磁盘数据应为备份内容");
        let list = list_backups(&d);
        assert_eq!(list.len(), 2, "恢复前应先把当前数据快照进备份目录");
        let names: Vec<String> = list.iter()
            .map(|i| read_backup_json(Path::new(&i.path)).sites[0].name.clone())
            .collect();
        assert!(names.contains(&"A".to_string()) && names.contains(&"B".to_string()));
    }

    #[test]
    fn backup_restore_rejects_paths_outside_backup_dir() {
        let d = tmp_dir("bk_trav");
        save_data(&d, &backup_sample("A")).unwrap();
        create_backup(&d).unwrap();
        let outside = d.join("outside.json");
        export_json_to_path(&backup_sample("X"), &outside).unwrap();
        let err = restore_backup(&d, &outside).unwrap_err();
        assert!(err.contains("备份目录"), "目录外绝对路径应被拒绝：{}", err);
        let traversal = d.join("backups").join("../outside.json");
        assert!(restore_backup(&d, &traversal).is_err(), "../ 穿越到目录外应被拒绝");
        assert_eq!(read_library(&d).unwrap().sites[0].name, "A", "拒绝后数据不应变化");
    }

    #[test]
    fn backup_restore_rejects_invalid_json() {
        let d = tmp_dir("bk_bad");
        save_data(&d, &backup_sample("A")).unwrap();
        create_backup(&d).unwrap();
        let bad = d.join("backups").join("backup-20260101-000000.json");
        fs::write(&bad, "{ not json").unwrap();
        let err = restore_backup(&d, &bad).unwrap_err();
        assert!(err.contains("解析失败"));
        assert_eq!(read_library(&d).unwrap().sites[0].name, "A", "无效备份不应覆盖当前数据");
    }

    #[test]
    fn auto_backup_skips_unchanged_content_and_repeats_per_period() {
        let d = tmp_dir("daily_local");
        let mut a = AppData::default();
        merge_into(&mut a, &crate::md::import_from_md("# A\n- [A](https://a.dev)"));
        save_library(&d, &a, false).unwrap();
        assert_eq!(list_backups(&d).len(), 0, "首次创建无原文件，不备份");

        merge_into(&mut a, &crate::md::import_from_md("# B\n- [B](https://b.dev)"));
        save_library(&d, &a, false).unwrap();
        save_library(&d, &a, false).unwrap();
        assert_eq!(list_backups(&d).len(), 1, "同周期内无变更不重复备份");

        // 模拟进入新的本地周期（无法改系统时钟，直接改标记周期）
        let marker = d.join(BACKUP_DIR_NAME).join(".last-auto");
        let mut value: serde_json::Value =
            serde_json::from_str(&fs::read_to_string(&marker).unwrap()).unwrap();
        value["period"] = serde_json::Value::String("1999-01-01".into());
        fs::write(&marker, serde_json::to_string(&value).unwrap()).unwrap();

        merge_into(&mut a, &crate::md::import_from_md("# C\n- [C](https://c.dev)"));
        save_library(&d, &a, false).unwrap();
        assert_eq!(
            list_backups(&d).iter().filter(|i| i.kind == "auto").count(),
            2,
            "新周期首次有效修改前应再备份一次"
        );
        let _ = fs::remove_dir_all(&d);
    }

    #[test]
    fn backup_frequency_period_keys_use_local_calendar() {
        assert_eq!(local_period_key("daily").len(), 10);
        assert!(local_period_key("weekly").contains("-W"));
        assert_eq!(local_period_key("monthly").len(), 7);
        assert_eq!(local_period_key("unknown"), local_period_key("daily"));
    }

    #[test]
    fn backup_metadata_has_site_count_source_and_note() {
        let d = tmp_dir("bk_meta");
        save_data(&d, &backup_sample("A")).unwrap();
        let info = create_snapshot_with_source_in(&d, &d, "migration").unwrap();
        assert_eq!(info.site_count, 1);
        assert_eq!(info.kind, "snapshot");
        assert_eq!(info.source, "migration");
        assert!(info.note.is_empty());
        set_backup_note_in(&d, &d, Path::new(&info.path), "迁移前保留").unwrap();
        let listed = list_backups(&d).into_iter().find(|i| i.path == info.path).unwrap();
        assert_eq!(listed.note, "迁移前保留");
        set_backup_note_in(&d, &d, Path::new(&info.path), "  ").unwrap();
        assert!(list_backups(&d).iter().find(|i| i.path == info.path).unwrap().note.is_empty());
        let _ = fs::remove_dir_all(&d);
    }

    #[test]
    fn backup_preview_export_and_note_reject_outside_paths() {
        let d = tmp_dir("bk_preview");
        save_data(&d, &backup_sample("A")).unwrap();
        let info = create_backup_in(&d, &d).unwrap();
        let preview = preview_backup(Path::new(&info.path)).unwrap();
        assert_eq!(preview["siteCount"], 1);
        let exported = d.join("exported.json");
        export_backup_to(Path::new(&info.path), &exported).unwrap();
        assert!(exported.exists());
        let outside = d.parent().unwrap().join(format!("outside_{}.json", std::process::id()));
        fs::write(&outside, b"{}").unwrap();
        assert!(set_backup_note_in(&d, &d, &outside, "x").is_err());
        let _ = fs::remove_file(&outside);
        let _ = fs::remove_dir_all(&d);
    }

    #[test]
    fn import_json_failure_preserves_original_library() {
        let d = tmp_dir("import_fail");
        save_data(&d, &backup_sample("A")).unwrap();
        let before = fs::read(data_file_path(&d)).unwrap();
        let bad = d.join("bad.json");
        fs::write(&bad, b"{broken").unwrap();
        assert!(import_json_from_path(&d, &bad).is_err());
        assert_eq!(fs::read(data_file_path(&d)).unwrap(), before, "导入失败不得覆盖原库");
        let _ = fs::remove_dir_all(&d);
    }

    #[test]
    fn save_library_refuses_when_library_is_corrupt() {
        let d = tmp_dir("corrupt_save");
        std::fs::write(data_file_path(&d), b"{broken").unwrap();
        let err = save_library(&d, &AppData::default(), false).unwrap_err();
        assert!(err.contains("无法解析"));
        assert_eq!(std::fs::read(data_file_path(&d)).unwrap(), b"{broken", "损坏原文件必须保留");
        let _ = fs::remove_dir_all(&d);
    }

    #[test]
    fn save_library_refuses_when_dir_is_missing() {
        let d = tmp_dir("missing_dir");
        let gone = d.join("gone");
        let data = AppData::default();
        // 父目录存在时可创建；父目录不存在时必须拒绝，避免在错误位置新建空库
        assert!(save_library(&gone, &data, false).is_ok());
        let deeper = gone.join("a").join("b");
        let err = save_library(&deeper, &data, false).unwrap_err();
        assert!(err.contains("不可用"));
        let _ = fs::remove_dir_all(&d);
    }

    #[test]
    fn restore_preview_and_missing_only_keep_current_additions() {
        let current = AppData {
            version: 1,
            categories: vec![Category { id: "c1".into(), name: "工具".into(), children: vec![Category { id: "c2".into(), name: "子类".into(), children: vec![] }] }],
            sites: vec![
                Site { id: "s1".into(), name: "当前".into(), url: "https://a.dev".into(), category_id: Some("c1".into()), tags: vec![], status: "ok".into(), last_check: None, note: "当前备注".into(), favicon_path: None, consecutive_failures: 0, check_history: vec![], check_ignored: false, activity: Activity { starred: true, ..Default::default() } },
                Site { id: "s2".into(), name: "新增".into(), url: "https://b.dev".into(), category_id: None, tags: vec![], status: "ok".into(), last_check: None, note: "".into(), favicon_path: None, consecutive_failures: 0, check_history: vec![], check_ignored: false, activity: Activity::default() },
            ],
            recycle_bin: vec![],
            tags: vec!["当前标签".into()],
            ..Default::default()
        };
        let backup = AppData {
            version: 1,
            categories: vec![Category { id: "c1".into(), name: "工具".into(), children: vec![Category { id: "c2".into(), name: "子类".into(), children: vec![] }] }],
            sites: vec![
                Site { id: "s1".into(), name: "当前".into(), url: "https://a.dev".into(), category_id: Some("c1".into()), tags: vec![], status: "ok".into(), last_check: None, note: "旧备注".into(), favicon_path: None, consecutive_failures: 0, check_history: vec![], check_ignored: false, activity: Activity { starred: false, ..Default::default() } },
                Site { id: "s3".into(), name: "缺失".into(), url: "https://c.dev".into(), category_id: Some("gone".into()), tags: vec!["旧标签".into()], status: "ok".into(), last_check: None, note: "".into(), favicon_path: None, consecutive_failures: 0, check_history: vec![], check_ignored: false, activity: Activity::default() },
                Site { id: "s4".into(), name: "同链接".into(), url: "https://b.dev".into(), category_id: None, tags: vec![], status: "ok".into(), last_check: None, note: "".into(), favicon_path: None, consecutive_failures: 0, check_history: vec![], check_ignored: false, activity: Activity::default() },
            ],
            recycle_bin: vec![TrashedSite { site: Site { id: "s9".into(), name: "回收".into(), url: "https://r.dev".into(), category_id: None, tags: vec![], status: "dead".into(), last_check: None, note: "".into(), favicon_path: None, consecutive_failures: 0, check_history: vec![], check_ignored: false, activity: Activity::default() }, deleted_at: "2026-01-01".into() }],
            tags: vec!["旧标签".into()],
            ..Default::default()
        };

        let preview = restore_preview(&current, &backup);
        assert_eq!(preview.current.sites, 2);
        assert_eq!(preview.backup.sites, 3);
        assert_eq!(preview.current.starred, 1);
        assert_eq!(preview.backup.starred, 0);
        assert_eq!(preview.added.len(), 1, "仅 s3 是真正新增");
        assert_eq!(preview.modified.len(), 1, "s1 备注与星标不同");
        assert_eq!(preview.duplicates.len(), 1, "s4 与当前同链接");
        assert_eq!(preview.category_missing.len(), 1, "s3 指向已删除分类");
        assert_eq!(preview.missing.len(), 0, "s2 与备份中的 s4 同链接，不视为缺失");

        let merged = restore_missing_only(&current, &backup);
        assert_eq!(merged.sites.len(), 3, "只补 s3，保留 s1/s2");
        let s1 = merged.sites.iter().find(|s| s.id == "s1").unwrap();
        assert_eq!(s1.note, "当前备注", "已有内容不被覆盖");
        assert!(s1.activity.starred, "已有星标不被覆盖");
        let s3 = merged.sites.iter().find(|s| s.id == "s3").unwrap();
        assert!(s3.category_id.is_none(), "已删除分类的站点取消分类");
        assert!(merged.tags.contains(&"旧标签".to_string()));
        assert_eq!(merged.recycle_bin.len(), 1, "回收站缺失项补回");
        let _ = fs::remove_dir_all(tmp_dir("unused"));
    }

    #[test]
    fn auto_backup_policy_reads_active_data_dir_settings() {
        let data = tmp_dir("policy_data");
        let app = tmp_dir("policy_app");
        // 活动库设置：最多 2 份；应用数据目录设置：30 份（不应被使用）
        fs::write(data.join("settings.json"), r#"{"backupLimit":2,"backupFrequency":"daily"}"#).unwrap();
        fs::write(app.join("settings.json"), r#"{"backupLimit":30,"backupFrequency":"monthly"}"#).unwrap();
        save_data(&data, &backup_sample("A")).unwrap();
        for _ in 0..5 {
            create_auto_backup_in(&data, &app).unwrap();
        }
        let list = list_backups_in(&data, &app);
        assert_eq!(
            list.iter().filter(|i| i.kind == "auto").count(),
            2,
            "轮换上限必须读取活动库所在目录的设置"
        );
        let _ = fs::remove_dir_all(&data);
        let _ = fs::remove_dir_all(&app);
    }

    #[test]
    fn operation_snapshot_ignores_auto_backup_limit() {
        let data = tmp_dir("snapshot_limit_data");
        let app = tmp_dir("snapshot_limit_app");
        fs::write(data.join("settings.json"), r#"{"backupLimit":2}"#).unwrap();
        save_data(&data, &backup_sample("A")).unwrap();
        for i in 0..5 {
            create_auto_backup_in(&data, &app).unwrap();
            let _ = i;
        }
        let snapshot = create_snapshot_in(&data, &app).unwrap();
        assert_eq!(snapshot.kind, "snapshot");
        let list = list_backups_in(&data, &app);
        assert_eq!(list.iter().filter(|i| i.kind == "auto").count(), 2);
        assert_eq!(list.iter().filter(|i| i.kind == "snapshot").count(), 1, "操作前快照不受自动上限影响");
        let _ = fs::remove_dir_all(&data);
        let _ = fs::remove_dir_all(&app);
    }

    #[test]
    fn manual_backups_survive_auto_rotation() {
        let d = tmp_dir("bk_manual_keep");
        save_data(&d, &backup_sample("A")).unwrap();
        let manual = create_backup_in(&d, &d).unwrap();
        for _ in 0..32 { create_auto_backup_in(&d, &d).unwrap(); }
        let list = list_backups(&d);
        assert_eq!(list.iter().filter(|i| i.kind == "auto").count(), 30);
        assert!(list.iter().any(|i| i.file_name == manual.file_name), "手动备份不参与自动清理");
        assert_eq!(list.iter().filter(|i| i.kind == "manual").count(), 1);
    }

    #[test]
    fn locked_auto_backup_survives_rotation_and_delete_is_blocked() {
        let d = tmp_dir("bk_locked");
        save_data(&d, &backup_sample("A")).unwrap();
        let first = create_auto_backup_in(&d, &d).unwrap();
        set_backup_lock_in(&d, &d, Path::new(&first.path), true).unwrap();
        for _ in 0..32 { create_auto_backup_in(&d, &d).unwrap(); }
        let list = list_backups(&d);
        let kept = list.iter().find(|i| i.file_name == first.file_name).expect("锁定备份必须保留");
        assert!(kept.locked);
        assert_eq!(list.iter().filter(|i| i.kind == "auto").count(), 31);
        let err = delete_backup_in(&d, &d, Path::new(&first.path)).unwrap_err();
        assert!(err.contains("锁定"));
        set_backup_lock_in(&d, &d, Path::new(&first.path), false).unwrap();
        delete_backup_in(&d, &d, Path::new(&first.path)).unwrap();
        assert!(list_backups(&d).iter().all(|i| i.file_name != first.file_name));
    }

    #[test]
    fn restore_snapshots_corrupt_library_without_parsing_it() {
        let d = tmp_dir("bk_corrupt_rescue");
        save_data(&d, &backup_sample("A")).unwrap();
        let good = create_auto_backup_in(&d, &d).unwrap();
        // 损坏库：无法解析，但恢复前仍应另存原始文件
        std::fs::write(data_file_path(&d), b"{broken").unwrap();
        restore_backup_in(&d, &d, Path::new(&good.path)).unwrap();
        let snapshots: Vec<_> = list_backups(&d)
            .into_iter()
            .filter(|i| i.kind == "snapshot")
            .collect();
        assert_eq!(snapshots.len(), 1, "损坏库也应先留快照");
        let rescued = std::fs::read_to_string(&snapshots[0].path).unwrap();
        assert_eq!(rescued, "{broken");
        let restored = read_library(&d).unwrap();
        assert_eq!(restored.sites.len(), 1);
    }

    #[test]
    fn backup_retention_keeps_newest_thirty() {
        let d = tmp_dir("bk_prune");
        save_data(&d, &backup_sample("A")).unwrap();
        let mut names = Vec::new();
        for _ in 0..32 {
            names.push(create_auto_backup_in(&d, &d).unwrap().file_name);
        }
        let list = list_backups(&d);
        assert_eq!(list.len(), 30, "默认最多保留 30 份");
        let listed: Vec<&str> = list.iter().map(|i| i.file_name.as_str()).collect();
        assert!(!listed.contains(&names[0].as_str()), "最早的两份应被删除");
        assert!(!listed.contains(&names[1].as_str()));
        assert!(listed.contains(&names[31].as_str()), "最新一份必须保留");
    }

    #[test]
    fn full_restore_replaces_library_with_backup_content() {
        let d = tmp_dir("bk_restore_full");
        let mut current = AppData::default();
        for (id, note) in [("a", "本地A"), ("b", "本地B")] {
            current.sites.push(Site {
                id: id.into(), name: id.to_uppercase().into(), url: format!("https://{}.dev", id),
                category_id: None, tags: vec![], status: "ok".into(), last_check: None,
                note: note.into(), favicon_path: None, activity: Default::default(),
                consecutive_failures: 0, check_history: Vec::new(), check_ignored: false,
            });
        }
        save_data(&d, &current).unwrap();
        let mut backup = AppData::default();
        for (id, note) in [("b", "备份B"), ("c", "备份C")] {
            backup.sites.push(Site {
                id: id.into(), name: id.to_uppercase().into(), url: format!("https://{}.dev", id),
                category_id: None, tags: vec![], status: "ok".into(), last_check: None,
                note: note.into(), favicon_path: None, activity: Default::default(),
                consecutive_failures: 0, check_history: Vec::new(), check_ignored: false,
            });
        }
        let backup_path = d.join(BACKUP_DIR_NAME).join("manual-20260101-000000.json");
        fs::create_dir_all(backup_path.parent().unwrap()).unwrap();
        fs::write(&backup_path, serde_json::to_string(&backup).unwrap()).unwrap();

        let restored = restore_backup_in(&d, &d, &backup_path).unwrap();
        let ids: Vec<&str> = restored.sites.iter().map(|s| s.id.as_str()).collect();
        assert_eq!(ids, vec!["b", "c"], "完整恢复只保留备份内容");
        assert_eq!(restored.sites[0].note, "备份B");
        let on_disk = read_library(&d).unwrap();
        assert_eq!(on_disk.sites.len(), 2);
        assert_eq!(on_disk.sites[0].note, "备份B");
    }

    #[test]
    fn restore_missing_only_keeps_local_note_and_adds_missing() {
        let d = tmp_dir("bk_restore_missing");
        let mut current = AppData::default();
        for (id, note) in [("a", "本地A"), ("b", "本地B")] {
            current.sites.push(Site {
                id: id.into(), name: id.to_uppercase().into(), url: format!("https://{}.dev", id),
                category_id: None, tags: vec![], status: "ok".into(), last_check: None,
                note: note.into(), favicon_path: None, activity: Default::default(),
                consecutive_failures: 0, check_history: Vec::new(), check_ignored: false,
            });
        }
        let mut backup = AppData::default();
        for (id, note) in [("b", "备份B"), ("c", "备份C")] {
            backup.sites.push(Site {
                id: id.into(), name: id.to_uppercase().into(), url: format!("https://{}.dev", id),
                category_id: None, tags: vec![], status: "ok".into(), last_check: None,
                note: note.into(), favicon_path: None, activity: Default::default(),
                consecutive_failures: 0, check_history: Vec::new(), check_ignored: false,
            });
        }
        let merged = restore_missing_only(&current, &backup);
        let ids: Vec<&str> = merged.sites.iter().map(|s| s.id.as_str()).collect();
        assert_eq!(ids.len(), 3, "仅补缺失后为 A、B、C");
        assert!(ids.contains(&"a") && ids.contains(&"b") && ids.contains(&"c"));
        assert_eq!(merged.sites.iter().find(|s| s.id == "b").unwrap().note, "本地B", "保留本地备注");
    }

    #[test]
    fn locked_backup_cannot_be_restored_and_library_bytes_unchanged() {
        let d = tmp_dir("bk_restore_locked");
        save_data(&d, &backup_sample("A")).unwrap();
        let before = fs::read(data_file_path(&d)).unwrap();
        let backup_path = d.join(BACKUP_DIR_NAME).join("manual-20260101-000000.json");
        fs::create_dir_all(backup_path.parent().unwrap()).unwrap();
        fs::write(&backup_path, serde_json::to_string(&backup_sample("B")).unwrap()).unwrap();
        set_backup_lock_in(&d, &d, &backup_path, true).unwrap();

        let err = restore_backup_in(&d, &d, &backup_path).unwrap_err();
        assert!(err.contains("锁定"), "锁定备份必须拒绝恢复：{err}");
        assert_eq!(fs::read(data_file_path(&d)).unwrap(), before, "原字节不变");
    }

    #[test]
    fn backup_restore_snapshot_respects_retention() {
        let d = tmp_dir("bk_restore_prune");
        save_data(&d, &backup_sample("A")).unwrap();
        for _ in 0..10 { create_auto_backup_in(&d, &d).unwrap(); }
        let target = list_backups(&d).last().unwrap().path.clone();
        save_data(&d, &backup_sample("B")).unwrap();
        restore_backup(&d, Path::new(&target)).unwrap();
        let list = list_backups(&d);
        assert_eq!(list.len(), 11, "自动备份 10 份 + 快照 1 份");
        assert_eq!(list.iter().filter(|i| i.kind == "auto").count(), 10);
        assert!(list.iter().any(|i| i.kind == "snapshot"), "快照必须保留");
    }

    #[test]
    fn backup_path_uses_base_then_increments_same_millisecond() {
        let d = tmp_dir("bk_path_seq");
        let head = "backup-20260101-000000-000";
        let first = unique_backup_path_for_head(&d, head);
        assert_eq!(first.file_name().unwrap().to_string_lossy().as_ref(), format!("{}.json", head));
        fs::write(&first, b"{}").unwrap();
        let second = unique_backup_path_for_head(&d, head);
        assert_eq!(second.file_name().unwrap().to_string_lossy().as_ref(), format!("{}-01.json", head));
        assert_ne!(first, second, "同毫秒第二份必须换名而非覆盖");
        fs::write(&second, b"{}").unwrap();
        let third = unique_backup_path_for_head(&d, head);
        assert_eq!(third.file_name().unwrap().to_string_lossy().as_ref(), format!("{}-02.json", head));
    }

    #[test]
    fn backup_path_after_base_and_first_suffix_returns_second() {
        let d = tmp_dir("bk_path_preset");
        let head = "backup-20260101-000000-000";
        fs::write(d.join(format!("{}.json", head)), b"{}").unwrap();
        fs::write(d.join(format!("{}-01.json", head)), b"{}").unwrap();
        let next = unique_backup_path_for_head(&d, head);
        assert_eq!(next.file_name().unwrap().to_string_lossy().as_ref(), format!("{}-02.json", head));
    }

    #[test]
    fn backup_path_does_not_reuse_deleted_middle_sequence() {
        let d = tmp_dir("bk_path_gap");
        let head = "backup-20260101-000000-000";
        for seq in 1..=3u32 {
            fs::write(d.join(format!("{}-{:02}.json", head, seq)), b"{}").unwrap();
        }
        fs::remove_file(d.join(format!("{}-02.json", head))).unwrap();
        // 目录内最大序号为 3，下一份取 4，不回填已删除的 2。
        let next = unique_backup_path_for_head(&d, head);
        assert_eq!(next.file_name().unwrap().to_string_lossy().as_ref(), format!("{}-04.json", head));
    }

    #[test]
    fn merge_keeps_existing_note_and_copies_new() {
        let mut current = AppData { version: 1, categories: vec![], sites: vec![], recycle_bin: vec![], tags: vec![], tag_colors: Default::default(), ignored_duplicate_keys: Vec::new() };
        current.sites.push(Site { id: "s1".into(), name: "A".into(), url: "https://a.dev".into(), category_id: None, tags: vec![], status: "ok".into(), last_check: None, note: "已有备注".into(), favicon_path: None, activity: Default::default(), consecutive_failures: 0, check_history: Vec::new(), check_ignored: false });
        let mut incoming = AppData { version: 1, categories: vec![], sites: vec![], recycle_bin: vec![], tags: vec![], tag_colors: Default::default(), ignored_duplicate_keys: Vec::new() };
        incoming.sites.push(Site { id: "x".into(), name: "A".into(), url: "https://a.dev".into(), category_id: None, tags: vec![], status: "unknown".into(), last_check: None, note: "incoming 备注".into(), favicon_path: None, activity: Default::default(), consecutive_failures: 0, check_history: Vec::new(), check_ignored: false });
        incoming.sites.push(Site { id: "y".into(), name: "B".into(), url: "https://b.dev".into(), category_id: None, tags: vec![], status: "unknown".into(), last_check: None, note: "新站点备注".into(), favicon_path: None, activity: Default::default(), consecutive_failures: 0, check_history: Vec::new(), check_ignored: false });
        merge_into(&mut current, &incoming);
        assert_eq!(current.sites[0].note, "已有备注", "已存在站点保留原备注");
        assert_eq!(current.sites[1].note, "新站点备注", "新站点拷贝备注");
    }
}
