use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};

/// exe_dir 可写时用 exe 旁 data/（便携），否则回退系统用户目录。
/// 返回 (数据目录, 是否回退)。
pub fn resolve_data_dir(exe_dir: &Path, app_data_dir: &Path, exe_writable: bool) -> (PathBuf, bool) {
    if exe_writable { (exe_dir.join("data"), false) } else { (app_data_dir.to_path_buf(), true) }
}

#[derive(Serialize, Deserialize)]
struct DataDirOverride {
    dir: String,
}

fn override_file(app_data_dir: &Path) -> PathBuf {
    app_data_dir.join("data-dir.json")
}

/// 读取用户显式切换的数据目录；文件缺失/损坏时回退到默认解析。
pub fn read_data_override(app_data_dir: &Path) -> Option<PathBuf> {
    let text = fs::read_to_string(override_file(app_data_dir)).ok()?;
    let parsed: DataDirOverride = serde_json::from_str(&text).ok()?;
    let dir = parsed.dir.trim();
    if dir.is_empty() { None } else { Some(PathBuf::from(dir)) }
}

/// 切换数据目录：先确认目标可写，再写入应用数据目录下的指针文件。
pub fn write_data_override(app_data_dir: &Path, dir: &Path) -> Result<(), String> {
    fs::create_dir_all(dir).map_err(|e| format!("创建数据目录失败：{e}"))?;
    let probe = dir.join(format!(".write_probe_{}", std::process::id()));
    fs::write(&probe, b"").map_err(|e| format!("数据目录不可写：{e}"))?;
    let _ = fs::remove_file(&probe);
    fs::create_dir_all(app_data_dir).map_err(|e| format!("创建应用数据目录失败：{e}"))?;
    let text = serde_json::to_string(&DataDirOverride {
        dir: dir.to_string_lossy().to_string(),
    }).map_err(|e| e.to_string())?;
    fs::write(override_file(app_data_dir), text).map_err(|e| format!("保存数据目录失败：{e}"))
}

pub fn clear_data_override(app_data_dir: &Path) -> Result<(), String> {
    match fs::remove_file(override_file(app_data_dir)) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(format!("清除数据目录失败：{e}")),
    }
}

/// 显式切换的目录优先；否则沿用 exe 旁 data/ 或系统目录。
pub fn resolve_with_override(exe_dir: &Path, app_data_dir: &Path, exe_writable: bool) -> (PathBuf, bool) {
    if let Some(dir) = read_data_override(app_data_dir) {
        return (dir, false);
    }
    resolve_data_dir(exe_dir, app_data_dir, exe_writable)
}

/// 探测目录是否可写：尝试创建探针文件再删除。
pub fn exe_dir_writable(exe_dir: &Path) -> bool {
    let probe = exe_dir.join(format!(".write_probe_{}", std::process::id()));
    match fs::write(&probe, b"") {
        Ok(_) => { let _ = fs::remove_file(&probe); true }
        Err(_) => false,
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

    #[test]
    fn resolve_uses_exe_dir_when_writable() {
        let exe = std::path::PathBuf::from("C:\\Programs\\guiji");
        let app = std::path::PathBuf::from("C:\\Users\\x\\AppData\\Roaming\\com.personal.site-collector");
        assert_eq!(resolve_data_dir(&exe, &app, true), (exe.join("data"), false));
    }

    #[test]
    fn resolve_falls_back_when_not_writable() {
        let exe = std::path::PathBuf::from("C:\\Program Files\\guiji");
        let app = std::path::PathBuf::from("C:\\Users\\x\\AppData\\Roaming\\com.personal.site-collector");
        assert_eq!(resolve_data_dir(&exe, &app, false), (app, true));
    }

    #[test]
    fn exe_dir_writable_true_on_temp() {
        let d = tmp_dir("writable");
        assert!(exe_dir_writable(&d));
        let _ = fs::remove_dir_all(&d);
    }

    #[test]
    fn exe_dir_writable_false_when_missing() {
        let d = std::env::temp_dir().join(format!("cfg_v1_missing_{}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        assert!(!exe_dir_writable(&d), "不存在的目录写入探测应失败");
    }

    #[test]
    fn explicit_override_wins_and_can_be_cleared() {
        let app = tmp_dir("override_app");
        let target = tmp_dir("override_target");
        assert_eq!(read_data_override(&app), None);
        write_data_override(&app, &target).unwrap();
        assert_eq!(read_data_override(&app), Some(target.clone()));
        let exe = std::path::PathBuf::from("C:\\Programs\\guiji");
        assert_eq!(resolve_with_override(&exe, &app, true), (target.clone(), false));
        clear_data_override(&app).unwrap();
        assert_eq!(read_data_override(&app), None);
        assert_eq!(resolve_with_override(&exe, &app, true), (exe.join("data"), false));
        let _ = fs::remove_dir_all(&app);
        let _ = fs::remove_dir_all(&target);
    }

    #[test]
    fn invalid_override_file_falls_back_to_default() {
        let app = tmp_dir("override_bad");
        fs::write(override_file(&app), "{not json").unwrap();
        assert_eq!(read_data_override(&app), None);
        let exe = std::path::PathBuf::from("C:\\Programs\\guiji");
        assert_eq!(resolve_with_override(&exe, &app, true), (exe.join("data"), false));
        let _ = fs::remove_dir_all(&app);
    }

    #[test]
    fn override_rejects_unwritable_target() {
        let app = tmp_dir("override_unwritable_app");
        let missing = std::env::temp_dir().join(format!("cfg_v1_missing_target_{}", std::process::id()));
        let _ = fs::remove_dir_all(&missing);
        // 目标父目录不存在时 create_dir_all 会创建；用文件路径冒充目录触发失败。
        let file = app.join("not-a-dir");
        fs::write(&file, b"x").unwrap();
        assert!(write_data_override(&app, &file).is_err());
        assert_eq!(read_data_override(&app), None);
        let _ = fs::remove_dir_all(&app);
    }
}