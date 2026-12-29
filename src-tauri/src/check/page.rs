use super::challenge::{self, Signals, Verdict};
use super::{client, normalize_url};
use scraper::{Html, Selector};
use serde::Serialize;
use std::{error::Error, sync::OnceLock, time::Instant};
use url::Url;

const MAX_HTML: usize = 128 * 1024;

/// One observation, never a final verdict about a bookmark's lifetime.
#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct PageCheck {
    pub status: &'static str,
    pub reason: String,
    pub kind: &'static str,
    pub http_status: Option<u16>,
    pub used_url: String,
    pub response_ms: u64,
    pub redirected: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub challenge_provider: Option<&'static str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub engine: Option<&'static str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub retry_after: Option<String>,
}

impl PageCheck {
    pub fn new(url: &str, status: &'static str, kind: &'static str, reason: &str) -> Self {
        Self {
            status,
            kind,
            reason: reason.into(),
            http_status: None,
            used_url: url.into(),
            response_ms: 0,
            redirected: false,
            challenge_provider: None,
            engine: None,
            retry_after: None,
        }
    }
}

pub fn target(raw: &str) -> Option<Url> {
    let raw = raw.trim();
    let url = if raw.contains("://") {
        Url::parse(raw).ok()?
    } else {
        Url::parse(&normalize_url(raw)).ok()?
    };
    (matches!(url.scheme(), "http" | "https")
        && url.has_host()
        && url.username().is_empty()
        && url.password().is_none())
    .then_some(url)
}

fn contains(text: &str, phrases: &[&str]) -> bool {
    phrases.iter().any(|phrase| text.contains(phrase))
}

fn inspect_body(code: u16) -> bool {
    matches!(code, 200..=299 | 403 | 500..=599)
}

// An SPA shell is not proof that the application finished rendering.
fn shell(doc: &Html) -> bool {
    if doc
        .select(&Selector::parse("img[src],video,audio,svg,canvas,iframe,input,button").unwrap())
        .next()
        .is_some()
    {
        return false;
    }
    let Some(body) = doc.select(&Selector::parse("body").unwrap()).next() else {
        return true;
    };
    let mut words = String::new();
    for node in body.descendants() {
        let Some(text) = node.value().as_text() else {
            continue;
        };
        if text.trim().is_empty()
            || node
                .ancestors()
                .filter_map(scraper::ElementRef::wrap)
                .any(|el| {
                    matches!(
                        el.value().name(),
                        "script" | "style" | "noscript" | "template"
                    ) || el.attr("hidden").is_some()
                })
        {
            continue;
        }
        if text.len() > 100 {
            return false;
        }
        words.push_str(text.trim());
        if words.len() > 100 {
            return false;
        }
    }
    matches!(
        words.to_ascii_lowercase().trim_end_matches(['.', '…', ' ']),
        "" | "loading" | "please wait" | "加载中" | "正在加载" | "请稍候"
    )
}

// Some verification gateways return only a script that sets a cookie and
// reloads the same page. A 521 by itself can also be a real origin outage.
fn browser_challenge(doc: &Html) -> bool {
    let Some(script) = doc.select(&Selector::parse("script").unwrap()).next() else {
        return false;
    };
    let script = script.text().collect::<String>();
    if doc.root_element().text().collect::<String>().trim() != script.trim() {
        return false;
    }
    let compact: String = script.split_ascii_whitespace().collect();
    compact.contains("document.cookie=")
        && contains(
            &compact,
            &[
                "location.href=location.pathname+location.search",
                "location.reload(",
            ],
        )
}

fn features(
    doc: &Html,
    body: &str,
    url: &Url,
    code: u16,
) -> Option<(&'static str, &'static str, &'static str)> {
    if body.len() <= 16 * 1024 && body.contains("document.cookie") && browser_challenge(doc) {
        return Some(("ok", "challenge", "需要浏览器验证"));
    }
    let first = |selector: &str| {
        doc.select(&Selector::parse(selector).unwrap())
            .next()
            .map(|el| el.text().collect::<String>().trim().to_lowercase())
            .unwrap_or_default()
    };
    let title = first("title");
    let heading = first("h1");
    let main = format!("{title} {heading}");
    let html = body.to_ascii_lowercase();
    let closing = [
        "permanently closed",
        "permanently shut down",
        "permanently discontinued",
        "本站已停止运营",
        "网站已永久关闭",
        "本站永久关闭",
        "本站已永久关闭",
        "网站停止运营公告",
    ];
    if contains(&main, &closing)
        && (contains(&title, &closing) && contains(&heading, &closing)
            || contains(
                &html,
                &[
                    "感谢",
                    "停止服务",
                    "不再提供",
                    "thank you",
                    "no longer available",
                ],
            ))
    {
        return Some(("error", "closed", "原站公告永久停止运营"));
    }
    if contains(
        &main,
        &[
            "under maintenance",
            "scheduled maintenance",
            "网站维护中",
            "系统维护中",
            "系统正在升级",
        ],
    ) && contains(
        &html,
        &["稍后", "恢复", "try again", "back soon", "be back"],
    ) {
        return Some(("ok", "maintenance", "网站正在维护"));
    }
    if contains(
        &main,
        &[
            "not available in your region",
            "unavailable in your country",
            "地区暂不支持访问",
            "所在地区无法访问",
            "仅限特定地区访问",
        ],
    ) {
        return Some(("ok", "access", "存在地区访问限制"));
    }
    if contains(
        &main,
        &[
            "welcome to nginx",
            "apache2 default page",
            "iis windows server",
        ],
    ) {
        return Some(("restricted", "defaultPage", "仅显示服务器默认页面"));
    }
    if code == 403 && title.contains("cloudflare") && heading.contains("you have been blocked") {
        return Some(("ok", "access", "Cloudflare 已限制本次访问"));
    }
    // A block page can still load a verification script in the background.
    if contains(
        &main,
        &[
            "you have been blocked",
            "your access has been blocked",
            "您的访问已被阻止",
            "您的请求已被拦截",
        ],
    ) {
        return Some(("restricted", "denied", "网站已拒绝本次访问"));
    }
    let login = contains(&main, &["登录", "登入", "sign in", "log in", "login"]);
    let login_path = url
        .path()
        .split('/')
        .any(|p| matches!(p, "login" | "signin" | "sign-in" | "auth"));
    if (login || login_path)
        && (doc
            .select(&Selector::parse("input[type=password i]").unwrap())
            .next()
            .is_some()
            || (login
                && (login_path || contains(&html, &["扫码登录", "验证码登录", "sign in with"]))))
    {
        return Some(("ok", "login", "需要登录"));
    }
    if contains(
        &main,
        &[
            "会员专享",
            "仅限会员",
            "members only",
            "subscription required",
        ],
    ) && contains(&html, &["立即开通", "请登录", "subscribe", "sign in"])
    {
        return Some(("ok", "membership", "需要会员权限"));
    }
    if contains(
        &main,
        &[
            "domain is for sale",
            "buy this domain",
            "域名出售",
            "域名正在出售",
            "domain parking",
            "domain has expired",
            "域名已过期",
            "域名停放",
        ],
    ) && contains(
        &html,
        &[
            "make an offer",
            "buy now",
            "购买域名",
            "联系购买",
            "renew now",
            "立即续费",
            "related searches",
        ],
    ) {
        return Some(("error", "parked", "疑似域名停放"));
    }
    let missing = [
        "page not found",
        "页面不存在",
        "页面已删除",
        "资源已被删除",
        "文章已下架",
        "找不到页面",
    ];
    if (contains(&main, &missing)
        && (main.contains("404") || (contains(&title, &missing) && contains(&heading, &missing))))
        || (title.starts_with("404") && heading.starts_with("404"))
    {
        return Some(("error", "soft404", "疑似页面不存在"));
    }
    let outages = [
        "bad gateway",
        "service unavailable",
        "gateway timeout",
        "internal server error",
        "服务暂不可用",
        "服务器内部错误",
    ];
    if contains(&main, &outages)
        && (contains(&main, &["500", "502", "503", "504"])
            || (contains(&title, &outages) && contains(&heading, &outages)))
    {
        return Some(("error", "server", "页面显示服务器错误"));
    }
    if contains(
        &main,
        &["access denied", "forbidden", "拒绝访问", "访问被拒绝"],
    ) && (main.contains("403") || title == heading)
    {
        return Some(("restricted", "denied", "服务器拒绝请求"));
    }
    if (200..300).contains(&code) && shell(doc) {
        return Some(("restricted", "shell", "等待页面渲染"));
    }
    None
}

pub fn response(url: &Url, code: u16, html: &str, challenge: bool) -> PageCheck {
    classify_response(url, code, html, challenge, None)
}

pub(crate) fn classify_response(
    url: &Url,
    code: u16,
    html: &str,
    challenge: bool,
    rendered: Option<&Signals>,
) -> PageCheck {
    let mut provider = None;
    let (status, kind, reason) = match code {
        401 => ("ok", "login", "需要身份认证"),
        407 => ("restricted", "proxy", "代理需要认证"),
        429 => ("restricted", "rate", "请求过于频繁"),
        404 if challenge => ("restricted", "denied", "验证响应与状态码冲突"),
        404 | 410 => ("error", "missing", ""),
        _ if challenge => {
            provider = Some("Cloudflare");
            ("ok", "challenge", "需要人机验证")
        }
        _ => {
            let hint = if !html.is_empty() && inspect_body(code) {
                let doc = Html::parse_document(html);
                let base = features(&doc, html, url, code);
                // Explicit content errors, login and membership take priority.
                if base.is_none() || matches!(base, Some((_, "shell", _))) {
                    let extracted;
                    let signals = match rendered {
                        Some(s) => s,
                        None => {
                            extracted = Signals::html(&doc);
                            &extracted
                        }
                    };
                    match challenge::classify(signals, code) {
                        Verdict::Confirmed(name) => {
                            provider = name;
                            Some(("ok", "challenge", "需要人机验证"))
                        }
                        Verdict::Possible => {
                            Some(("restricted", "challengePending", "疑似安全验证"))
                        }
                        Verdict::None => base,
                    }
                } else {
                    base
                }
            } else {
                None
            };
            hint.unwrap_or(match code {
                200..=299 => ("ok", "page", ""),
                300..=399 => ("restricted", "redirect", "重定向未完成"),
                403 => ("restricted", "denied", "服务器拒绝请求"),
                500..=599 => ("error", "server", "服务暂不可用"),
                _ => ("error", "http", ""),
            })
        }
    };
    let mut result = PageCheck::new(url.as_str(), status, kind, reason);
    result.challenge_provider = provider;
    result.http_status = Some(code);
    if reason.is_empty() {
        result.reason = format!("HTTP {code}");
    }
    result
}

// Diagnose only the bookmark request itself. Never retry outside the configured proxy.
fn transport(url: &Url, e: &reqwest::Error) -> PageCheck {
    let mut cause = e.source();
    let mut detail = String::new();
    while let Some(err) = cause {
        detail.push_str(&err.to_string().to_ascii_lowercase());
        cause = err.source();
    }
    let (status, kind, reason) = if e.is_redirect() {
        ("restricted", "redirect", "重定向异常")
    } else if contains(&detail, &["proxy", "tunnel", "代理"]) {
        ("restricted", "proxy", "代理连接异常")
    } else if contains(
        &detail,
        &[
            "certificate",
            "tls",
            "ssl",
            "schannel",
            "证书",
            "0x800b",
            "0x800903",
        ],
    ) {
        ("restricted", "tls", "证书或加密连接异常")
    } else if contains(
        &detail,
        &[
            "dns",
            "11001",
            "name resolution",
            "主机不知道",
            "不知道这样的主机",
        ],
    ) {
        ("dead", "dns", "域名解析失败")
    } else if e.is_timeout() {
        ("dead", "timeout", "请求超时")
    } else if e.is_connect() {
        ("dead", "connect", "连接失败")
    } else {
        ("restricted", "transport", "未能完成请求")
    };
    PageCheck::new(url.as_str(), status, kind, reason)
}

pub async fn check_page(raw: &str, retry: bool) -> PageCheck {
    static CLIENT: OnceLock<reqwest::Client> = OnceLock::new();
    let Some(url) = target(raw) else {
        return PageCheck::new(raw, "restricted", "invalid", "网址格式不支持");
    };
    let start = Instant::now();
    static RETRY: OnceLock<reqwest::Client> = OnceLock::new();
    let http = if retry {
        RETRY.get_or_init(|| super::timed_client(25))
    } else {
        CLIENT.get_or_init(client)
    };
    let mut result = match http.get(url.clone()).send().await {
        Ok(mut resp) => {
            let code = resp.status().as_u16();
            let challenge = resp
                .headers()
                .get("cf-mitigated")
                .is_some_and(|h| h == "challenge");
            let is_html = resp
                .headers()
                .get("content-type")
                .and_then(|h| h.to_str().ok())
                .is_none_or(|h| h.to_ascii_lowercase().contains("html"));
            let mut bytes = Vec::new();
            if is_html && !challenge && inspect_body(code) {
                while bytes.len() < MAX_HTML {
                    let Ok(Some(chunk)) = resp.chunk().await else {
                        break;
                    };
                    bytes.extend_from_slice(&chunk[..chunk.len().min(MAX_HTML - bytes.len())]);
                }
            }
            let mut observed = response(
                resp.url(),
                code,
                &String::from_utf8_lossy(&bytes),
                challenge,
            );
            observed.redirected = resp.url() != &url;
            observed.retry_after = resp
                .headers()
                .get(reqwest::header::RETRY_AFTER)
                .and_then(|v| v.to_str().ok())
                .map(str::to_owned);
            if observed.kind == "page" && is_html && bytes.is_empty() {
                observed.status = "restricted";
                observed.kind = "shell";
                observed.reason = "尚未收到页面内容".into();
            }
            if observed.redirected && observed.kind == "page" {
                observed.reason = "已重定向".into();
            }
            observed
        }
        Err(e) => transport(&url, &e),
    };
    result.response_ms = start.elapsed().as_millis() as u64;
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn script_only_521_is_a_browser_challenge() {
        use std::io::{Read, Write};
        let server = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}/", server.local_addr().unwrap());
        std::thread::spawn(move || {
            let (mut stream, _) = server.accept().unwrap();
            let mut request = [0; 2048];
            let _ = stream.read(&mut request);
            // No Content-Type header, as observed on a browser verification page.
            let body = "<script>document.cookie = 'test=1'; location.href = location.pathname + location.search</script>";
            write!(
                stream,
                "HTTP/1.1 521 Unknown\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                body.len(),
                body
            )
            .unwrap();
        });
        let result = check_page(&url, false).await;
        assert_eq!(result.http_status, Some(521));
        assert_eq!((result.status, result.kind), ("ok", "challenge"));
        assert_eq!(result.reason, "需要浏览器验证");
    }

    #[test]
    fn verification_uses_page_context() {
        let url = Url::parse("https://example.test/").unwrap();
        for (code, html, expected) in [
            (403, "<h1>skillsmp.com</h1><h2>正在进行安全验证</h2><p>本网站使用安全服务防护恶意自动程序。</p><div class='cf-turnstile'></div>", "challenge"),
            (200, "<h3>請完成安全驗證</h3><button aria-label='請拖動滑塊完成拼圖' role='slider'></button>", "challenge"),
            (503, "<p>VERIFY YOU’RE HUMAN</p><iframe src='https://newassets.hcaptcha.com/captcha/v1'></iframe>", "challenge"),
            (200, "<h2>正在进行安全验证</h2>", "challengePending"),
            (403, "<h1>安全验证</h1><p>安全验证</p>", "challengePending"),
            (200, "<title>文章</title><article>这是一篇文章</article><form><h2>人机验证</h2><div class='g-recaptcha'></div><button>评论</button></form>", "page"),
            (200, "<title>登录</title><form><input type=password><div class='cf-turnstile'></div></form>", "login"),
            (200, "<title>如何设置人机验证</title><article>教程：如何嵌入验证码</article><script src='https://www.google.com/recaptcha/api.js'></script>", "page"),
            (200, "<h1>新闻</h1><div hidden><h2>安全验证</h2><div id='captcha'></div></div>", "page"),
            (503, "<h1>503 Service Unavailable</h1><h2>安全验证</h2><div class='cf-turnstile'></div>", "server"),
            (403, "<title>Access denied</title><p>Forbidden</p>", "denied"),
            (403, "<title>Attention Required! | Cloudflare</title><h1>Sorry, you have been blocked</h1><script src='/cdn-cgi/challenge-platform/orchestrate'></script><div class='captcha'></div>", "access"),
            (200, "<h2>安全验证</h2><p>本站防护恶意自动程序</p>", "challenge"),
            (200, "<p>新闻内容</p><script src='https://www.google.com/recaptcha/api.js'></script>", "page"),
            (200, "<h3>请完成验证</h3><button role='slider'>向右滑动</button>", "challenge"),
            (403, "<h2><span>安全验证</span></h2><form><div class='g-recaptcha'></div></form>", "challenge"),
            (200, "<form><textarea></textarea><span class='g-recaptcha'>Verify you are human</span></form>", "page"),
            (200, "<article>文章</article><div aria-modal='true'><h2>安全验证</h2><div id='captcha'></div></div>", "challenge"),
        ] {
            assert_eq!(response(&url, code, html, false).kind, expected, "{html}");
        }
    }

    #[test]
    fn provider_is_only_reported_for_verified_gates() {
        let url = Url::parse("https://example.test/").unwrap();
        for (marker, provider) in [
            ("cf-turnstile", "Cloudflare"),
            ("g-recaptcha", "reCAPTCHA"),
            ("h-captcha", "hCaptcha"),
            ("TencentCaptcha", "腾讯防水墙"),
            ("aliyun-captcha", "阿里云验证码"),
            ("geetest_panel", "极验"),
            ("yidun_slider", "网易易盾"),
            ("jsl-captcha", "加速乐"),
        ] {
            let html = format!("<h2>安全验证</h2><div class='{marker}'></div>");
            assert_eq!(
                response(&url, 403, &html, false).challenge_provider,
                Some(provider)
            );
            for code in [404, 407, 410, 429] {
                let r = response(&url, code, &html, true);
                assert_ne!(r.status, "ok");
                assert_eq!(r.challenge_provider, None);
            }
        }
    }

    #[test]
    fn signals_require_context() {
        let url = Url::parse("https://example.org/a").unwrap();
        for (code, body, kind) in [
            (
                403,
                "<title>Just a moment...</title><div id='cf-chl-1'>",
                "challenge",
            ),
            (
                503,
                "<title>安全验证</title><form id='captcha'>",
                "challenge",
            ),
            (200, "<title>登录</title><input type=password>", "login"),
            (200, "<title>登录</title>扫码登录", "login"),
            (
                200,
                "<title>502 Bad Gateway</title><h1>Bad Gateway</h1>",
                "server",
            ),
            (
                200,
                "<title>403 Forbidden</title><h1>Access denied</h1>",
                "denied",
            ),
            (200, "<title>帮助文档</title><p>502 Bad Gateway</p>", "page"),
            (200, "<title>会员专享</title>立即开通", "membership"),
            (200, "<title>404</title><h1>页面不存在</h1>", "soft404"),
            (
                200,
                "<title>App</title><script>load()</script><div id='app'></div>",
                "shell",
            ),
            (
                200,
                "<body>加载中…<noscript>请启用 JS</noscript></body>",
                "shell",
            ),
            (200, "<img src='x.jpg'>", "page"),
            (200, "<p>Hi</p>", "page"),
            (200, "<title>Domain is for sale</title>Buy Now", "parked"),
            (
                200,
                "<title>本站已永久关闭</title><h1>感谢各位用户</h1>",
                "closed",
            ),
            (
                200,
                "<title>行业动态</title><article>某网站已永久关闭，感谢用户</article>",
                "page",
            ),
            (
                503,
                "<title>网站维护中</title><h1>稍后恢复</h1>",
                "maintenance",
            ),
            (403, "<h1>Not available in your region</h1>", "access"),
            (200, "<title>Welcome to nginx!</title>", "defaultPage"),
            (
                200,
                "<title>文章</title>页面不存在、登录、人机验证、验证码",
                "page",
            ),
            (404, "<title>登录</title><input type=password>", "missing"),
            (403, "", "denied"),
            (401, "", "login"),
            (407, "", "proxy"),
            (429, "", "rate"),
            (503, "", "server"),
            (521, "<title>Web server is down</title>", "server"),
            (521, "<script>document.cookie='stats=1'</script>", "server"),
            (
                503,
                "<html><head><script>document.cookie='x';location.reload()</script></head></html>",
                "challenge",
            ),
            (
                521,
                "<h1>Outage</h1><script>document.cookie='x';location.reload()</script>",
                "server",
            ),
            (
                404,
                "<script>document.cookie='x';location.reload()</script>",
                "missing",
            ),
            (410, "", "missing"),
        ] {
            assert_eq!(response(&url, code, body, false).kind, kind);
        }
        assert_eq!(response(&url, 403, "", true).kind, "challenge");
        assert_eq!(response(&url, 404, "", true).kind, "denied");
        assert!(target("https://user:pass@example.org").is_none());
        assert!(target("file:///test").is_none());
    }
}
