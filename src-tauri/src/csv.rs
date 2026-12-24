use serde::Serialize;
use crate::data::{AppData, Site};

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct CsvRow {
    pub id: String,
    pub source_line: usize,
    pub name: String,
    pub url: String,
    pub category: String,
    pub tags: Vec<String>,
    pub note: String,
    pub starred: bool,
    pub valid: bool,
    pub duplicate: bool,
    pub duplicate_kind: Option<String>,
    pub error: Option<String>,
}

fn default_port(scheme: &str, port: u16) -> bool {
    (scheme == "http" && port == 80) || (scheme == "https" && port == 443)
}

/// 保守的确定重复 key：只归一化协议/域名大小写、默认端口和根路径。
pub fn exact_url_key(raw: &str) -> String {
    let t = raw.trim();
    if let Ok(u) = url::Url::parse(t) {
        let scheme = u.scheme().to_lowercase();
        let host = u.host_str().unwrap_or("").to_lowercase();
        let port = u.port().filter(|p| !default_port(&scheme, *p)).map(|p| format!(":{}", p)).unwrap_or_default();
        let path = if u.path().is_empty() { "/" } else { u.path() };
        let query = u.query().map(|q| format!("?{}", q)).unwrap_or_default();
        let fragment = u.fragment().map(|f| format!("#{}", f)).unwrap_or_default();
        format!("{}://{}{}{}{}{}", scheme, host, port, path, query, fragment)
    } else {
        t.to_lowercase()
    }
}

fn parse_records(text: &str) -> Vec<Vec<String>> {
    let text = text.strip_prefix('\u{feff}').unwrap_or(text);
    let mut records = Vec::new();
    let mut record = Vec::new();
    let mut field = String::new();
    let mut in_quotes = false;
    let mut chars = text.chars().peekable();
    while let Some(c) = chars.next() {
        if in_quotes {
            if c == '"' {
                if chars.peek() == Some(&'"') { chars.next(); field.push('"'); }
                else { in_quotes = false; }
            } else { field.push(c); }
        } else if c == '"' && field.is_empty() { in_quotes = true; }
        else if c == ',' { record.push(std::mem::take(&mut field)); }
        else if c == '\n' {
            record.push(std::mem::take(&mut field));
            records.push(std::mem::take(&mut record));
        } else if c == '\r' {
            if chars.peek() == Some(&'\n') { chars.next(); }
            record.push(std::mem::take(&mut field));
            records.push(std::mem::take(&mut record));
        } else { field.push(c); }
    }
    if !field.is_empty() || !record.is_empty() {
        record.push(field);
        records.push(record);
    }
    records
}

fn header_index(headers: &[String], names: &[&str]) -> Option<usize> {
    headers.iter().position(|h| {
        let h = h.trim().to_lowercase();
        names.iter().any(|n| h == n.to_lowercase())
    })
}

fn split_tags(value: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut cur = String::new();
    let mut chars = value.chars().peekable();
    while let Some(c) = chars.next() {
        if c == '\\' {
            if let Some(&next) = chars.peek() {
                if matches!(next, ';' | '|' | '\\') {
                    cur.push(next);
                    chars.next();
                    continue;
                }
            }
            cur.push('\\');
        } else if c == ';' || c == '|' {
            let tag = cur.trim().to_string();
            if !tag.is_empty() { out.push(tag); }
            cur.clear();
        } else {
            cur.push(c);
        }
    }
    let tag = cur.trim().to_string();
    if !tag.is_empty() { out.push(tag); }
    out
}

fn escape_tags(tags: &[String]) -> String {
    tags.iter()
        .map(|t| t.replace('\\', "\\\\").replace(';', "\\;").replace('|', "\\|"))
        .collect::<Vec<_>>()
        .join(";")
}

fn unescape_cell(value: &str) -> String {
    if let Some(rest) = value.strip_prefix('\'') {
        if matches!(rest.chars().next(), Some('=' | '+' | '-' | '@' | '\t')) {
            return rest.to_string();
        }
    }
    value.to_string()
}

fn parse_bool(value: &str) -> bool {
    matches!(value.trim().to_lowercase().as_str(), "1" | "true" | "yes" | "y" | "是" | "星标")
}

pub fn parse_csv_with_headers(text: &str, existing: &AppData) -> (Vec<String>, Vec<CsvRow>) {
    let records = parse_records(text);
    if records.is_empty() { return (Vec::new(), Vec::new()); }
    let headers = records[0].clone();
    let has_header = header_index(&headers, &["名称", "name", "网址", "链接", "url", "link"]).is_some();
    let display_headers = if has_header { headers.clone() } else { Vec::new() };
    let (name_idx, url_idx, cat_idx, tags_idx, note_idx, star_idx) = if has_header {
        (
            header_index(&headers, &["名称", "name"]).unwrap_or(0),
            header_index(&headers, &["网址", "链接", "url", "link"]).unwrap_or(1),
            header_index(&headers, &["分类", "category", "分类路径"]),
            header_index(&headers, &["标签", "tags"]),
            header_index(&headers, &["备注", "note"]),
            header_index(&headers, &["星标", "starred", "star"]),
        )
    } else {
        (0, 1, Some(2), Some(3), Some(4), Some(5))
    };
    let existing_keys: std::collections::HashSet<String> = existing.sites.iter().map(|s| exact_url_key(&s.url)).collect();
    let mut seen = std::collections::HashSet::new();
    let mut rows = Vec::new();
    for (i, record) in records.iter().enumerate().skip(if has_header { 1 } else { 0 }) {
        if record.iter().all(|c| c.trim().is_empty()) { continue; }
        let get = |idx: Option<usize>| idx.and_then(|x| record.get(x)).map(|s| unescape_cell(s.trim())).unwrap_or_default();
        let mut name = get(Some(name_idx));
        let mut url = get(Some(url_idx));
        let lower = url.to_ascii_lowercase();
        if !lower.starts_with("http://") && !lower.starts_with("https://") { url = format!("https://{}", url); }
        let valid = url::Url::parse(&url)
            .map(|u| (u.scheme() == "http" || u.scheme() == "https") && !u.host_str().unwrap_or("").is_empty())
            .unwrap_or(false);
        if name.is_empty() {
            name = url::Url::parse(&url).ok().and_then(|u| u.host_str().map(|h| h.to_string())).unwrap_or_default();
        }
        let key = exact_url_key(&url);
        let in_library = valid && existing_keys.contains(&key);
        let in_file = valid && !in_library && !seen.insert(key.clone());
        let duplicate = in_library || in_file;
        let duplicate_kind = if in_library { Some("library".to_string()) } else if in_file { Some("file".to_string()) } else { None };
        let error = if !valid { Some("无效网址".to_string()) } else if in_library { Some("库内已存在".to_string()) } else if in_file { Some("文件内重复".to_string()) } else { None };
        rows.push(CsvRow {
            id: format!("csv_{}", i),
            source_line: i + 1,
            name,
            url,
            category: get(cat_idx),
            tags: split_tags(&get(tags_idx)),
            note: get(note_idx),
            starred: parse_bool(&get(star_idx)),
            valid,
            duplicate,
            duplicate_kind,
            error,
        });
    }
    (display_headers, rows)
}

#[cfg(test)]
pub fn parse_csv(text: &str, existing: &AppData) -> Vec<CsvRow> {
    parse_csv_with_headers(text, existing).1
}

fn escape_cell(value: &str) -> String {
    let mut v = value.to_string();
    if v.starts_with('=') || v.starts_with('+') || v.starts_with('-') || v.starts_with('@') || v.starts_with('\t') {
        v.insert(0, '\'');
    }
    if v.contains([',', '"', '\n', '\r']) {
        format!("\"{}\"", v.replace('"', "\"\""))
    } else { v }
}

fn category_paths(categories: &[crate::data::Category]) -> std::collections::HashMap<String, String> {
    fn walk(list: &[crate::data::Category], prefix: &str, out: &mut std::collections::HashMap<String, String>) {
        for c in list {
            let path = if prefix.is_empty() { c.name.clone() } else { format!("{}/{}", prefix, c.name) };
            out.insert(c.id.clone(), path.clone());
            walk(&c.children, &path, out);
        }
    }
    let mut out = std::collections::HashMap::new();
    walk(categories, "", &mut out);
    out
}

pub fn export_csv(sites: &[Site], categories: &[crate::data::Category], include_visits: bool, include_check: bool) -> String {
    let paths = category_paths(categories);
    let mut header = vec!["名称", "网址", "分类", "标签", "备注", "星标"];
    if include_visits { header.push("访问次数"); }
    if include_check { header.extend(["状态", "检测时间", "原因", "响应耗时"]); }
    let mut out = String::from("\u{feff}");
    out.push_str(&header.iter().map(|h| escape_cell(h)).collect::<Vec<_>>().join(","));
    out.push_str("\r\n");
    for s in sites {
        let mut row = vec![
            escape_cell(&s.name),
            escape_cell(&s.url),
            escape_cell(s.category_id.as_ref().and_then(|id| paths.get(id)).map(String::as_str).unwrap_or("")),
            escape_cell(&escape_tags(&s.tags)),
            escape_cell(&s.note),
            escape_cell(if s.activity.starred { "是" } else { "否" }),
        ];
        if include_visits { row.push(escape_cell(&s.activity.visits.to_string())); }
        if include_check {
            row.push(escape_cell(&s.status));
            row.push(escape_cell(s.last_check.as_deref().unwrap_or("")));
            row.push(escape_cell(s.activity.check_reason.as_deref().unwrap_or("")));
            row.push(escape_cell(&s.activity.response_ms.map(|v| v.to_string()).unwrap_or_default()));
        }
        out.push_str(&row.join(","));
        out.push_str("\r\n");
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_quotes_bom_and_headers() {
        let text = "\u{feff}名称,网址,分类,标签,备注,星标\r\n\"A, B\",https://a.dev,开发/前端,\"x;y\",\"note, here\",是\r\n";
        let rows = parse_csv(text, &AppData::default());
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].name, "A, B");
        assert_eq!(rows[0].tags, vec!["x", "y"]);
        assert!(rows[0].starred);
    }

    #[test]
    fn marks_duplicates_and_invalid() {
        let existing = AppData { version: 1, sites: vec![Site { id: "s1".into(), name: "A".into(), url: "https://a.dev".into(), category_id: None, tags: vec![], status: "ok".into(), last_check: None, note: "".into(), favicon_path: None, activity: Default::default(), consecutive_failures: 0, check_history: vec![], check_ignored: false }], ..Default::default() };
        let rows = parse_csv("名称,网址\nA,https://a.dev\nB,not a url\n", &existing);
        assert!(rows[0].duplicate);
        assert!(!rows[1].valid);
    }

    #[test]
    fn distinguishes_file_and_library_duplicates() {
        let existing = AppData {
            version: 1,
            sites: vec![Site {
                id: "s1".into(), name: "Lib".into(), url: "https://lib.dev".into(),
                category_id: None, tags: vec![], status: "ok".into(), last_check: None,
                note: "".into(), favicon_path: None, activity: Default::default(),
                consecutive_failures: 0, check_history: vec![], check_ignored: false,
            }],
            ..Default::default()
        };
        let rows = parse_csv("名称,网址\nA,https://lib.dev\nB,https://b.dev\nC,https://b.dev\nD,not a url\n", &existing);
        assert_eq!(rows[0].duplicate_kind.as_deref(), Some("library"));
        assert_eq!(rows[0].source_line, 2);
        assert_eq!(rows[1].duplicate_kind, None);
        assert_eq!(rows[1].id, "csv_2");
        assert_eq!(rows[2].duplicate_kind.as_deref(), Some("file"));
        assert!(!rows[3].valid);
    }

    #[test]
    fn headerless_rows_report_no_headers() {
        let (headers, rows) = parse_csv_with_headers("A,https://a.dev\nB,https://b.dev\n", &AppData::default());
        assert!(headers.is_empty());
        assert_eq!(rows.len(), 2);
        assert_eq!(rows[0].name, "A");
    }

    #[test]
    fn export_escapes_formula_and_quotes() {
        let site = Site { id: "s1".into(), name: "=SUM(A1)".into(), url: "https://a.dev".into(), category_id: None, tags: vec!["x".into()], status: "ok".into(), last_check: None, note: "a,b".into(), favicon_path: None, activity: Default::default(), consecutive_failures: 0, check_history: vec![], check_ignored: false };
        let out = export_csv(&[site], &[], false, false);
        assert!(out.contains("'=SUM(A1)"));
        assert!(out.contains("\"a,b\""));
    }

    #[test]
    fn parses_quoted_newlines_and_headerless_rows() {
        let text = "A,https://a.dev,开发/前端,\"x;y\",\"line1\nline2\",是\r\nB,https://b.dev,,,\" x\ny \",否\r\n";
        let rows = parse_csv(text, &AppData::default());
        assert_eq!(rows.len(), 2);
        assert_eq!(rows[0].name, "A");
        assert_eq!(rows[0].category, "开发/前端");
        assert_eq!(rows[0].tags, vec!["x", "y"]);
        assert_eq!(rows[0].note, "line1\nline2");
        assert_eq!(rows[1].note, "x\ny");
    }

    #[test]
    fn round_trips_formula_prefix_and_tag_separators() {
        let site = Site {
            id: "s1".into(), name: "=SUM(A1)".into(), url: "https://a.dev".into(),
            category_id: None, tags: vec!["a;b".into(), "c|d".into(), "e\\f".into()],
            status: "ok".into(), last_check: None, note: "".into(), favicon_path: None,
            activity: Default::default(), consecutive_failures: 0, check_history: vec![], check_ignored: false,
        };
        let out = export_csv(&[site], &[], false, false);
        assert!(out.contains("'=SUM(A1)"));
        assert!(out.contains("a\\;b;c\\|d;e\\\\f"));
        let rows = parse_csv(&out, &AppData::default());
        assert_eq!(rows[0].name, "=SUM(A1)");
        assert_eq!(rows[0].tags, vec!["a;b", "c|d", "e\\f"]);
    }

    #[test]
    fn export_uses_slash_paths_and_does_not_mutate() {
        let categories = vec![crate::data::Category {
            id: "c1".into(), name: "开发".into(),
            children: vec![crate::data::Category { id: "c2".into(), name: "前端".into(), children: vec![] }],
        }];
        let site = Site {
            id: "s1".into(), name: "A".into(), url: "https://a.dev".into(),
            category_id: Some("c2".into()), tags: vec![], status: "ok".into(),
            last_check: None, note: "".into(), favicon_path: None,
            activity: Default::default(), consecutive_failures: 0, check_history: vec![], check_ignored: false,
        };
        let before = site.clone();
        let out = export_csv(&[site.clone()], &categories, false, false);
        assert!(out.contains("开发/前端"));
        assert_eq!(site.name, before.name);
        assert_eq!(site.url, before.url);
        assert_eq!(site.category_id, before.category_id);
    }
}
