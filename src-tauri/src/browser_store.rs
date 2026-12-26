//! Narrow operations for the browser. Do not expose ActionRequest or filesystem paths.
use super::*;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::path::Path;

pub(crate) type Reply = Result<Value, u16>;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Lookup {
    url: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Save {
    revision: String,
    mode: String,
    id: Option<String>,
    #[serde(rename = "url")]
    _url: String,
    name: String,
    category_id: Option<String>,
    new_category_name: Option<String>,
    tags: Vec<String>,
    note: String,
    starred: bool,
}

fn exact(raw: &str) -> Option<String> {
    let mut u = url::Url::parse(raw.trim()).ok()?;
    if !matches!(u.scheme(), "http" | "https")
        || !u.has_host()
        || !u.username().is_empty()
        || u.password().is_some()
    {
        return None;
    }
    if u.query() == Some("") {
        u.set_query(None)
    }
    if u.fragment() == Some("") {
        u.set_fragment(None)
    }
    Some(u.into())
}

fn has_category(list: &[data::Category], id: &str) -> bool {
    list.iter()
        .any(|c| c.id == id || has_category(&c.children, id))
}

fn update(library: &mut data::AppData, req: Save, url: &str) -> Reply {
    let matches = |s: &data::Site| exact(&s.url).as_deref() == Some(url);
    let name = req.name.trim().to_string();
    if name.is_empty() || req.note.encode_utf16().count() > 200 {
        return Err(422);
    }
    let mut tags = vec![];
    for item in req.tags {
        let t = item.trim().to_string();
        if !t.is_empty() && !tags.contains(&t) {
            tags.push(t)
        }
    }
    let category_id = if let Some(raw) = req.new_category_name {
        let name = raw.trim();
        if name.is_empty()
            || req.category_id.is_some()
            || library.categories.iter().any(|c| c.name == name)
        {
            return Err(422);
        }
        let id = format!("cat_{:032x}", rand::random::<u128>());
        library.categories.push(data::Category {
            id: id.clone(),
            name: name.into(),
            children: vec![],
        });
        Some(id)
    } else {
        if req
            .category_id
            .as_ref()
            .is_some_and(|id| !has_category(&library.categories, id))
        {
            return Err(409);
        }
        req.category_id
    };
    let (id, result) = match (req.mode.as_str(), req.id) {
        ("create", None) => {
            if library.sites.iter().any(matches) {
                return Err(409);
            }
            apply_action(
                library,
                ActionRequest::AddSite {
                    name,
                    url: url.into(),
                    category_id: category_id.clone(),
                    tags,
                    note: req.note,
                    starred: req.starred,
                    favicon_path: None,
                },
            )
            .map_err(|_| 422u16)?;
            let added = library.sites.last_mut().ok_or(500u16)?;
            added.id = format!("site_{:032x}", rand::random::<u128>());
            (added.id.clone(), "created")
        }
        ("update", Some(id)) => {
            if !library
                .sites
                .iter()
                .find(|s| s.id == id)
                .is_some_and(matches)
            {
                return Err(409);
            }
            apply_action(
                library,
                ActionRequest::UpdateSite {
                    id: id.clone(),
                    name: Some(name),
                    url: None,
                    category_id: Some(category_id.clone().unwrap_or_default()),
                    tags: Some(tags),
                    note: Some(req.note),
                    starred: Some(req.starred),
                    favicon_path: None,
                },
            )
            .map_err(|_| 409u16)?;
            (id, "updated")
        }
        _ => return Err(422),
    };
    Ok(json!({"id":id,"result":result,"categoryId":category_id}))
}

fn digest(v: &str) -> String {
    format!("{:x}", Sha256::digest(v))
}

pub(crate) fn request(app: &tauri::AppHandle, route: &str, input: Value) -> Reply {
    let _lock = ACTION_LOCK.lock().map_err(|_| 503u16)?;
    let dir = ensure_data_ready(app).map_err(|_| 503u16)?;
    transaction(&dir, &app_data_dir(app), route, input)
}

pub(crate) fn transaction(dir: &Path, backup: &Path, route: &str, input: Value) -> Reply {
    let raw = input.get("url").and_then(Value::as_str).ok_or(422u16)?;
    let url = exact(raw).ok_or(422u16)?;
    let (mut library, text) = data::read_library_with_source(dir).map_err(|_| 503u16)?;
    let hash = text
        .as_deref()
        .map(|s| fingerprint(s.as_bytes()))
        .unwrap_or_else(|| "missing".into());
    let stamp = stamp_for_file(&data::data_file_path(dir), hash);
    let scope = digest(&stamp.path);
    // Accept the previous slot too so a lookup near the boundary remains usable.
    let slot = now_millis() / 600_000;
    let revision = |period: u64| {
        digest(
            &json!([
                scope,
                stamp.mtime_ms,
                stamp.size,
                stamp.fingerprint,
                url,
                period
            ])
            .to_string(),
        )
    };
    match route {
        "/v1/lookup" => {
            let lookup: Lookup = serde_json::from_value(input).map_err(|_| 422u16)?;
            let matches: Vec<_> = library
                .sites
                .iter()
                .filter(|s| exact(&s.url).as_deref() == Some(&url))
                .map(|s| {
                    json!({
                        "id":s.id, "name":s.name, "categoryId":s.category_id,
                        "tags":s.tags, "note":s.note, "starred":s.activity.starred
                    })
                })
                .collect();
            Ok(json!({
                "url":lookup.url, "scope":scope, "revision":revision(slot),
                "matches":matches, "categories":library.categories, "tags":library.tags
            }))
        }
        "/v1/save" => {
            if input.get("categoryId").is_none()
                && input
                    .get("newCategoryName")
                    .and_then(Value::as_str)
                    .is_none()
            {
                return Err(422);
            }
            let req: Save = serde_json::from_value(input).map_err(|_| 422u16)?;
            if revision(slot) != req.revision && revision(slot.saturating_sub(1)) != req.revision {
                return Err(409);
            }
            let reply = update(&mut library, req, &url)?;
            ensure_stamp(dir, &stamp).map_err(|_| 409u16)?;
            data::save_library_in(dir, backup, &library, false).map_err(|_| 500u16)?;
            Ok(reply)
        }
        _ => Err(404),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn exact_equivalence_and_restrictions() {
        assert_eq!(
            exact("HTTPS://EXAMPLE.COM:443"),
            exact("https://example.com/")
        );
        for s in ["javascript:x", "file:///C:/", "https://me:pw@example.com"] {
            assert!(exact(s).is_none())
        }
        for s in ["A", "a/", "a?q=2", "a#b"] {
            assert_ne!(
                exact("https://example.com/a"),
                exact(&format!("https://example.com/{s}"))
            )
        }
    }

    #[test]
    fn browser_transaction() {
        let dir = std::env::temp_dir().join(format!("guiji-{}", rand::random::<u128>()));
        std::fs::create_dir_all(&dir).unwrap();
        let query = || {
            transaction(
                &dir,
                &dir,
                "/v1/lookup",
                json!({"url":"https://example.com/"}),
            )
            .unwrap()
        };
        let write = |v| transaction(&dir, &dir, "/v1/save", v);
        let mut req = json!({"mode":"create","revision":query()["revision"],"url":"https://example.com","name":"X","tags":["a"],"note":"","starred":true,"newCategoryName":"work"});
        let id = write(req.clone()).unwrap()["id"].clone();
        assert_eq!(write(req.clone()), Err(409));
        let found = query();
        assert_eq!(found["categories"].as_array().unwrap().len(), 1);
        assert!(!found.to_string().contains("faviconPath"));
        req.as_object_mut().unwrap().remove("newCategoryName");
        req["categoryId"] = Value::Null;
        req["revision"] = found["revision"].clone();
        assert_eq!(write(req.clone()), Err(409));
        req["mode"] = json!("update");
        req["id"] = id;
        req["tags"] = json!(["b"]);
        write(req).unwrap();
        let found = query();
        assert!(found["matches"][0]["categoryId"].is_null());
        assert_eq!(found["tags"], json!(["a", "b"]));
        std::fs::remove_dir_all(dir).unwrap();
    }
}
