use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};

pub const DEFAULT_WIDTH: u32 = 1200;
pub const DEFAULT_HEIGHT: u32 = 800;
pub const MIN_WIDTH: u32 = 900;
pub const MIN_HEIGHT: u32 = 600;

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct WindowSnapshot {
    #[serde(default)] pub x: Option<i32>,
    #[serde(default)] pub y: Option<i32>,
    #[serde(default = "default_width")] pub width: u32,
    #[serde(default = "default_height")] pub height: u32,
    #[serde(default)] pub maximized: bool,
}

impl Default for WindowSnapshot {
    fn default() -> Self {
        Self {
            x: None,
            y: None,
            width: DEFAULT_WIDTH,
            height: DEFAULT_HEIGHT,
            maximized: false,
        }
    }
}

fn default_width() -> u32 { DEFAULT_WIDTH }
fn default_height() -> u32 { DEFAULT_HEIGHT }

pub fn file_path(data_dir: &Path) -> PathBuf {
    data_dir.join("window-state.json")
}

pub fn load(data_dir: &Path) -> WindowSnapshot {
    let path = file_path(data_dir);
    if !path.exists() { return WindowSnapshot::default(); }
    match fs::read_to_string(&path) {
        Ok(s) => serde_json::from_str::<WindowSnapshot>(&s).unwrap_or_else(|_| {
            let _ = fs::copy(&path, path.with_extension("json.bak"));
            WindowSnapshot::default()
        }),
        Err(_) => WindowSnapshot::default(),
    }
}

pub fn save(data_dir: &Path, snapshot: &WindowSnapshot) -> Result<(), String> {
    let path = file_path(data_dir);
    if let Some(parent) = path.parent() { fs::create_dir_all(parent).map_err(|e| e.to_string())?; }
    let json = serde_json::to_string_pretty(snapshot).map_err(|e| e.to_string())?;
    fs::write(&path, json).map_err(|e| e.to_string())
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Rect {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
}

impl Rect {
    fn right(&self) -> i64 { self.x as i64 + self.width as i64 }
    fn bottom(&self) -> i64 { self.y as i64 + self.height as i64 }
}

fn intersection_area(a: &Rect, b: &Rect) -> i64 {
    let width = (a.right().min(b.right()) - a.x.max(b.x) as i64).max(0);
    let height = (a.bottom().min(b.bottom()) - a.y.max(b.y) as i64).max(0);
    width * height
}

/// 将保存的窗口位置夹取到当前仍存在的显示器可见区域内。
/// 没有交集时回退到当前/主屏；窗口比屏幕大时贴屏幕左上并尽量保留最小尺寸。
pub fn clamp_to_visible(snapshot: &WindowSnapshot, monitors: &[Rect], fallback: Rect) -> WindowSnapshot {
    let fallback = if fallback.width == 0 || fallback.height == 0 {
        Rect { x: 0, y: 0, width: DEFAULT_WIDTH, height: DEFAULT_HEIGHT }
    } else {
        fallback
    };
    let saved = Rect {
        x: snapshot.x.unwrap_or(fallback.x),
        y: snapshot.y.unwrap_or(fallback.y),
        width: snapshot.width,
        height: snapshot.height,
    };
    let mut target = fallback;
    let mut best = -1i64;
    for monitor in monitors {
        let area = intersection_area(&saved, monitor);
        if area > best {
            best = area;
            target = *monitor;
        }
    }

    let width = snapshot.width.max(MIN_WIDTH).min(target.width.max(MIN_WIDTH));
    let height = snapshot.height.max(MIN_HEIGHT).min(target.height.max(MIN_HEIGHT));
    let x = match snapshot.x {
        Some(value) if width <= target.width => value.clamp(target.x, target.x + target.width as i32 - width as i32),
        Some(_) => target.x,
        None => target.x + (target.width as i32 - width as i32) / 2,
    };
    let y = match snapshot.y {
        Some(value) if height <= target.height => value.clamp(target.y, target.y + target.height as i32 - height as i32),
        Some(_) => target.y,
        None => target.y + (target.height as i32 - height as i32) / 2,
    };
    WindowSnapshot { x: Some(x), y: Some(y), width, height, maximized: snapshot.maximized }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn missing_file_uses_default_snapshot() {
        let d = std::env::temp_dir().join(format!("window_state_missing_{}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        let snapshot = load(&d);
        assert_eq!(snapshot.width, DEFAULT_WIDTH);
        assert_eq!(snapshot.height, DEFAULT_HEIGHT);
        assert!(snapshot.x.is_none());
        let _ = fs::remove_dir_all(&d);
    }

    #[test]
    fn roundtrip_keeps_position_size_and_maximized() {
        let d = std::env::temp_dir().join(format!("window_state_roundtrip_{}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        let snapshot = WindowSnapshot { x: Some(120), y: Some(80), width: 1280, height: 900, maximized: true };
        save(&d, &snapshot).unwrap();
        let loaded = load(&d);
        assert_eq!(loaded.x, Some(120));
        assert_eq!(loaded.y, Some(80));
        assert_eq!(loaded.width, 1280);
        assert_eq!(loaded.height, 900);
        assert!(loaded.maximized);
        let _ = fs::remove_dir_all(&d);
    }

    #[test]
    fn offscreen_window_is_moved_to_current_monitor() {
        let saved = WindowSnapshot { x: Some(-5000), y: Some(-5000), width: 1200, height: 800, maximized: false };
        let monitor = Rect { x: 0, y: 0, width: 1920, height: 1080 };
        let adjusted = clamp_to_visible(&saved, &[monitor], monitor);
        assert_eq!((adjusted.x, adjusted.y), (Some(0), Some(0)));
        assert_eq!((adjusted.width, adjusted.height), (1200, 800));
    }

    #[test]
    fn partially_offscreen_window_stays_inside_monitor() {
        let saved = WindowSnapshot { x: Some(1500), y: Some(900), width: 1200, height: 800, maximized: false };
        let monitor = Rect { x: 0, y: 0, width: 1920, height: 1080 };
        let adjusted = clamp_to_visible(&saved, &[monitor], monitor);
        assert_eq!((adjusted.x, adjusted.y), (Some(720), Some(280)));
    }

    #[test]
    fn window_larger_than_monitor_is_clamped_to_monitor_origin() {
        let saved = WindowSnapshot { x: Some(200), y: Some(200), width: 2600, height: 1600, maximized: false };
        let monitor = Rect { x: 0, y: 0, width: 1920, height: 1080 };
        let adjusted = clamp_to_visible(&saved, &[monitor], monitor);
        assert_eq!((adjusted.x, adjusted.y), (Some(0), Some(0)));
        assert_eq!((adjusted.width, adjusted.height), (1920, 1080));
    }
}