//! One-time, best-effort classification of notes imported before source-format
//! metadata existed, so the sidebar can still draw file-type icons for them.
//! Only adds `note.origin.<note id>` metadata rows; note content is untouched.
use rusqlite::types::ValueRef;
use rusqlite::{params, Connection};
use serde_json::Value;

use crate::Result;

const MARKER: &str = "note.origin.backfill.v1";
/// Segments that only structured imports produced before this version.
const STRUCTURED_SEGMENTS: &[&str] = &["table", "divider", "latex"];
/// Segments that vouch for a native, in-app note; such notes are left alone.
const NATIVE_SEGMENTS: &[&str] = &["attachment", "sketch", "audio", "drawioDiagram", "database", "bookmark"];

pub(super) fn backfill(connection: &Connection) -> Result<()> {
    let done: bool = connection.query_row(
        "SELECT EXISTS(SELECT 1 FROM metadata WHERE key=?1)", [MARKER],
        |row| row.get(0),
    )?;
    if done {
        return Ok(());
    }
    let mut pending: Vec<(String, &'static str)> = Vec::new();
    {
        let mut statement = connection.prepare("SELECT id, document_json FROM notes WHERE is_deleted=0")?;
        let mut rows = statement.query([])?;
        while let Some(row) = rows.next()? {
            let id: String = row.get(0)?;
            let document = match row.get_ref(1)? {
                ValueRef::Blob(bytes) => serde_json::from_slice::<Value>(bytes).ok(),
                ValueRef::Text(bytes) => serde_json::from_slice::<Value>(bytes).ok(),
                _ => None,
            };
            if let Some(document) = document {
                if let Some(origin) = classify(&document) {
                    pending.push((id, origin));
                }
            }
        }
    }
    for (id, origin) in pending {
        connection.execute(
            "INSERT OR IGNORE INTO metadata(key,value) VALUES(?1,?2)",
            params![format!("note.origin.{id}"), format!("origin.{origin}").as_bytes()],
        )?;
    }
    connection.execute("INSERT OR IGNORE INTO metadata(key,value) VALUES(?1,?2)", params![MARKER, b"1".as_slice()])?;
    Ok(())
}

/// `markdown`: document carries headings/lists/code/quotes/tables -> structured import.
/// `text`: only plain title/body paragraphs -> flattened text-like import (old HTML or TXT).
/// `None`: native note with in-app-only content; keep the default note icon.
fn classify(document: &Value) -> Option<&'static str> {
    let segments = document.get("segments")?.as_array()?;
    let mut structured = false;
    for segment in segments {
        let object = segment.as_object()?;
        let key = object.keys().next()?.as_str();
        if NATIVE_SEGMENTS.contains(&key) {
            return None;
        }
        if STRUCTURED_SEGMENTS.contains(&key) {
            structured = true;
        }
        if let Some(paragraphs) = segment.get("richText").and_then(|rich| rich.get("paragraphs")).and_then(Value::as_array) {
            for paragraph in paragraphs {
                let style = paragraph.get("style").and_then(Value::as_str).unwrap_or("body");
                if !matches!(style, "body" | "title") {
                    structured = true;
                }
            }
        }
    }
    Some(if structured { "markdown" } else { "text" })
}