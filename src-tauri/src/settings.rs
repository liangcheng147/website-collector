use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct ViewState {
    #[serde(default = "default_view_kind")] pub kind: String,
    #[serde(default)] pub id: Option<String>,
}

fn default_view_kind() -> String { "all".into() }

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Settings {
    #[serde(default)] pub theme: String,
    #[serde(default = "default_palette")] pub palette: String,
    #[serde(default)] pub zoom: u32,
    #[serde(default)] pub sidebar_collapsed: Vec<String>,
    #[serde(default)] pub collapsed_categories: Vec<String>,
    #[serde(default = "default_true")] pub auto_check_update: bool,
    #[serde(default = "default_true")] pub auto_fetch_favicon: bool,
    #[serde(default = "default_true")] pub restore_last_view: bool,
    #[serde(default)] pub last_view: ViewState,
    #[serde(default = "default_true")] pub show_site_icons: bool,
    #[serde(default = "default_true")] pub simplify_url: bool,
    #[serde(default = "default_true")] pub show_star_column: bool,
    #[serde(default = "default_true")] pub star_first: bool,
    #[serde(default = "default_true")] pub show_category_counts: bool,
    #[serde(default = "default_true")] pub hide_zero_counts: bool,
    #[serde(default = "default_true")] pub auto_title: bool,
    #[serde(default = "default_true")] pub clipboard_prompt: bool,
    #[serde(default = "default_true")] pub inherit_category: bool,
    #[serde(default = "default_true")] pub duplicate_warning: bool,
    #[serde(default = "default_true")] pub recent_search: bool,
    #[serde(default = "default_true")] pub single_delete_undo: bool,
    #[serde(default = "default_true")] pub batch_confirm: bool,
    #[serde(default = "default_history_limit")] pub check_history_limit: u32,
    #[serde(default)] pub quick_add_enabled: bool,
    #[serde(default = "default_quick_add_shortcut")] pub quick_add_shortcut: String,
    #[serde(default = "default_close_action")] pub close_action: String,
    #[serde(default)] pub auto_start: bool,
    #[serde(default)] pub start_hidden: bool,
    #[serde(default)] pub tray_enabled: bool,
    #[serde(default = "backup_limit")] pub backup_limit: usize,
    /// 自动备份频率：daily / weekly / monthly；默认每日首次有效修改前备份。
    #[serde(default = "backup_frequency")] pub backup_frequency: String,
    #[serde(default = "default_true")] pub record_visits: bool,
    #[serde(default)] pub stale_only: bool,
    #[serde(default)] pub auto_check: bool,
    /// 自动检查间隔（分钟）；0 表示不调度。
    #[serde(default)] pub check_interval: u32,
    /// 默认检查范围：all / category / tag / selected。
    #[serde(default = "default_check_scope")] pub check_scope: String,
    /// 失败后的额外重试次数。
    #[serde(default = "default_retry_count")] pub retry_count: u32,
    /// 并发检测上限。
    #[serde(default = "default_concurrency")] pub concurrency: u32,
}

fn backup_limit() -> usize { crate::data::MAX_BACKUPS }
fn backup_frequency() -> String { "daily".into() }
fn default_palette() -> String { "graphite".into() }

fn default_true() -> bool { true }
fn default_check_scope() -> String { "all".into() }
fn default_retry_count() -> u32 { 1 }
fn default_concurrency() -> u32 { 3 }
fn default_history_limit() -> u32 { 5 }
fn default_quick_add_shortcut() -> String { "Ctrl+Alt+N".into() }
fn default_close_action() -> String { "exit".into() }

impl Settings {
    pub fn defaults() -> Self {
        Settings {
            theme: "system".into(),
            palette: default_palette(),
            zoom: 100,
            sidebar_collapsed: vec!["访问与添加".into()],
            collapsed_categories: vec![],
            auto_check_update: true,
            auto_fetch_favicon: true,
            restore_last_view: true,
            last_view: ViewState::default(),
            show_site_icons: true,
            simplify_url: true,
            show_star_column: true,
            star_first: true,
            show_category_counts: true,
            hide_zero_counts: true,
            auto_title: true,
            clipboard_prompt: true,
            inherit_category: true,
            duplicate_warning: true,
            recent_search: true,
            single_delete_undo: true,
            batch_confirm: true,
            check_history_limit: default_history_limit(),
            quick_add_enabled: false,
            quick_add_shortcut: default_quick_add_shortcut(),
            close_action: default_close_action(),
            auto_start: false,
            start_hidden: false,
            tray_enabled: false,
            backup_limit: backup_limit(), backup_frequency: backup_frequency(), record_visits: true, stale_only: false,
            auto_check: false,
            check_interval: 0,
            check_scope: default_check_scope(),
            retry_count: default_retry_count(),
            concurrency: default_concurrency(),
        }
    }
}

pub fn settings_file_path(data_dir: &Path) -> PathBuf {
    data_dir.join("settings.json")
}

/// 旧版本 11 套色板 ID → 当前八套主题；未知值回退 graphite。
pub fn normalize_palette(id: &str) -> String {
    let trimmed = id.trim();
    match trimmed {
        "graphite" | "harbor" | "paper" | "iris" | "ink" | "steel" | "moss" | "blueprint" => {
            return trimmed.to_string()
        }
        _ => {}
    }
    match trimmed.to_ascii_lowercase().as_str() {
        "teal" | "slate" => "graphite".into(),
        "ocean" | "sky" | "indigo" => "harbor".into(),
        "amber" | "stone" | "emerald" => "paper".into(),
        "violet" | "rose" | "plum" => "iris".into(),
        _ => "graphite".into(),
    }
}

/// 检测范围合法值；旧库缺省/未知值回退到 all，新增 stale（长期未检测）原样保留。
/// 自动备份频率合法值；未知值回退 daily。
pub fn normalize_backup_frequency(value: &str) -> String {
    match value.trim() {
        "weekly" => "weekly".into(),
        "monthly" => "monthly".into(),
        _ => "daily".into(),
    }
}

pub fn normalize_check_scope(scope: &str) -> String {
    match scope.trim() {
        "all" | "category" | "tag" | "selected" | "stale" => scope.trim().to_string(),
        _ => "all".into(),
    }
}

fn normalize_view_kind(kind: &str) -> String {
    match kind.trim() {
        "all" | "category" | "dead" | "tag" | "recycle" | "stars" | "recent" | "frequent" | "new" | "idle" => kind.trim().to_string(),
        _ => "all".into(),
    }
}

fn normalize_view(view: &mut ViewState) {
    view.kind = normalize_view_kind(&view.kind);
    if view.kind == "category" && view.id.as_deref() == Some("") {
        view.id = None;
    }
}

fn normalize_history_limit(value: u32) -> u32 {
    value.clamp(1, 20)
}

fn normalize_quick_add_shortcut(value: &str) -> String {
    let trimmed = value.trim();
    if trimmed.is_empty() { default_quick_add_shortcut() } else { trimmed.to_string() }
}

fn normalize_close_action(value: &str) -> String {
    match value.trim() {
        "exit" | "ask" | "minimize" => value.trim().to_string(),
        _ => default_close_action(),
    }
}

pub fn load_settings(data_dir: &Path) -> Settings {
    let path = settings_file_path(data_dir);
    if !path.exists() { return Settings::defaults(); }
    match fs::read_to_string(&path) {
        Ok(s) => match serde_json::from_str::<Settings>(&s) {
            Ok(mut parsed) => {
                // 旧设置没有 backupLimit 时，升级前实际生效的是 10 份；保留既有偏好，
                // 不把老用户的自动备份上限悄悄改成新默认 30。
                let explicit_limit = serde_json::from_str::<serde_json::Value>(&s)
                    .ok()
                    .and_then(|v| v.get("backupLimit").cloned())
                    .is_some();
                if !explicit_limit {
                    parsed.backup_limit = 10;
                }
                parsed.palette = normalize_palette(&parsed.palette);
                parsed.backup_frequency = normalize_backup_frequency(&parsed.backup_frequency);
                parsed.check_scope = normalize_check_scope(&parsed.check_scope);
                parsed.check_history_limit = normalize_history_limit(parsed.check_history_limit);
                parsed.quick_add_shortcut = normalize_quick_add_shortcut(&parsed.quick_add_shortcut);
                parsed.close_action = normalize_close_action(&parsed.close_action);
                normalize_view(&mut parsed.last_view);
                parsed
            }
            Err(_) => {
                let _ = fs::copy(&path, path.with_extension("json.bak"));
                Settings::defaults()
            }
        },
        Err(_) => Settings::defaults(),
    }
}

pub fn save_settings(data_dir: &Path, s: &Settings) -> Result<(), String> {
    let path = settings_file_path(data_dir);
    if let Some(parent) = path.parent() { fs::create_dir_all(parent).map_err(|e| e.to_string())?; }
    let mut normalized = s.clone();
    normalized.palette = normalize_palette(&normalized.palette);
    normalized.check_scope = normalize_check_scope(&normalized.check_scope);
    normalized.backup_frequency = normalize_backup_frequency(&normalized.backup_frequency);
    normalized.check_history_limit = normalize_history_limit(normalized.check_history_limit);
    normalized.quick_add_shortcut = normalize_quick_add_shortcut(&normalized.quick_add_shortcut);
    normalized.close_action = normalize_close_action(&normalized.close_action);
    normalize_view(&mut normalized.last_view);
    let json = serde_json::to_string_pretty(&normalized).map_err(|e| e.to_string())?;
    fs::write(&path, json).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tmp_dir(label: &str) -> std::path::PathBuf {
        let d = std::env::temp_dir().join(format!("settings_test_{}_{}", std::process::id(), label));
        let _ = fs::remove_dir_all(&d);
        fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn legacy_settings_without_backup_limit_keep_effective_ten() {
        let d = tmp_dir("legacy_limit");
        fs::write(settings_file_path(&d), r#"{"theme":"dark"}"#).unwrap();
        let s = load_settings(&d);
        assert_eq!(s.backup_limit, 10, "旧设置缺省时应保留升级前的 10 份");
        assert_eq!(s.backup_frequency, "daily");
        let _ = fs::remove_dir_all(&d);
    }

    #[test]
    fn new_settings_default_to_thirty_auto_backups() {
        let d = tmp_dir("new_limit");
        let s = Settings::defaults();
        assert_eq!(s.backup_limit, 30);
        assert_eq!(s.backup_frequency, "daily");
        fs::write(
            settings_file_path(&d),
            r#"{"theme":"dark","backupLimit":7,"backupFrequency":"weekly"}"#,
        )
        .unwrap();
        let parsed = load_settings(&d);
        assert_eq!(parsed.backup_limit, 7, "用户明确的自定义数量必须保留");
        assert_eq!(parsed.backup_frequency, "weekly");
        let _ = fs::remove_dir_all(&d);
    }

    #[test]
    fn missing_returns_defaults() {
        let s = load_settings(&tmp_dir("missing"));
        assert_eq!(s.theme, "system");
        assert_eq!(s.zoom, 100);
    }

    #[test]
    fn save_then_load_roundtrip() {
        let d = tmp_dir("roundtrip");
        let s = Settings { theme: "dark".into(), zoom: 130, ..Settings::defaults() };
        save_settings(&d, &s).unwrap();
        assert_eq!(load_settings(&d).theme, "dark");
        assert_eq!(load_settings(&d).zoom, 130);
        let _ = fs::remove_dir_all(&d);
    }

    #[test]
    fn corrupt_returns_defaults_and_backs_up() {
        let d = tmp_dir("corrupt");
        fs::write(settings_file_path(&d), "{ bad").unwrap();
        assert_eq!(load_settings(&d).zoom, 100);
        assert!(settings_file_path(&d).with_extension("json.bak").exists());
        let _ = fs::remove_dir_all(&d);
    }

    #[test]
    fn sidebar_collapsed_roundtrip() {
        let d = tmp_dir("collapsed");
        assert_eq!(load_settings(&d).sidebar_collapsed, vec!["访问与添加".to_string()]);
        let mut s = Settings::defaults();
        s.sidebar_collapsed.clear();
        save_settings(&d, &s).unwrap();
        assert!(load_settings(&d).sidebar_collapsed.is_empty());
        s.sidebar_collapsed = vec!["分类".into(), "系统".into()];
        save_settings(&d, &s).unwrap();
        let loaded = load_settings(&d);
        assert_eq!(loaded.sidebar_collapsed, vec!["分类".to_string(), "系统".to_string()]);
        let _ = fs::remove_dir_all(&d);
    }

    #[test]
    fn missing_sidebar_collapsed_defaults_empty() {
        let d = tmp_dir("collapsed_missing");
        fs::write(settings_file_path(&d), r#"{"theme":"dark","zoom":110}"#).unwrap();
        let s = load_settings(&d);
        assert!(s.sidebar_collapsed.is_empty());
        assert_eq!(s.theme, "dark");
        let _ = fs::remove_dir_all(&d);
    }

    #[test]
    fn missing_collapsed_categories_defaults_empty() {
        let d = tmp_dir("collapsed_cats_missing");
        fs::write(settings_file_path(&d), r#"{"theme":"system","zoom":100}"#).unwrap();
        let s = load_settings(&d);
        assert!(s.collapsed_categories.is_empty());
        let _ = fs::remove_dir_all(&d);
    }

    #[test]
    fn collapsed_categories_roundtrip() {
        let d = tmp_dir("collapsed_cats_roundtrip");
        let mut s = Settings::defaults();
        s.collapsed_categories = vec!["c1".into(), "c2".into()];
        save_settings(&d, &s).unwrap();
        let loaded = load_settings(&d);
        assert_eq!(loaded.collapsed_categories, vec!["c1".to_string(), "c2".to_string()]);
        let _ = fs::remove_dir_all(&d);
    }

    #[test]
    fn palette_roundtrip() {
        let d = tmp_dir("palette_roundtrip");
        let mut s = Settings::defaults();
        s.palette = "harbor".into();
        save_settings(&d, &s).unwrap();
        assert_eq!(load_settings(&d).palette, "harbor");
        let _ = fs::remove_dir_all(&d);
    }

    #[test]
    fn missing_palette_defaults_graphite() {
        let d = tmp_dir("palette_missing");
        fs::write(settings_file_path(&d), r#"{"theme":"dark","zoom":110}"#).unwrap();
        assert_eq!(load_settings(&d).palette, "graphite");
        assert_eq!(Settings::defaults().palette, "graphite");
        let _ = fs::remove_dir_all(&d);
    }

    #[test]
    fn legacy_palette_ids_map_to_themes() {
        for id in ["teal", "slate"] {
            assert_eq!(normalize_palette(id), "graphite");
        }
        for id in ["ocean", "sky", "indigo"] {
            assert_eq!(normalize_palette(id), "harbor");
        }
        for id in ["emerald", "amber", "stone"] {
            assert_eq!(normalize_palette(id), "paper");
        }
        for id in ["violet", "rose", "plum"] {
            assert_eq!(normalize_palette(id), "iris");
        }
        // 新 ID 原样保留，空白与大小写容错，未知值回退默认主题
        for id in ["graphite", "harbor", "paper", "iris"] {
            assert_eq!(normalize_palette(id), id);
        }
        // 八主题新增 ID 也必须原样保留，否则保存后下次启动会退回 graphite
        for id in ["ink", "steel", "moss", "blueprint"] {
            assert_eq!(normalize_palette(id), id);
        }
        assert_eq!(normalize_palette("  paper  "), "paper");
        assert_eq!(normalize_palette("OCEAN"), "harbor");
        assert_eq!(normalize_palette("nope"), "graphite");
        assert_eq!(normalize_palette(""), "graphite");
    }

    #[test]
    fn new_palette_ids_roundtrip() {
        for id in ["ink", "steel", "moss", "blueprint"] {
            let d = tmp_dir("new_palette_roundtrip");
            let mut s = Settings::defaults();
            s.palette = id.into();
            save_settings(&d, &s).unwrap();
            assert_eq!(load_settings(&d).palette, id, "主题 {id} 保存后未保留");
            let _ = fs::remove_dir_all(&d);
        }
    }

    #[test]
    fn load_normalizes_legacy_and_unknown_palette() {
        let d = tmp_dir("palette_load_normalize");
        fs::write(settings_file_path(&d), r#"{"theme":"dark","palette":"stone","zoom":110}"#).unwrap();
        assert_eq!(load_settings(&d).palette, "paper");
        fs::write(settings_file_path(&d), r#"{"theme":"dark","palette":"nope","zoom":110}"#).unwrap();
        assert_eq!(load_settings(&d).palette, "graphite");
        let _ = fs::remove_dir_all(&d);
    }

    #[test]
    fn save_normalizes_palette_before_writing() {
        let d = tmp_dir("palette_save_normalize");
        let mut s = Settings::defaults();
        s.palette = "rose".into();
        save_settings(&d, &s).unwrap();
        let raw = fs::read_to_string(settings_file_path(&d)).unwrap();
        assert!(raw.contains("\"palette\": \"iris\""), "unexpected settings: {}", raw);
        assert_eq!(load_settings(&d).palette, "iris");
        s.palette = "unknown-legacy".into();
        save_settings(&d, &s).unwrap();
        assert_eq!(load_settings(&d).palette, "graphite");
        let _ = fs::remove_dir_all(&d);
    }

    #[test]
    fn missing_auto_check_update_defaults_true() {
        let d = tmp_dir("auto_check_missing");
        fs::write(settings_file_path(&d), r#"{"theme":"dark","zoom":110}"#).unwrap();
        let s = load_settings(&d);
        assert!(s.auto_check_update);
        let _ = fs::remove_dir_all(&d);
    }

    #[test]
    fn auto_check_update_roundtrip() {
        let d = tmp_dir("auto_check_roundtrip");
        let mut s = Settings::defaults();
        s.auto_check_update = false;
        save_settings(&d, &s).unwrap();
        assert!(!load_settings(&d).auto_check_update);
        let _ = fs::remove_dir_all(&d);
    }

    #[test]
    fn missing_auto_fetch_favicon_defaults_true() {
        let d = tmp_dir("auto_favicon_missing");
        fs::write(settings_file_path(&d), r#"{"theme":"dark","zoom":110}"#).unwrap();
        assert!(load_settings(&d).auto_fetch_favicon);
        let _ = fs::remove_dir_all(&d);
    }

    #[test]
    fn auto_fetch_favicon_roundtrip() {
        let d = tmp_dir("auto_favicon_roundtrip");
        let mut s = Settings::defaults();
        s.auto_fetch_favicon = false;
        save_settings(&d, &s).unwrap();
        assert!(!load_settings(&d).auto_fetch_favicon);
        let _ = fs::remove_dir_all(&d);
    }

    #[test]
    fn missing_check_fields_use_conservative_defaults() {
        let d = tmp_dir("check_fields_missing");
        fs::write(settings_file_path(&d), r#"{"theme":"dark","zoom":110}"#).unwrap();
        let s = load_settings(&d);
        assert!(!s.auto_check);
        assert_eq!(s.check_interval, 0);
        assert_eq!(s.check_scope, "all");
        assert_eq!(s.retry_count, 1);
        assert_eq!(s.concurrency, 3);
        let _ = fs::remove_dir_all(&d);
    }

    #[test]
    fn check_policy_roundtrip() {
        let d = tmp_dir("check_policy_roundtrip");
        let mut s = Settings::defaults();
        s.auto_check = true;
        s.check_interval = 30;
        s.check_scope = "category".into();
        s.retry_count = 3;
        s.concurrency = 8;
        save_settings(&d, &s).unwrap();
        let loaded = load_settings(&d);
        assert!(loaded.auto_check);
        assert_eq!(loaded.check_interval, 30);
        assert_eq!(loaded.check_scope, "category");
        assert_eq!(loaded.retry_count, 3);
        assert_eq!(loaded.concurrency, 8);
        let _ = fs::remove_dir_all(&d);
    }

    #[test]
    fn missing_list_and_window_prefs_use_defaults() {
        let d = tmp_dir("list_window_prefs_missing");
        fs::write(settings_file_path(&d), r#"{"theme":"dark","zoom":110}"#).unwrap();
        let s = load_settings(&d);
        assert!(s.restore_last_view);
        assert_eq!(s.last_view.kind, "all");
        assert!(s.show_site_icons);
        assert!(s.simplify_url);
        assert!(s.show_star_column);
        assert!(s.star_first);
        assert!(s.show_category_counts);
        assert!(s.hide_zero_counts);
        let _ = fs::remove_dir_all(&d);
    }

    #[test]
    fn list_and_window_prefs_roundtrip() {
        let d = tmp_dir("list_window_prefs_roundtrip");
        let mut s = Settings::defaults();
        s.restore_last_view = false;
        s.last_view = ViewState { kind: "category".into(), id: Some("c1".into()) };
        s.show_site_icons = false;
        s.simplify_url = false;
        s.show_star_column = false;
        s.star_first = false;
        s.show_category_counts = false;
        s.hide_zero_counts = false;
        save_settings(&d, &s).unwrap();
        let loaded = load_settings(&d);
        assert!(!loaded.restore_last_view);
        assert_eq!(loaded.last_view.kind, "category");
        assert_eq!(loaded.last_view.id.as_deref(), Some("c1"));
        assert!(!loaded.show_site_icons);
        assert!(!loaded.simplify_url);
        assert!(!loaded.show_star_column);
        assert!(!loaded.star_first);
        assert!(!loaded.show_category_counts);
        assert!(!loaded.hide_zero_counts);
        let _ = fs::remove_dir_all(&d);
    }

    #[test]
    fn unknown_last_view_kind_falls_back_to_all() {
        let d = tmp_dir("last_view_normalize");
        fs::write(settings_file_path(&d), r#"{"theme":"dark","lastView":{"kind":"bogus","id":"x"}}"#).unwrap();
        let loaded = load_settings(&d);
        assert_eq!(loaded.last_view.kind, "all");
        let _ = fs::remove_dir_all(&d);
    }

    #[test]
    fn missing_favorite_and_history_prefs_use_defaults() {
        let d = tmp_dir("favorite_prefs_missing");
        fs::write(settings_file_path(&d), r#"{"theme":"dark","zoom":110}"#).unwrap();
        let s = load_settings(&d);
        assert!(s.auto_title);
        assert!(s.clipboard_prompt);
        assert!(s.inherit_category);
        assert!(s.duplicate_warning);
        assert!(s.recent_search);
        assert!(s.single_delete_undo);
        assert!(s.batch_confirm);
        assert_eq!(s.check_history_limit, 5);
        let _ = fs::remove_dir_all(&d);
    }

    #[test]
    fn favorite_and_history_prefs_roundtrip_and_clamp() {
        let d = tmp_dir("favorite_prefs_roundtrip");
        let mut s = Settings::defaults();
        s.auto_title = false;
        s.clipboard_prompt = false;
        s.inherit_category = false;
        s.duplicate_warning = false;
        s.recent_search = false;
        s.single_delete_undo = false;
        s.batch_confirm = false;
        s.check_history_limit = 99;
        save_settings(&d, &s).unwrap();
        let loaded = load_settings(&d);
        assert!(!loaded.auto_title);
        assert!(!loaded.clipboard_prompt);
        assert!(!loaded.inherit_category);
        assert!(!loaded.duplicate_warning);
        assert!(!loaded.recent_search);
        assert!(!loaded.single_delete_undo);
        assert!(!loaded.batch_confirm);
        assert_eq!(loaded.check_history_limit, 20);
        let _ = fs::remove_dir_all(&d);
    }

    #[test]
    fn missing_quick_add_prefs_use_defaults() {
        let d = tmp_dir("quick_add_missing");
        fs::write(settings_file_path(&d), r#"{"theme":"dark","zoom":110}"#).unwrap();
        let s = load_settings(&d);
        assert!(!s.quick_add_enabled);
        assert_eq!(s.quick_add_shortcut, "Ctrl+Alt+N");
        let _ = fs::remove_dir_all(&d);
    }

    #[test]
    fn quick_add_prefs_roundtrip_and_trim() {
        let d = tmp_dir("quick_add_roundtrip");
        let mut s = Settings::defaults();
        s.quick_add_enabled = true;
        s.quick_add_shortcut = "  Ctrl+Alt+Q  ".into();
        save_settings(&d, &s).unwrap();
        let loaded = load_settings(&d);
        assert!(loaded.quick_add_enabled);
        assert_eq!(loaded.quick_add_shortcut, "Ctrl+Alt+Q");
        let _ = fs::remove_dir_all(&d);
    }

    #[test]
    fn missing_close_action_defaults_exit() {
        let d = tmp_dir("close_action_missing");
        fs::write(settings_file_path(&d), r#"{"theme":"dark","zoom":110}"#).unwrap();
        assert_eq!(load_settings(&d).close_action, "exit");
        let _ = fs::remove_dir_all(&d);
    }

    #[test]
    fn close_action_roundtrip_and_unknown_fallback() {
        let d = tmp_dir("close_action_roundtrip");
        let mut s = Settings::defaults();
        s.close_action = "ask".into();
        save_settings(&d, &s).unwrap();
        assert_eq!(load_settings(&d).close_action, "ask");
        s.close_action = "bogus".into();
        save_settings(&d, &s).unwrap();
        assert_eq!(load_settings(&d).close_action, "exit");
        let _ = fs::remove_dir_all(&d);
    }

    #[test]
    fn missing_tray_and_autostart_prefs_default_off() {
        let d = tmp_dir("tray_autostart_missing");
        fs::write(settings_file_path(&d), r#"{"theme":"dark","zoom":110}"#).unwrap();
        let s = load_settings(&d);
        assert!(!s.auto_start);
        assert!(!s.start_hidden);
        assert!(!s.tray_enabled);
        let _ = fs::remove_dir_all(&d);
    }

    #[test]
    fn tray_and_autostart_prefs_roundtrip() {
        let d = tmp_dir("tray_autostart_roundtrip");
        let mut s = Settings::defaults();
        s.auto_start = true;
        s.start_hidden = true;
        s.tray_enabled = true;
        save_settings(&d, &s).unwrap();
        let loaded = load_settings(&d);
        assert!(loaded.auto_start);
        assert!(loaded.start_hidden);
        assert!(loaded.tray_enabled);
        let _ = fs::remove_dir_all(&d);
    }

    #[test]
    fn serialized_keys_are_camel_case() {
        let d = tmp_dir("camel_case_keys");
        save_settings(&d, &Settings::defaults()).unwrap();
        let raw = fs::read_to_string(settings_file_path(&d)).unwrap();
        assert!(raw.contains("\"autoCheckUpdate\""), "settings.json should use camelCase keys, got: {}", raw);
        assert!(raw.contains("\"autoFetchFavicon\""), "settings.json should persist autoFetchFavicon, got: {}", raw);
        for key in ["autoCheck", "checkInterval", "checkScope", "retryCount", "concurrency"] {
            assert!(raw.contains(&format!("\"{}\"", key)), "settings.json should persist {}, got: {}", key, raw);
        }
        let _ = fs::remove_dir_all(&d);
    }

    #[test]
    fn stale_check_scope_roundtrip_and_unknown_fallback() {
        let d = tmp_dir("stale_check_scope");
        let mut s = Settings::defaults();
        s.check_scope = "stale".into();
        save_settings(&d, &s).unwrap();
        assert_eq!(load_settings(&d).check_scope, "stale");
        s.check_scope = "future-scope".into();
        save_settings(&d, &s).unwrap();
        assert_eq!(load_settings(&d).check_scope, "all");
        let _ = fs::remove_dir_all(&d);
    }
}
