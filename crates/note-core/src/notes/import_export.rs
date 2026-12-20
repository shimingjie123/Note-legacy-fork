//! File import and portable note exports. No database transaction is started here.
use crate::document;
use crate::util::{expanded_path, optional_str, required_str};
use base64::Engine as _;
use crate::{Error, Result};
use rusqlite::Connection;
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};

pub(super) fn execute(conn: &Connection, op: &str, p: &Value) -> Result<Value> {
    match op {
        "note.import" => import(conn,p),
        "note.export" => export(conn,p),
        "note.exportAll" => export_all(conn,p),
        _ => Err(Error::Message(format!("Unknown import/export operation: {op}"))),
    }
}

fn format_name(raw: &str) -> Result<&'static str> {
    match raw.to_ascii_lowercase().as_str() {
        "md" | "markdown" => Ok("markdown"),
        "txt" | "text" | "plain" => Ok("text"),
        "html" | "htm" => Ok("html"),
        "json" => Ok("json"),
        "richhtml" | "export-html" => Ok("richhtml"),
        _ => Err(Error::Message(format!("Unsupported note format: {raw}"))),
    }
}

fn imported_text(text: &str) -> Value {
    let mut doc = document::from_text(text);
    if let Some(paragraphs) = doc["segments"][0]["richText"]["paragraphs"].as_array_mut() {
        if let Some(first) = paragraphs.iter_mut().find(|paragraph| !document::paragraph_text(paragraph).trim().is_empty()) {
            first["style"] = json!("title");
        }
    }
    doc
}

/// Trim trailing whitespace and collapse runs of blank lines to a single blank
/// line. Text extracted from PDF/DOCX files leaves one empty line per blank
/// page; those runs push real content far below the first screen.
pub(crate) fn tidy_plain_text(text: &str) -> String {
    let normalized = text.replace("\r\n", "\n").replace('\r', "\n");
    let normalized = normalized.trim_start_matches('\u{feff}');
    let mut lines: Vec<&str> = Vec::new();
    let mut blank = false;
    for raw in normalized.split('\n') {
        let line = raw.trim_end();
        if line.is_empty() {
            blank = true;
            continue;
        }
        if blank && !lines.is_empty() {
            lines.push("");
        }
        blank = false;
        lines.push(line);
    }
    lines.join("\n")
}

/// Plain-text file import: the file name is the note title and every line of
/// the file stays in the body. Previously the first content line (for example
/// a converter's `SOURCE: …\file.pdf` header) became the title, so the note
/// name and file-type icon contradicted the real `.txt` file.
fn file_text_document(text: &str, title: &str) -> Value {
    let mut doc = document::from_text(&tidy_plain_text(text));
    if let Some(paragraphs) = doc["segments"][0]["richText"]["paragraphs"].as_array_mut() {
        paragraphs.insert(0, document::paragraph(title, "title"));
    }
    doc
}

pub(super) fn import_with_options(conn: &Connection, p: &Value, defer_incoming: bool) -> Result<Value> {
    for key in ["path", "format", "content", "title"] {
        if p.get(key).is_some_and(|value| !value.is_string()) {
            return Err(Error::Message(format!("Import {key} must be a string.")));
        }
    }
    let path = optional_str(p,"path").map(expanded_path).transpose()?;
    let explicit_title = optional_str(p,"title").filter(|title| !title.trim().is_empty());
    // A text file is titled by its own file name; the first content line only
    // serves as a title when text is pasted without a file behind it.
    let file_title = path.as_ref().and_then(|path| path.file_stem()).and_then(|name| name.to_str())
        .filter(|name| !name.trim().is_empty());
    let inferred = path.as_ref().and_then(|path| path.extension()).and_then(|extension| extension.to_str()).unwrap_or("text");
    let raw_format = optional_str(p,"format").unwrap_or(inferred).to_ascii_lowercase();
    let format = match raw_format.as_str() { "rtf" => "rtf", "rtfd" => "rtfd", other => format_name(other)? };
    let mut pending_images: Vec<document::html::PendingImage> = Vec::new();
    let mut doc = if let Some(converted) = p.get("convertedDocument") {
        let doc = converted.get("document").unwrap_or(converted).clone();
        document::validate(&doc)?;
        doc
    } else {
        let bytes = match optional_str(p,"content") {
            Some(content) => content.as_bytes().to_vec(),
            None => {
                let input = path.as_ref().ok_or_else(|| Error::Message("Import requires path, content, or convertedDocument.".into()))?;
                let input = if format == "rtfd" { rtfd_text_file(input)? } else { input.clone() };
                fs::read(&input).map_err(|error| Error::Message(format!("Cannot read {}: {error}", input.display())))?
            }
        };
        let decoded = decode_import(&bytes, format, explicit_title.or(file_title)).map_err(|error| {
            let source = path.as_ref().map(|path| path.display().to_string()).unwrap_or_else(|| "inline content".into());
            Error::Message(format!("Cannot import {source}: {error}"))
        })?;
        pending_images = decoded.images;
        decoded.document
    };
    if let Some(title) = explicit_title {
        document::set_title(&mut doc,title)?;
    } else if document::analyze(&doc)?["title"].as_str() == Some("New Note") {
        if let Some(fallback) = file_title {
            document::set_title(&mut doc,fallback)?;
        }
    }
    let mut payload = json!({"document":doc});
    for key in ["folderId","isQuickNote","parentNoteId","parentPageId"] {
        if let Some(value) = p.get(key) { payload[key] = value.clone(); }
    }
    // Pre-allocate the note id so inline HTML images can be attached to it.
    let note_id = crate::util::new_id();
    payload["id"] = json!(note_id);
    let created = super::create_with_options(conn, &payload, defer_incoming)?;
    if !pending_images.is_empty() {
        persist_images(conn, &note_id, &pending_images)?;
        super::refresh_indexes(conn, &note_id)?;
    }
    let origin = origin_for(format);
    record_origin(conn, &note_id, origin, path.as_deref())?;
    Ok(created)
}

fn origin_for(format: &str) -> &'static str {
    match format {
        "markdown" => "markdown",
        "html" => "html",
        "json" => "json",
        "rtf" | "rtfd" => "rtf",
        _ => "text",
    }
}

/// Remember which file format a note was imported from so the sidebar can show
/// a matching file-type icon (`note.origin.<note id>` metadata row).
fn record_origin(conn: &Connection, note_id: &str, origin: &str, source: Option<&Path>) -> Result<()> {
    let key = format!("note.origin.{note_id}");
    let icon = format!("origin.{origin}");
    conn.execute(
        "INSERT INTO metadata(key,value) VALUES(?1,?2) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
        rusqlite::params![key, icon.as_bytes()],
    )?;
    if origin == "html" {
        if let Some(source) = source.filter(|path| path.is_absolute()) {
            let key = format!("note.sourcePath.{note_id}");
            let value = source.to_string_lossy();
            conn.execute(
                "INSERT INTO metadata(key,value) VALUES(?1,?2) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
                rusqlite::params![key, value.as_bytes()],
            )?;
        }
    }
    Ok(())
}

/// Store images decoded from inline HTML `data:` URIs as ordinary image
/// attachments owned by the freshly imported note.
fn persist_images(conn: &Connection, note_id: &str, images: &[document::html::PendingImage]) -> Result<()> {
    for image in images {
        let filename = crate::asset_files::sanitize_filename(&image.filename);
        let relative = format!("Attachments/{note_id}/{}-{}", image.id, filename);
        crate::asset_files::write_new(conn, &relative, &image.bytes)?;
        let record = json!({
            "id": image.id,
            "noteId": note_id,
            "kind": "image",
            "filename": filename,
            "mimeType": image.mime_type,
            "utTypeIdentifier": Value::Null,
            "byteSize": i64::try_from(image.bytes.len()).unwrap_or(i64::MAX),
            "relativePath": relative,
            "ocrText": Value::Null,
            "createdAt": crate::util::now()
        });
        crate::assets::insert_record(conn, &record)?;
    }
    Ok(())
}

fn import(conn: &Connection, p: &Value) -> Result<Value> {
    import_with_options(conn, p, false)
}

struct DecodedImport {
    document: Value,
    images: Vec<document::html::PendingImage>,
}

fn decode_import(bytes: &[u8], format: &str, text_title: Option<&str>) -> Result<DecodedImport> {
    if format == "rtf" || format == "rtfd" {
        return Ok(DecodedImport { document: imported_text(&document::rtf::decode(bytes)?), images: Vec::new() });
    }
    if format == "html" {
        let html = document::html::decode_bytes(bytes);
        let imported = document::html::from_html(&html);
        return Ok(DecodedImport { document: imported.document, images: imported.images });
    }
    let content = std::str::from_utf8(bytes)
        .map_err(|_| Error::Message(format!("{format} import requires valid UTF-8.")))?;
    let document = match format {
        "markdown" => document::from_markdown(content),
        "json" => {
            let value: Value = serde_json::from_str(content)?;
            let doc = value.get("document").unwrap_or(&value).clone();
            document::validate(&doc)?;
            doc
        }
        "text" => match text_title {
            Some(title) => file_text_document(content, title),
            None => imported_text(&tidy_plain_text(content)),
        },
        _ => return Err(Error::Message(format!("Unsupported note import format: {format}"))),
    };
    Ok(DecodedImport { document, images: Vec::new() })
}

fn rtfd_text_file(path: &Path) -> Result<PathBuf> {
    if !path.is_dir() {
        return Err(Error::Message("RTFD import requires a directory package containing TXT.rtf; flat RTFD data needs native conversion.".into()));
    }
    let mut found = None;
    for entry in fs::read_dir(path)? {
        let entry = entry?;
        if entry.file_name().to_string_lossy().eq_ignore_ascii_case("TXT.rtf") {
            if found.is_some() { return Err(Error::Message("RTFD package contains more than one TXT.rtf entry.".into())); }
            if !entry.file_type()?.is_file() {
                return Err(Error::Message("RTFD TXT.rtf must be a regular file.".into()));
            }
            found = Some(entry.path());
        }
    }
    found.ok_or_else(|| Error::Message(format!("RTFD package {} is missing TXT.rtf.", path.display())))
}

fn render(conn: &Connection, note: &Value, format: &str) -> Result<String> {
    if note["isLocked"].as_bool() == Some(true) && note["isUnlocked"].as_bool() != Some(true) {
        return Err(Error::Message("Unlock the note before exporting stored content.".into()));
    }
    let doc = &note["document"];
    match format {
        "markdown" => document::to_markdown(Some(conn), doc),
        "html" | "richhtml" => crate::document::export::note_html(conn, note),
        "json" => Ok(serde_json::to_string_pretty(note)?),
        "text" => {
            let metrics = document::analyze(doc)?;
            let text = metrics["plainText"].as_str().unwrap_or("");
            Ok(if text.trim().is_empty() {note["title"].as_str().unwrap_or("New Note")} else {text}.to_owned())
        }
        _ => Err(Error::Message(format!("Unsupported note format: {format}"))),
    }
}

fn export(conn: &Connection, p: &Value) -> Result<Value> {
    let note = super::load(conn,required_str(p,"id")?)?;
    export_authorized(conn,p,&note)
}

/// Receives a fresh note projection from the caller that owns the unlock session.
pub(crate) fn export_authorized(conn: &Connection, p: &Value, note: &Value) -> Result<Value> {
    let id = required_str(note,"id")?;
    if optional_str(p,"id").is_some_and(|requested| !requested.eq_ignore_ascii_case(id)) {
        return Err(Error::Message("Export projection does not match the requested note.".into()));
    }
    let raw_format = optional_str(p,"format").unwrap_or("markdown").to_ascii_lowercase();
    let title = note["title"].as_str().filter(|value| !value.trim().is_empty()).unwrap_or("未命名笔记");
    if note["isLocked"].as_bool() == Some(true) && note["isUnlocked"].as_bool() != Some(true) {
        return Err(Error::Message("Unlock the note before exporting stored content.".into()));
    }
    if matches!(raw_format.as_str(), "docx" | "word") {
        let bytes = crate::document::export::note_docx(conn, note)?;
        let filename = format!("{}.docx", crate::document::export::sanitize_filename(title, "未命名笔记"));
        let mut result = json!({
            "id": id, "format": "docx", "title": title, "filename": filename,
            "mimeType": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            "isBase64": true
        });
        if let Some(raw) = optional_str(p,"path") {
            let path = expanded_path(raw)?;
            atomic_write(&path, &bytes, true)?;
            result["path"] = json!(path.to_string_lossy());
        } else {
            result["data"] = json!(base64::engine::general_purpose::STANDARD.encode(bytes));
        }
        return Ok(result);
    }
    let format = format_name(&raw_format)?;
    let content = render(conn,note,format)?;
    let mut result = json!({"id":id,"format":format,"title":title,"content":content});
    if let Some(raw) = optional_str(p,"path") {
        let path = expanded_path(raw)?;
        atomic_write(&path,content.as_bytes(),true)?;
        result["path"] = json!(path.to_string_lossy());
    }
    Ok(result)
}

fn export_all(conn: &Connection, p: &Value) -> Result<Value> {
    let raw = optional_str(p,"path").or_else(|| optional_str(p,"directory")).ok_or_else(|| Error::Message("Export all requires a destination path.".into()))?;
    let root = expanded_path(raw)?;
    let raw_format = optional_str(p,"format").unwrap_or("markdown").to_ascii_lowercase();
    if matches!(raw_format.as_str(), "docx" | "word" | "richhtml" | "export-html") {
        return Err(Error::Message("Batch export supports Markdown, text, HTML and JSON; export Word files individually.".into()));
    }
    let format = format_name(&raw_format)?;
    let extension = match format {"markdown"=>".md","text"=>".txt","html"=>".html",_=>".json"};
    let folder_values = crate::folders::list(conn)?;
    let mut folders: Vec<Value> = folder_values.as_array().cloned().unwrap_or_default();
    folders.sort_by(|left,right| {
        left["sortOrder"].as_f64().unwrap_or(0.0).total_cmp(&right["sortOrder"].as_f64().unwrap_or(0.0))
            .then_with(|| left["createdAt"].as_f64().unwrap_or(0.0).total_cmp(&right["createdAt"].as_f64().unwrap_or(0.0)))
            .then_with(|| left["id"].as_str().cmp(&right["id"].as_str()))
    });
    let by_id: HashMap<&str,&Value> = folders.iter().filter_map(|folder| folder["id"].as_str().map(|id| (id,folder))).collect();
    let summaries = super::list(conn,&json!({"isLocked":false,"folderId":p["folderId"]}))?;
    let mut included = HashSet::new();
    for note in summaries.as_array().into_iter().flatten() {
        let mut cursor = note["folderId"].as_str();
        let mut visited = HashSet::new();
        while let Some(id) = cursor {
            if !visited.insert(id) { return Err(Error::Message("Cannot export cyclic folder hierarchy.".into())); }
            included.insert(id.to_owned());
            cursor = by_id.get(id).and_then(|folder| folder["parentId"].as_str());
        }
    }
    fs::create_dir_all(&root)?;
    let mut targets: HashMap<String,PathBuf> = HashMap::new();
    let mut used: HashMap<PathBuf,HashSet<String>> = HashMap::new();
    let mut pending: Vec<&Value> = folders.iter().filter(|folder| folder["id"].as_str().is_some_and(|id| included.contains(id))).collect();
    while !pending.is_empty() {
        let before = pending.len();
        let mut next = Vec::new();
        for folder in pending {
            let id = required_str(folder,"id")?;
            let parent = folder["parentId"].as_str();
            let destination = if let Some(parent) = parent.filter(|id| included.contains(*id)) {
                let Some(path) = targets.get(parent) else { next.push(folder); continue; };
                path.clone()
            } else { root.clone() };
            let path = reserve(&destination,folder["name"].as_str().unwrap_or("Untitled"),"",&mut used)?;
            fs::create_dir(&path)?;
            targets.insert(id.to_owned(),path);
        }
        if next.len() == before { return Err(Error::Message("Cannot export cyclic folder hierarchy.".into())); }
        pending = next;
    }
    let mut files = Vec::new();
    for summary in summaries.as_array().into_iter().flatten() {
        let id = required_str(summary,"id")?;
        let note = super::load(conn,id)?;
        let destination = summary["folderId"].as_str().and_then(|id| targets.get(id)).unwrap_or(&root);
        let path = reserve(destination,note["title"].as_str().unwrap_or("Untitled"),extension,&mut used)?;
        atomic_write(&path,render(conn,&note,format)?.as_bytes(),false)?;
        files.push(json!({"id":id,"path":path.to_string_lossy()}));
    }
    Ok(json!({"path":root.to_string_lossy(),"format":format,"count":files.len(),"files":files}))
}

fn reserve(directory: &Path, raw: &str, extension: &str, used: &mut HashMap<PathBuf,HashSet<String>>) -> Result<PathBuf> {
    if !used.contains_key(directory) {
        let existing = fs::read_dir(directory)?.map(|entry| entry.map(|entry| entry.file_name().to_string_lossy().to_lowercase())).collect::<std::io::Result<HashSet<_>>>()?;
        used.insert(directory.to_path_buf(),existing);
    }
    let names = used.get_mut(directory).ok_or_else(|| Error::Message("Cannot reserve an export filename.".into()))?;
    let replaced: String = raw.chars().map(|ch| if "/\\:?%*|\"<>".contains(ch) || ch.is_control() {'-'} else {ch}).collect();
    let sanitized = document::prefix(replaced.trim().trim_end_matches(['.',' ']),80);
    let sanitized = if sanitized.is_empty() {"Untitled"} else {&sanitized};
    let base = crate::asset_files::sanitize_filename(sanitized);
    let mut suffix = 0_u64;
    loop {
        let name = if suffix == 0 {format!("{base}{extension}")} else {format!("{base}-{suffix}{extension}")};
        if names.insert(name.to_lowercase()) { return Ok(directory.join(name)); }
        suffix = suffix.checked_add(1).ok_or_else(|| Error::Message("Too many conflicting export filenames.".into()))?;
    }
}

fn atomic_write(path: &Path, bytes: &[u8], replace: bool) -> Result<()> {
    if replace{crate::asset_files::export_bytes(path,bytes)}
    else{crate::asset_files::export_bytes_new(path,bytes)}
}
