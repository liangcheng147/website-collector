use crate::check::challenge::{Marker, Signals};
use crate::check::page::{classify_response, PageCheck};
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
    headings: String,
    labels: String,
    prompt: String,
    markers: Vec<Marker>,
    article: bool,
    main: bool,
    links: usize,
}

impl Sample {
    // Small changes to counters, recommendations or ads should not stall a page.
    pub(super) fn signature(&self) -> (String, usize, bool, bool) {
        let title = self.title.chars().filter(|c| !c.is_ascii_digit()).collect();
        (title, self.length.min(2048) / 256, self.media, self.form)
    }

    pub(super) fn observe(&self, url: &Url, code: u16, waiting_for_widget: &mut bool) -> PageCheck {
        // Feed only bounded, escaped text and explicit DOM signals to the same
        // classifier as HTTP. Never persist these fragments as check evidence.
        let escape = |s: &str| s.replace('&', "&amp;").replace('<', "&lt;");
        let hints = format!(
            "<title>{}</title><h1>{}</h1>{}{}",
            escape(&self.title),
            escape(&self.heading),
            escape(&self.text),
            if self.password {
                "<input type=password>"
            } else {
                ""
            }
        );
        let mut signals = Signals {
            headings: format!("{} {}", self.title, self.headings),
            labels: self.labels.clone(),
            body: self.prompt.clone(),
            length: self.length,
            links: self.links,
            password: self.password,
            article: self.article,
            appeared: *waiting_for_widget,
            ..Default::default()
        };
        for marker in &self.markers {
            signals.observe(marker);
        }
        let mut result = classify_response(url, code, &hints, false, Some(&signals));
        // A prompt can be replaced by a widget within the same navigation.
        *waiting_for_widget = (result.kind == "challengePending" && !signals.widget)
            || (result.kind == "challenge" && signals.widget && *waiting_for_widget);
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
    impl Sample {
        fn classify(&self, url: &Url, code: u16) -> PageCheck {
            self.observe(url, code, &mut false)
        }
    }

    #[test]
    fn prompt_replaced_by_delayed_widget() {
        let url = Url::parse("https://example.test/").unwrap();
        let mut s = Sample {
            headings: "正在进行安全验证".into(),
            ..Default::default()
        };
        let mut waiting = false;
        assert_eq!(s.observe(&url, 403, &mut waiting).kind, "challengePending");
        s.headings.clear();
        s.markers = serde_json::from_str(
            r#"[{"key":"cf-turnstile","script":false,"local":false,"overlay":false}]"#,
        )
        .unwrap();
        assert_eq!(
            s.observe(&url, 403, &mut waiting).challenge_provider,
            Some("Cloudflare")
        );
        assert_eq!(s.observe(&url, 403, &mut waiting).kind, "challenge");
        s.markers.clear();
        s.length = 40;
        assert_eq!(s.observe(&url, 200, &mut waiting).kind, "rendered");
        assert!(!waiting);
    }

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
