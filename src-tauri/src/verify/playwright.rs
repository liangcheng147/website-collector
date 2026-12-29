use super::{render::Sample, target, PageCheck, CANCELLED};
use serde::Deserialize;
use std::{
    path::Path,
    process::Stdio,
    time::{Duration, Instant},
};
use tokio::{
    io::{AsyncBufReadExt, AsyncWriteExt, BufReader, Lines},
    process::{Child, ChildStdout, Command},
    sync::Mutex,
};
use url::Url;

struct Worker {
    child: Child,
    output: Lines<BufReader<ChildStdout>>,
}

static WORKER: Mutex<Option<Worker>> = Mutex::const_new(None);

#[derive(Deserialize, Default)]
#[serde(default)]
struct Reply {
    id: u64,
    url: String,
    status: u16,
    body: Option<Sample>,
    error: String,
    appeared: bool,
    challenge: bool,
    retry: Option<String>,
}

impl Reply {
    fn classify(self, original: &Url) -> Option<PageCheck> {
        let raw = original.as_str();
        if !self.error.is_empty() {
            let (state, kind, reason) = match self.error.as_str() {
                "engine" => return None,
                "net::ERR_NAME_NOT_RESOLVED" => ("dead", "dns", "浏览器无法解析域名"),
                "net::ERR_CONNECTION_REFUSED"
                | "net::ERR_CONNECTION_TIMED_OUT"
                | "net::ERR_TIMED_OUT"
                | "net::ERR_CONNECTION_RESET" => ("dead", "connect", "浏览器无法连接"),
                "loading" => ("restricted", "loading", "页面加载未完成"),
                e if e.contains("CERT_") || e.contains("SSL_") => {
                    ("restricted", "tls", "浏览器证书或加密连接异常")
                }
                e if e.contains("PROXY") || e.contains("TUNNEL") => {
                    ("restricted", "proxy", "浏览器代理异常")
                }
                _ => ("restricted", "unverified", "浏览器导航未完成"),
            };
            return Some(PageCheck::new(raw, state, kind, reason));
        }
        let end = target(&self.url)?;
        let mut result = if self.challenge || self.status == 429 {
            crate::check::page::response(&end, self.status, "", self.challenge)
        } else {
            let mut appeared = self.appeared;
            self.body?.observe(&end, self.status, &mut appeared)
        };
        result.redirected = end != *original;
        result.retry_after = self.retry;
        Some(result)
    }
}

impl Worker {
    fn start(dir: &Path) -> Option<Self> {
        let mut child = Command::new(dir.join("runtime/node.exe"))
            .current_dir(dir)
            .arg("worker.cjs")
            .env_remove("NODE_OPTIONS")
            .env_remove("NODE_PATH")
            .creation_flags(0x08000000) // CREATE_NO_WINDOW
            .kill_on_drop(true)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(if cfg!(test) {
                Stdio::inherit()
            } else {
                Stdio::null()
            })
            .spawn()
            .map_err(|e| eprintln!("Review engine unavailable: {}", e.kind()))
            .ok()?;
        let output = BufReader::new(child.stdout.take()?).lines();
        Some(Self { child, output })
    }
    async fn request(&mut self, url: &Url, id: u64) -> Option<PageCheck> {
        let mut line = serde_json::to_vec(&serde_json::json!({
            "id": id, "url": url.as_str(), "budget": 30000,
            "sample": include_str!("sample.js"),
        }))
        .ok()?;
        line.push(b'\n');
        self.child.stdin.as_mut()?.write_all(&line).await.ok()?;
        let line = self.output.next_line().await.ok()??;
        let reply: Reply = serde_json::from_str(&line)
            .map_err(|_| eprintln!("Invalid review result"))
            .ok()?;
        if reply.id != id {
            return None;
        }
        reply.classify(url)
    }
}

pub(super) async fn verify(dir: &Path, url: &Url, id: u64) -> Option<PageCheck> {
    let mut slot = WORKER.lock().await;
    let mut cancel = CANCELLED.subscribe();
    if *cancel.borrow() == id {
        return None;
    }
    let start = Instant::now();
    if !matches!(slot.as_mut().map(|w| w.child.try_wait()), Some(Ok(None))) {
        *slot = Worker::start(dir);
    }
    let worker = slot.as_mut()?;
    let result = tokio::select! {
        _ = cancel.wait_for(|current| *current == id) => None,
        reply = tokio::time::timeout(Duration::from_secs(116), worker.request(url, id)) =>
            reply.ok().flatten(),
    };
    if result.is_none() {
        // Never let cancelled replies leak into the next navigation.
        let mut old = slot.take()?;
        drop(old.child.stdin.take());
        if tokio::time::timeout(Duration::from_secs(2), old.child.wait())
            .await
            .is_err()
        {
            let _ = old.child.kill().await;
        }
    }
    result.map(|mut page| {
        page.engine = Some("Playwright · Edge");
        page.response_ms = start.elapsed().as_millis() as u64;
        page
    })
}
