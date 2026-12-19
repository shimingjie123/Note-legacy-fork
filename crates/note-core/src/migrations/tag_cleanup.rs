//! One-time removal of text-inferred pseudo tags (#include, #define, #0x0, ...)
//! from notes saved before tags became explicit editor marks only.
//! Note content is untouched; only the derived `tags_json` column and the FTS
//! `tags` mirror are recomputed from explicit `tagName` runs.
use rusqlite::types::ValueRef;
use rusqlite::{params, Connection};
use serde_json::Value;

use crate::{document, Result};

const MARKER: &str = "note.tags.explicit.v1";

fn explicit_tags(document: &Value) -> Vec<String> {
    let mut tags = Vec::new();
    let mut seen = std::collections::HashSet::new();
    let Some(segments) = document["segments"].as_array() else { return tags; };
    for segment in segments {
        let Some(paragraphs) = segment["richText"]["paragraphs"].as_array() else { continue; };
        for paragraph in paragraphs {
            let Some(runs) = paragraph["runs"].as_array() else { continue; };
            for run in runs {
                if let Some(raw) = run["tagName"].as_str() {
                    let tag = raw.trim_matches(|c: char| c == '#' || c.is_whitespace());
                    if !tag.is_empty() && seen.insert(tag.to_lowercase()) {
                        tags.push(tag.to_owned());
                    }
                }
            }
        }
    }
    tags
}

pub(super) fn clean(connection: &Connection) -> Result<()> {
    let done: bool = connection.query_row(
        "SELECT EXISTS(SELECT 1 FROM metadata WHERE key=?1)", [MARKER],
        |row| row.get(0),
    )?;
    if done {
        return Ok(());
    }
    let mut pending: Vec<(String, String)> = Vec::new();
    {
        let mut statement = connection.prepare(
            "SELECT id, document_json FROM notes WHERE tags_json<>'[]' AND is_locked=0",
        )?;
        let mut rows = statement.query([])?;
        while let Some(row) = rows.next()? {
            let id: String = row.get(0)?;
            let document = match row.get_ref(1)? {
                ValueRef::Blob(bytes) => serde_json::from_slice::<Value>(bytes).ok(),
                ValueRef::Text(bytes) => serde_json::from_slice::<Value>(bytes).ok(),
                _ => None,
            };
            if let Some(document) = document {
                if document::validate(&document).is_ok() {
                    let tags = explicit_tags(&document);
                    pending.push((id, serde_json::to_string(&tags)?));
                }
            }
        }
    }
    for (id, tags_json) in pending {
        connection.execute("UPDATE notes SET tags_json=?1 WHERE id=?2", params![tags_json, id])?;
        let fts_tags = serde_json::from_str::<Vec<String>>(&tags_json)
            .map(|tags| tags.join(" ")).unwrap_or_default();
        connection.execute("UPDATE notes_fts SET tags=?1 WHERE note_id=?2", params![fts_tags, id])?;
    }
    connection.execute(
        "INSERT OR IGNORE INTO metadata(key,value) VALUES(?1,?2)",
        params![MARKER, b"1".as_slice()],
    )?;
    Ok(())
}