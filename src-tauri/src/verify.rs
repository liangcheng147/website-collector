use crate::check::page::{target, PageCheck};

static CANCELLED: std::sync::LazyLock<tokio::sync::watch::Sender<u64>> =
    std::sync::LazyLock::new(|| tokio::sync::watch::channel(0).0);

pub fn cancel(id: u64) {
    CANCELLED.send_replace(id);
}

#[cfg(any(windows, test))]
mod render;

#[cfg(windows)]
mod playwright;

#[cfg(all(test, windows, feature = "webview-smoke"))]
#[test]
#[ignore = "requires npm run prepare:review, Windows desktop, Edge and WebView2"]
fn local_webview_review() {
    use std::io::{BufRead, BufReader, Read, Write};
    use std::net::TcpListener;
    use std::sync::{
        atomic::{AtomicBool, Ordering},
        Arc,
    };
    use std::time::Duration;

    let server = TcpListener::bind("127.0.0.1:0").unwrap();
    let url = format!("http://{}", server.local_addr().unwrap());
    server.set_nonblocking(true).unwrap();
    let done = Arc::new(AtomicBool::new(false));
    let stop = done.clone();
    let worker = std::thread::spawn(move || {
        while !stop.load(Ordering::Relaxed) {
            if let Ok((mut stream, _)) = server.accept() {
                let _ = stream.set_read_timeout(Some(Duration::from_secs(1)));
                // Browsers preconnect. Don't reply with a spurious 404 to an idle
                // connection or to the first fragment of a split HTTP request.
                let mut reader = BufReader::new((&stream).take(16384));
                let mut request = String::new();
                if reader.read_line(&mut request).is_err() || !request.ends_with('\n') {
                    continue;
                }
                let mut header = String::new();
                while let Ok(n) = reader.read_line(&mut header) {
                    if n == 0 || header.trim().is_empty() { break; }
                    header.clear();
                }
                let (status, body) = match request.split_whitespace().nth(1) {
                    Some("/login") => ("403 Forbidden", "<title>Sign in</title><input type=password>"),
                    Some("/start") => ("503 Service Unavailable", "<body>Wait<script>setTimeout(()=>location.replace('/app'),1350)</script>"),
                    Some("/app") => ("200 OK", "<body>Loading...<script>setTimeout(()=>document.body.innerText='Article ready',1800)</script>"),
                    Some("/error") => ("502 Bad Gateway", "<title>Bad Gateway</title><h1>502 Bad Gateway</h1>"),
                    Some("/empty") => ("200 OK", "<body></body>"),
                    Some("/gate") => ("403 Forbidden", "<meta charset=utf-8><h1>example.test</h1><h2>正在进行安全验证</h2><script>setTimeout(()=>document.body.innerHTML='<div class=cf-turnstile>正在验证...</div>',1900)</script>"),
                    Some("/block") => ("403 Forbidden", "<title>Attention Required! | Cloudflare</title><h1>Sorry, you have been blocked</h1>"),
                    Some("/comment") => ("200 OK", "<article>Article content</article><form>Comment<div class=g-recaptcha>Verify you are human</div></form>"),
                    _ => ("404 Not Found", "Not found"),
                };
                let _ = write!(stream, "HTTP/1.1 {status}\r\nContent-Type: text/html\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}", body.len(), body);
            } else {
                std::thread::sleep(Duration::from_millis(10));
            }
        }
    });
    let mut context = tauri::generate_context!();
    context.config_mut().app.windows.clear();
    context.config_mut().identifier = "com.personal.site-collector.verify-test".into();
    let (tx, rx) = std::sync::mpsc::channel();
    let app = tauri::Builder::default()
        .any_thread()
        .setup(move |app| {
            let handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                use tauri::Manager;
                let mut results = Vec::new();
                for (id, path) in [
                    (1, "login"),
                    (2, "start"),
                    (3, "error"),
                    (4, "empty"),
                    (5, "empty"),
                    (6, "gate"),
                    (7, "comment"),
                    (8, "block"),
                ] {
                    if id == 4 {
                        tokio::spawn(async {
                            tokio::time::sleep(Duration::from_millis(900)).await;
                            cancel(4);
                        });
                    }
                    let raw = format!("{url}/{path}");
                    if id == 7 {
                        results.push(windows::verify(&handle, &target(&raw).unwrap(), id)
                            .await.unwrap_or_else(|| PageCheck::new(&raw, "restricted", "unverified", "WebView2 unavailable")));
                    } else {
                        results.push(verify_site(&handle, &raw, id).await);
                    }
                }
                tokio::time::sleep(Duration::from_millis(200)).await;
                let remaining = handle
                    .webview_windows()
                    .keys()
                    .any(|label| label.starts_with("verify_"));
                let _ = tx.send((results, remaining));
                handle.exit(0);
            });
            Ok(())
        })
        .build(context)
        .unwrap();
    app.run_return(|_, event| {
        if let tauri::RunEvent::ExitRequested {
            api, code: None, ..
        } = event
        {
            api.prevent_exit();
        }
    });
    done.store(true, Ordering::Relaxed);
    worker.join().unwrap();
    let (results, remaining) = rx.try_recv().unwrap();
    assert!(!remaining);
    assert_eq!(results[0].engine, Some("Playwright · Edge"), "{results:?}");
    assert_eq!(results[0].http_status, Some(403));
    assert_eq!(results[0].kind, "login", "{results:?}");
    assert_eq!(results[1].http_status, Some(200), "{results:?}");
    assert!(results[1].redirected);
    assert_eq!(results[1].kind, "rendered", "{results:?}");
    assert_eq!(results[2].kind, "server");
    assert_eq!(results[3].kind, "unverified");
    assert_eq!(results[4].kind, "empty", "{results:?}");
    assert_eq!(results[5].kind, "challenge", "{results:?}");
    assert_eq!(results[5].challenge_provider, Some("Cloudflare"));
    assert_eq!(results[6].kind, "rendered");
    assert_eq!(results[7].kind, "access", "{results:?}");
    assert_eq!(results[7].status, "ok");
}

/// Only engine failures warrant fallback. Never bypass a challenge or rate limit.
pub async fn verify_site(app: &tauri::AppHandle, raw: &str, id: u64) -> PageCheck {
    let Some(url) = target(raw) else {
        return PageCheck::new(raw, "restricted", "invalid", "网址格式不支持");
    };
    #[cfg(windows)]
    {
        use tauri::Manager;
        if let Ok(dir) = app.path().resource_dir() {
            // Cargo's test executables live one level below the staged resources.
            #[cfg(test)]
            let dir = if dir.ends_with("deps") { dir.parent().unwrap() } else { &dir };
            if let Some(observation) = playwright::verify(&dir.join("review"), &url, id).await {
                return observation;
            }
        }
        if *CANCELLED.borrow() != id {
            if let Some(mut observation) = windows::verify(app, &url, id).await {
                observation.engine = Some("WebView2");
                return observation;
            }
        }
    }
    let _ = (app, url, id);
    PageCheck::new(raw, "restricted", "unverified", "浏览器复核未完成")
}

#[cfg(windows)]
mod windows {
    use super::render::Sample;
    use super::*;
    use std::{
        sync::atomic::{AtomicU64, Ordering},
        time::{Duration, Instant},
    };
    use tauri::{webview::NewWindowResponse, WebviewUrl, WebviewWindowBuilder};
    use tokio::sync::{oneshot, watch};
    use url::Url;
    use webview2_com::{
        BasicAuthenticationRequestedEventHandler, Microsoft::Web::WebView2::Win32::*,
        NavigationCompletedEventHandler, NavigationStartingEventHandler,
        PermissionRequestedEventHandler,
    };
    use windows_core::Interface;

    static SEQ: AtomicU64 = AtomicU64::new(0);
    static SLOT: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

    #[derive(Clone, Copy, Default)]
    struct Navigation {
        id: u64,
        completed: Option<(i32, COREWEBVIEW2_WEB_ERROR_STATUS)>,
    }

    fn configure(core: ICoreWebView2, tx: watch::Sender<Navigation>) -> windows_core::Result<()> {
        // All COM objects stay on the WebView's UI thread, only status values cross threads.
        unsafe {
            let settings = core.Settings()?;
            settings.SetAreDefaultScriptDialogsEnabled(false)?;
            settings.SetIsWebMessageEnabled(false)?;
            let mut token = 0;
            core.add_PermissionRequested(
                &PermissionRequestedEventHandler::create(Box::new(|_, args| {
                    if let Some(args) = args {
                        args.SetState(COREWEBVIEW2_PERMISSION_STATE_DENY)?;
                    }
                    Ok(())
                })),
                &mut token,
            )?;
            core.cast::<ICoreWebView2_10>()?
                .add_BasicAuthenticationRequested(
                    &BasicAuthenticationRequestedEventHandler::create(Box::new(|_, args| {
                        if let Some(args) = args {
                            args.SetCancel(true)?;
                        }
                        Ok(())
                    })),
                    &mut token,
                )?;
            // Keep only the latest top-level navigation. A cancelled previous
            // navigation may complete after a JS redirect has already started.
            let started = tx.clone();
            core.add_NavigationStarting(
                &NavigationStartingEventHandler::create(Box::new(move |_, args| {
                    if let Some(args) = args {
                        let mut id = 0;
                        args.NavigationId(&mut id)?;
                        started.send_replace(Navigation {
                            id,
                            completed: None,
                        });
                    }
                    Ok(())
                })),
                &mut token,
            )?;
            core.add_NavigationCompleted(
                &NavigationCompletedEventHandler::create(Box::new(move |_, args| {
                    if let Some(args) = args {
                        let mut code = 0;
                        let mut error = COREWEBVIEW2_WEB_ERROR_STATUS_UNKNOWN;
                        args.WebErrorStatus(&mut error)?;
                        args.cast::<ICoreWebView2NavigationCompletedEventArgs2>()?
                            .HttpStatusCode(&mut code)?;
                        let mut id = 0;
                        args.NavigationId(&mut id)?;
                        tx.send_if_modified(|state| {
                            if state.id != id {
                                return false;
                            }
                            state.completed = Some((code, error));
                            true
                        });
                    }
                    Ok(())
                })),
                &mut token,
            )?;
        }
        Ok(())
    }

    pub async fn verify(app: &tauri::AppHandle, url: &Url, id: u64) -> Option<PageCheck> {
        let _guard = SLOT.lock().await;
        let mut cancelled = CANCELLED.subscribe();
        if *cancelled.borrow() == id {
            return None;
        }
        let label = format!("verify_{}", SEQ.fetch_add(1, Ordering::Relaxed));
        let start = Instant::now();
        let win = WebviewWindowBuilder::new(
            app,
            label,
            WebviewUrl::External("about:blank".parse().ok()?),
        )
        .visible(false)
        .focused(false)
        .skip_taskbar(true)
        .incognito(true)
        .on_new_window(|_, _| NewWindowResponse::Deny)
        .on_download(|_, _| false)
        .on_navigation(|u| {
            u.as_str() == "about:blank"
                || (target(u.as_str()).is_some()
                    && !u.host_str().is_some_and(|h| h.ends_with(".localhost")))
        })
        .build()
        .ok()?;
        let mut pending = None;
        let review = async {
            let (tx, mut rx) = watch::channel(Navigation::default());
            let (ready, init) = oneshot::channel();
            win.with_webview(move |web| {
                // SAFETY: Tauri supplies a live controller on its owning thread.
                let configured =
                    unsafe { web.controller().CoreWebView2() }.and_then(|core| configure(core, tx));
                let _ = ready.send(configured.is_ok());
            })
            .ok()?;
            if !init.await.ok()? {
                return None;
            }
            win.navigate(url.clone()).ok()?;
            loop {
                rx.changed().await.ok()?;
                pending = None;
                let Some((code, error)) = rx.borrow_and_update().completed else {
                    continue;
                };
                if code == 0 {
                    let reason = match error {
                        COREWEBVIEW2_WEB_ERROR_STATUS_HOST_NAME_NOT_RESOLVED => {
                            "浏览器无法解析域名"
                        }
                        COREWEBVIEW2_WEB_ERROR_STATUS_CANNOT_CONNECT => "浏览器无法连接",
                        COREWEBVIEW2_WEB_ERROR_STATUS_TIMEOUT => "浏览器连接超时",
                        COREWEBVIEW2_WEB_ERROR_STATUS_CERTIFICATE_EXPIRED
                        | COREWEBVIEW2_WEB_ERROR_STATUS_CERTIFICATE_COMMON_NAME_IS_INCORRECT
                        | COREWEBVIEW2_WEB_ERROR_STATUS_CERTIFICATE_IS_INVALID
                        | COREWEBVIEW2_WEB_ERROR_STATUS_CERTIFICATE_REVOKED => {
                            return Some(PageCheck::new(url.as_str(), "restricted", "tls", "浏览器证书验证失败"));
                        }
                        COREWEBVIEW2_WEB_ERROR_STATUS_UNKNOWN
                        | COREWEBVIEW2_WEB_ERROR_STATUS_OPERATION_CANCELED => continue,
                        _ => return None,
                    };
                    return Some(PageCheck::new(url.as_str(), "dead", "connect", reason));
                }
                let mut last = None;
                let mut waiting_for_widget = false;
                let mut since = Instant::now();
                tokio::time::sleep(Duration::from_secs(1)).await;
                while !rx.has_changed().ok()? {
                    let end = win.url().ok()?;
                    target(end.as_str())?;
                    let (send, mut recv) = tokio::sync::mpsc::channel(1);
                    win.eval_with_callback(include_str!("verify/sample.js"), move |value| {
                        let _ = send.try_send(serde_json::from_str::<Sample>(&value).ok());
                    })
                    .ok()?;
                    let body = recv.recv().await?;
                    if rx.has_changed().ok()? {
                        break;
                    }
                    if let Some(sample) = body {
                        let mut result = sample.observe(&end, code as u16, &mut waiting_for_widget);
                        result.redirected = &end != url;
                        let signature = (end.clone(), result.kind, sample.signature());
                        if last.as_ref() != Some(&signature) {
                            last = Some(signature);
                            since = Instant::now();
                        }
                        if matches!(result.kind, "empty" | "loading") {
                            pending = Some(result);
                        } else if since.elapsed()
                            >= Duration::from_millis(if result.kind == "challengePending" {
                                3500
                            } else {
                                1500
                            })
                            && end == win.url().ok()?
                            && !rx.has_changed().ok()?
                        {
                            return Some(result);
                        } else {
                            pending = None;
                        }
                    } else {
                        last = None;
                        pending = None;
                    }
                    tokio::time::sleep(Duration::from_millis(500)).await;
                }
            }
        };
        let result = tokio::select! {
            _ = cancelled.wait_for(|value| *value == id) => Ok(None),
            observed = tokio::time::timeout(Duration::from_secs(30), review) => observed,
        }
        .unwrap_or_else(|_| {
            pending.or_else(|| {
                Some(PageCheck::new(
                    url.as_str(),
                    "restricted",
                    "loading",
                    "页面加载未完成",
                ))
            })
        });
        let _ = win.destroy();
        result.map(|mut r| {
            r.response_ms = start.elapsed().as_millis() as u64;
            r
        })
    }
}
