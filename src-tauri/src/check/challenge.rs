//! Shared by the HTTP parser and the isolated browser. No page text is stored.
mod signals;
pub(crate) use signals::{Marker, Signals};

#[derive(Debug, PartialEq)]
pub(crate) enum Verdict {
    Confirmed(Option<&'static str>),
    Possible,
    None,
}

fn normalized(raw: &str) -> String {
    raw.chars()
        .map(|c| match c {
            '！'..='～' => char::from_u32(c as u32 - 0xfee0).unwrap(),
            _ => c,
        })
        .filter(|c| c.is_alphanumeric())
        .flat_map(char::to_lowercase)
        .collect()
}

fn contains(text: &str, phrases: &[&str]) -> bool {
    phrases.iter().any(|phrase| text.contains(phrase))
}

// Normalize phrases as well as page text so that punctuation and line breaks
// do not change the verdict. Keep broad terms like "安全" out of this list.
fn prompt(s: &str) -> bool {
    contains(
        s,
        &[
            "人机验证",
            "人機驗證",
            "安全验证",
            "安全驗證",
            "浏览器验证",
            "瀏覽器驗證",
            "验证您是真人",
            "驗證您是真人",
            "验证您是否为真人",
            "验证您是否为自动程序",
            "验证您不是自动程序",
            "防护恶意自动程序",
            "检查您的浏览器",
            "檢查您的瀏覽器",
            "请拖动滑块",
            "請拖動滑塊",
            "拖动滑块完成",
            "请完成拼图",
            "点此进行验证",
            "点击进行验证",
            "请完成验证",
            "验证后继续访问",
            "请证明您不是机器人",
            "verifyyouarehuman",
            "verifyyourehuman",
            "verifythatyouarehuman",
            "verifyyouareahuman",
            "confirmyouarenotarobot",
            "verifyyouarenotarobot",
            "imnotarobot",
            "checkingyourbrowser",
            "verifyingyouarehuman",
            "securityverification",
            "securitycheck",
            "justamoment",
            "slidetoverify",
            "dragtheslider",
            "completeaquicksecuritycheck",
            "completethecaptcha",
        ],
    )
}

pub(crate) fn classify(s: &Signals, code: u16) -> Verdict {
    let headings = normalized(&s.headings);
    let body = normalized(&s.body);
    let labels = normalized(&s.labels);
    let heading = prompt(&headings);
    let instruction = prompt(&body) || prompt(&labels);
    let compact = s.length < 650 && s.links < 8 && !s.article;
    let blocked = s.overlay || compact;
    let widget = s.widget && !s.local;
    let challenge_text = heading || instruction;
    // Background scripts, a CAPTCHA beside an ordinary form and articles
    // discussing verification are not evidence of an interstitial.
    if !blocked || (!s.overlay && (s.local || s.password)) {
        return Verdict::None;
    }
    // A sentence mentioning CAPTCHAs in ordinary prose is not an instruction.
    if !heading
        && !widget
        && !s.resource
        && !prompt(&labels)
        && !contains(
            &body,
            &[
                "请完成",
                "請完成",
                "正在进行安全验证",
                "验证您",
                "verifyyou",
                "checkingyourbrowser",
            ],
        )
    {
        return Verdict::None;
    }
    if !challenge_text && (!widget || (!s.appeared && code < 400 && !s.resource)) {
        return Verdict::None;
    }

    // Count each evidence source once. A heading repeated in innerText is
    // one text signal, never two. A widget alone cannot confirm a gate.
    let mut score = if heading {
        35
    } else if instruction {
        30
    } else {
        0
    };
    if widget {
        score += 45;
    }
    if s.resource {
        score += 15;
    }
    if blocked {
        score += 15;
    }
    if matches!(code, 403 | 503 | 521) {
        score += 5;
    }
    if s.appeared && widget {
        score += 15;
    }
    // The anti-bot notice is distinct from the verification heading.
    let notice = contains(
        &body,
        &[
            "防护恶意自动程序",
            "并非自动程序",
            "protectagainstmaliciousbots",
            "maliciousautomatedrequests",
        ],
    );
    if heading && notice {
        score += 25;
    }
    if score >= 70
        && ((challenge_text && (widget || s.resource || notice)) || (s.appeared && widget))
    {
        Verdict::Confirmed(s.provider)
    } else if score >= 40 {
        Verdict::Possible
    } else {
        Verdict::None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn multilingual_prompts_and_generic_widget() {
        for text in [
            "ＶＥＲＩＦＹ you’re human",
            "人 機 驗 證",
            "请拖动\n滑块",
            "Security Check",
        ] {
            let signals = Signals {
                labels: text.into(),
                widget: true,
                ..Default::default()
            };
            assert_eq!(classify(&signals, 200), Verdict::Confirmed(None), "{text}");
        }
    }
}
