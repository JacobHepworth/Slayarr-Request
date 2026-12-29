//! Calls to Slayarr's request API. It is described in Slayarr's docs/controls.md.
use crate::ferrofin::plugin::host;
use crate::ferrofin::plugin::types::{HttpRequest, LogLevel};
use crate::memory;
use serde_json::{Value, json};

const PATH: &str = "/api/slayarr/v1/requests";

/// An error for the browser: the status, a sentence, and how many seconds to wait.
#[derive(Debug)]
pub struct Fault(pub u16, pub String, pub Option<String>);
pub fn fault<T>(status: u16, text: &str) -> Result<T, Fault> {
    Err(Fault(status, text.into(), None))
}

pub struct Slayarr {
    address: String,
    key: String,
}
pub struct Reply {
    pub status: u16,
    pub mime: String,
    pub body: Vec<u8>,
}

impl Slayarr {
    pub fn new(address: &str, key: &str) -> Result<Self, Fault> {
        let (address, key) = (address.trim().trim_end_matches('/'), key.trim());
        if address.is_empty() || key.is_empty() {
            return fault(503, "Requests are not set up yet. An administrator has to enter Slayarr's address and request key in the settings of this plugin.");
        }
        if !(address.starts_with("http://") || address.starts_with("https://")) {
            return fault(400, "The address of Slayarr has to begin with http:// or https://");
        }
        let address = if address.ends_with(PATH) { address.to_owned() } else { format!("{address}{PATH}") };
        Ok(Slayarr { address, key: key.into() })
    }
    pub fn saved() -> Result<Self, Fault> {
        let config: Value = serde_json::from_str(&host::get_config()).unwrap_or_default();
        let text = |k: &str| config[k].as_str().unwrap_or_default().to_owned();
        Self::new(&text("SlayarrUrl"), &text("RequestKey"))
    }
    pub fn fetch(&self, method: &str, path: &str, body: Option<&Value>) -> Result<Reply, Fault> {
        let mut headers = vec![("X-Api-Key".into(), self.key.clone()), ("Accept".into(), "application/json".into())];
        if body.is_some() {
            headers.push(("Content-Type".into(), "application/json".into()));
        }
        let request = HttpRequest { method: method.into(), url: format!("{}{path}", self.address), headers, body: body.map(|v| v.to_string().into_bytes()) };
        let reply = host::http_fetch(&request).map_err(|e| {
            host::log(LogLevel::Warn, &format!("Slayarr was not reached: {e}"));
            Fault(502, "Slayarr does not answer. Try again later.".into(), None)
        })?;
        let header = |name: &str| reply.headers.iter().find(|(k, _)| k.eq_ignore_ascii_case(name)).map(|(_, v)| v.clone());
        if (200..300).contains(&reply.status) {
            return Ok(Reply { status: reply.status, mime: header("content-type").unwrap_or_default(), body: reply.body });
        }
        let said = serde_json::from_slice::<Value>(&reply.body).ok().and_then(|v| v["error"].as_str().map(str::to_owned));
        Err(match (reply.status, said) {
            // The browser would take these for its own sign-in.
            (401, _) => {
                host::log(LogLevel::Warn, "Slayarr did not accept the request key");
                Fault(502, "Slayarr did not accept the request key. An administrator has to check the settings of this plugin.".into(), None)
            }
            (status, Some(text)) => Fault(status, text, header("retry-after")),
            (status, None) => Fault(502, format!("Slayarr gave an unexpected answer (HTTP {status}). Check its address in the settings of this plugin."), None),
        })
    }
    pub fn json(&self, method: &str, path: &str, body: Option<&Value>) -> Result<Value, Fault> {
        let reply = self.fetch(method, path, body)?;
        let mut v = serde_json::from_slice(&reply.body).map_err(|_| Fault(502, "This address does not belong to Slayarr's request API.".into(), None))?;
        posters(&mut v);
        Ok(v)
    }
    /// Slayarr's account of a user. The first visit creates it.
    pub fn join(&self, user: &str) -> Result<Value, Fault> {
        if let Some(known) = memory::person(user) {
            return Ok(known);
        }
        let path = format!("/users/{}", plain(user));
        let person = match name(user) {
            Some(name) => self.json("PUT", &path, Some(&json!({"name": name}))),
            // The server has not said yet who this is. Slayarr may know from earlier.
            None => self.json("GET", &path, None).map_err(|e| if e.0 == 404 { Fault(409, "Sign out and in again once, so that Slayarr learns your name.".into(), None) } else { e }),
        }?;
        memory::meet(user, Some(&person));
        Ok(person)
    }
}

/// Pictures are asked for by their file name alone, at this plugin.
fn posters(v: &mut Value) {
    match v {
        Value::Array(all) => all.iter_mut().for_each(posters),
        Value::Object(row) => row.iter_mut().for_each(|(key, v)| match v.as_str() {
            Some(path) if key == "poster" => *v = json!(path.rsplit('/').next()),
            _ => posters(v),
        }),
        _ => {}
    }
}

/// A user's ID without dashes. Events and requests write it differently.
pub fn plain(id: &str) -> String {
    id.chars().filter(char::is_ascii_hexdigit).collect::<String>().to_ascii_lowercase()
}
fn name(user: &str) -> Option<String> {
    host::get_state(&format!("name:{}", plain(user))).and_then(|b| String::from_utf8(b).ok()).filter(|s| !s.is_empty())
}
pub fn remember(user: &str, name: &str) {
    let (id, name) = (plain(user), name.trim());
    if id.len() != 32 || id.bytes().all(|b| b == b'0') || name.is_empty() || self::name(&id).as_deref() == Some(name) {
        return;
    }
    if let Err(e) = host::set_state(&format!("name:{id}"), Some(name.as_bytes())) {
        host::log(LogLevel::Warn, &format!("A name was not kept: {e}"));
    }
}
/// Picks up who is who from an event that carries a session or a user.
pub fn learn(event: &Value) {
    match event {
        Value::Array(all) => all.iter().for_each(learn),
        Value::Object(row) => {
            if let (Some(id), Some(name)) = (row.get("UserId").and_then(Value::as_str), row.get("UserName").and_then(Value::as_str)) {
                remember(id, name);
            }
            row.values().filter(|v| v.is_object() || v.is_array()).for_each(learn);
        }
        _ => {}
    }
}
