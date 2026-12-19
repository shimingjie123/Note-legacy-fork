//! One-time removal of import artifacts that leaked into stored text:
//! leading `[00000]` paragraph anchors, raw Markdown heading markers and a
//! UTF-8 BOM in titles. Only these exact machine markers are stripped, every
//! unlocked note is rewritten through the regular content pipeline so title,
//! snippet, plain text search data stay in sync, and the original `updated_at`
//! ordering is preserved.
use rusqlite::types::ValueRef;
use rusqlite::{params, Connection};
use serde_json::Value;

use crate::{document, notes, Result};

const MARKER: &str = "note.import-artifacts.v1";

/// `[00000] ` — exactly five digits, `]` and a single separating space.
fn strip_sequence_prefix(text: &str) -> Option<&str> {
    let bytes = text.as_bytes();
    if bytes.len() < 8 || bytes[0] != b'[' || bytes[6] != b']' || bytes[7] != b' ' {
        return None;
    }
    if !bytes[1..6].iter().all(u8::is_ascii_digit) {
        return None;
    }
    Some(&text[8..])
}

/// `# `, `## `, ... up to `###### ` followed by real heading text. Lines that
/// start with several spaces after `#` (shell comments, ASCII art, diagrams)
/// and box-drawing characters are left untouched.
fn strip_heading_prefix(text: &str) -> Option<&str> {
    let bytes = text.as_bytes();
    let mut hashes = 0;
    while hashes < bytes.len() && bytes[hashes] == b'#' && hashes < 6 {
        hashes += 1;
    }
    if hashes == 0 || bytes.get(hashes) != Some(&b' ') {
        return None;
    }
    let rest = &text[hashes + 1..];
    let next = rest.chars().next()?;
    if next.is_whitespace() || next == '#' || matches!(next, '│' | '└' | '├' | '─' | '┌' | '┐' | '┘' | '┬' | '┴' | '┼') {
        return None;
    }
    Some(rest)
}

/// Strip leading BOM / sequence anchor / heading marker from one line.
/// `# ` headings are only stripped when they belong to the imported layout —
/// directly after a `[00000] ` anchor or a BOM — because a bare `# ` line in a
/// normal note is shell-comment / ASCII-art content that must stay untouched.
/// Returns `None` when the text carries no artifact.
fn clean_line(text: &str) -> Option<String> {
    let mut rest = text.trim_start_matches('\u{feff}');
    let mut changed = rest.len() != text.len();
    let mut allow_bare_heading = changed;
    loop {
        let candidate = rest.trim_start_matches([' ', '\t']);
        if let Some(after) = strip_sequence_prefix(candidate) {
            rest = after;
            changed = true;
            allow_bare_heading = false;
            if let Some(after) = strip_heading_prefix(rest.trim_start_matches([' ', '\t'])) {
                rest = after;
            }
            continue;
        }
        if allow_bare_heading {
            allow_bare_heading = false;
            if let Some(after) = strip_heading_prefix(candidate) {
                rest = after;
                changed = true;
                continue;
            }
        }
        break;
    }
    (changed && rest != text).then(|| rest.to_owned())
}

fn set_run_text(run: &mut Value, text: &str) {
    if let Some(object) = run.as_object_mut() {
        object.insert("text".into(), Value::String(text.to_owned()));
    }
}

fn clean_paragraph(paragraph: &mut Value) -> bool {
    let Some(runs) = paragraph.get_mut("runs").and_then(Value::as_array_mut) else { return false; };
    let combined: String = runs
        .iter()
        .filter_map(|run| run.get("text").and_then(Value::as_str))
        .collect();
    let Some(cleaned) = clean_line(&combined) else { return false; };
    // `cleaned` is always a suffix of `combined`, so the prefix length in chars is exact.
    let mut remaining = combined.chars().count().saturating_sub(cleaned.chars().count());
    for run in runs.iter_mut() {
        if remaining == 0 {
            break;
        }
        let Some(text) = run.get("text").and_then(Value::as_str) else { continue; };
        let count = text.chars().count();
        if count <= remaining {
            remaining -= count;
            set_run_text(run, "");
        } else {
            let rest: String = text.chars().skip(remaining).collect();
            set_run_text(run, &rest);
            remaining = 0;
        }
    }
    if runs.len() > 1 {
        // Drop runs emptied by the strip, but never non-text payloads (mentions, attachments).
        runs.retain(|run| match run.get("text") {
            Some(Value::String(text)) => !text.is_empty(),
            _ => true,
        });
    }
    true
}

fn clean_document(document: &mut Value) -> bool {
    let Some(segments) = document.get_mut("segments").and_then(Value::as_array_mut) else { return false; };
    let mut changed = false;
    for segment in segments {
        let Some(paragraphs) = segment
            .get_mut("richText")
            .and_then(|rich| rich.get_mut("paragraphs"))
            .and_then(Value::as_array_mut)
        else {
            continue;
        };
        for paragraph in paragraphs {
            changed |= clean_paragraph(paragraph);
        }
    }
    changed
}

fn find_bytes(haystack: &[u8], needle: &[u8]) -> Option<usize> {
    haystack.windows(needle.len()).position(|window| window == needle)
}

/// Cheap raw-byte scan so only documents that really start a text run with a
/// `[00000] ` anchor, a heading marker or a BOM are parsed as JSON.
fn may_contain_artifacts(bytes: &[u8]) -> bool {
    if bytes.windows(3).any(|window| window == [0xEF, 0xBB, 0xBF]) {
        return true;
    }
    let anchor_needle = b"\"text\":\"[";
    let mut start = 0usize;
    while let Some(found) = find_bytes(&bytes[start..], anchor_needle) {
        let anchor = start + found + anchor_needle.len() - 1;
        if anchor + 8 <= bytes.len()
            && bytes[anchor + 1..anchor + 6].iter().all(u8::is_ascii_digit)
            && bytes[anchor + 6] == b']'
            && bytes[anchor + 7] == b' '
        {
            return true;
        }
        start = anchor + 1;
    }
    false
}

pub(super) fn clean(connection: &Connection) -> Result<()> {
    let done: bool = connection.query_row(
        "SELECT EXISTS(SELECT 1 FROM metadata WHERE key=?1)", [MARKER],
        |row| row.get(0),
    )?;
    if done {
        return Ok(());
    }

    let mut pending: Vec<(String, Value, Option<f64>)> = Vec::new();
    {
        let mut statement = connection.prepare(
            "SELECT id, document_json, updated_at FROM notes
             WHERE is_locked=0 AND document_json IS NOT NULL",
        )?;
        let mut rows = statement.query([])?;
        while let Some(row) = rows.next()? {
            let id: String = row.get(0)?;
            let raw: Vec<u8> = match row.get_ref(1)? {
                ValueRef::Blob(bytes) | ValueRef::Text(bytes) => bytes.to_vec(),
                _ => continue,
            };
            if !may_contain_artifacts(&raw) {
                continue;
            }
            let Some(mut document) = serde_json::from_slice::<Value>(&raw).ok() else { continue; };
            if document::validate(&document).is_err() {
                continue;
            }
            if !clean_document(&mut document) || document::validate(&document).is_err() {
                continue;
            }
            let updated_at: Option<f64> = row.get(2).ok();
            pending.push((id, document, updated_at));
        }
    }
    for (id, document, updated_at) in pending {
        if notes::write_content(connection, &id, &document, true).is_ok() {
            if let Some(updated_at) = updated_at {
                // Keep the user's original recent-order; the cleanup is not an edit.
                let _ = connection.execute("UPDATE notes SET updated_at=?1 WHERE id=?2", params![updated_at, id]);
            }
        }
    }

    let mut pages: Vec<(String, String)> = Vec::new();
    {
        let mut statement = connection.prepare(
            "SELECT id, title FROM block_pages
             WHERE instr(title, '\u{feff}') > 0 OR title LIKE '[0%]%' OR title LIKE '#%'",
        )?;
        let mut rows = statement.query([])?;
        while let Some(row) = rows.next()? {
            let id: String = row.get(0)?;
            let title: String = row.get(1)?;
            if let Some(cleaned) = clean_line(&title) {
                let trimmed = cleaned.trim();
                if !trimmed.is_empty() && trimmed != title {
                    pages.push((id, trimmed.to_owned()));
                }
            }
        }
    }
    for (id, title) in pages {
        connection.execute("UPDATE block_pages SET title=?1 WHERE id=?2", params![title, id])?;
    }

    connection.execute(
        "INSERT OR IGNORE INTO metadata(key,value) VALUES(?1,?2)",
        params![MARKER, b"1".as_slice()],
    )?;
    Ok(())
}