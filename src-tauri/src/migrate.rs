use crate::data;
use crate::favicon;
use serde::Serialize;
use std::fs;
use std::path::{Component, Path, PathBuf};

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