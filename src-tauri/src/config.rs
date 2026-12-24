use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

/// 数据目录模式：标准=系统用户应用数据目录，便携=exe 旁 data/，自定义=用户选定独立文件夹。
#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Eq, Debug)]
#[serde(rename_all = "kebab-case")]
pub enum DataMode {
    Standard,
    Portable,
    Custom,
}

impl DataMode {
    pub fn as_str(&self) -> &'static str {
        match self {
            DataMode::Standard => "standard",
            DataMode::Portable => "portable",
            DataMode::Custom => "custom",
        }
    }

    pub fn parse(value: &str) -> Option<DataMode> {
        match value.trim() {
            "standard" => Some(DataMode::Standard),
            "portable" => Some(DataMode::Portable),
            "custom" => Some(DataMode::Custom),
            _ => None,
        }
    }
}

/// 目录状态：ok / ambiguous / missing / unwritable / corrupt。非 ok 时禁止写入。
#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Candidate {
    pub path: String,
    pub mode: &'static str,
    pub has_library: bool,
    pub site_count: usize,
    pub modified_ms: u64,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Resolved {
    pub dir: PathBuf,
    pub mode: DataMode,
    pub is_fallback: bool,
    /// 多份历史库无法判定，等用户选择；此时禁止写入。
    pub ambiguous: bool,
    pub status: &'static str,
    pub message: String,
    pub candidates: Vec<Candidate>,
}

#[derive(Serialize, Deserialize, Default)]
struct DataPreference {
    #[serde(default)]
    mode: Option<DataMode>,
    #[serde(default)]
    dir: Option<String>,
}

fn preference_file(app_data_dir: &Path) -> PathBuf {
    app_data_dir.join("data-dir.json")
}

/// 偏好文件路径（迁移回退需要保留可辨认的恢复副本）。
pub(crate) fn preference_file_path(app_data_dir: &Path) -> PathBuf {
    preference_file(app_data_dir)
}

/// 读取用户显式选择的数据目录模式；旧版只有 `dir` 的文件视为自定义模式。
pub fn read_data_preference(app_data_dir: &Path) -> Option<(DataMode, Option<PathBuf>)> {
    let text = fs::read_to_string(preference_file(app_data_dir)).ok()?;
    let parsed: DataPreference = serde_json::from_str(&text).ok()?;
    let dir = parsed
        .dir
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(PathBuf::from);
    match (parsed.mode, dir) {
        (Some(mode), dir) => Some((mode, dir)),
        (None, Some(dir)) => Some((DataMode::Custom, Some(dir))),
        (None, None) => None,
    }
}

/// 保存数据目录偏好。偏好写在应用数据目录，不写进目标库，保证读库前即可定位。
pub fn write_data_preference(
    app_data_dir: &Path,
    mode: DataMode,
    dir: Option<&Path>,
) -> Result<(), String> {
    if mode == DataMode::Custom {
        let target = dir.ok_or_else(|| "自定义模式需要选择文件夹".to_string())?;
        fs::create_dir_all(target).map_err(|e| format!("创建数据目录失败：{e}"))?;
        let probe = target.join(format!(".write_probe_{}", std::process::id()));
        fs::write(&probe, b"").map_err(|e| format!("数据目录不可写：{e}"))?;
        let _ = fs::remove_file(&probe);
    }
    fs::create_dir_all(app_data_dir).map_err(|e| format!("创建应用数据目录失败：{e}"))?;
    let text = serde_json::to_string(&DataPreference {
        mode: Some(mode),
        dir: dir.map(|p| p.to_string_lossy().to_string()),
    })
    .map_err(|e| e.to_string())?;
    fs::write(preference_file(app_data_dir), text).map_err(|e| format!("保存数据目录失败：{e}"))
}

/// 旧版兼容：只有 dir 的偏好文件在 read_data_preference 中按自定义模式读取。
fn override_file(app_data_dir: &Path) -> PathBuf {
    preference_file(app_data_dir)
}

pub fn clear_data_override(app_data_dir: &Path) -> Result<(), String> {
    match fs::remove_file(override_file(app_data_dir)) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(format!("清除数据目录失败：{e}")),
    }
}

/// 探测目录是否可写：尝试创建探针文件再删除。
pub fn exe_dir_writable(exe_dir: &Path) -> bool {
    let probe = exe_dir.join(format!(".write_probe_{}", std::process::id()));
    match fs::write(&probe, b"") {
        Ok(_) => {
            let _ = fs::remove_file(&probe);
            true
        }
        Err(_) => false,
    }
}

fn library_stats(dir: &Path) -> (bool, usize, u64) {
    let path = dir.join("websites.json");
    let meta = match fs::metadata(&path) {
        Ok(m) => m,
        Err(_) => return (false, 0, 0),
    };
    let modified_ms = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0);
    let count = fs::read_to_string(&path)
        .ok()
        .and_then(|t| serde_json::from_str::<serde_json::Value>(&t).ok())
        .and_then(|v| {
            v.get("sites")
                .and_then(|s| s.as_array())
                .map(|a| a.len())
        })
        .unwrap_or(0);
    (true, count, modified_ms)
}

fn candidate(dir: &Path, mode: &'static str) -> Candidate {
    let (has_library, site_count, modified_ms) = library_stats(dir);
    Candidate {
        path: dir.to_string_lossy().to_string(),
        mode,
        has_library,
        site_count,
        modified_ms,
    }
}

/// 列出可能的历史库位置：便携 exe 旁 data/ 与系统用户目录。
pub fn discover_candidates(exe_dir: &Path, app_data_dir: &Path) -> Vec<Candidate> {
    let mut list = vec![
        candidate(&exe_dir.join("data"), "portable"),
        candidate(app_data_dir, "standard"),
    ];
    list.dedup_by(|a, b| a.path == b.path);
    list
}

fn library_bytes(dir: &Path) -> Option<Vec<u8>> {
    fs::read(dir.join("websites.json")).ok()
}

fn health(dir: &Path, mode: DataMode) -> (&'static str, String) {
    let exists = dir.try_exists().unwrap_or(false);
    if !exists {
        if mode == DataMode::Custom {
            return (
                "missing",
                format!("数据目录不存在或已断开：{}", dir.display()),
            );
        }
        let parent_ok = dir
            .parent()
            .map(|p| p.try_exists().unwrap_or(false))
            .unwrap_or(false);
        if !parent_ok {
            return (
                "missing",
                format!("数据目录不可用，已停止写入：{}", dir.display()),
            );
        }
        return ("ok", String::new());
    }
    let probe = dir.join(format!(".write_probe_{}", std::process::id()));
    if fs::write(&probe, b"").is_err() {
        return (
            "unwritable",
            format!("数据目录无写入权限，已停止写入：{}", dir.display()),
        );
    }
    let _ = fs::remove_file(&probe);
    let library = dir.join("websites.json");
    if library.try_exists().unwrap_or(false) {
        let parsed = fs::read_to_string(&library)
            .ok()
            .and_then(|t| serde_json::from_str::<serde_json::Value>(&t).ok());
        if parsed.is_none() {
            return (
                "corrupt",
                format!("收藏文件损坏，已保留原文件并停止写入：{}", library.display()),
            );
        }
    }
    ("ok".into(), String::new())
}

fn resolved(dir: PathBuf, mode: DataMode, is_fallback: bool, candidates: Vec<Candidate>) -> Resolved {
    let (status, message) = health(&dir, mode);
    Resolved {
        dir,
        mode,
        is_fallback,
        ambiguous: false,
        status,
        message,
        candidates,
    }
}

/// 定位生效数据目录：
/// 1. 已保存偏好优先（标准/便携/自定义）；
/// 2. 无偏好时扫描历史路径，只有一份库就直接沿用（老用户不迁移）；
/// 3. 多份库内容一致时沿用旧规则，内容不同则列为候选等用户选择；
/// 4. 全新安装默认标准模式。
pub fn resolve_location(exe_dir: &Path, app_data_dir: &Path) -> Resolved {
    let exe_writable = exe_dir_writable(exe_dir);
    let exe_data = exe_dir.join("data");
    let legacy_dir = if exe_writable {
        exe_data.clone()
    } else {
        app_data_dir.to_path_buf()
    };
    let candidates = discover_candidates(exe_dir, app_data_dir);

    if let Some((mode, dir)) = read_data_preference(app_data_dir) {
        let (target, fallback) = match mode {
            DataMode::Standard => (app_data_dir.to_path_buf(), false),
            DataMode::Portable => {
                if exe_writable {
                    (exe_data.clone(), false)
                } else {
                    (app_data_dir.to_path_buf(), true)
                }
            }
            DataMode::Custom => (dir.unwrap_or_else(|| legacy_dir.clone()), false),
        };
        return resolved(target, mode, fallback, candidates);
    }

    let with_library: Vec<&Candidate> = candidates.iter().filter(|c| c.has_library).collect();
    let chosen = if with_library.len() == 1 {
        PathBuf::from(&with_library[0].path)
    } else if with_library.len() > 1 {
        let same = with_library
            .iter()
            .map(|c| library_bytes(Path::new(&c.path)))
            .collect::<Option<Vec<_>>>()
            .map(|list| list.windows(2).all(|w| w[0] == w[1]))
            .unwrap_or(false);
        if same {
            legacy_dir.clone()
        } else {
            return Resolved {
                dir: legacy_dir.clone(),
                mode: mode_for(&legacy_dir, exe_dir, app_data_dir),
                is_fallback: false,
                ambiguous: true,
                status: "ambiguous",
                message: "发现多份不同的收藏库，请选择要使用的目录".to_string(),
                candidates,
            };
        }
    } else {
        app_data_dir.to_path_buf()
    };

    let mode = mode_for(&chosen, exe_dir, app_data_dir);
    let _ = write_data_preference(app_data_dir, mode, Some(&chosen));
    resolved(chosen, mode, mode == DataMode::Standard && !exe_writable, candidates)
}

fn mode_for(dir: &Path, exe_dir: &Path, app_data_dir: &Path) -> DataMode {
    if dir == app_data_dir {
        DataMode::Standard
    } else if dir == exe_dir.join("data") {
        DataMode::Portable
    } else {
        DataMode::Custom
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn tmp_dir(label: &str) -> std::path::PathBuf {
        let d = std::env::temp_dir().join(format!("cfg_v1_{}_{}", std::process::id(), label));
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
    fn legacy_dir_only_preference_is_treated_as_custom() {
        let exe = tmp_dir("legacy_dir_exe");
        let app = tmp_dir("legacy_dir_app");
        let target = tmp_dir("legacy_dir_target");
        fs::write(
            preference_file(&app),
            format!(r#"{{"dir":{:?}}}"#, target.to_string_lossy()),
        )
        .unwrap();
        assert_eq!(read_data_preference(&app).map(|(m, d)| (m, d)), Some((DataMode::Custom, Some(target.clone()))));
        let r = resolve_location(&exe, &app);
        assert_eq!(r.dir, target);
        assert_eq!(r.mode, DataMode::Custom);
        clear_data_override(&app).unwrap();
        let _ = fs::remove_dir_all(&exe);
        let _ = fs::remove_dir_all(&app);
        let _ = fs::remove_dir_all(&target);
    }

    #[test]
    fn invalid_override_file_falls_back_to_standard() {
        let exe = tmp_dir("override_bad_exe");
        let app = tmp_dir("override_bad_app");
        fs::write(override_file(&app), "{not json").unwrap();
        assert!(read_data_preference(&app).is_none());
        let r = resolve_location(&exe, &app);
        assert_eq!(r.dir, app);
        assert_eq!(r.mode, DataMode::Standard);
        let _ = fs::remove_dir_all(&exe);
        let _ = fs::remove_dir_all(&app);
    }

    #[test]
    fn override_rejects_unwritable_target() {
        let app = tmp_dir("override_unwritable_app");
        let file = app.join("not-a-dir");
        fs::write(&file, b"x").unwrap();
        assert!(write_data_preference(&app, DataMode::Custom, Some(&file)).is_err());
        assert!(read_data_preference(&app).is_none());
        let _ = fs::remove_dir_all(&app);
    }

    #[test]
    fn fresh_install_defaults_to_standard_and_saves_preference() {
        let exe = tmp_dir("fresh_exe");
        let app = tmp_dir("fresh_app");
        let r = resolve_location(&exe, &app);
        assert_eq!(r.dir, app);
        assert_eq!(r.mode, DataMode::Standard);
        assert_eq!(r.status, "ok");
        assert_eq!(read_data_preference(&app).map(|(m, _)| m), Some(DataMode::Standard));
        let _ = fs::remove_dir_all(&exe);
        let _ = fs::remove_dir_all(&app);
    }

    #[test]
    fn legacy_portable_library_is_kept_without_migration() {
        let exe = tmp_dir("legacy_exe");
        let app = tmp_dir("legacy_app");
        write_library(&exe.join("data"), 3);
        let r = resolve_location(&exe, &app);
        assert_eq!(r.dir, exe.join("data"));
        assert_eq!(r.mode, DataMode::Portable);
        assert!(app.join("websites.json").exists() == false);
        let _ = fs::remove_dir_all(&exe);
        let _ = fs::remove_dir_all(&app);
    }

    #[test]
    fn legacy_standard_library_is_kept() {
        let exe = tmp_dir("legacy_std_exe");
        let app = tmp_dir("legacy_std_app");
        write_library(&app, 2);
        let r = resolve_location(&exe, &app);
        assert_eq!(r.dir, app);
        assert_eq!(r.mode, DataMode::Standard);
        let _ = fs::remove_dir_all(&exe);
        let _ = fs::remove_dir_all(&app);
    }

    #[test]
    fn identical_libraries_fall_back_to_legacy_rule() {
        let exe = tmp_dir("same_exe");
        let app = tmp_dir("same_app");
        write_library(&exe.join("data"), 1);
        write_library(&app, 1);
        let r = resolve_location(&exe, &app);
        assert!(!r.ambiguous);
        assert_eq!(r.mode, DataMode::Portable);
        let _ = fs::remove_dir_all(&exe);
        let _ = fs::remove_dir_all(&app);
    }

    #[test]
    fn different_libraries_are_ambiguous_and_blocked() {
        let exe = tmp_dir("diff_exe");
        let app = tmp_dir("diff_app");
        write_library(&exe.join("data"), 1);
        write_library(&app, 4);
        let r = resolve_location(&exe, &app);
        assert!(r.ambiguous);
        assert_eq!(r.status, "ambiguous");
        assert_eq!(r.candidates.len(), 2);
        assert!(r.candidates.iter().any(|c| c.site_count == 4));
        let _ = fs::remove_dir_all(&exe);
        let _ = fs::remove_dir_all(&app);
    }

    #[test]
    fn custom_mode_missing_dir_is_blocked() {
        let exe = tmp_dir("missing_exe");
        let app = tmp_dir("missing_app");
        let gone = tmp_dir("missing_gone");
        fs::remove_dir_all(&gone).unwrap();
        // 目录已消失：偏好仍指向它，定位应报 missing 而不是静默重建
        fs::write(
            preference_file(&app),
            format!(r#"{{"mode":"custom","dir":{:?}}}"#, gone.to_string_lossy()),
        )
        .unwrap();
        let r = resolve_location(&exe, &app);
        assert_eq!(r.status, "missing");
        assert_eq!(r.mode, DataMode::Custom);
        let _ = fs::remove_dir_all(&exe);
        let _ = fs::remove_dir_all(&app);
    }

    #[test]
    fn corrupt_library_is_blocked() {
        let exe = tmp_dir("corrupt_exe");
        let app = tmp_dir("corrupt_app");
        fs::write(app.join("websites.json"), "{broken").unwrap();
        let r = resolve_location(&exe, &app);
        assert_eq!(r.status, "corrupt");
        let _ = fs::remove_dir_all(&exe);
        let _ = fs::remove_dir_all(&app);
    }

    #[test]
    fn custom_preference_roundtrip_and_portable_fallback() {
        let exe = tmp_dir("pref_exe");
        let app = tmp_dir("pref_app");
        let target = tmp_dir("pref_target");
        write_data_preference(&app, DataMode::Custom, Some(&target)).unwrap();
        let r = resolve_location(&exe, &app);
        assert_eq!(r.dir, target);
        assert_eq!(r.mode, DataMode::Custom);
        write_data_preference(&app, DataMode::Standard, None).unwrap();
        let r = resolve_location(&exe, &app);
        assert_eq!(r.dir, app);
        assert_eq!(r.mode, DataMode::Standard);
        let _ = fs::remove_dir_all(&exe);
        let _ = fs::remove_dir_all(&app);
        let _ = fs::remove_dir_all(&target);
    }
}