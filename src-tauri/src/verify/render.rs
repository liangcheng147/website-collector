use crate::check::page::{response, PageCheck};
use serde::Deserialize;
use url::Url;

#[derive(Deserialize, Default)]
pub(super) struct Sample {
    title: String,
    heading: String,
    text: String,
    length: usize,
    media: bool,
    form: bool,
    loading: bool,
    password: bool,
    challenge: bool,
    main: bool,
    links: usize,
}

impl Sample {
    // Small changes to counters, recommendations or ads should not stall a page.
    pub(super) fn signature(&self) -> (String, usize, bool, bool) {
        let title = self.title.chars().filter(|c| !c.is_ascii_digit()).collect();
        (title, self.length.min(2048) / 256, self.media, self.form)
    }

    pub(super) fn classify(&self, url: &Url, code: u16) -> PageCheck {
        // Feed only bounded, escaped text and explicit DOM signals to the same
        // classifier as HTTP. Never persist these fragments as check evidence.
        let escape = |s: &str| s.replace('&', "&amp;").replace('<', "&lt;");
        let hints = format!(
            "<title>{}</title><h1>{}</h1>{}{}{}",
            escape(&self.title),
            escape(&self.heading),
            escape(&self.text),
            if self.password {
                "<input type=password>"
            } else {
                ""
            },
            if self.challenge {
                "<div class=captcha></div>"
            } else {
                ""
            }
        );
        let mut result = response(url, code, &hints, false);
        if matches!(result.kind, "shell" | "page") {
            if self.loading {
                result.status = "restricted";
                result.kind = "loading";
                result.reason = "页面仍在加载".into();
            } else if self.length == 0 && !self.media && !self.form {
                result.status = "restricted";
                result.kind = "empty";
                result.reason = "页面未显示有效内容".into();
            } else {
                result.status = "ok";
                result.kind = "rendered";
                result.reason = "浏览器已显示页面内容".into();
            }
        }
        if result.kind == "server"
            && self.main
            && self.links >= 3
            && !self.loading
            && self.length >= 300
            && !self.has_error_message()
        {
            result.status = "ok";
            result.kind = "rendered";
            result.reason = "浏览器已显示页面内容".into();
        }
        result
    }

    fn has_error_message(&self) -> bool {
        let label = format!("{} {} {}", self.title, self.heading, self.text).to_lowercase();
        [
            "error",
            "unavailable",
            "bad gateway",
            "timed out",
            "access denied",
            "forbidden",
            "not found",
            "is down",
            "错误",
            "不可用",
            "拒绝访问",
            "无法访问",
            "超时",
            "维护中",
        ]
        .iter()
        .any(|s| label.contains(s))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn visible_content_and_server_errors() {
        let url = Url::parse("https://example.test").unwrap();
        let mut s = Sample::default();
        assert_eq!(s.classify(&url, 200).kind, "empty");
        s.media = true;
        assert_eq!(s.classify(&url, 200).kind, "rendered");
        s.loading = true;
        assert_eq!(s.classify(&url, 200).kind, "loading");
        s.loading = false;
        s.main = true;
        s.length = 500;
        s.links = 8;
        assert_eq!(s.classify(&url, 500).kind, "rendered");
        s.title = "502 Bad Gateway".into();
        assert_eq!(s.classify(&url, 502).status, "error");
        assert_eq!(s.classify(&url, 404).status, "error");
    }
}
