//! The plugin's own addresses, below /Plugins/{id}/web. The Jellyfin plugin offers the same ones.
use crate::bindings::{PluginRequest, PluginResponse};
use crate::memory;
use crate::slayarr::{Fault, Slayarr, fault, plain, remember};
use serde_json::{Map, Value, json};

const SCRIPT: &str = include_str!("../../web/requests.js");
const STYLE: &str = include_str!("../../web/requests.css");
/// What the browser may say about a request. Who asks is not among it.
const FIELDS: [&str; 12] = ["action", "kind", "id", "tmdb", "imdb", "tvdb", "seasons", "season", "episode", "problem", "note", "profile"];

enum Answer {
    Json(u16, Value),
    File(String, Vec<u8>, &'static str),
}

pub fn answer(request: &PluginRequest) -> PluginResponse {
    let (status, mime, body, cache, wait) = match route(request) {
        Ok(Answer::Json(status, v)) => (status, "application/json".into(), v.to_string().into_bytes(), "no-store", None),
        Ok(Answer::File(mime, body, cache)) => (200, mime, body, cache, None),
        Err(Fault(status, text, wait)) => (status, "application/json".into(), json!({"error": text}).to_string().into_bytes(), "no-store", wait),
    };
    let mut headers = vec![("Content-Type".into(), mime), ("Cache-Control".into(), cache.into())];
    headers.extend(wait.map(|seconds| ("Retry-After".into(), seconds)));
    PluginResponse { status, headers, body }
}

fn route(request: &PluginRequest) -> Result<Answer, Fault> {
    let path: Vec<&str> = request.path.split('/').filter(|s| !s.is_empty()).collect();
    let method = request.method.as_str();
    // The page itself is the same for everybody and loaded without a sign-in.
    match (method, &path[..]) {
        ("GET" | "HEAD", ["requests.js"]) => return Ok(Answer::File("text/javascript; charset=utf-8".into(), SCRIPT.into(), "public, max-age=86400")),
        ("GET" | "HEAD", ["requests.css"]) => return Ok(Answer::File("text/css; charset=utf-8".into(), STYLE.into(), "public, max-age=86400")),
        ("GET" | "HEAD", ["tmdb.svg"]) => return Ok(Answer::File("image/svg+xml".into(), include_bytes!("../../web/tmdb.svg").to_vec(), "public, max-age=86400")),
        _ => {}
    }
    if !request.is_authenticated {
        return fault(401, "Sign in first");
    }
    let body = || -> Result<Value, Fault> {
        request.body.as_deref().filter(|b| b.len() <= 16384).and_then(|b| serde_json::from_slice(b).ok()).filter(Value::is_object).ok_or(Fault(400, "Send a JSON object".into(), None))
    };
    if let ("POST", [route @ ("test" | "names")]) = (method, &path[..]) {
        if !request.is_admin {
            return fault(403, "Only administrators may do this");
        }
        return administer(route, &body()?);
    }
    let Some(user) = request.user_id.as_deref().map(plain) else { return fault(403, "Requests belong to a person. An API key cannot ask.") };
    let slayarr = match Slayarr::saved() {
        Err(Fault(503, ..)) if path == ["me"] => return Ok(Answer::Json(200, json!({"setup": false, "admin": request.is_admin}))),
        other => other?,
    };
    let person = slayarr.join(&user)?;
    if let ("GET", ["me"]) = (method, &path[..]) {
        let status = slayarr.json("GET", "/status", None)?;
        return Ok(Answer::Json(200, json!({"name": person["name"], "enabled": person["enabled"], "autoApprove": person["autoApprove"], "lookup": status["lookup"], "profiles": status["profiles"]})));
    }
    if person["enabled"] == false {
        return fault(403, "Your account for requests is closed");
    }
    let mine = || again(&slayarr, &user, || slayarr.json("GET", &format!("?user={user}"), None));
    let query = |names: &[&str]| pick(&request.query, names);
    let v = match (method, &path[..]) {
        // These can reach TMDB, so an answer counts for an hour.
        ("GET", ["search"]) => kept(&slayarr, "search", query(&["q"]))?,
        ("GET", ["discover"]) => kept(&slayarr, "discover", query(&["mode", "page"]))?,
        ("GET", ["title"]) => title(&slayarr, query(&["kind", "id", "tmdb", "imdb", "tvdb"]))?,
        ("GET", ["library"]) => slayarr.json("GET", &format!("/library?{}", query(&["kind", "q", "page"])), None)?,
        ("GET", ["mine"]) => mine()?,
        // Read every few seconds while somebody watches, and never remembered.
        ("GET", ["downloads"]) => slayarr.json("GET", "/downloads", None)?,
        ("GET", ["poster", leaf]) => return poster(&slayarr, leaf),
        ("POST", ["ask"]) => {
            let mut ask = Map::from_iter([("user".to_owned(), json!(user))]);
            ask.extend(body()?.as_object_mut().into_iter().flat_map(std::mem::take).filter(|(k, _)| FIELDS.contains(&k.as_str())));
            let made = again(&slayarr, &user, || slayarr.json("POST", "", Some(&Value::Object(ask.clone()))))?;
            if made["action"] == "add" && let (Some(kind), Some(tmdb)) = (made["kind"].as_str(), made["tmdb"].as_i64()) {
                memory::mark(kind, tmdb, if made["state"] == "pending" { "requested" } else { made["state"].as_str().unwrap_or_default() });
            }
            return Ok(Answer::Json(201, made));
        }
        ("DELETE", ["ask", id]) if !id.is_empty() && id.bytes().all(|b| b.is_ascii_digit()) => {
            let mine = mine()?;
            let v = slayarr.json("DELETE", &format!("/{id}?user={user}"), None)?;
            for r in mine["items"].as_array().into_iter().flatten().filter(|r| r["id"].to_string() == *id && r["action"] == "add") {
                memory::mark(r["kind"].as_str().unwrap_or_default(), r["tmdb"].as_i64().unwrap_or(0), "");
            }
            v
        }
        _ => return fault(404, "Unknown address"),
    };
    Ok(Answer::Json(200, v))
}

fn administer(route: &str, body: &Value) -> Result<Answer, Fault> {
    if route == "names" {
        // Written by the settings page from the server's own list of users.
        for user in body["users"].as_array().into_iter().flatten() {
            remember(user["id"].as_str().unwrap_or_default(), user["name"].as_str().unwrap_or_default());
        }
        memory::forget();
        return Ok(Answer::Json(200, json!({})));
    }
    let slayarr = Slayarr::new(body["address"].as_str().unwrap_or_default(), body["key"].as_str().unwrap_or_default())?;
    match slayarr.json("GET", "/status", None) {
        Err(Fault(502, text, _)) if text.starts_with("Slayarr does not answer") => fault(502, &format!("Slayarr was not reached. If it is in your private network, add {} to FERROFIN_WASM_PRIVATE_HTTP_ALLOW and restart Ferrofin.", crate::ID)),
        other => Ok(Answer::Json(200, other?)),
    }
}

/// Tries again when Slayarr no longer knows somebody, because their account was removed there.
fn again(slayarr: &Slayarr, user: &str, act: impl Fn() -> Result<Value, Fault>) -> Result<Value, Fault> {
    match act() {
        Err(Fault(404, text, _)) if text.contains("not known") => {
            memory::meet(user, None);
            slayarr.join(user)?;
            act()
        }
        other => other,
    }
}
fn kept(slayarr: &Slayarr, route: &str, query: String) -> Result<Value, Fault> {
    let key = format!("{route}?{query}");
    if let Some(v) = memory::answer(&key) {
        return Ok(v);
    }
    let v = slayarr.json("GET", &format!("/{key}"), None)?;
    memory::keep(key, &v);
    Ok(v)
}
/// A title in the library comes from Slayarr's own database and is always current. Others come from TMDB.
fn title(slayarr: &Slayarr, query: String) -> Result<Value, Fault> {
    let key = format!("title?{query}");
    if let Some(v) = memory::answer(&key) {
        return Ok(v);
    }
    let v = slayarr.json("GET", &format!("/{key}"), None)?;
    if v["id"].is_null() {
        memory::keep(key, &v);
    }
    Ok(v)
}
fn poster(slayarr: &Slayarr, leaf: &str) -> Result<Answer, Fault> {
    let good = leaf.rsplit_once('.').is_some_and(|(name, kind)| !name.is_empty() && name.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_') && ["jpg", "png", "webp"].contains(&kind));
    if !good {
        return fault(404, "Poster unavailable");
    }
    const CACHE: &str = "private, max-age=604800";
    if let Some((mime, bytes)) = memory::picture(leaf) {
        return Ok(Answer::File(mime, bytes, CACHE));
    }
    let reply = slayarr.fetch("GET", &format!("/poster/{leaf}"), None)?;
    if !["image/jpeg", "image/png", "image/webp"].contains(&reply.mime.as_str()) {
        return fault(502, "Poster unavailable");
    }
    memory::frame(leaf, &reply.mime, &reply.body);
    Ok(Answer::File(reply.mime, reply.body, CACHE))
}
/// Keeps the named fields of a query, in a fixed order and as they were encoded.
fn pick(query: &str, names: &[&str]) -> String {
    let given: Vec<(&str, &str)> = query.split('&').filter_map(|p| p.split_once('=')).filter(|(_, v)| !v.is_empty()).collect();
    names.iter().filter_map(|n| given.iter().find(|(k, _)| k == n)).map(|(k, v)| format!("{k}={v}")).collect::<Vec<_>>().join("&")
}
