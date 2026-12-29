//! What the plugin remembers while the server runs, so that a second look does not ask TMDB again. None of it is
//! written to disk.
use serde_json::{Value, json};
use std::cell::RefCell;
use std::collections::HashMap;
use std::time::{Duration, Instant};

const HOUR: Duration = Duration::from_secs(3600);
const ANSWERS: usize = 200;
const PICTURES: usize = 24 << 20;

#[derive(Default)]
struct Memory {
    answers: HashMap<String, (Instant, Value)>,
    pictures: HashMap<String, (Instant, String, Vec<u8>)>,
    /// When a user was last introduced to Slayarr, and what it said about them.
    people: HashMap<String, (Instant, Value)>,
}
thread_local!(static MEMORY: RefCell<Memory> = RefCell::default());

pub fn answer(key: &str) -> Option<Value> {
    MEMORY.with_borrow(|m| m.answers.get(key).filter(|(at, _)| at.elapsed() < HOUR).map(|(_, v)| v.clone()))
}
pub fn keep(key: String, v: &Value) {
    MEMORY.with_borrow_mut(|m| {
        if m.answers.len() >= ANSWERS && !m.answers.contains_key(&key) {
            let oldest = m.answers.iter().min_by_key(|(_, (at, _))| *at).map(|(k, _)| k.clone());
            oldest.and_then(|k| m.answers.remove(&k));
        }
        m.answers.insert(key, (Instant::now(), v.clone()));
    });
}
/// Brings the remembered lists up to date with a request that was just sent or withdrawn.
pub fn mark(kind: &str, tmdb: i64, state: &str) {
    MEMORY.with_borrow_mut(|m| {
        m.answers.retain(|key, _| !key.starts_with("title?"));
        for (_, v) in m.answers.values_mut() {
            for item in v["items"].as_array_mut().into_iter().flatten() {
                if item["kind"] == kind && item["tmdb"] == tmdb {
                    item["state"] = json!(state);
                }
            }
        }
    });
}
pub fn picture(leaf: &str) -> Option<(String, Vec<u8>)> {
    MEMORY.with_borrow_mut(|m| m.pictures.get_mut(leaf).map(|(at, mime, bytes)| { *at = Instant::now(); (mime.clone(), bytes.clone()) }))
}
pub fn frame(leaf: &str, mime: &str, bytes: &[u8]) {
    MEMORY.with_borrow_mut(|m| {
        m.pictures.insert(leaf.into(), (Instant::now(), mime.into(), bytes.into()));
        while m.pictures.values().map(|p| p.2.len()).sum::<usize>() > PICTURES {
            let Some(oldest) = m.pictures.iter().min_by_key(|(_, p)| p.0).map(|(k, _)| k.clone()) else { break };
            m.pictures.remove(&oldest);
        }
    });
}
pub fn person(id: &str) -> Option<Value> {
    MEMORY.with_borrow(|m| m.people.get(id).filter(|(at, _)| at.elapsed() < HOUR / 12).map(|(_, v)| v.clone()))
}
pub fn meet(id: &str, v: Option<&Value>) {
    MEMORY.with_borrow_mut(|m| match v {
        Some(v) => { m.people.insert(id.into(), (Instant::now(), v.clone())); }
        None => { m.people.remove(id); }
    });
}
/// Another Slayarr may know other titles and people.
pub fn forget() {
    MEMORY.with_borrow_mut(|m| *m = Memory::default());
}
