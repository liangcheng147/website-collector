use crate::check::page::{target, PageCheck};

#[cfg(all(test, windows, feature = "webview-smoke"))]
#[test]
#[ignore = "requires a Windows desktop and WebView2"]
fn local_webview_review() {
    use std::io::{Read, Write};
    use std::net::TcpListener;
    use std::sync::{
        atomic::{AtomicBool, Ordering},
        Arc,
    };
    use std::time::Duration;

    let server = TcpListener::bind("127.0.0.1:0").unwrap();
    let url = format!("http://{}/login", server.local_addr().unwrap());
    server.set_nonblocking(true).unwrap();
    let done = Arc::new(AtomicBool::new(false));
    let stop = done.clone();
    let worker = std::thread::spawn(move || {
        while !stop.load(Ordering::Relaxed) {
            if let Ok((mut stream, _)) = server.accept() {
                let _ = stream.set_read_timeout(Some(Duration::from_secs(1)));
                let mut request = [0; 2048];
                let _ = stream.read(&mut request);
                let body = "<html><head><title>Sign in</title></head><body><input type=password></body></html>";
                let _ = write!(stream, "HTTP/1.1 403 Forbidden\r\nContent-Type: text/html\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}", body.len(), body);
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
                let result = verify_site(&handle, &url).await;
                let _ = tx.send(result);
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
    let observed = rx.try_recv().unwrap();
    assert_eq!(observed.http_status, Some(403), "{observed:?}");
    assert_eq!(observed.kind, "login", "{observed:?}");
}

/// WebView2 observes the top-level response. A failed probe is not itself a failed site.
pub async fn verify_site(app: &tauri::AppHandle, raw: &str) -> PageCheck {
    let Some(url) = target(raw) else {
        return PageCheck::new(raw, "restricted", "invalid", "网址格式不支持");
    };
    #[cfg(windows)]
    if let Some(observation) = windows::verify(app, &url).await {
        return observation;
    }
    let _ = (app, url);
    PageCheck::new(raw, "restricted", "unverified", "浏览器复核未完成")
}

#[cfg(windows)]
mod windows {
    use super::*;
    use crate::check::page::response;
    use std::{
        sync::atomic::{AtomicU64, Ordering},
        time::{Duration, Instant},
    };
    use tauri::{webview::NewWindowResponse, WebviewUrl, WebviewWindowBuilder};
    use tokio::sync::{mpsc, oneshot};
    use url::Url;
    use webview2_com::{
        BasicAuthenticationRequestedEventHandler, Microsoft::Web::WebView2::Win32::*,
        NavigationCompletedEventHandler, PermissionRequestedEventHandler,
    };
    use windows_core::Interface;

    static SEQ: AtomicU64 = AtomicU64::new(0);
    static SLOT: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

    fn configure(
        core: ICoreWebView2,
        tx: mpsc::UnboundedSender<(i32, COREWEBVIEW2_WEB_ERROR_STATUS)>,
    ) -> windows_core::Result<()> {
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
            core.add_NavigationCompleted(
                &NavigationCompletedEventHandler::create(Box::new(move |_, args| {
                    if let Some(args) = args {
                        let mut code = 0;
                        let mut error = COREWEBVIEW2_WEB_ERROR_STATUS_UNKNOWN;
                        args.WebErrorStatus(&mut error)?;
                        args.cast::<ICoreWebView2NavigationCompletedEventArgs2>()?
                            .HttpStatusCode(&mut code)?;
                        let _ = tx.send((code, error));
                    }
                    Ok(())
                })),
                &mut token,
            )?;
        }
        Ok(())
    }

    pub async fn verify(app: &tauri::AppHandle, url: &Url) -> Option<PageCheck> {
        let _guard = SLOT.lock().await;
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
        let result = tokio::time::timeout(Duration::from_secs(15), async {
            let (tx, mut rx) = mpsc::unbounded_channel();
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
            let (code, error) = loop {
                let (code, error) = rx.recv().await?;
                if code != 0 || error != COREWEBVIEW2_WEB_ERROR_STATUS_UNKNOWN {
                    break (code, error);
                }
            };
            if code == 0 {
                let reason = match error {
                    COREWEBVIEW2_WEB_ERROR_STATUS_HOST_NAME_NOT_RESOLVED => "浏览器无法解析域名",
                    COREWEBVIEW2_WEB_ERROR_STATUS_CANNOT_CONNECT => "浏览器无法连接",
                    COREWEBVIEW2_WEB_ERROR_STATUS_TIMEOUT => "浏览器连接超时",
                    _ => return None,
                };
                return Some(PageCheck::new(url.as_str(), "dead", "connect", reason));
            }
            let end = win.url().ok()?;
            target(end.as_str())?;
            let (send, mut recv) = mpsc::unbounded_channel();
            win.eval_with_callback(
                "document.documentElement.outerHTML.slice(0, 65536)",
                move |value| {
                    let _ = send.send(serde_json::from_str::<String>(&value).unwrap_or_default());
                },
            )
            .ok()?;
            let body = recv.recv().await?;
            if end != win.url().ok()? {
                return None;
            }
            let mut result = response(&end, code as u16, &body, false);
            result.redirected = &end != url;
            Some(result)
        })
        .await
        .ok()
        .flatten();
        let _ = win.destroy();
        result.map(|mut r| {
            r.response_ms = start.elapsed().as_millis() as u64;
            r
        })
    }
}
