//! One-time cleanup for plain-text notes imported with a converter header:
//! `SOURCE: 各个公司面经\嵌入式面经.pdf` used to become the note title, so the
//! sidebar showed a PDF/Word name and icon for what is really a `.txt` file.
//! The title becomes the source path without its extension, using `_` between
//! path segments — exactly the flat name of the extracted `.txt` file. Runs of
//! blank lines left by empty extracted pages collapse to one blank line so the
//! text starts on the first screen. No non-whitespace character is removed;
//! only unlocked `origin.text` notes are rewritten through the regular content
//! pipeline and their original `updated_at` is restored.
use rusqlite::types::ValueRef;
use rusqlite::{params, Connection};
use serde_json::Value;

use crate::{document, notes, Result};

const MARKER: &str = "note.source-title.v1";

/// `SOURCE: <relative path>.pdf` → `Some("<relative path>")`, or `None` when
/// the title is not a converter header.
fn source_title(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.len() <= 7 || !trimmed.is_char_boundary(7) || !trimmed[..7].eq_ignore_ascii_case("SOURCE:") {
        return None;
    }
    let rest = trimmed[7..].trim();
    if rest.is_empty() {
        return None;
    }
    let flat = rest.replace(['\\', '/'], "_");
    Some(strip_file_extension(&flat))
}

/// Drop a trailing `.pdf` / `.docx` / `.txt`… extension (1–8 ASCII
/// alphanumerics) so the name matches the `.txt` file stem.
fn strip_file_extension(flat: &str) -> String {
    if let Some((head, tail)) = flat.rsplit_once('.') {
        if !tail.is_empty() && tail.len() <= 8 && tail.chars().all(|c| c.is_ascii_alphanumeric()) && !head.is_empty() {
            return head.to_owned();
        }
    }
    flat.to_owned()
}

fn run_text(paragraph: &Value) -> String {
    paragraph.get("runs").and_then(Value::as_array).map(|runs| {
        runs.iter().filter_map(|run| run.get("text").and_then(Value::as_str)).collect()
    }).unwrap_or_default()
}

/// Retitle the first non-empty paragraph when it still holds `expected`.
fn retitle(document: &mut Value, expected: &str, title: &str) -> bool {
    let Some(paragraphs) = document
        .get_mut("segments").and_then(Value::as_array_mut)
        .and_then(|segments| segments.iter_mut().find_map(|segment| {
            segment.get_mut("richText").and_then(|rich| rich.get_mut("paragraphs")).and_then(Value::as_array_mut)
        }))
    else {
        return false;
    };
    let Some(paragraph) = paragraphs.iter_mut().find(|paragraph| !run_text(paragraph).trim().is_empty()) else {
        return false;
    };
    if run_text(paragraph).trim() != expected.trim() {
        return false;
    }
    let mut first = paragraph["runs"].as_array().and_then(|runs| runs.first()).cloned()
        .unwrap_or_else(|| serde_json::json!({"id": crate::util::new_id(), "text": ""}));
    first["text"] = Value::String(title.to_owned());
    if let Some(object) = first.as_object_mut() {
        for key in ["tagName", "link", "mathResult", "latexExpression"] {
            object.remove(key);
        }
    }
    paragraph["runs"] = Value::Array(vec![first]);
    if paragraph.get("style").and_then(Value::as_str) == Some("body") {
        paragraph["style"] = Value::String("title".into());
    }
    true
}

/// A paragraph carries only whitespace text (no math, links, tags or embeds).
fn blank_paragraph(paragraph: &Value) -> bool {
    let Some(runs) = paragraph.get("runs").and_then(Value::as_array) else { return false; };
    runs.iter().all(|run| {
        run.get("text").and_then(Value::as_str).is_some_and(|text| text.trim().is_empty())
            && ["link", "tagName", "mathResult", "latexExpression"].iter().all(|key| run.get(*key).is_none_or(Value::is_null))
    })
}

/// Collapse every run of blank paragraphs to at most one empty paragraph and
/// drop leading/trailing blank paragraphs. Returns true when the count changed.
fn collapse_blank_paragraphs(paragraphs: &mut Vec<Value>) -> bool {
    let before = paragraphs.len();
    let mut result: Vec<Value> = Vec::with_capacity(paragraphs.len());
    let mut pending_blank: Option<Value> = None;
    for paragraph in paragraphs.drain(..) {
        if blank_paragraph(&paragraph) {
            if pending_blank.is_none() {
                pending_blank = Some(paragraph);
            }
            continue;
        }
        if pending_blank.is_some() && !result.is_empty() {
            result.push(pending_blank.take().unwrap());
        } else {
            pending_blank = None;
        }
        result.push(paragraph);
    }
    *paragraphs = result;
    paragraphs.len() != before
}

fn tidy_document(document: &mut Value) -> bool {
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
        changed |= collapse_blank_paragraphs(paragraphs);
    }
    changed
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
            "SELECT n.id, n.document_json, n.updated_at FROM notes n
             JOIN metadata m ON m.key = 'note.origin.' || n.id
             WHERE n.is_locked=0 AND n.document_json IS NOT NULL
               AND CAST(m.value AS TEXT) = 'origin.text'
               AND n.title LIKE 'SOURCE:%'",
        )?;
        let mut rows = statement.query([])?;
        while let Some(row) = rows.next()? {
            let id: String = row.get(0)?;
            let raw: Vec<u8> = match row.get_ref(1)? {
                ValueRef::Blob(bytes) | ValueRef::Text(bytes) => bytes.to_vec(),
                _ => continue,
            };
            let Some(mut document) = serde_json::from_slice::<Value>(&raw).ok() else { continue; };
            if document::validate(&document).is_err() {
                continue;
            }
            let Some(first) = first_title_text(&document) else { continue; };
            let Some(title) = source_title(&first) else { continue; };
            if title.trim().is_empty() || title == first {
                continue;
            }
            if !retitle(&mut document, &first, &title) {
                continue;
            }
            tidy_document(&mut document);
            if document::validate(&document).is_err() {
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

    connection.execute(
        "INSERT OR IGNORE INTO metadata(key,value) VALUES(?1,?2)",
        params![MARKER, b"1".as_slice()],
    )?;
    Ok(())
}

fn first_title_text(document: &Value) -> Option<String> {
    let segments = document.get("segments")?.as_array()?;
    for segment in segments {
        if let Some(paragraphs) = segment.get("richText").and_then(|rich| rich.get("paragraphs")).and_then(Value::as_array) {
            if let Some(paragraph) = paragraphs.iter().find(|paragraph| !run_text(paragraph).trim().is_empty()) {
                return Some(run_text(paragraph).trim().to_owned());
            }
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn derives_the_flat_file_stem_from_converter_headers() {
        assert_eq!(source_title("SOURCE: 各个公司面经\\嵌入式面经.pdf").as_deref(), Some("各个公司面经_嵌入式面经"));
        assert_eq!(source_title("source: 嵌入式八股文\\02.嵌入式-基础常识知识\\ARM学习 - 知识整理.PDF").as_deref(),
            Some("嵌入式八股文_02.嵌入式-基础常识知识_ARM学习 - 知识整理"));
        assert_eq!(source_title("SOURCE: 嵌入式八股文\\C语言思维导图").as_deref(), Some("嵌入式八股文_C语言思维导图"));
        assert!(source_title("SOURCE:").is_none());
        assert!(source_title("FreeRTOS 入门").is_none());
    }

    #[test]
    fn collapses_blank_runs_to_one_separator() {
        let paragraph = |text: &str| serde_json::json!({"id":"p","style":"body","runs":[{"id":"r","text":text}]});
        let mut paragraphs = vec![paragraph(""), paragraph(" "), paragraph("A"), paragraph(""), paragraph(" "), paragraph(""), paragraph("B"), paragraph(" ")];
        assert!(collapse_blank_paragraphs(&mut paragraphs));
        let texts: Vec<String> = paragraphs.iter().map(run_text).collect();
        assert_eq!(texts, vec!["A", "", "B"]);
        assert!(!collapse_blank_paragraphs(&mut paragraphs));
    }
}