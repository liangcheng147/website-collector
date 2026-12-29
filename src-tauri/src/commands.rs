use crate::{bookmarks_html, check, config, csv, data, favicon, md, settings, window_state};
use serde::Deserialize;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Mutex;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{Emitter, Manager, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_autostart::ManagerExt as _;
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};

static ACTION_LOCK: Mutex<()> = Mutex::new(());
#[path = "browser_store.rs"]
pub(crate) mod browser_store;

static LAST_WINDOW_SAVE_MS: AtomicU64 = AtomicU64::new(0);

fn now_millis() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn exe_dir() -> std::path::PathBuf {
    std::env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(|d| d.to_path_buf()))
        .unwrap_or_else(|| std::path::PathBuf::from("."))
}

fn app_data_dir(app: &tauri::AppHandle) -> PathBuf {
    app.path().app_data_dir().unwrap_or_else(|_| PathBuf::from("."))
}

fn resolve(app: &tauri::AppHandle) -> (std::path::PathBuf, bool) {
    let resolved = config::resolve_location(&exe_dir(), &app_data_dir(app));
    (resolved.dir, resolved.is_fallback)
}

fn active_data_dir(app: &tauri::AppHandle) -> std::path::PathBuf {
    resolve(app).0
}

/// 写入前检查活动库、预期修订；指纹不可靠或不匹配时停止写入。
fn ensure_stamp(dir: &std::path::Path, expected: &DataStamp) -> Result<(), String> {
    if !stamp_matches(expected, &data_stamp(dir)) {
        return Err("stale".to_string());
    }
    Ok(())
}

/// 写入前检查目录状态：失联、无权限、损坏或多候选未决时拒绝写入。
fn ensure_data_ready(app: &tauri::AppHandle) -> Result<std::path::PathBuf, String> {
    let resolved = config::resolve_location(&exe_dir(), &app_data_dir(app));
    if resolved.status != "ok" {
        let message = if resolved.message.is_empty() {
            "数据目录不可用，已停止写入".to_string()
        } else {
            resolved.message
        };
        return Err(message);
    }
    Ok(resolved.dir)
}

/// 原子返回当前库与修订指纹，避免分别读取时的竞态。
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DataSnapshot {
    pub data: data::AppData,
    pub stamp: DataStamp,
}

#[tauri::command]
pub fn read_snapshot(app: tauri::AppHandle) -> Result<DataSnapshot, String> {
    let _guard = ACTION_LOCK.lock().map_err(|_| "写入锁不可用".to_string())?;
    let dir = ensure_data_ready(&app)?;
    let (data, text) = data::read_library_with_source(&dir)?;
    let digest = text.as_ref().map(|s| fingerprint(s.as_bytes())).unwrap_or_else(|| "missing".into());
    Ok(DataSnapshot { data, stamp: stamp_for_file(&data::data_file_path(&dir), digest) })
}

#[tauri::command]
pub fn get_data_dir(app: tauri::AppHandle) -> String {
    active_data_dir(&app).to_string_lossy().to_string()
}

#[tauri::command]
pub fn load_data(app: tauri::AppHandle) -> Result<data::AppData, String> {
    let resolved = config::resolve_location(&exe_dir(), &app_data_dir(&app));
    // 目录失联或多候选未决时无法确定真实库，禁止用空库继续
    if resolved.status == "missing" || resolved.status == "ambiguous" {
        let message = if resolved.message.is_empty() {
            "数据目录不可用，已停止读取".to_string()
        } else {
            resolved.message
        };
        return Err(message);
    }
    data::read_library(&resolved.dir)
}

#[derive(serde::Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DataStamp {
    pub path: String,
    pub mtime_ms: u64,
    pub size: u64,
    pub fingerprint: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source: Option<SourceStamp>,
}

#[derive(serde::Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct SourceStamp {
    path: String,
    fingerprint: String,
}

fn fingerprint(bytes: &[u8]) -> String {
    format!("{:016x}", data::bytes_fingerprint(bytes))
}

fn checked_source(expected: &DataStamp, path: &str) -> Result<String, String> {
    let src = expected.source.as_ref().ok_or("缺少预览信息，请重新选择文件")?;
    if src.path != path { return Err("文件路径已变化，请重新预览".into()); }
    let text = std::fs::read_to_string(path).map_err(|e| e.to_string())?;
    if fingerprint(text.as_bytes()) != src.fingerprint {
        return Err("文件内容已变化，请重新预览".into());
    }
    Ok(text)
}

fn committed(dir: &std::path::Path, data: data::AppData) -> Result<DataSnapshot, String> {
    let stamp = data_stamp(dir);
    if stamp.fingerprint.is_empty() { return Err("写入后无法校验，请重新加载".into()); }
    Ok(DataSnapshot { data, stamp })
}

#[derive(Deserialize, Clone, Debug)]
#[serde(tag = "type", rename_all = "kebab-case", rename_all_fields = "camelCase")]
pub enum ActionRequest {
    AddSite {
        name: String,
        url: String,
        category_id: Option<String>,
        tags: Vec<String>,
        note: String,
        starred: bool,
        favicon_path: Option<String>,
    },
    UpdateSite {
        id: String,
        name: Option<String>,
        url: Option<String>,
        category_id: Option<String>,
        tags: Option<Vec<String>>,
        note: Option<String>,
        starred: Option<bool>,
        favicon_path: Option<String>,
    },
    DeleteSites { ids: Vec<String> },
    SetStarred { ids: Vec<String>, starred: bool },
    AddTags { ids: Vec<String>, tags: Vec<String> },
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ActionResult {
    pub ok: bool,
    pub reason: Option<String>,
    pub data: Option<data::AppData>,
    pub stamp: Option<DataStamp>,
}

fn data_stamp(dir: &std::path::Path) -> DataStamp {
    let path = data::data_file_path(dir);
    let digest = match std::fs::read(&path) {
        Ok(bytes) => fingerprint(&bytes),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => "missing".into(),
        Err(_) => String::new(),
    };
    stamp_for_file(&path, digest)
}

fn stamp_for_file(path: &std::path::Path, fingerprint: String) -> DataStamp {
    let meta = std::fs::metadata(path).ok();
    let mtime_ms = meta
        .as_ref()
        .and_then(|m| m.modified().ok())
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0);
    let size = meta.map(|m| m.len()).unwrap_or(0);
    DataStamp { path: path.to_string_lossy().to_string(), mtime_ms, size, fingerprint, source: None }
}

fn stamp_matches(expected: &DataStamp, current: &DataStamp) -> bool {
    !current.fingerprint.is_empty() && expected.fingerprint == current.fingerprint
        && expected.path == current.path && expected.mtime_ms == current.mtime_ms && expected.size == current.size
}

fn action_error(reason: String) -> ActionResult {
    ActionResult { ok: false, reason: Some(reason), data: None, stamp: None }
}

fn apply_action(data: &mut data::AppData, action: ActionRequest) -> Result<(), String> {
    let now = || std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0);
    match action {
        ActionRequest::AddSite { name, url, category_id, tags, note, starred, favicon_path } => {
            let id = format!("site_{}_{}", now(), data.sites.len());
            for tag in &tags {
                if !data.tags.contains(tag) { data.tags.push(tag.clone()); }
            }
            data.sites.push(data::Site {
                id, name, url, category_id, tags,
                status: "unknown".into(), last_check: None, note, favicon_path,
                activity: data::Activity { starred, ..Default::default() },
                consecutive_failures: 0, check_history: Vec::new(), check_ignored: false,
            });
        }
        ActionRequest::UpdateSite { id, name, url, category_id, tags, note, starred, favicon_path } => {
            let site = data.sites.iter_mut().find(|s| s.id == id).ok_or_else(|| "站点不存在".to_string())?;
            if let Some(value) = name { site.name = value; }
            if let Some(value) = url {
                if value != site.url {
                    site.url = value;
                    site.last_check = None;
                    site.status = "unknown".into();
                    site.activity.failures = 0;
                    site.consecutive_failures = 0;
                    site.check_history.clear();
                    site.check_ignored = false;
                    site.activity.check_reason = None;
                    site.activity.check_evidence = None;
                    site.activity.response_ms = None;
                }
            }
            if let Some(value) = category_id { site.category_id = if value.is_empty() { None } else { Some(value) }; }
            if let Some(value) = tags {
                for tag in &value {
                    if !data.tags.contains(tag) { data.tags.push(tag.clone()); }
                }
                site.tags = value;
            }
            if let Some(value) = note { site.note = value; }
            if let Some(value) = starred { site.activity.starred = value; }
            if let Some(value) = favicon_path { site.favicon_path = if value.is_empty() { None } else { Some(value) }; }
            site.activity.updated_at = Some(now().to_string());
        }
        ActionRequest::DeleteSites { ids } => {
            let set: std::collections::HashSet<_> = ids.into_iter().collect();
            let mut removed = Vec::new();
            data.sites.retain(|s| {
                if set.contains(&s.id) { removed.push(s.clone()); false } else { true }
            });
            for site in removed {
                data.recycle_bin.push(data::TrashedSite { site, deleted_at: now().to_string() });
            }
        }
        ActionRequest::SetStarred { ids, starred } => {
            let set: std::collections::HashSet<_> = ids.into_iter().collect();
            for site in data.sites.iter_mut().filter(|s| set.contains(&s.id)) {
                site.activity.starred = starred;
                site.activity.updated_at = Some(now().to_string());
            }
        }
        ActionRequest::AddTags { ids, tags } => {
            let set: std::collections::HashSet<_> = ids.into_iter().collect();
            for tag in &tags {
                if !data.tags.contains(tag) { data.tags.push(tag.clone()); }
            }
            for site in data.sites.iter_mut().filter(|s| set.contains(&s.id)) {
                for tag in &tags {
                    if !site.tags.contains(tag) { site.tags.push(tag.clone()); }
                }
                site.activity.updated_at = Some(now().to_string());
            }
        }
    }
    Ok(())
}

#[tauri::command]
pub fn get_data_stamp(app: tauri::AppHandle, source_path: Option<String>) -> Result<DataStamp, String> {
    let _guard = ACTION_LOCK.lock().map_err(|_| "写入锁不可用".to_string())?;
    let mut stamp = data_stamp(&ensure_data_ready(&app)?);
    if stamp.fingerprint.is_empty() { return Err("无法读取收藏库指纹".into()); }
    if let Some(path) = source_path {
        let bytes = std::fs::read(&path).map_err(|e| e.to_string())?;
        stamp.source = Some(SourceStamp { path, fingerprint: fingerprint(&bytes) });
    }
    Ok(stamp)
}

#[tauri::command]
pub fn save_data_checked(app: tauri::AppHandle, data: data::AppData, expected: DataStamp) -> ActionResult {
    let _guard = match ACTION_LOCK.lock() { Ok(g) => g, Err(_) => return action_error("写入锁不可用".into()) };
    let dir = match ensure_data_ready(&app) {
        Ok(dir) => dir,
        Err(e) => return action_error(e),
    };
    let current = data_stamp(&dir);
    if !stamp_matches(&expected, &current) {
        return action_error("stale".into());
    }
    match data::save_library_in(&dir, &app_data_dir(&app), &data, false) {
        Ok(()) => ActionResult { ok: true, reason: None, data: None, stamp: Some(data_stamp(&dir)) },
        Err(e) => action_error(e),
    }
}

#[tauri::command]
pub fn submit_action(app: tauri::AppHandle, expected: DataStamp, action: ActionRequest) -> ActionResult {
    let _guard = match ACTION_LOCK.lock() { Ok(g) => g, Err(_) => return action_error("写入锁不可用".into()) };
    let dir = match ensure_data_ready(&app) {
        Ok(dir) => dir,
        Err(e) => return action_error(e),
    };
    let current = data_stamp(&dir);
    if !stamp_matches(&expected, &current) {
        return action_error("stale".into());
    }
    let mut library = match data::read_library(&dir) {
        Ok(d) => d,
        Err(e) => return action_error(e),
    };
    if let Err(e) = apply_action(&mut library, action) {
        return action_error(e);
    }
    match data::save_library_in(&dir, &app_data_dir(&app), &library, false) {
        Ok(()) => {
            let stamp = data_stamp(&dir);
            let _ = app.emit("data-changed", ());
            ActionResult { ok: true, reason: None, data: Some(library), stamp: Some(stamp) }
        }
        Err(e) => action_error(e),
    }
}

#[tauri::command]
pub fn save_data(
    app: tauri::AppHandle,
    data: data::AppData,
    expected: DataStamp,
    importing: Option<bool>,
) -> ActionResult {
    let _guard = match ACTION_LOCK.lock() { Ok(g) => g, Err(_) => return action_error("写入锁不可用".into()) };
    let dir = match ensure_data_ready(&app) {
        Ok(dir) => dir,
        Err(e) => return action_error(e),
    };
    // 没有可靠指纹就停写：不允许退回无校验保存
    let current = data_stamp(&dir);
    if !stamp_matches(&expected, &current) {
        return action_error("stale".into());
    }
    if importing.unwrap_or(false) {
        let Some(src) = expected.source.as_ref() else { return action_error("缺少文件预览".into()); };
        if let Err(e) = checked_source(&expected, &src.path) { return action_error(e); }
    }
    match data::save_library_in(&dir, &app_data_dir(&app), &data, importing.unwrap_or(false)) {
        Ok(()) => ActionResult { ok: true, reason: None, data: None, stamp: Some(data_stamp(&dir)) },
        Err(e) => action_error(e),
    }
}

#[tauri::command]
pub fn get_data_file_path(app: tauri::AppHandle) -> String {
    data::data_file_path(&active_data_dir(&app)).to_string_lossy().to_string()
}

#[tauri::command]
pub async fn check_site_cmd(url: String) -> check::CheckResult {
    // 保留旧入口（含内置一次重试），非交互主流程；新代码请用 check_site_once_cmd。
    check::check_site(&url).await
}

/// 单次尝试，不内建重试；前端按 settings.retryCount 自行控制额外重试。
#[tauri::command]
pub async fn check_site_once_cmd(url: String, retry: Option<bool>) -> check::PageCheck {
    check::check_page(&url, retry.unwrap_or(false)).await
}

#[tauri::command]
pub async fn check_sites_cmd(urls: Vec<String>, retry_count: u32, concurrency: usize) -> Vec<check::SiteCheckResult> {
    check::check_sites(&urls, retry_count, concurrency).await
}

#[tauri::command]
pub async fn check_connectivity_cmd() -> bool {
    check::check_connectivity().await
}

#[tauri::command]
pub async fn fetch_site_title_cmd(url: String) -> Result<String, String> {
    crate::check::fetch_site_title(&url).await
}

/// 抓取并缓存 favicon，返回本地路径。失败静默返回 Ok(None)，不阻塞前端。
#[tauri::command]
pub async fn fetch_favicon_cmd(app: tauri::AppHandle, url: String) -> Result<Option<favicon::FaviconResult>, String> {
    Ok(favicon::fetch_favicon(&active_data_dir(&app), &url).await)
}

/// 把已缓存的 favicon 读成 base64 data URL，供 `<img>` 直接加载。
#[tauri::command]
pub fn read_favicon_cmd(app: tauri::AppHandle, path: String) -> Result<Option<String>, String> {
    Ok(favicon::read_cached_favicon(&active_data_dir(&app), &path))
}

#[tauri::command]
pub async fn verify_site_webview_cmd(app: tauri::AppHandle, url: String, id: u64) -> check::PageCheck {
    crate::verify::verify_site(&app, &url, id).await
}

#[tauri::command]
pub fn cancel_site_verification_cmd(id: u64) {
    crate::verify::cancel(id);
}

#[tauri::command]
pub fn export_md_to_file(app: tauri::AppHandle, path: String) -> Result<(), String> {
    let data = data::read_library(&active_data_dir(&app))?;
    md::export_md_to_path(&data, std::path::Path::new(&path))
}

#[tauri::command]
pub fn export_json_to_file(app: tauri::AppHandle, path: String) -> Result<(), String> {
    let data = data::read_library(&active_data_dir(&app))?;
    data::export_json_to_path(&data, std::path::Path::new(&path))
}

#[tauri::command]
pub fn import_md_from_file(
    app: tauri::AppHandle,
    path: String,
    mode: String,
    expected: DataStamp,
) -> Result<data::AppData, String> {
    let _guard = ACTION_LOCK.lock().map_err(|_| "写入锁不可用".to_string())?;
    let dir = ensure_data_ready(&app)?;
    ensure_stamp(&dir, &expected)?;
    md::import_md_from_path(&dir, std::path::Path::new(&path), &mode)
}

#[tauri::command]
pub fn import_json_from_file(
    app: tauri::AppHandle,
    path: String,
    expected: DataStamp,
) -> Result<DataSnapshot, String> {
    let _guard = ACTION_LOCK.lock().map_err(|_| "写入锁不可用".to_string())?;
    let dir = ensure_data_ready(&app)?;
    ensure_stamp(&dir, &expected)?;
    let text = checked_source(&expected, &path)?;
    committed(&dir, data::import_json_text(&dir, &text)?)
}

#[tauri::command]
pub fn import_bookmarks_html(
    app: tauri::AppHandle,
    html: String,
    expected: DataStamp,
) -> Result<data::AppData, String> {
    let _guard = ACTION_LOCK.lock().map_err(|_| "写入锁不可用".to_string())?;
    let parsed = bookmarks_html::parse_bookmarks_html(&html)?;
    let dir = ensure_data_ready(&app)?;
    ensure_stamp(&dir, &expected)?;
    let mut current = data::read_library(&dir)?;
    let incoming = bookmarks_html::to_app_data(&parsed, &current);
    data::merge_into(&mut current, &incoming);
    data::save_data(&dir, &current)?;
    Ok(current)
}

#[tauri::command]
pub fn export_bookmarks_html_to_file(app: tauri::AppHandle, path: String) -> Result<(), String> {
    let data = data::read_library(&active_data_dir(&app))?;
    let export_data = data::AppData { recycle_bin: vec![], ..data };
    let html = bookmarks_html::export_bookmarks_html(&export_data);
    std::fs::write(&path, html).map_err(|e| e.to_string())
}

/// 列出本地备份（按时间倒序）；备份目录不存在时返回空数组。
#[tauri::command]
pub fn list_backups(app: tauri::AppHandle) -> Vec<data::BackupInfo> {
    data::list_backups_in(&active_data_dir(&app), &app_data_dir(&app))
}

/// 手动备份：复制当前数据文件到生效备份目录，并应用保留策略。
#[tauri::command]
pub fn create_backup(app: tauri::AppHandle) -> Result<data::BackupInfo, String> {
    let dir = ensure_data_ready(&app)?;
    data::create_backup_in(&dir, &app_data_dir(&app))
}

/// 恢复差异预览：当前库与备份的计数和具体差异。
#[tauri::command]
pub fn preview_restore(app: tauri::AppHandle, path: String) -> Result<data::RestorePreview, String> {
    let dir = active_data_dir(&app);
    let root = data::backup_root(&dir, &app_data_dir(&app));
    let canonical_root = std::fs::canonicalize(&root).map_err(|e| format!("备份目录不可用：{e}"))?;
    let canonical = std::fs::canonicalize(&path).map_err(|e| format!("备份文件不存在：{e}"))?;
    if !favicon::path_is_within(&canonical_root, &canonical) {
        return Err("预览失败：目标不在备份目录内".to_string());
    }
    let text = std::fs::read_to_string(&canonical).map_err(|e| e.to_string())?;
    data::ensure_supported_version(&text)?;
    let backup = serde_json::from_str(&text).map_err(|_| "备份内容无法解析")?;
    let current = data::read_library(&dir)?;
    Ok(data::restore_preview(&current, &backup))
}

/// 仅找回缺失项：保留当前新增与已有内容，先快照当前库。
#[tauri::command]
pub fn restore_missing_from_backup(
    app: tauri::AppHandle,
    path: String,
    expected: DataStamp,
) -> Result<DataSnapshot, String> {
    let _guard = ACTION_LOCK.lock().map_err(|_| "写入锁不可用".to_string())?;
    let dir = ensure_data_ready(&app)?;
    ensure_stamp(&dir, &expected)?;
    let root = data::backup_root(&dir, &app_data_dir(&app));
    let canonical_root = std::fs::canonicalize(&root).map_err(|e| format!("备份目录不可用：{e}"))?;
    let canonical = std::fs::canonicalize(&path).map_err(|e| format!("备份文件不存在：{e}"))?;
    if !favicon::path_is_within(&canonical_root, &canonical) {
        return Err("恢复失败：目标不在备份目录内".to_string());
    }
    if data::backup_is_locked(&canonical) {
        return Err("该备份已锁定，请先解锁再恢复".to_string());
    }
    let text = checked_source(&expected, &path)?;
    data::ensure_supported_version(&text)?;
    let backup = serde_json::from_str(&text).map_err(|_| "备份内容无法解析")?;
    let current = data::read_library(&dir)?;
    let merged = data::restore_missing_only(&current, &backup);
    data::create_snapshot_in(&dir, &app_data_dir(&app))
        .map_err(|e| format!("恢复前备份失败，已中止：{e}"))?;
    data::save_data(&dir, &merged)?;
    let _ = app.emit("data-changed", ());
    committed(&dir, merged)
}

/// 恢复指定备份：恢复前自动快照当前数据，返回恢复后的 AppData 供前端直接替换。
#[tauri::command]
pub fn restore_backup(
    app: tauri::AppHandle,
    path: String,
    expected: DataStamp,
) -> Result<DataSnapshot, String> {
    let _guard = ACTION_LOCK.lock().map_err(|_| "写入锁不可用".to_string())?;
    let dir = ensure_data_ready(&app)?;
    ensure_stamp(&dir, &expected)?;
    let root = std::fs::canonicalize(data::backup_root(&dir, &app_data_dir(&app))).map_err(|e| e.to_string())?;
    let target = std::fs::canonicalize(&path).map_err(|e| e.to_string())?;
    if !favicon::path_is_within(&root, &target) { return Err("目标不在备份目录内".into()); }
    if data::backup_is_locked(&target) { return Err("该备份已锁定，请先解锁再恢复".into()); }
    let text = checked_source(&expected, &path)?;
    committed(&dir, data::restore_backup_text(&dir, &app_data_dir(&app), &text)?)
}

/// 锁定/解锁备份；锁定后自动轮换与删除都不处理。与恢复串行，避免同一写入锁重入。
#[tauri::command]
pub fn set_backup_lock(app: tauri::AppHandle, path: String, locked: bool) -> Result<data::BackupInfo, String> {
    let _guard = ACTION_LOCK.lock().map_err(|_| "写入锁不可用".to_string())?;
    let dir = active_data_dir(&app);
    data::set_backup_lock_in(&dir, &app_data_dir(&app), std::path::Path::new(&path), locked)
}

/// 删除单个备份；锁定备份必须先解锁。
#[tauri::command]
pub fn delete_backup(app: tauri::AppHandle, path: String) -> Result<(), String> {
    let dir = active_data_dir(&app);
    data::delete_backup_in(&dir, &app_data_dir(&app), std::path::Path::new(&path))
}

/// 备份详情预览：记录数、分类数、标签数、回收站数。
#[tauri::command]
pub fn preview_backup(app: tauri::AppHandle, path: String) -> Result<serde_json::Value, String> {
    let dir = active_data_dir(&app);
    let root = data::backup_root(&dir, &app_data_dir(&app));
    let canonical_root = std::fs::canonicalize(&root).map_err(|e| format!("备份目录不可用：{e}"))?;
    let canonical = std::fs::canonicalize(&path).map_err(|e| format!("备份文件不存在：{e}"))?;
    if !favicon::path_is_within(&canonical_root, &canonical) {
        return Err("预览失败：目标不在备份目录内".to_string());
    }
    data::preview_backup(&canonical)
}

/// 导出备份到用户选择的路径。
#[tauri::command]
pub fn export_backup(app: tauri::AppHandle, path: String, target: String) -> Result<(), String> {
    let dir = active_data_dir(&app);
    let root = data::backup_root(&dir, &app_data_dir(&app));
    let canonical_root = std::fs::canonicalize(&root).map_err(|e| format!("备份目录不可用：{e}"))?;
    let canonical = std::fs::canonicalize(&path).map_err(|e| format!("备份文件不存在：{e}"))?;
    if !favicon::path_is_within(&canonical_root, &canonical) {
        return Err("导出失败：目标不在备份目录内".to_string());
    }
    data::export_backup_to(&canonical, std::path::Path::new(&target))
}

/// 设置或清除备份备注。
#[tauri::command]
pub fn set_backup_note(app: tauri::AppHandle, path: String, note: String) -> Result<data::BackupInfo, String> {
    let dir = active_data_dir(&app);
    data::set_backup_note_in(&dir, &app_data_dir(&app), std::path::Path::new(&path), &note)
}

/// 在文件管理器中定位备份文件。
#[tauri::command]
pub fn reveal_backup(app: tauri::AppHandle, path: String) -> Result<(), String> {
    let dir = active_data_dir(&app);
    let root = data::backup_root(&dir, &app_data_dir(&app));
    let canonical_root = std::fs::canonicalize(&root).map_err(|e| format!("备份目录不可用：{e}"))?;
    let canonical = std::fs::canonicalize(&path).map_err(|e| format!("备份文件不存在：{e}"))?;
    if !favicon::path_is_within(&canonical_root, &canonical) {
        return Err("定位失败：目标不在备份目录内".to_string());
    }
    tauri_plugin_opener::reveal_item_in_dir(canonical).map_err(|e| e.to_string())
}

/// 生成迁移计划：只检查与预览，不写任何文件。
#[tauri::command]
pub fn preview_migration(app: tauri::AppHandle, target: String) -> Result<crate::migrate::MigrationPlan, String> {
    let source = active_data_dir(&app);
    let app_dir = app_data_dir(&app);
    Ok(crate::migrate::inspect_migration(
        &source,
        std::path::Path::new(&target),
        &app_dir,
    ))
}

/// 执行迁移：暂停写入 → 备份源库 → 暂存 → 校验 → 切换活动目录。
/// 持有 ACTION_LOCK，期间所有写命令排队等待，失败继续用源目录。
#[tauri::command]
pub fn execute_migration(
    app: tauri::AppHandle,
    target: String,
    mode: String,
) -> Result<crate::migrate::MigrationReport, String> {
    let _guard = ACTION_LOCK.lock().map_err(|_| "写入锁不可用".to_string())?;
    let source = active_data_dir(&app);
    let app_dir = app_data_dir(&app);
    let report = crate::migrate::execute_migration(
        &source,
        std::path::Path::new(&target),
        &app_dir,
        &mode,
    )?;
    let _ = app.emit("data-changed", ());
    let _ = app.emit("migration-completed", report.site_count);
    Ok(report)
}

/// 隔离解包并校验迁移包（不改动现有库）。
#[tauri::command]
pub fn inspect_migration_package_cmd(path: String) -> Result<crate::migrate::MigrationPackagePreview, String> {
    crate::migrate::inspect_migration_package(std::path::Path::new(&path))
}

/// 应用已校验的迁移包：合并到当前库，迁移图标与备份。
#[tauri::command]
pub fn apply_migration_package(app: tauri::AppHandle, temp_dir: String) -> Result<crate::migrate::MigrationReport, String> {
    let _guard = ACTION_LOCK.lock().map_err(|_| "写入锁不可用".to_string())?;
    let report = crate::migrate::apply_migration_package(
        &ensure_data_ready(&app)?,
        &app_data_dir(&app),
        std::path::Path::new(&temp_dir),
    )?;
    let _ = app.emit("data-changed", ());
    Ok(report)
}

/// 完整性检查：只读报告，不写任何文件。
#[tauri::command]
pub fn inspect_integrity(app: tauri::AppHandle) -> Result<crate::maintenance::IntegrityReport, String> {
    crate::maintenance::inspect(&active_data_dir(&app), &app_data_dir(&app))
}

/// 按勾选修复；先快照当前库，失败不覆盖原文件。
#[tauri::command]
pub fn repair_integrity(app: tauri::AppHandle, selected: Vec<String>) -> Result<crate::maintenance::RepairReport, String> {
    let _guard = ACTION_LOCK.lock().map_err(|_| "写入锁不可用".to_string())?;
    let dir = ensure_data_ready(&app)?;
    let report = crate::maintenance::repair(&dir, &app_data_dir(&app), &selected)?;
    let _ = app.emit("data-changed", ());
    Ok(report)
}

/// 清理无关联图标缓存；返回删除数量。
#[tauri::command]
pub fn clean_orphan_icons(app: tauri::AppHandle) -> Result<usize, String> {
    let _guard = ACTION_LOCK.lock().map_err(|_| "写入锁不可用".to_string())?;
    let dir = ensure_data_ready(&app)?;
    crate::maintenance::clean_orphan_icons(&dir)
}

/// 清除检测历史与失败计数，保留站点状态。
#[tauri::command]
pub fn clear_check_history(app: tauri::AppHandle) -> Result<usize, String> {
    let _guard = ACTION_LOCK.lock().map_err(|_| "写入锁不可用".to_string())?;
    let dir = ensure_data_ready(&app)?;
    let changed = crate::maintenance::clear_check_history(&dir)?;
    let _ = app.emit("data-changed", ());
    Ok(changed)
}

/// 导出迁移包 ZIP：库 + 设置 + 可选图标/备份 + 清单。
#[tauri::command]
pub fn export_migration_package(
    app: tauri::AppHandle,
    target: String,
    include_icons: Option<bool>,
    include_backups: Option<bool>,
) -> Result<crate::migrate::MigrationReport, String> {
    let options = crate::migrate::MigrationExportOptions {
        include_icons: include_icons.unwrap_or(false),
        include_backups: include_backups.unwrap_or(false),
    };
    crate::migrate::export_migration_zip(
        &active_data_dir(&app),
        &app_data_dir(&app),
        std::path::Path::new(&target),
        &options,
    )
}

/// 数据占用：活动库、图标、备份与合计；用于数据与备份页展示。
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DataUsage {
    pub data_bytes: u64,
    pub backup_bytes: u64,
    pub total_bytes: u64,
    pub data_files: u64,
    pub backup_files: u64,
    pub backup_dir: String,
    pub backup_is_custom: bool,
}

#[tauri::command]
pub fn get_data_usage(app: tauri::AppHandle) -> DataUsage {
    let data_dir = active_data_dir(&app);
    let app_dir = app_data_dir(&app);
    let root = data::backup_root(&data_dir, &app_dir);
    let (data_bytes, data_files) = data::dir_usage(&data_dir);
    let (backup_bytes, backup_files) = if root == data_dir.join(data::BACKUP_DIR_NAME) {
        // 默认备份目录在活动目录内，避免与 data_bytes 重复统计
        (0, 0)
    } else {
        data::dir_usage(&root)
    };
    DataUsage {
        data_bytes,
        backup_bytes,
        total_bytes: data_bytes + backup_bytes,
        data_files,
        backup_files,
        backup_dir: root.to_string_lossy().to_string(),
        backup_is_custom: data::read_backup_dir_override(&app_dir).is_some(),
    }
}

/// 设置或恢复默认的独立备份目录；偏好写在应用数据目录。
#[tauri::command]
pub fn set_backup_dir(app: tauri::AppHandle, dir: Option<String>) -> Result<DataUsage, String> {
    let app_dir = app_data_dir(&app);
    let target = dir
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(std::path::PathBuf::from);
    data::set_backup_dir_override(&app_dir, target.as_deref())?;
    Ok(get_data_usage(app))
}

/// 打开生效的备份目录；目录不存在时先创建。
#[tauri::command]
pub fn open_backup_dir(app: tauri::AppHandle) -> Result<(), String> {
    let root = data::backup_root(&active_data_dir(&app), &app_data_dir(&app));
    std::fs::create_dir_all(&root).map_err(|e| e.to_string())?;
    tauri_plugin_opener::open_path(root, None::<&str>).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn read_text_file(path: String) -> Result<String, String> {
    std::fs::read_to_string(&path).map_err(|e| e.to_string())
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DataLocation {
    pub dir: String,
    pub is_fallback: bool,
    pub mode: String,
    pub status: String,
    pub message: String,
    pub ambiguous: bool,
    pub candidates: Vec<config::Candidate>,
}

#[tauri::command]
pub fn get_data_location(app: tauri::AppHandle) -> DataLocation {
    location_view(config::resolve_location(&exe_dir(), &app_data_dir(&app)))
}

fn location_view(r: config::Resolved) -> DataLocation {
    DataLocation {
        dir: r.dir.to_string_lossy().to_string(),
        is_fallback: r.is_fallback,
        mode: r.mode.as_str().to_string(),
        status: r.status.to_string(),
        message: r.message,
        ambiguous: r.ambiguous,
        candidates: r.candidates,
    }
}

/// 重新检测数据目录：用于断线重连或目录恢复后解除停写。
#[tauri::command]
pub fn reconnect_data_dir(app: tauri::AppHandle) -> DataLocation {
    location_view(config::resolve_location(&exe_dir(), &app_data_dir(&app)))
}

/// 保存数据目录模式偏好。偏好写在应用数据目录，可在读库前定位。
#[tauri::command]
pub fn resolve_data_dir(
    app: tauri::AppHandle,
    mode: String,
    dir: Option<String>,
) -> Result<DataLocation, String> {
    let parsed = config::DataMode::parse(&mode).ok_or_else(|| format!("未知数据目录模式：{mode}"))?;
    let target = dir
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(std::path::PathBuf::from);
    config::write_data_preference(&app_data_dir(&app), parsed, target.as_deref())?;
    Ok(location_view(config::resolve_location(&exe_dir(), &app_data_dir(&app))))
}

#[tauri::command]
pub fn open_data_dir(app: tauri::AppHandle) -> Result<(), String> {
    let dir = active_data_dir(&app);
    let _ = std::fs::create_dir_all(&dir);
    tauri_plugin_opener::open_path(dir, None::<&str>).map_err(|e| e.to_string())
}

fn main_window(app: &tauri::AppHandle) -> Result<tauri::WebviewWindow, String> {
    app.get_webview_window("main").ok_or_else(|| "主窗口不存在".to_string())
}

#[tauri::command]
pub fn minimize_window(app: tauri::AppHandle) -> Result<(), String> {
    main_window(&app)?.minimize().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn toggle_maximize_window(app: tauri::AppHandle) -> Result<(), String> {
    let win = main_window(&app)?;
    let result = if win.is_maximized().unwrap_or(false) { win.unmaximize() } else { win.maximize() };
    result.map_err(|e| e.to_string())
}

#[tauri::command]
pub fn close_window(app: tauri::AppHandle, state: tauri::State<'_, CloseState>) -> Result<(), String> {
    save_window_state_now(&app);
    state.force.store(true, Ordering::SeqCst);
    main_window(&app)?.close().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn is_maximized(app: tauri::AppHandle) -> bool {
    main_window(&app).map(|w| w.is_maximized().unwrap_or(false)).unwrap_or(false)
}

fn monitor_rect(monitor: &tauri::Monitor) -> window_state::Rect {
    window_state::Rect {
        x: monitor.position().x,
        y: monitor.position().y,
        width: monitor.size().width,
        height: monitor.size().height,
    }
}

pub fn save_window_state_snapshot(app: &tauri::AppHandle) {
    let now = now_millis();
    let last = LAST_WINDOW_SAVE_MS.load(Ordering::Relaxed);
    if last != 0 && now.saturating_sub(last) < 250 { return; }
    LAST_WINDOW_SAVE_MS.store(now, Ordering::Relaxed);
    save_window_state_now(app);
}

pub fn save_window_state_now(app: &tauri::AppHandle) {
    let Ok(win) = main_window(app) else { return; };
    let Ok(position) = win.outer_position() else { return; };
    let Ok(size) = win.outer_size() else { return; };
    let snapshot = window_state::WindowSnapshot {
        x: Some(position.x),
        y: Some(position.y),
        width: size.width,
        height: size.height,
        maximized: win.is_maximized().unwrap_or(false),
    };
    let _ = window_state::save(&active_data_dir(app), &snapshot);
}

#[tauri::command]
pub fn restore_window_state(app: tauri::AppHandle) -> Result<(), String> {
    let win = main_window(&app)?;
    let snapshot = window_state::load(&active_data_dir(&app));
    let monitors = win.available_monitors().unwrap_or_default();
    let current = win.current_monitor().ok().flatten();
    let fallback = current.as_ref()
        .or_else(|| monitors.first())
        .map(monitor_rect)
        .unwrap_or(window_state::Rect {
            x: 0,
            y: 0,
            width: window_state::DEFAULT_WIDTH,
            height: window_state::DEFAULT_HEIGHT,
        });
    let monitor_rects = monitors.iter().map(monitor_rect).collect::<Vec<_>>();
    let adjusted = window_state::clamp_to_visible(&snapshot, &monitor_rects, fallback);
    win.set_size(tauri::PhysicalSize::new(adjusted.width, adjusted.height)).map_err(|e| e.to_string())?;
    if let (Some(x), Some(y)) = (adjusted.x, adjusted.y) {
        win.set_position(tauri::PhysicalPosition::new(x, y)).map_err(|e| e.to_string())?;
    }
    if adjusted.maximized { win.maximize().map_err(|e| e.to_string())?; }
    Ok(())
}

/// 启动看门狗状态：前端脚本是否开始、主窗口是否已经请求显示。
#[derive(Default)]
pub struct BootState {
    pub started: AtomicBool,
    pub shown: AtomicBool,
}

/// 关闭分派：原生关闭事件先交给前端确认，确认后才允许真正关闭。
#[derive(Default)]
pub struct CloseState {
    pub force: AtomicBool,
}

/// 托盘可用性/可见性；无托盘时禁止隐藏最后入口。
#[derive(Default)]
pub struct TrayState {
    pub available: AtomicBool,
    pub visible: AtomicBool,
}

/// 全局快速收藏快捷键注册状态。
#[derive(Default)]
pub struct GlobalShortcutState {
    pub registered: AtomicBool,
}

#[tauri::command]
pub fn focus_main_window_cmd(app: tauri::AppHandle) -> Result<(), String> {
    focus_main_window(&app)
}

pub fn focus_main_window(app: &tauri::AppHandle) -> Result<(), String> {
    let win = main_window(app)?;
    let _ = win.unminimize();
    win.show().map_err(|e| e.to_string())?;
    win.set_focus().map_err(|e| e.to_string())
}

fn tray_menu_item(app: &tauri::AppHandle, id: &str, text: &str) -> Result<MenuItem<tauri::Wry>, String> {
    MenuItem::with_id(app, id, text, true, None::<&str>).map_err(|e| e.to_string())
}

fn build_tray_menu(app: &tauri::AppHandle) -> Result<Menu<tauri::Wry>, String> {
    let menu = Menu::new(app).map_err(|e| e.to_string())?;
    let open = tray_menu_item(app, "open", "打开归集")?;
    let quick_add = tray_menu_item(app, "quick-add", "快速收藏")?;
    let clipboard = tray_menu_item(app, "clipboard-add", "从剪贴板收藏")?;
    let sep1 = PredefinedMenuItem::separator(app).map_err(|e| e.to_string())?;
    let starred = Submenu::with_id(app, "starred", "星标收藏", true).map_err(|e| e.to_string())?;
    let recent = Submenu::with_id(app, "recent", "最近访问", true).map_err(|e| e.to_string())?;
    let sep2 = PredefinedMenuItem::separator(app).map_err(|e| e.to_string())?;
    let check_all = tray_menu_item(app, "check-all", "检测全部")?;
    let settings_item = tray_menu_item(app, "settings", "设置")?;
    let quit = tray_menu_item(app, "quit", "彻底退出")?;

    let library = data::read_library(&active_data_dir(app)).unwrap_or_default();
    let mut starred_sites: Vec<_> = library.sites.iter().filter(|s| s.activity.starred).collect();
    starred_sites.sort_by(|a, b| b.activity.updated_at.as_deref().unwrap_or("").cmp(a.activity.updated_at.as_deref().unwrap_or("")));
    for site in starred_sites.into_iter().take(10) {
        let item = tray_menu_item(app, &format!("open-site:{}", site.id), &site.name)?;
        starred.append(&item).map_err(|e| e.to_string())?;
    }
    if starred.items().map(|items| items.is_empty()).unwrap_or(true) {
        let empty = MenuItem::with_id(app, "starred-empty", "暂无星标", false, None::<&str>).map_err(|e| e.to_string())?;
        starred.append(&empty).map_err(|e| e.to_string())?;
    }

    let mut recent_sites: Vec<_> = library.sites.iter().filter(|s| s.activity.last_visit.is_some()).collect();
    recent_sites.sort_by(|a, b| b.activity.last_visit.as_deref().unwrap_or("").cmp(a.activity.last_visit.as_deref().unwrap_or("")));
    for site in recent_sites.into_iter().take(10) {
        let item = tray_menu_item(app, &format!("open-site:{}", site.id), &site.name)?;
        recent.append(&item).map_err(|e| e.to_string())?;
    }
    if recent.items().map(|items| items.is_empty()).unwrap_or(true) {
        let empty = MenuItem::with_id(app, "recent-empty", "暂无访问记录", false, None::<&str>).map_err(|e| e.to_string())?;
        recent.append(&empty).map_err(|e| e.to_string())?;
    }

    for item in [&open as &dyn tauri::menu::IsMenuItem<tauri::Wry>, &quick_add, &clipboard, &sep1, &starred, &recent, &sep2, &check_all] {
        menu.append(item).map_err(|e| e.to_string())?;
    }
    if let Some(label) = crate::browser::tray_label(app) {
        let status = MenuItem::with_id(app, "browser-state", label, false, None::<&str>).map_err(|e| e.to_string())?;
        menu.append(&status).map_err(|e| e.to_string())?;
    }
    menu.append(&settings_item).map_err(|e| e.to_string())?;
    let sep3 = PredefinedMenuItem::separator(app).map_err(|e| e.to_string())?;
    menu.append(&sep3).map_err(|e| e.to_string())?;
    menu.append(&quit).map_err(|e| e.to_string())?;
    Ok(menu)
}

pub fn setup_tray(app: &tauri::App) -> Result<(), String> {
    let icon = app.default_window_icon().cloned().ok_or_else(|| "应用图标不可用".to_string())?;
    let menu = build_tray_menu(app.handle())?;
    let tray = TrayIconBuilder::with_id("main")
        .icon(icon)
        .tooltip("归集")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| {
            let id = event.id().as_ref().to_string();
            let payload = if let Some(site_id) = id.strip_prefix("open-site:") {
                serde_json::json!({ "action": "open-site", "id": site_id })
            } else {
                serde_json::json!({ "action": id })
            };
            let _ = app.emit("tray-action", payload);
        })
        .on_tray_icon_event(|tray, event| {
            if matches!(event, TrayIconEvent::Click {
                button: MouseButton::Left, button_state: MouseButtonState::Up, ..
            }) {
                let _ = focus_main_window(tray.app_handle());
            }
        })
        .build(app)
        .map_err(|e| e.to_string())?;
    let settings = settings::load_settings(&active_data_dir(app.handle()));
    tray.set_visible(settings.tray_enabled).map_err(|e| e.to_string())?;
    let state = app.handle().state::<TrayState>();
    state.available.store(true, Ordering::SeqCst);
    state.visible.store(settings.tray_enabled, Ordering::SeqCst);
    Ok(())
}

#[tauri::command]
pub fn refresh_tray_menu(app: tauri::AppHandle) -> Result<(), String> {
    let tray = app.tray_by_id("main").ok_or_else(|| "托盘不可用".to_string())?;
    let menu = build_tray_menu(&app)?;
    tray.set_menu(Some(menu)).map_err(|e| e.to_string())?;
    let settings = settings::load_settings(&active_data_dir(&app));
    tray.set_visible(settings.tray_enabled).map_err(|e| e.to_string())?;
    let state = app.state::<TrayState>();
    state.available.store(true, Ordering::SeqCst);
    state.visible.store(settings.tray_enabled, Ordering::SeqCst);
    Ok(())
}

#[tauri::command]
pub fn browser_settings(window: tauri::WebviewWindow, state: tauri::State<'_, crate::browser::State>) -> Result<serde_json::Value, String> {
    if window.label() != "main" { return Err("仅主窗口可访问".into()); }
    crate::browser::settings(&state)
}

#[tauri::command]
pub fn configure_browser(
    window: tauri::WebviewWindow, app: tauri::AppHandle,
    state: tauri::State<'_, crate::browser::State>,
    enabled: bool, port: u16, rotate: bool,
) -> Result<serde_json::Value, String> {
    if window.label() != "main" { return Err("仅主窗口可访问".into()); }
    crate::browser::configure(app, &state, enabled, port, rotate)
}

#[tauri::command]
pub fn is_tray_available(app: tauri::AppHandle) -> bool {
    app.state::<TrayState>().available.load(Ordering::SeqCst)
}

#[tauri::command]
pub fn hide_main_window(app: tauri::AppHandle) -> Result<(), String> {
    let state = app.state::<TrayState>();
    if !state.available.load(Ordering::SeqCst) || !state.visible.load(Ordering::SeqCst) {
        return Err("托盘不可用，不能隐藏主窗口".to_string());
    }
    main_window(&app)?.hide().map_err(|e| e.to_string())
}

pub fn open_quick_add_window(app: &tauri::AppHandle, clipboard: bool) -> Result<(), String> {
    if let Some(win) = app.get_webview_window("quick-add") {
        let _ = win.show();
        let _ = win.set_focus();
        return Ok(());
    }
    let query = if clipboard { "index.html?quick=1&clipboard=1" } else { "index.html?quick=1" };
    let win = WebviewWindowBuilder::new(app, "quick-add", WebviewUrl::App(query.into()))
        .title("快速收藏")
        .inner_size(480.0, 640.0)
        .min_inner_size(360.0, 480.0)
        .resizable(true)
        .decorations(true)
        .visible(false)
        .build()
        .map_err(|e| e.to_string())?;
    win.show().map_err(|e| e.to_string())?;
    win.set_focus().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn open_quick_add(app: tauri::AppHandle, clipboard: Option<bool>) -> Result<(), String> {
    open_quick_add_window(&app, clipboard.unwrap_or(false))
}

#[tauri::command]
pub fn close_quick_add(app: tauri::AppHandle) -> Result<(), String> {
    if let Some(win) = app.get_webview_window("quick-add") {
        win.close().map_err(|e| e.to_string())?;
    }
    Ok(())
}

fn register_global_shortcut(app: &tauri::AppHandle, shortcut: &str) -> Result<(), String> {
    app.global_shortcut()
        .on_shortcut(shortcut, |app, _shortcut, event| {
            if event.state == ShortcutState::Pressed {
                let _ = open_quick_add_window(app, false);
            }
        })
        .map_err(|e| e.to_string())
}

pub fn setup_global_shortcut(app: &tauri::App) -> Result<(), String> {
    let settings = settings::load_settings(&active_data_dir(app.handle()));
    if !settings.quick_add_enabled {
        return Ok(());
    }
    match register_global_shortcut(app.handle(), &settings.quick_add_shortcut) {
        Ok(()) => {
            app.handle().state::<GlobalShortcutState>().registered.store(true, Ordering::SeqCst);
            Ok(())
        }
        Err(e) => {
            app.handle().state::<GlobalShortcutState>().registered.store(false, Ordering::SeqCst);
            let _ = app.handle().emit("global-shortcut-error", e.clone());
            Err(e)
        }
    }
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GlobalShortcutResult {
    pub ok: bool,
    pub error: Option<String>,
}

#[tauri::command]
pub fn set_global_shortcut(app: tauri::AppHandle, enabled: bool, shortcut: String) -> GlobalShortcutResult {
    let _ = app.global_shortcut().unregister_all();
    app.state::<GlobalShortcutState>().registered.store(false, Ordering::SeqCst);
    if !enabled {
        return GlobalShortcutResult { ok: true, error: None };
    }
    match register_global_shortcut(&app, &shortcut) {
        Ok(()) => {
            app.state::<GlobalShortcutState>().registered.store(true, Ordering::SeqCst);
            GlobalShortcutResult { ok: true, error: None }
        }
        Err(e) => {
            let _ = app.emit("global-shortcut-error", e.clone());
            GlobalShortcutResult { ok: false, error: Some(e) }
        }
    }
}

#[tauri::command]
pub fn is_global_shortcut_registered(app: tauri::AppHandle) -> bool {
    app.state::<GlobalShortcutState>().registered.load(Ordering::SeqCst)
}

#[tauri::command]
pub fn set_autostart(app: tauri::AppHandle, enabled: bool) -> Result<(), String> {
    let manager = app.autolaunch();
    if enabled { manager.enable() } else { manager.disable() }.map_err(|e| e.to_string())
}

#[tauri::command]
pub fn is_autostart_enabled(app: tauri::AppHandle) -> bool {
    app.autolaunch().is_enabled().unwrap_or(false)
}

pub fn reveal_main_window(app: &tauri::AppHandle, state: &BootState) -> Result<(), String> {
    // 幂等：前端首帧、原生 5 秒看门狗和用户重试都可能调用。
    if state.shown.swap(true, Ordering::SeqCst) {
        return Ok(());
    }
    let win = main_window(app)?;
    let settings = settings::load_settings(&active_data_dir(app));
    let tray = app.state::<TrayState>();
    if settings.start_hidden && tray.available.load(Ordering::SeqCst) && tray.visible.load(Ordering::SeqCst) {
        return Ok(());
    }
    // 用户已经最小化时不要强行恢复；窗口可见时也不要抢焦点。
    if win.is_minimized().unwrap_or(false) {
        return Ok(());
    }
    if !win.is_visible().unwrap_or(false) {
        win.show().map_err(|e| e.to_string())?;
        win.set_focus().map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
pub fn mark_boot_started(state: tauri::State<'_, BootState>) {
    state.started.store(true, Ordering::SeqCst);
}

#[tauri::command]
pub fn show_main_window(app: tauri::AppHandle, state: tauri::State<'_, BootState>) -> Result<(), String> {
    reveal_main_window(&app, &state)
}

#[tauri::command]
pub fn exit_app(app: tauri::AppHandle, state: tauri::State<'_, CloseState>) {
    save_window_state_now(&app);
    // 明确退出：先释放全局快捷键与托盘，再退出进程
    let _ = app.global_shortcut().unregister_all();
    if let Some(tray) = app.tray_by_id("main") {
        let _ = tray.set_visible(false);
    }
    state.force.store(true, Ordering::SeqCst);
    app.exit(0);
}

#[tauri::command]
pub fn set_data_dir(app: tauri::AppHandle, path: String) -> Result<DataLocation, String> {
    let target = std::path::PathBuf::from(&path);
    config::write_data_preference(&app_data_dir(&app), config::DataMode::Custom, Some(&target))?;
    Ok(location_view(config::resolve_location(&exe_dir(), &app_data_dir(&app))))
}

#[tauri::command]
pub fn clear_data_dir(app: tauri::AppHandle) -> Result<DataLocation, String> {
    config::clear_data_override(&app_data_dir(&app))?;
    Ok(location_view(config::resolve_location(&exe_dir(), &app_data_dir(&app))))
}

#[tauri::command]
pub fn get_settings(app: tauri::AppHandle) -> settings::Settings {
    settings::load_settings(&active_data_dir(&app))
}

#[tauri::command]
pub fn set_settings(app: tauri::AppHandle, settings: settings::Settings) -> Result<(), String> {
    settings::save_settings(&active_data_dir(&app), &settings)
}


#[derive(serde::Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ImportRow {
    id: String,
    source: String,
    source_line: Option<usize>,
    name: String,
    url: String,
    category: String,
    tags: Vec<String>,
    note: String,
    starred: bool,
    valid: bool,
    duplicate: bool,
    conflict: bool,
    error: Option<String>,
}

fn category_path_map(categories: &[data::Category]) -> std::collections::HashMap<String, String> {
    fn walk(cats: &[data::Category], prefix: &str, out: &mut std::collections::HashMap<String, String>) {
        for c in cats {
            let path = if prefix.is_empty() { c.name.clone() } else { format!("{}/{}", prefix, c.name) };
            out.insert(c.id.clone(), path.clone());
            walk(&c.children, &path, out);
        }
    }
    let mut out = std::collections::HashMap::new();
    walk(categories, "", &mut out);
    out
}

fn build_import_rows(source: &str, incoming: &data::AppData, existing: &data::AppData) -> Vec<ImportRow> {
    let paths = category_path_map(&incoming.categories);
    let existing_keys: std::collections::HashSet<String> = existing.sites.iter().map(|s| data::normalize_url(&s.url)).collect();
    let mut seen = std::collections::HashSet::new();
    incoming.sites.iter().map(|s| {
        let valid = url::Url::parse(&s.url)
            .map(|u| matches!(u.scheme(), "http" | "https") && u.has_host())
            .unwrap_or(false);
        let key = data::normalize_url(&s.url);
        let duplicate = valid && !seen.insert(key.clone());
        let conflict = valid && existing_keys.contains(&key);
        let error = if !valid {
            Some("无效网址".to_string())
        } else if duplicate {
            Some("文件内重复".to_string())
        } else if conflict {
            Some("库内已存在".to_string())
        } else {
            None
        };
        ImportRow {
            id: s.id.clone(),
            source: source.to_string(),
            source_line: None,
            name: s.name.clone(),
            url: s.url.clone(),
            category: s.category_id.as_ref().and_then(|id| paths.get(id)).cloned().unwrap_or_default(),
            tags: s.tags.clone(),
            note: s.note.clone(),
            starred: s.activity.starred,
            valid,
            duplicate,
            conflict,
            error,
        }
    }).collect()
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportPreview {
    data: data::AppData,
    added: usize,
    conflicts: usize,
    duplicates: usize,
    invalid: usize,
    source: String,
    target_version: u32,
    rows: Vec<ImportRow>,
}

#[tauri::command]
pub fn preview_import(app: tauri::AppHandle, path: String, format: String, overwrite: bool) -> Result<ImportPreview, String> {
    let mut current = data::read_library(&active_data_dir(&app))?;
    let text = std::fs::read_to_string(path).map_err(|e| e.to_string())?;
    let mut duplicates = 0;
    let mut invalid = 0;
    if format == "json" { data::ensure_supported_version(&text)?; }
    let mut incoming = match format.as_str() {
        "json" => serde_json::from_str::<data::AppData>(&text).map_err(|e| e.to_string())?,
        "md" => {
            let parsed = md::import_from_md(&text);
            invalid = text.lines().filter(|l| l.trim().starts_with(['-', '*', '+'])).count().saturating_sub(parsed.sites.len());
            parsed
        }
        "html" => {
            let parsed = bookmarks_html::parse_bookmarks_html(&text)?;
            duplicates = parsed.duplicates;
            bookmarks_html::to_app_data(&parsed, &current)
        }
        _ => return Err("不支持的格式".into()),
    };
    data::repair_ids(&mut incoming);
    let rows = build_import_rows(&format, &incoming, &current);
    let target_version = current.version;
    let mut seen = std::collections::HashSet::new();
    let existing: std::collections::HashSet<_> = current.sites.iter().map(|s| data::normalize_url(&s.url)).collect();
    let mut conflicts = 0;
    incoming.sites.retain(|s| {
        let valid = url::Url::parse(&s.url).is_ok_and(|u| matches!(u.scheme(), "http" | "https") && u.has_host());
        if !valid { invalid += 1; return format == "json"; }
        let key = data::normalize_url(&s.url);
        if !seen.insert(key.clone()) { duplicates += 1; return overwrite; }
        if existing.contains(&key) { conflicts += 1; }
        true
    });
    if incoming.sites.is_empty() && !(format == "json" && !incoming.recycle_bin.is_empty()) {
        return Err(format!("没有可导入的站点，未修改原库（无效 {invalid} 条）"));
    }
    let data = if overwrite { incoming } else {
        data::merge_into(&mut current, &incoming);
        current
    };
    Ok(ImportPreview { data, added: seen.len() - conflicts, conflicts, duplicates, invalid, source: format, target_version, rows })
}

#[tauri::command]
pub fn export_selected(path: String, sites: Vec<data::Site>) -> Result<(), String> {
    let mut data = data::AppData { sites, ..Default::default() };
    for s in &mut data.sites { s.category_id = None; }
    md::export_md_to_path(&data, std::path::Path::new(&path))
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CsvPreview {
    rows: Vec<csv::CsvRow>,
    headers: Vec<String>,
    source: String,
    target_version: u32,
}

#[tauri::command]
pub fn preview_csv_import(app: tauri::AppHandle, path: String) -> Result<CsvPreview, String> {
    let current = data::read_library(&active_data_dir(&app))?;
    let text = std::fs::read_to_string(path).map_err(|e| e.to_string())?;
    let target_version = current.version;
    let (headers, rows) = csv::parse_csv_with_headers(&text, &current);
    Ok(CsvPreview { rows, headers, source: "csv".into(), target_version })
}

#[tauri::command]
pub fn export_csv_to_file(app: tauri::AppHandle, path: String, sites: Vec<data::Site>, include_visits: bool, include_check: bool) -> Result<(), String> {
    let current = data::read_library(&active_data_dir(&app))?;
    let text = csv::export_csv(&sites, &current.categories, include_visits, include_check);
    std::fs::write(path, text).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn export_json_data_to_file(path: String, data: data::AppData) -> Result<(), String> {
    data::export_json_to_path(&data, std::path::Path::new(&path))
}

#[tauri::command]
pub fn export_html_data_to_file(path: String, data: data::AppData) -> Result<(), String> {
    let html = bookmarks_html::export_bookmarks_html(&data);
    std::fs::write(path, html).map_err(|e| e.to_string())
}
#[cfg(test)]
mod tests {
    use super::{exe_dir, BootState};
    use std::sync::atomic::Ordering;

    #[test]
    fn exe_dir_returns_current_dir() {
        let d = exe_dir();
        assert!(d.is_absolute() || d.as_os_str().is_empty() || d == std::path::Path::new("."));
        // 测试二进制自身所在目录必然存在
        assert!(d.exists() || d == std::path::Path::new("."));
    }

    #[test]
    fn boot_state_starts_hidden_and_unstarted() {
        let state = BootState::default();
        assert!(!state.started.load(Ordering::SeqCst));
        assert!(!state.shown.load(Ordering::SeqCst));
    }

    #[test]
    fn import_rows_distinguish_duplicates_and_keep_ids() {
        use crate::data::{AppData, Site};
        fn site(id: &str, name: &str, url: &str) -> Site {
            Site {
                id: id.into(), name: name.into(), url: url.into(), category_id: None,
                tags: vec![], status: "unknown".into(), last_check: None, note: "".into(),
                favicon_path: None, activity: Default::default(), consecutive_failures: 0,
                check_history: vec![], check_ignored: false,
            }
        }
        let existing = AppData { version: 7, sites: vec![site("e1", "Lib", "https://lib.dev")], ..Default::default() };
        let incoming = AppData {
            version: 1,
            sites: vec![
                site("row_a", "A", "https://a.dev"),
                site("row_b", "B", "https://b.dev"),
                site("row_c", "C", "https://b.dev"),
                site("row_d", "D", "https://lib.dev"),
            ],
            ..Default::default()
        };
        let rows = super::build_import_rows("md", &incoming, &existing);
        assert_eq!(rows[0].id, "row_a");
        assert!(!rows[1].duplicate);
        assert!(rows[2].duplicate);
        assert_eq!(rows[2].error.as_deref(), Some("文件内重复"));
        assert!(rows[3].conflict);
        assert_eq!(rows[3].error.as_deref(), Some("库内已存在"));
        assert_eq!(rows[0].source, "md");
    }

    #[test]
    fn preview_rejects_changed_source_with_same_size() {
        let path = std::env::temp_dir().join(format!("preview-source-{}.csv", std::process::id()));
        let name = path.to_str().unwrap();
        std::fs::write(&path, b"foo").unwrap();
        let stamp = super::DataStamp {
            path: "websites.json".into(), mtime_ms: 0, size: 0, fingerprint: "missing".into(),
            source: Some(super::SourceStamp { path: name.into(), fingerprint: super::fingerprint(b"foo") }),
        };
        assert_eq!(super::checked_source(&stamp, name).unwrap(), "foo");
        std::fs::write(&path, b"bar").unwrap();
        assert!(super::checked_source(&stamp, name).is_err());
        std::fs::remove_file(path).unwrap();
    }

    #[test]
    fn ensure_stamp_rejects_stale_library_before_restore() {
        let dir = std::env::temp_dir().join(format!("ensure-stamp-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        crate::data::save_data(&dir, &crate::data::AppData::default()).unwrap();
        let current = super::data_stamp(&dir);
        assert!(super::ensure_stamp(&dir, &current).is_ok());
        let mut stale = current.clone();
        stale.mtime_ms = current.mtime_ms.saturating_add(1);
        assert!(super::ensure_stamp(&dir, &stale).is_err(), "目标库被快速窗修改后必须拒绝写入");
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn stamp_matches_requires_same_path_and_metadata() {
        use super::DataStamp;
        let a = DataStamp { path: "C:/data/websites.json".into(), mtime_ms: 10, size: 100, fingerprint: "abc".into(), source: None };
        let b = DataStamp { path: "C:/data/websites.json".into(), mtime_ms: 10, size: 100, fingerprint: "abc".into(), source: None };
        let c = DataStamp { path: "C:/data/websites.json".into(), mtime_ms: 11, size: 100, fingerprint: "abc".into(), source: None };
        let d = DataStamp { path: "C:/other/websites.json".into(), mtime_ms: 10, size: 100, fingerprint: "abc".into(), source: None };
        assert!(super::stamp_matches(&a, &b));
        let changed = DataStamp { fingerprint: "def".into(), ..b.clone() };
        assert!(!super::stamp_matches(&a, &changed));
        assert!(!super::stamp_matches(&a, &c));
        assert!(!super::stamp_matches(&a, &d));
    }

    #[test]
    fn apply_action_adds_updates_and_deletes_sites() {
        use super::ActionRequest;
        use crate::data::AppData;
        let mut data = AppData::default();
        super::apply_action(&mut data, ActionRequest::AddSite {
            name: "A".into(), url: "https://a.dev".into(), category_id: None,
            tags: vec!["t".into()], note: "".into(), starred: false, favicon_path: None,
        }).unwrap();
        assert_eq!(data.sites.len(), 1);
        let id = data.sites[0].id.clone();
        super::apply_action(&mut data, ActionRequest::UpdateSite {
            id: id.clone(), name: Some("B".into()), url: None, category_id: None,
            tags: None, note: Some("n".into()), starred: Some(true), favicon_path: None,
        }).unwrap();
        assert_eq!(data.sites[0].name, "B");
        assert!(data.sites[0].activity.starred);
        super::apply_action(&mut data, ActionRequest::DeleteSites { ids: vec![id] }).unwrap();
        assert!(data.sites.is_empty());
        assert_eq!(data.recycle_bin.len(), 1);
    }
}
