//! One authorized note projected exactly like ImportExportService.makeAttributedString.
use serde_json::{json, Value};

use crate::{rich_text::document::{export_spans, ExportSpan}, routing::Store};

pub(super) struct NoteOutput {
    pub(super) id: String,
    pub(super) title: String,
    pub(super) spans: Vec<ExportSpan>,
    pub(super) html: String,
}

pub(super) fn title_localized(note: &Value, english: bool) -> String {
    note["title"].as_str().filter(|value| !value.is_empty())
        .unwrap_or(if english { "Untitled Note" } else { "未命名笔记" }).to_owned()
}

pub(super) fn prepare(store: &Store, id: &str, english: bool) -> Result<NoteOutput, String> {
    if id.trim().is_empty() {
        return Err("A note identifier is required.".to_owned());
    }
    let note = store.execute_core("note.get", json!({ "id": id }))?;
    let id = note["id"].as_str()
        .ok_or_else(|| "The note projection has no identifier.".to_owned())?.to_owned();
    // This shared projector enforces deleted/locked authorization and preserves
    // the reference's plain table text, paragraph fonts and omitted image blocks.
    // No core mutex is held during native layout or an operating-system dialog.
    let spans = export_spans(&note)?;
    // The styled export HTML shares one renderer with Word/Markdown exports so PDF
    // output keeps headings, formatting, tables and images.
    let exported = store.execute_core("note.export", json!({ "id": id, "format": "richhtml" }))?;
    let html = exported["content"].as_str()
        .ok_or_else(|| "The styled note HTML export has no content.".to_owned())?.to_owned();
    Ok(NoteOutput { id, title: title_localized(&note, english), spans, html })
}

pub(super) fn pdf_filename(title: &str, english: bool) -> String {
    let stem: String = title.chars().take(80)
        .map(|character| if character.is_control() || "\\/:*?\"<>|".contains(character) { '-' } else { character })
        .collect();
    let stem = stem.trim_matches([' ', '.']);
    let fallback = if english { "Untitled Note" } else { "未命名笔记" };
    format!("{}.pdf", if stem.is_empty() { fallback } else { stem })
}
