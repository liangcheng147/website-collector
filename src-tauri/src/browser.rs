//! Opt-in companion API. Device credentials are independent of the active library.
use crate::commands::{self, browser_store::Reply};
use http_body_util::{BodyExt, Full, Limited};
use hyper::{
    body::{Bytes, Incoming},
    header,
    server::conn::http1,
    service::service_fn,
    Request, Response, StatusCode,
};
use hyper_util::rt::TokioIo;
use rand::RngCore;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    convert::Infallible,
    fs,
    net::{Ipv4Addr, TcpListener},
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex,
    },
    time::Duration,
};
use subtle::ConstantTimeEq;
use tauri::{Emitter, Manager};
use tokio::{sync::Semaphore, time::timeout};

const ORIGIN: &str = "chrome-extension://chbejhkiooeadlagpbnibecoebbplcji";
const LIMIT: usize = 64 * 1024;
#[cfg(test)]
#[path = "browser_tests.rs"]
mod tests;
type Handler = Arc<dyn Fn(&str, Value) -> Reply + Send + Sync>;

#[cfg(windows)]
fn protect(bytes: &[u8], encrypt: bool) -> Result<Vec<u8>, String> {
    use std::ptr::{null, null_mut};
    use windows_sys::Win32::{Foundation::LocalFree, Security::Cryptography::*};
    let input = CRYPT_INTEGER_BLOB {
        cbData: bytes.len().try_into().map_err(|_| "配置过大")?,
        pbData: bytes.as_ptr() as *mut u8,
    };
    let mut output = CRYPT_INTEGER_BLOB {
        cbData: 0,
        pbData: null_mut(),
    };
    // Both calls treat the input as read-only. DPAPI allocates the output with LocalAlloc.
    unsafe {
        let ok = if encrypt {
            CryptProtectData(
                &input,
                null(),
                null(),
                null(),
                null(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut output,
            )
        } else {
            CryptUnprotectData(
                &input,
                null_mut(),
                null(),
                null(),
                null(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut output,
            )
        };
        if ok == 0 || output.pbData.is_null() {
            return Err("无法使用当前 Windows 用户凭据读写浏览器配置".into());
        }
        let result = std::slice::from_raw_parts(output.pbData, output.cbData as usize).to_vec();
        LocalFree(output.pbData.cast());
        Ok(result)
    }
}

#[cfg(not(windows))]
fn protect(bytes: &[u8], _: bool) -> Result<Vec<u8>, String> {
    Ok(bytes.to_vec())
}

#[derive(Serialize, Deserialize, Clone)]
struct Config {
    enabled: bool,
    port: u16,
    key: String,
}
impl Default for Config {
    fn default() -> Self {
        Self {
            enabled: false,
            port: 29120,
            key: String::new(),
        }
    }
}
impl Config {
    fn load(file: &Path) -> Result<Self, String> {
        let bytes = match fs::read(file) {
            Ok(v) => v,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Self::default()),
            Err(_) => return Err("无法读取浏览器配置".into()),
        };
        let cfg: Self =
            serde_json::from_slice(&protect(&bytes, false)?).map_err(|_| "浏览器配置损坏")?;
        if cfg.port < 1024 || (cfg.enabled && cfg.key.len() != 64) {
            return Err("浏览器配置无效".into());
        }
        Ok(cfg)
    }
    fn save(&self, path: &Path) -> Result<(), String> {
        use std::io::Write;
        let bytes = protect(&serde_json::to_vec(self).map_err(|_| "无法生成配置")?, true)?;
        let tmp = path.with_extension(format!("{}.tmp", rand::random::<u64>()));
        let mut opts = fs::OpenOptions::new();
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            opts.mode(0o600);
        }
        let mut file = opts
            .write(true)
            .create_new(true)
            .open(&tmp)
            .map_err(|_| "无法写入本机配置")?;
        let written = file.write_all(&bytes).and_then(|_| file.sync_all());
        drop(file);
        written.and_then(|_| fs::rename(&tmp, path)).map_err(|_| {
            let _ = fs::remove_file(&tmp);
            "保存浏览器配置失败".into()
        })
    }
}

#[derive(Clone)]
struct Auth {
    host: String,
    token: Arc<Mutex<String>>,
    active: Arc<AtomicBool>,
}
impl Auth {
    fn new(port: u16, key: &str) -> Self {
        Self {
            host: format!("127.0.0.1:{port}"),
            token: Arc::new(Mutex::new(format!("Bearer {key}"))),
            active: Arc::new(AtomicBool::new(true)),
        }
    }
    fn check(&self, bearer: &[u8]) -> Result<(), u16> {
        let expected = self.token.lock().map_err(|_| 503u16)?;
        if !self.active.load(Ordering::Acquire) || !bool::from(expected.as_bytes().ct_eq(bearer)) {
            return Err(401);
        }
        Ok(())
    }
}
struct Listener {
    auth: Auth,
    task: tauri::async_runtime::JoinHandle<()>,
}
impl Drop for Listener {
    fn drop(&mut self) {
        self.auth.active.store(false, Ordering::Release);
        self.task.abort();
    }
}
#[derive(Default)]
pub struct Service {
    path: Option<PathBuf>,
    config: Config,
    listener: Option<Listener>,
    error: Option<String>,
}
pub type State = Mutex<Service>;

fn bind(port: u16) -> Result<TcpListener, String> {
    let sock = TcpListener::bind((Ipv4Addr::LOCALHOST, port))
        .map_err(|_| "无法监听本机端口，请检查端口占用或修改端口")?;
    sock.set_nonblocking(true).map_err(|_| "无法初始化监听")?;
    Ok(sock)
}
impl Service {
    fn running(&self) -> bool {
        self.listener
            .as_ref()
            .is_some_and(|l| l.auth.active.load(Ordering::Acquire))
    }
    fn info(&self) -> Value {
        json!({"enabled":self.config.enabled,"port":self.config.port,"key":self.config.key,
            "running":self.running(),"error":self.error,"locked":self.path.is_none()})
    }
    fn apply(&mut self, next: Config, handler: Handler, save: bool) -> Result<(), String> {
        let port = next.port;
        let new_socket = if next.enabled && (!self.running() || self.config.port != port) {
            Some(bind(port)?)
        } else {
            None
        };
        if save {
            next.save(self.path.as_deref().ok_or("无法写入配置")?)?;
        }
        if let Some(socket) = new_socket {
            let auth = Auth::new(port, &next.key);
            let task = tauri::async_runtime::spawn(listen(socket, auth.clone(), handler));
            self.listener = Some(Listener { auth, task });
        } else if !next.enabled {
            self.listener = None;
        } else if let Some(l) = &self.listener {
            *l.auth.token.lock().map_err(|_| "密钥更新失败")? = format!("Bearer {}", next.key);
        }
        self.config = next;
        self.error = None;
        Ok(())
    }
}

pub fn initialize(app: &tauri::AppHandle) {
    let state = app.state::<State>();
    let mut service = state.lock().unwrap();
    let result = (|| -> Result<(), String> {
        let dir = app
            .path()
            .app_local_data_dir()
            .map_err(|_| "无法获取本机目录")?;
        fs::create_dir_all(&dir).map_err(|_| "无法创建本机目录")?;
        let path = dir.join("browser-connection.dat");
        let config = Config::load(&path)?;
        service.path = Some(path);
        service.config = config.clone();
        service.apply(config, desktop(app.clone()), false)
    })();
    service.error = result.err();
}
pub fn tray_label(app: &tauri::AppHandle) -> Option<&'static str> {
    let service = app.state::<State>();
    let service = service.lock().ok()?;
    service.config.enabled.then(|| {
        if service.running() {
            "浏览器服务运行中"
        } else {
            "浏览器服务已停止"
        }
    })
}

#[tauri::command]
pub fn browser_settings(
    window: tauri::WebviewWindow,
    state: tauri::State<'_, State>,
) -> Result<Value, String> {
    if window.label() != "main" {
        return Err("仅主窗口可访问".into());
    }
    Ok(state.lock().map_err(|_| "无法读取服务状态")?.info())
}

#[tauri::command]
pub fn configure_browser(
    window: tauri::WebviewWindow,
    app: tauri::AppHandle,
    state: tauri::State<'_, State>,
    enabled: bool,
    port: u16,
    rotate: bool,
) -> Result<Value, String> {
    if window.label() != "main" || port < 1024 {
        return Err("请检查端口，允许范围 1024–65535".into());
    }
    let mut service = state.lock().map_err(|_| "无法读取服务状态")?;
    let mut key = service.config.key.clone();
    if rotate || (enabled && key.is_empty()) {
        let mut bytes = [0; 32];
        rand::rngs::OsRng
            .try_fill_bytes(&mut bytes)
            .map_err(|_| "随机数不可用")?;
        key = bytes.iter().map(|b| format!("{b:02x}")).collect();
    }
    service.apply(Config { enabled, port, key }, desktop(app.clone()), true)?;
    let info = service.info();
    drop(service);
    let _ = commands::refresh_tray_menu(app);
    Ok(info)
}

fn desktop(app: tauri::AppHandle) -> Handler {
    Arc::new(move |route, input| {
        if route == "/v1/focus" {
            commands::focus_main_window(&app).map_err(|_| 503u16)?;
            return Ok(json!({"ok":true}));
        }
        let response = commands::browser_store::request(&app, route, input)?;
        if route == "/v1/save" {
            let _ = app.emit("data-changed", ());
        }
        Ok(response)
    })
}

async fn listen(socket: TcpListener, auth: Auth, handler: Handler) {
    let capacity = Arc::new(Semaphore::new(12));
    if let Ok(listener) = tokio::net::TcpListener::from_std(socket) {
        while let Ok((socket, _)) = listener.accept().await {
            let Ok(permit) = capacity.clone().try_acquire_owned() else {
                continue;
            };
            let auth = auth.clone();
            let handler = handler.clone();
            tokio::spawn(async move {
                let _permit = permit;
                let service = service_fn(move |req| reply(req, auth.clone(), handler.clone()));
                let conn = http1::Builder::new()
                    .max_buf_size(16384)
                    .keep_alive(false)
                    .serve_connection(TokioIo::new(socket), service);
                let _ = timeout(Duration::from_secs(15), conn).await;
            });
        }
    }
    auth.active.store(false, Ordering::Release);
}

async fn dispatch(req: Request<Incoming>, auth: Auth, handler: Handler) -> Reply {
    let (req, body) = req.into_parts();
    let headers = &req.headers;
    if req.uri.authority().is_some()
        || req.uri.query().is_some()
        || headers.get_all(header::HOST).iter().count() != 1
        || headers.get(header::HOST).map(|h| h.as_bytes()) != Some(auth.host.as_bytes())
        || headers
            .get_all(header::ORIGIN)
            .iter()
            .any(|v| v.as_bytes() != ORIGIN.as_bytes())
    {
        return Err(403);
    }
    let path = req.uri.path().to_string();
    let method = match path.as_str() {
        "/v1/status" => "GET",
        "/v1/focus" | "/v1/lookup" | "/v1/save" => "POST",
        _ => return Err(404),
    };
    if req.method == "OPTIONS" {
        if !headers.contains_key(header::ORIGIN) {
            return Err(403);
        }
        return Ok(Value::Null);
    }
    let bearer = headers
        .get(header::AUTHORIZATION)
        .ok_or(401u16)?
        .as_bytes()
        .to_vec();
    auth.check(&bearer)?;
    if req.method != method {
        return Err(405);
    }
    if method == "GET" {
        return Ok(json!({"service":"guiji","version":1}));
    }
    if !headers
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .is_some_and(|s| {
            s.split(';')
                .next()
                .unwrap_or("")
                .trim()
                .eq_ignore_ascii_case("application/json")
        })
    {
        return Err(415);
    }
    let bytes = Limited::new(body, LIMIT)
        .collect()
        .await
        .map_err(|_| 413u16)?
        .to_bytes();
    let input: Value = serde_json::from_slice(&bytes).map_err(|_| 400u16)?;
    if !input.is_object() || path == "/v1/focus" && input != json!({}) {
        return Err(422);
    }
    tokio::task::spawn_blocking(move || {
        auth.check(&bearer)?;
        handler(&path, input)
    })
    .await
    .map_err(|_| 500u16)?
}

async fn reply(
    req: Request<Incoming>,
    auth: Auth,
    handler: Handler,
) -> Result<Response<Full<Bytes>>, Infallible> {
    let (code, value) = match dispatch(req, auth, handler).await {
        Ok(v) => (200, v),
        Err(code) => (code, json!({"status":code})),
    };
    Ok(Response::builder()
        .status(StatusCode::from_u16(code).unwrap())
        .header("content-type", "application/json")
        .header("cache-control", "no-store")
        .header("access-control-allow-origin", ORIGIN)
        .header(
            "access-control-allow-headers",
            "Authorization, Content-Type",
        )
        .header("access-control-allow-methods", "GET, POST, OPTIONS")
        .body(Full::new(Bytes::from(value.to_string())))
        .unwrap())
}
