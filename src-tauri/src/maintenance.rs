//! 维护与修复：只读完整性报告 + 勾选后带快照的修复。

use crate::data;
use serde::Serialize;
use std::fs;
use std::path::Path;

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct IntegrityIssue {
    pub code: &'static str,
    pub title: &'static str,
    pub detail: String,
    pub count: usize,
    pub fixable: bool,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct IntegrityReport {
    pub issues: Vec<IntegrityIssue>,
    pub ok: bool,
    pub site_count: usize,
    pub backup_count: usize,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct RepairReport {
    pub applied: Vec<&'static str>,
    pub remaining: Vec<&'static str>,
    pub changed: usize,
    pub snapshot: bool,
}

fn collect_categories(cats: &[data::Category], ids: &mut std::collections::HashSet<String>, depth: usize, deep: &mut usize) {
    for c in cats {
        ids.insert(c.id.clone());
        *deep = (*deep).max(depth);
        collect_categories(&c.children, ids, depth + 1, deep);
    }
}

fn collect_tags(data: &data::AppData) -> std::collections::HashSet<String> {
    let mut tags: std::collections::HashSet<String> = data.tags.iter().cloned().collect();
    for site in data.sites.iter().chain(data.recycle_bin.iter().map(|t| &t.site)) {
        tags.extend(site.tags.iter().cloned());
    }
    tags
}

/// 原始读取：不做 repair_ids，保留重复 ID 等真实问题供报告。
fn read_raw(data_dir: &Path) -> Result<data::AppData, String> {
    let text = fs::read_to_string(data::data_file_path(data_dir))
        .map_err(|e| format!("读取收藏文件失败：{e}"))?;
    serde_json::from_str::<data::AppData>(&text).map_err(|e| format!("收藏文件无法解析，已保留原文件：{e}"))
}

/// 只读完整性检查，不写任何文件。
pub fn inspect(data_dir: &Path, app_data_dir: &Path) -> Result<IntegrityReport, String> {
    let mut issues = Vec::new();
    let data = match read_raw(data_dir) {
        Ok(data) => data,
        Err(e) => {
            issues.push(IntegrityIssue {
                code: "json",
                title: "收藏文件无法解析",
                detail: e,
                count: 1,
                fixable: false,
            });
            return Ok(IntegrityReport {
                issues,
                ok: false,
                site_count: 0,
                backup_count: data::list_backups_in(data_dir, app_data_dir).len(),
            });
        }
    };

    let mut site_ids = std::collections::HashSet::new();
    let mut duplicate_sites = 0;
    for site in &data.sites {
        if !site_ids.insert(site.id.clone()) {
            duplicate_sites += 1;
        }
    }
    if duplicate_sites > 0 {
        issues.push(IntegrityIssue {
            code: "duplicate-site-id",
            title: "站点 ID 重复",
            detail: format!("{duplicate_sites} 个站点 ID 与已有记录重复"),
            count: duplicate_sites,
            fixable: true,
        });
    }

    let mut category_ids = std::collections::HashSet::new();
    let mut max_depth = 0usize;
    collect_categories(&data.categories, &mut category_ids, 0, &mut max_depth);
    if max_depth > 12 {
        issues.push(IntegrityIssue {
            code: "category-depth",
            title: "分类层级过深",
            detail: format!("最大层级 {max_depth}，可能影响显示与迁移"),
            count: max_depth,
            fixable: false,
        });
    }

    let dangling = data
        .sites
        .iter()
        .filter(|s| s.category_id.as_ref().map(|c| !category_ids.contains(c)).unwrap_or(false))
        .count();
    if dangling > 0 {
        issues.push(IntegrityIssue {
            code: "dangling-category",
            title: "站点关联了不存在的分类",
            detail: format!("{dangling} 个站点指向已删除分类"),
            count: dangling,
            fixable: true,
        });
    }

    let invalid = data
        .sites
        .iter()
        .filter(|s| data::normalize_url(&s.url).is_empty() || !s.url.contains("://"))
        .count();
    if invalid > 0 {
        issues.push(IntegrityIssue {
            code: "invalid-url",
            title: "无效网址",
            detail: format!("{invalid} 个站点网址为空或缺少协议"),
            count: invalid,
            fixable: true,
        });
    }

    let missing_icons = data
        .sites
        .iter()
        .filter(|s| s.favicon_path.as_ref().map(|p| !Path::new(p).exists()).unwrap_or(false))
        .count();
    if missing_icons > 0 {
        issues.push(IntegrityIssue {
            code: "icon-missing",
            title: "图标文件缺失",
            detail: format!("{missing_icons} 个站点缓存的图标文件不存在"),
            count: missing_icons,
            fixable: true,
        });
    }

    let known_tags = collect_tags(&data);
    let mut tag_issues = 0;
    for site in data.sites.iter().chain(data.recycle_bin.iter().map(|t| &t.site)) {
        for tag in &site.tags {
            if !data.tags.contains(tag) {
                tag_issues += 1;
            }
        }
    }
    if tag_issues > 0 {
        issues.push(IntegrityIssue {
            code: "tag-missing",
            title: "标签未登记",
            detail: format!("{tag_issues} 处站点标签不在独立标签列表中"),
            count: tag_issues,
            fixable: true,
        });
    }
    let _ = known_tags;

    let backups = data::list_backups_in(data_dir, app_data_dir);
    let corrupt_backups = backups
        .iter()
        .filter(|b| {
            fs::read_to_string(&b.path)
                .ok()
                .and_then(|text| serde_json::from_str::<data::AppData>(&text).ok())
                .is_none()
        })
        .count();
    if corrupt_backups > 0 {
        issues.push(IntegrityIssue {
            code: "backup-corrupt",
            title: "备份文件无法解析",
            detail: format!("{corrupt_backups} 份备份内容损坏，已保留原文件"),
            count: corrupt_backups,
            fixable: false,
        });
    }

    Ok(IntegrityReport {
        ok: issues.is_empty(),
        issues,
        site_count: data.sites.len(),
        backup_count: backups.len(),
    })
}

/// 按勾选修复；先快照当前库，失败不覆盖原文件。
pub fn repair(
    data_dir: &Path,
    app_data_dir: &Path,
    selected: &[String],
) -> Result<RepairReport, String> {
    if selected.is_empty() {
        return Err("请先勾选要修复的项目".to_string());
    }
    let data = read_raw(data_dir)?;
    data::create_snapshot_in(data_dir, app_data_dir)
        .map_err(|e| format!("修复前备份失败，已中止：{e}"))?;
    let mut fixed = data.clone();
    let mut applied = Vec::new();
    let mut changed = 0usize;

    for code in selected {
        match code.as_str() {
            "duplicate-site-id" => {
                let mut seen = std::collections::HashSet::new();
                for site in &mut fixed.sites {
                    if !seen.insert(site.id.clone()) {
                        site.id = format!("{}-dup-{}", site.id, changed);
                        changed += 1;
                    }
                }
                applied.push("duplicate-site-id");
            }
            "dangling-category" => {
                let mut ids = std::collections::HashSet::new();
                let mut deep = 0;
                collect_categories(&fixed.categories, &mut ids, 0, &mut deep);
                for site in &mut fixed.sites {
                    if let Some(cat) = &site.category_id {
                        if !ids.contains(cat) {
                            site.category_id = None;
                            changed += 1;
                        }
                    }
                }
                applied.push("dangling-category");
            }
            "invalid-url" => {
                let mut keep = Vec::new();
                for site in fixed.sites.drain(..) {
                    if data::normalize_url(&site.url).is_empty() || !site.url.contains("://") {
                        fixed.recycle_bin.push(data::TrashedSite {
                            site,
                            deleted_at: "repair".to_string(),
                        });
                        changed += 1;
                    } else {
                        keep.push(site);
                    }
                }
                fixed.sites = keep;
                applied.push("invalid-url");
            }
            "icon-missing" => {
                for site in &mut fixed.sites {
                    if let Some(path) = &site.favicon_path {
                        if !Path::new(path).exists() {
                            site.favicon_path = None;
                            changed += 1;
                        }
                    }
                }
                applied.push("icon-missing");
            }
            "tag-missing" => {
                for site in fixed.sites.iter().chain(fixed.recycle_bin.iter().map(|t| &t.site)) {
                    for tag in &site.tags {
                        if !fixed.tags.contains(tag) {
                            fixed.tags.push(tag.clone());
                            changed += 1;
                        }
                    }
                }
                applied.push("tag-missing");
            }
            other => return Err(format!("不支持的修复项：{other}")),
        }
    }
    data::save_data(data_dir, &fixed)?;
    Ok(RepairReport {
        applied,
        remaining: vec![],
        changed,
        snapshot: true,
    })
}

/// 清理无关联图标缓存；返回删除数量。调用前需用户确认。
pub fn clean_orphan_icons(data_dir: &Path) -> Result<usize, String> {
    let data = data::read_library(data_dir)?;
    let referenced: std::collections::HashSet<String> = data
        .sites
        .iter()
        .chain(data.recycle_bin.iter().map(|t| &t.site))
        .filter_map(|s| s.favicon_path.clone())
        .collect();
    let dir = crate::favicon::favicon_dir(data_dir);
    let mut removed = 0;
    if let Ok(entries) = fs::read_dir(&dir) {
        for entry in entries.flatten() {
            let path = entry.path();
            if !path.is_file() {
                continue;
            }
            let key = path.to_string_lossy().to_string();
            if !referenced.contains(&key) {
                if fs::remove_file(&path).is_ok() {
                    removed += 1;
                }
            }
        }
    }
    Ok(removed)
}

/// 清除检测历史与失败计数，保留站点状态。
pub fn clear_check_history(data_dir: &Path) -> Result<usize, String> {
    let mut data = data::read_library(data_dir)?;
    let mut changed = 0;
    for site in data.sites.iter_mut().chain(data.recycle_bin.iter_mut().map(|t| &mut t.site)) {
        if !site.check_history.is_empty() {
            changed += site.check_history.len();
        }
        site.check_history.clear();
        site.consecutive_failures = 0;
        site.activity.failures = 0;
        // Preserve the current verdict. Missing evidence identifies pre-migration data.
        if let Some(evidence) = site.activity.check_evidence.as_mut() {
            evidence.first_failure_at = None;
            evidence.last_failure_at = None;
        }
    }
    data::save_data(data_dir, &data)?;
    Ok(changed)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::data::{Activity, AppData, Category, Site};

    fn tmp_dir(label: &str) -> std::path::PathBuf {
        let d = std::env::temp_dir().join(format!("maint_test_{}_{}", std::process::id(), label));
        let _ = fs::remove_dir_all(&d);
        fs::create_dir_all(&d).unwrap();
        d
    }

    fn site(id: &str, url: &str) -> Site {
        Site {
            id: id.into(),
            name: id.into(),
            url: url.into(),
            category_id: None,
            tags: vec![],
            status: "ok".into(),
            last_check: None,
            note: String::new(),
            favicon_path: None,
            consecutive_failures: 0,
            check_history: vec![],
            check_ignored: false,
            activity: Activity::default(),
        }
    }

    #[test]
    fn inspect_reports_issues_without_writing() {
        let d = tmp_dir("issues");
        let data = AppData {
            version: 1,
            categories: vec![Category { id: "c1".into(), name: "分类".into(), children: vec![] }],
            sites: vec![
                site("s1", "https://a.dev"),
                site("s1", "https://b.dev"),
                Site { category_id: Some("gone".into()), ..site("s3", "https://c.dev") },
                Site { favicon_path: Some("C:/missing/icon.png".into()), ..site("s4", "https://d.dev") },
                Site { tags: vec!["未登记".into()], ..site("s5", "https://e.dev") },
                Site { url: "not-a-url".into(), ..site("s6", "not-a-url") },
            ],
            recycle_bin: vec![],
            tags: vec![],
            ..Default::default()
        };
        data::save_data(&d, &data).unwrap();
        let before = fs::read(data::data_file_path(&d)).unwrap();
        let report = inspect(&d, &d).unwrap();
        assert!(!report.ok);
        let codes: Vec<&str> = report.issues.iter().map(|i| i.code).collect();
        assert!(codes.contains(&"duplicate-site-id"));
        assert!(codes.contains(&"dangling-category"));
        assert!(codes.contains(&"icon-missing"));
        assert!(codes.contains(&"tag-missing"));
        assert!(codes.contains(&"invalid-url"));
        assert_eq!(fs::read(data::data_file_path(&d)).unwrap(), before, "只读检查不得写入");
        let _ = fs::remove_dir_all(&d);
    }

    #[test]
    fn repair_snapshots_and_applies_selected_fixes() {
        let d = tmp_dir("repair");
        let data = AppData {
            version: 1,
            categories: vec![],
            sites: vec![
                site("s1", "https://a.dev"),
                site("s1", "https://b.dev"),
                Site { category_id: Some("gone".into()), ..site("s3", "https://c.dev") },
                Site { favicon_path: Some("C:/missing/icon.png".into()), ..site("s4", "https://d.dev") },
                Site { tags: vec!["未登记".into()], ..site("s5", "https://e.dev") },
                Site { url: "not-a-url".into(), ..site("s6", "not-a-url") },
            ],
            recycle_bin: vec![],
            tags: vec![],
            ..Default::default()
        };
        data::save_data(&d, &data).unwrap();
        let report = repair(
            &d,
            &d,
            &[
                "duplicate-site-id".to_string(),
                "dangling-category".to_string(),
                "icon-missing".to_string(),
                "tag-missing".to_string(),
                "invalid-url".to_string(),
            ],
        )
        .unwrap();
        assert_eq!(report.applied.len(), 5);
        assert!(report.snapshot);
        let fixed = data::read_library(&d).unwrap();
        let ids: Vec<&str> = fixed.sites.iter().map(|s| s.id.as_str()).collect();
        assert_eq!(ids.iter().filter(|id| **id == "s1").count(), 1);
        assert!(fixed.sites.iter().all(|s| s.category_id.is_none()));
        assert!(fixed.sites.iter().all(|s| s.favicon_path.is_none()));
        assert!(fixed.tags.contains(&"未登记".to_string()));
        assert_eq!(fixed.recycle_bin.len(), 1, "无效网址移入回收站而不是直接删除");
        assert_eq!(fixed.sites.len(), 5);
        let backups = data::list_backups(&d);
        assert!(backups.iter().any(|b| b.kind == "snapshot"), "修复前必须有快照");
        let _ = fs::remove_dir_all(&d);
    }

    #[test]
    fn clean_orphan_icons_keeps_referenced_files() {
        let d = tmp_dir("icons");
        let icons = crate::favicon::favicon_dir(&d);
        fs::create_dir_all(&icons).unwrap();
        let keep = icons.join("keep.png");
        let drop = icons.join("drop.png");
        fs::write(&keep, b"1").unwrap();
        fs::write(&drop, b"2").unwrap();
        let mut data = AppData { version: 1, sites: vec![site("s1", "https://a.dev")], ..Default::default() };
        data.sites[0].favicon_path = Some(keep.to_string_lossy().to_string());
        data::save_data(&d, &data).unwrap();
        let removed = clean_orphan_icons(&d).unwrap();
        assert_eq!(removed, 1);
        assert!(keep.exists());
        assert!(!drop.exists());
        let _ = fs::remove_dir_all(&d);
    }

    #[test]
    fn clear_check_history_keeps_site_status() {
        let d = tmp_dir("history");
        let mut data = AppData { version: 1, sites: vec![site("s1", "https://a.dev")], ..Default::default() };
        data.sites[0].check_history.push(data::CheckHistory { at: "2026-01-01".into(), status: "dead".into(), reason: None, http_status: None, response_ms: None });
        data.sites[0].consecutive_failures = 3;
        data.sites[0].activity.failures = 3;
        data.sites[0].status = "dead".into();
        data.sites[0].activity.check_evidence = Some(data::CheckEvidence {
            kind: "dns".into(), reachable: Some(false),
            first_failure_at: Some("2025-12-29".into()), last_failure_at: Some("2026-01-01".into()),
            ..Default::default()
        });
        data::save_data(&d, &data).unwrap();
        let changed = clear_check_history(&d).unwrap();
        assert_eq!(changed, 1);
        let fixed = data::read_library(&d).unwrap();
        assert!(fixed.sites[0].check_history.is_empty());
        assert_eq!(fixed.sites[0].consecutive_failures, 0);
        assert_eq!(fixed.sites[0].status, "dead");
        assert_eq!(fixed.sites[0].activity.failures, 0);
        let evidence = fixed.sites[0].activity.check_evidence.as_ref().unwrap();
        assert_eq!(evidence.reachable, Some(false));
        assert!(evidence.first_failure_at.is_none() && evidence.last_failure_at.is_none());
        let _ = fs::remove_dir_all(&d);
    }
}
