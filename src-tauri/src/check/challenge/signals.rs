use super::contains;
use scraper::{ElementRef, Html, Selector};
use serde::Deserialize;

#[derive(Default)]
pub(crate) struct Signals {
    pub headings: String,
    pub body: String,
    pub labels: String,
    pub length: usize,
    pub links: usize,
    pub article: bool,
    pub password: bool,
    pub overlay: bool,
    pub widget: bool,
    pub local: bool,
    pub resource: bool,
    pub appeared: bool,
    pub provider: Option<&'static str>,
}

// Only bounded identifiers and resource paths are passed from the WebView.
#[derive(Deserialize)]
pub(crate) struct Marker {
    key: String,
    local: bool,
    overlay: bool,
    script: bool,
}

fn vendor(key: &str) -> Option<&'static str> {
    [
        (
            "Cloudflare",
            &[
                "cf-turnstile",
                "cf-chl-",
                "challenge-platform",
                "challenges.cloudflare.com",
                "_cf_chl_opt",
            ][..],
        ),
        (
            "reCAPTCHA",
            &["g-recaptcha", "/recaptcha/", "recaptcha.net"],
        ),
        ("hCaptcha", &["h-captcha", "hcaptcha.com", "hcaptcha-"]),
        (
            "腾讯防水墙",
            &[
                "tcaptcha",
                "tencentcaptcha",
                "captcha.qq.com",
                "turing.captcha.qcloud.com",
            ],
        ),
        (
            "阿里云验证码",
            &[
                "aliyun-captcha",
                "aliyuncaptcha",
                "nocaptcha",
                "nc_wrapper",
                "nc-container",
                "captcha.alicdn.com",
            ],
        ),
        ("极验", &["geetest", "gt_slider", "gt_captcha"]),
        (
            "网易易盾",
            &["yidun", "cstaticdun.126.net", "captcha.dun.163.com"],
        ),
        ("加速乐", &["__jsl_clearance", "jsl-captcha"]),
    ]
    .into_iter()
    .find_map(|(name, keys)| contains(key, keys).then_some(name))
}

#[derive(Clone, Copy, Default)]
struct Context {
    local: bool,
    heading: bool,
    overlay: bool,
    depth: u8,
}

fn hidden(el: ElementRef<'_>) -> bool {
    el.attr("hidden").is_some()
        || el.attr("aria-hidden") == Some("true")
        || matches!(
            el.value().name(),
            "template" | "noscript" | "style" | "meta" | "link"
        )
        || el.attr("style").is_some_and(|s| {
            contains(
                &s.to_ascii_lowercase().replace(' ', ""),
                &["display:none", "visibility:hidden"],
            )
        })
}

fn append(out: &mut String, text: &str, limit: usize) {
    if out.len() >= limit {
        return;
    }
    out.push(' ');
    out.extend(text.chars().take(limit - out.len()));
}

impl Signals {
    pub fn observe(&mut self, item: &Marker) {
        let key = item.key.to_ascii_lowercase();
        let provider = vendor(&key);
        if provider.is_none()
            && !contains(
                &key,
                &[
                    "captcha",
                    "verify-slider",
                    "verify_slider",
                    "puzzle-slider",
                    "role=slider",
                    "challenge-form",
                    "turnstile",
                ],
            )
        {
            return;
        }
        if item.script {
            self.resource = true;
            if self.provider.is_none() {
                self.provider = provider;
            }
        } else if item.local && !item.overlay {
            if !self.widget {
                self.local = true;
            }
        } else {
            self.local = false;
            self.widget = true;
            self.overlay |= item.overlay;
            if provider.is_some() {
                self.provider = provider;
            }
        }
    }

    pub fn html(doc: &Html) -> Self {
        let mut s = Self::default();
        s.scan(doc.root_element(), Context::default());
        s
    }

    // Carry visibility and form scope down the tree once. Avoid an ancestor
    // walk per element and bound recursion on malformed pages.
    fn scan(&mut self, el: ElementRef<'_>, mut ctx: Context) {
        if ctx.depth >= 96 || hidden(el) {
            return;
        }
        let tag = el.value().name();
        let source = el
            .attr("src")
            .unwrap_or("")
            .split(['?', '#'])
            .next()
            .unwrap_or("");
        if tag == "script" {
            let inline = source.is_empty()
                && el
                    .text()
                    .any(|t| contains(t, &["window._cf_chl_opt", "/cdn-cgi/challenge-platform/"]));
            if inline || !source.is_empty() {
                let key = if inline {
                    "challenge-platform".into()
                } else {
                    source.chars().take(256).collect()
                };
                self.observe(&Marker {
                    key,
                    local: false,
                    overlay: false,
                    script: true,
                });
            }
            return;
        }
        if tag == "input" {
            let ty = el.attr("type").unwrap_or("");
            if ty.eq_ignore_ascii_case("hidden") {
                return;
            }
            self.password |= ty.eq_ignore_ascii_case("password");
        }
        self.links += usize::from(tag == "a" && el.attr("href").is_some());
        self.article |= tag == "article";
        ctx.heading |=
            matches!(tag, "title" | "h1" | "h2" | "h3") || el.attr("role") == Some("heading");
        ctx.overlay |=
            el.attr("aria-modal") == Some("true") || (tag == "dialog" && el.attr("open").is_some());
        if let Some(label) = el.attr("aria-label").or_else(|| el.attr("title")) {
            append(&mut self.labels, label, 512);
        }
        if el.attr("id").is_some()
            || el.attr("class").is_some()
            || el.attr("role") == Some("slider")
            || tag == "iframe"
        {
            let key = format!(
                "{} {} {} role={}",
                el.attr("id").unwrap_or(""),
                el.attr("class").unwrap_or(""),
                if tag == "iframe" { source } else { "" },
                el.attr("role").unwrap_or("")
            );
            self.observe(&Marker {
                key,
                local: ctx.local,
                overlay: ctx.overlay,
                script: false,
            });
        }
        // A verification gate may itself be a form. Discount a widget only
        // when it belongs to an ordinary login, signup, or comment form.
        ctx.local |= matches!(tag, "footer" | "aside") || (tag == "form" &&
            el.select(&Selector::parse("textarea,input[type=email i],input[type=password i],input[autocomplete=username]").unwrap()).next().is_some());
        ctx.depth += 1;
        for node in el.children() {
            if let Some(child) = ElementRef::wrap(node) {
                self.scan(child, ctx);
            } else if let Some(t) = node.value().as_text() {
                let text = t.trim();
                if text.is_empty() {
                    continue;
                }
                self.length += text.chars().count();
                if ctx.heading {
                    append(&mut self.headings, text, 1024);
                } else {
                    append(&mut self.body, text, 2048);
                }
            }
        }
    }
}
