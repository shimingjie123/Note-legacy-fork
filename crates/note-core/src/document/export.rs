//! High-fidelity portable export (HTML / DOCX) shared by notes and block pages.
//! The same intermediate document feeds the Word exporter and the styled HTML
//! used by browser HTML export and the native WebView2 PDF renderer.
mod docx;
mod html;

use super::{paragraph_text, validate};
use crate::{Error, Result};
use base64::Engine;
use rusqlite::Connection;
use serde_json::Value;
use std::fs;

#[derive(Clone, Copy, PartialEq, Eq)]
pub(crate) enum Align {
    Left,
    Center,
    Right,
}

#[derive(Clone, Default)]
pub(crate) struct ExportRun {
    pub text: String,
    pub bold: bool,
    pub italic: bool,
    pub underline: bool,
    pub strike: bool,
    pub inline_code: bool,
    pub superscript: bool,
    pub subscript: bool,
    /// RRGGBB fill used for highlight backgrounds.
    pub highlight: Option<String>,
    /// RRGGBB foreground text color.
    pub color: Option<String>,
    pub link: Option<String>,
}

impl ExportRun {
    fn plain(text: impl Into<String>) -> Self {
        Self { text: text.into(), ..Self::default() }
    }

    fn linked(mut self, link: Option<String>) -> Self {
        self.link = link;
        self
    }
}

pub(crate) enum ExportBlock {
    Heading { level: u8, runs: Vec<ExportRun> },
    Paragraph { runs: Vec<ExportRun>, indent: u8, align: Align, quote: bool },
    Checklist { checked: bool, runs: Vec<ExportRun>, indent: u8 },
    Bullet { runs: Vec<ExportRun>, indent: u8 },
    Numbered { marker: String, runs: Vec<ExportRun>, indent: u8 },
    Callout { icon: String, tone: String, runs: Vec<ExportRun>, indent: u8 },
    Properties { entries: Vec<(String, String)> },
    Code { language: String, text: String },
    Table { header: bool, rows: Vec<Vec<String>> },
    Image { data_uri: String, alt: String, width_px: Option<f64> },
    Divider,
    Equation { expression: String },
    Bookmark { url: String, title: String, description: Option<String> },
    Note { text: String, link: Option<String> },
}

pub(crate) struct ExportDocument {
    pub title: String,
    pub blocks: Vec<ExportBlock>,
}

pub(crate) fn note_document(conn: &Connection, note: &Value) -> Result<ExportDocument> {
    validate(&note["document"])?;
    let title = note["title"].as_str().filter(|value| !value.trim().is_empty())
        .unwrap_or("未命名笔记").trim().to_owned();
    let mut blocks = Vec::new();
    let mut has_title_heading = false;
    if let Some(segments) = note["document"]["segments"].as_array() {
        for segment in segments {
            if let Some(rich) = segment.get("richText") {
                let paragraphs = rich["paragraphs"].as_array().map(Vec::as_slice).unwrap_or_default();
                let mut number = 0_usize;
                for paragraph in paragraphs {
                    let style = paragraph["style"].as_str().unwrap_or("body");
                    if style == "numberedList" { number += 1; } else { number = 0; }
                    let indent = paragraph["indentLevel"].as_u64().unwrap_or(0).min(6) as u8;
                    let runs = note_runs(paragraph["runs"].as_array().map(Vec::as_slice).unwrap_or_default());
                    let align = match paragraph["alignment"].as_str() {
                        Some("center") => Align::Center,
                        Some("trailing") => Align::Right,
                        _ => Align::Left,
                    };
                    let block = match style {
                        "title" => {
                            if runs.iter().map(|run| run.text.as_str()).collect::<String>().trim() == title {
                                has_title_heading = true;
                            }
                            ExportBlock::Heading { level: 1, runs }
                        }
                        "heading" => ExportBlock::Heading { level: 2, runs },
                        "subheading" => ExportBlock::Heading { level: 3, runs },
                        "heading4" => ExportBlock::Heading { level: 4, runs },
                        "heading5" => ExportBlock::Heading { level: 5, runs },
                        "heading6" => ExportBlock::Heading { level: 6, runs },
                        "monostyled" => ExportBlock::Code {
                            language: paragraph["codeLanguage"].as_str().unwrap_or("").to_owned(),
                            text: paragraph_text(paragraph),
                        },
                        "blockQuote" => ExportBlock::Paragraph { runs, indent, align: Align::Left, quote: true },
                        "checklist" => ExportBlock::Checklist {
                            checked: paragraph["isChecked"].as_bool().unwrap_or(false), runs, indent,
                        },
                        "bulletList" | "dashedList" => ExportBlock::Bullet { runs, indent },
                        "numberedList" => ExportBlock::Numbered { marker: format!("{number}."), runs, indent },
                        _ => ExportBlock::Paragraph { runs, indent, align, quote: false },
                    };
                    blocks.push(block);
                }
                continue;
            }
            if let Some(table) = segment.get("table") {
                let rows = table_rows(table["data"]["rows"].as_array().map(Vec::as_slice).unwrap_or_default());
                let header = table["data"]["hasHeaderRow"].as_bool().unwrap_or(false);
                blocks.push(ExportBlock::Table { header, rows });
            } else if let Some(attachment) = segment.get("attachment") {
                let id = attachment["attachmentId"].as_str().unwrap_or("");
                match attachment_data(conn, id) {
                    Some((uri, name, mime)) if is_image_attachment(&name, &mime) => {
                        let width = attachment["displayWidth"].as_f64().filter(|value| *value >= 40.0)
                            .or_else(|| (attachment["displaySize"].as_str() == Some("small")).then_some(280.0));
                        blocks.push(ExportBlock::Image { data_uri: uri, alt: name, width_px: width });
                    }
                    Some((_uri, name, _mime)) => {
                        blocks.push(ExportBlock::Note { text: format!("[附件：{name}]"), link: None });
                    }
                    None => {
                        blocks.push(ExportBlock::Note { text: "[附件不可用]".to_owned(), link: None });
                    }
                }
            } else if let Some(sketch) = segment.get("sketch") {
                match sketch_svg(sketch) {
                    Some(svg) => blocks.push(ExportBlock::Image {
                        data_uri: svg_data_uri(&svg), alt: "草图".to_owned(), width_px: None,
                    }),
                    None => blocks.push(ExportBlock::Note { text: "[手绘草图]".to_owned(), link: None }),
                }
            } else if let Some(audio) = segment.get("audio") {
                let seconds = audio["duration"].as_f64().unwrap_or(0.0).round() as i64;
                let transcript = audio["transcript"].as_str().filter(|text| !text.trim().is_empty());
                let text = match transcript {
                    Some(transcript) => format!("录音（{seconds} 秒）：{transcript}"),
                    None => format!("录音（{seconds} 秒）"),
                };
                blocks.push(ExportBlock::Note { text, link: None });
            } else if let Some(bookmark) = segment.get("bookmark") {
                let url = bookmark["url"].as_str().unwrap_or("").to_owned();
                let title = bookmark["title"].as_str().filter(|text| !text.trim().is_empty())
                    .unwrap_or(&url).to_owned();
                blocks.push(ExportBlock::Bookmark {
                    url, title,
                    description: bookmark["descriptionText"].as_str().filter(|text| !text.trim().is_empty()).map(str::to_owned),
                });
            } else if segment.get("divider").is_some() {
                blocks.push(ExportBlock::Divider);
            } else if let Some(database) = segment.get("database") {
                let id = database["databaseId"].as_str().unwrap_or("");
                blocks.push(ExportBlock::Note {
                    text: "[嵌入数据库]".to_owned(),
                    link: (!id.is_empty()).then(|| format!("note://database/{id}")),
                });
            } else if let Some(diagram) = segment.get("drawioDiagram") {
                let is_canvas = diagram["mode"].as_str() == Some("canvas");
                let fallback = if is_canvas { "画板" } else { "流程图" };
                let caption = diagram["caption"].as_str().filter(|text| !text.trim().is_empty())
                    .unwrap_or(fallback).to_owned();
                let diagram_id = diagram["diagramId"].as_str().unwrap_or("");
                match diagram_preview(conn, diagram_id) {
                    Some(svg) => blocks.push(ExportBlock::Image {
                        data_uri: svg_data_uri(&svg), alt: caption, width_px: None,
                    }),
                    None => blocks.push(ExportBlock::Note {
                        text: format!("[{fallback}：{caption}]"), link: None,
                    }),
                }
            } else if let Some(latex) = segment.get("latex") {
                blocks.push(ExportBlock::Equation {
                    expression: latex["expression"].as_str().unwrap_or("").to_owned(),
                });
            } else {
                return Err(Error::Message("This document has a segment unsupported by export; use JSON to preserve it.".into()));
            }
        }
    }
    if !has_title_heading && !title.is_empty() {
        blocks.insert(0, ExportBlock::Heading { level: 1, runs: vec![ExportRun::plain(title.clone())] });
    }
    Ok(ExportDocument { title, blocks })
}

pub(crate) fn page_document(conn: &Connection, page: &Value) -> Result<ExportDocument> {
    let raw_title = page["title"].as_str().unwrap_or("").trim();
    let title = if raw_title.is_empty() { "未命名页面" } else { raw_title }.to_owned();
    let icon = page["icon"].as_str().unwrap_or("").trim();
    let title_text = if icon.is_empty() || ["doc", "doc.text", "doc.richtext", "note.text"].contains(&icon) {
        title.clone()
    } else {
        format!("{icon} {title}")
    };
    let mut blocks = vec![ExportBlock::Heading { level: 1, runs: vec![ExportRun::plain(title_text)] }];
    let mut properties: Vec<(String, String)> = page["properties"].as_object()
        .map(|map| map.iter()
            .filter(|(key, _)| !key.starts_with('_') && key.as_str() != "isLocked")
            .filter_map(|(key, value)| value.as_str().filter(|text| !text.trim().is_empty())
                .map(|text| (key.clone(), text.to_owned())))
            .collect())
        .unwrap_or_default();
    properties.sort_by_key(|entry| entry.0.to_lowercase());
    if !properties.is_empty() {
        blocks.push(ExportBlock::Properties { entries: properties });
    }
    let list = page["blocks"].as_array().map(Vec::as_slice).unwrap_or_default();
    page_blocks(conn, list, 0, &mut blocks);
    Ok(ExportDocument { title, blocks })
}

pub(crate) fn note_html(conn: &Connection, note: &Value) -> Result<String> {
    let document = note_document(conn, note)?;
    Ok(html::render(&document))
}

pub(crate) fn page_html(conn: &Connection, page: &Value) -> Result<String> {
    let document = page_document(conn, page)?;
    Ok(html::render(&document))
}

pub(crate) fn note_docx(conn: &Connection, note: &Value) -> Result<Vec<u8>> {
    let document = note_document(conn, note)?;
    docx::render(&document)
}

pub(crate) fn page_docx(conn: &Connection, page: &Value) -> Result<Vec<u8>> {
    let document = page_document(conn, page)?;
    docx::render(&document)
}

pub(crate) fn sanitize_filename(raw: &str, fallback: &str) -> String {
    let cleaned: String = raw.chars().take(80)
        .map(|character| if character.is_control() || matches!(character, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*') { '-' } else { character })
        .collect();
    let trimmed = cleaned.trim().trim_matches(['.', ' ']);
    if trimmed.is_empty() { fallback.to_owned() } else { trimmed.to_owned() }
}

pub(crate) fn safe_href(url: &str) -> booleanish::Href {
    let trimmed = url.trim();
    if super::url::is_blocked_href(trimmed) {
        booleanish::Href::Unsafe
    } else {
        booleanish::Href::Safe(trimmed.to_owned())
    }
}

/// Tiny helper namespace keeps the safe/unsafe decision explicit at call sites.
pub(crate) mod booleanish {
    pub(crate) enum Href {
        Safe(String),
        Unsafe,
    }
    impl Href {
        pub(crate) fn safe(&self) -> Option<&str> {
            match self { Self::Safe(value) => Some(value.as_str()), Self::Unsafe => None }
        }
    }
}

fn note_runs(runs: &[Value]) -> Vec<ExportRun> {
    let mut result = Vec::new();
    for run in runs {
        let latex = run["latexExpression"].as_str().filter(|text| !text.trim().is_empty());
        let raw = run["text"].as_str().unwrap_or("");
        let text = match latex {
            Some(expression) => format!("${expression}$"),
            None if raw.is_empty() => continue,
            None => raw.to_owned(),
        };
        let link = run_link(run);
        let mut highlight = run["highlightHex"].as_str().and_then(normalize_hex);
        if highlight.is_none() {
            highlight = run["highlight"].as_str().and_then(named_highlight);
        }
        result.push(ExportRun {
            text,
            bold: run["isBold"].as_bool().unwrap_or(false),
            italic: run["isItalic"].as_bool().unwrap_or(false) || latex.is_some(),
            underline: run["isUnderline"].as_bool().unwrap_or(false),
            strike: run["isStrikethrough"].as_bool().unwrap_or(false),
            inline_code: run["isInlineCode"].as_bool().unwrap_or(false),
            superscript: run["isSuperscript"].as_bool().unwrap_or(false),
            subscript: run["isSubscript"].as_bool().unwrap_or(false),
            highlight,
            color: run["textColorHex"].as_str().and_then(normalize_hex),
            link,
        });
    }
    result
}

fn page_runs(block: &Value, text: &str) -> Vec<ExportRun> {
    let runs = block["richRuns"].as_array().map(Vec::as_slice).unwrap_or_default();
    let concatenated: String = runs.iter().filter_map(|run| run["text"].as_str()).collect();
    let block_text = block["text"].as_str().unwrap_or("");
    if runs.is_empty() || (!block_text.is_empty() && concatenated != text) {
        return if text.is_empty() { Vec::new() } else { vec![ExportRun::plain(text.to_owned())] };
    }
    let mut result = Vec::new();
    for run in runs {
        let raw = run["text"].as_str().unwrap_or("");
        if raw.is_empty() { continue; }
        let mut highlight = run["highlightHex"].as_str().and_then(normalize_hex);
        if highlight.is_none() {
            highlight = run["highlight"].as_str().and_then(named_highlight);
        }
        result.push(ExportRun {
            text: raw.to_owned(),
            bold: run["isBold"].as_bool().unwrap_or(false),
            italic: run["isItalic"].as_bool().unwrap_or(false),
            underline: run["isUnderline"].as_bool().unwrap_or(false),
            strike: run["isStrikethrough"].as_bool().unwrap_or(false),
            inline_code: run["isInlineCode"].as_bool().unwrap_or(false),
            superscript: run["isSuperscript"].as_bool().unwrap_or(false),
            subscript: run["isSubscript"].as_bool().unwrap_or(false),
            highlight,
            color: run["textColorHex"].as_str().and_then(normalize_hex),
            link: run_link(run),
        });
    }
    result
}

fn run_link(run: &Value) -> Option<String> {
    if let Some(url) = run["link"]["url"]["_0"].as_str().filter(|value| !value.trim().is_empty()) {
        return Some(url.trim().to_owned());
    }
    if let Some(id) = run["link"]["note"]["noteId"].as_str().filter(|value| !value.trim().is_empty()) {
        return Some(format!("note://note/{id}"));
    }
    None
}

fn page_blocks(conn: &Connection, list: &[Value], indent: u8, out: &mut Vec<ExportBlock>) {
    let mut number = 0_usize;
    for block in list {
        let kind = block["type"].as_str().unwrap_or("paragraph");
        let text = if matches!(kind, "codeBlock" | "equation") {
            block_text(block)
        } else {
            plain_block_text(block)
        };
        if kind == "numberedList" { number += 1; } else { number = 0; }
        let level = (block["indentLevel"].as_f64().unwrap_or(0.0).max(0.0) as u8).saturating_add(indent).min(6);
        match kind {
            "heading1" => out.push(ExportBlock::Heading { level: 1, runs: page_runs(block, &text) }),
            "heading2" => out.push(ExportBlock::Heading { level: 2, runs: page_runs(block, &text) }),
            "heading3" => out.push(ExportBlock::Heading { level: 3, runs: page_runs(block, &text) }),
            "heading4" => out.push(ExportBlock::Heading { level: 4, runs: page_runs(block, &text) }),
            "heading5" => out.push(ExportBlock::Heading { level: 5, runs: page_runs(block, &text) }),
            "heading6" => out.push(ExportBlock::Heading { level: 6, runs: page_runs(block, &text) }),
            "todo" => out.push(ExportBlock::Checklist {
                checked: block["isChecked"].as_bool().unwrap_or(false),
                runs: page_runs(block, &text), indent: level,
            }),
            "bulletList" => out.push(ExportBlock::Bullet { runs: page_runs(block, &text), indent: level }),
            "numberedList" => out.push(ExportBlock::Numbered {
                marker: format!("{number}."), runs: page_runs(block, &text), indent: level,
            }),
            "toggle" => {
                let mut runs = page_runs(block, &text);
                if runs.is_empty() { runs.push(ExportRun::plain("折叠内容")); }
                for run in &mut runs { run.bold = true; }
                out.push(ExportBlock::Paragraph { runs, indent: level, align: Align::Left, quote: false });
                let children = block["children"].as_array().map(Vec::as_slice).unwrap_or_default();
                page_blocks(conn, children, level + 1, out);
                continue;
            }
            "callout" => {
                let icon = block["calloutIcon"].as_str().filter(|value| !value.trim().is_empty()).unwrap_or("💡");
                let tone = block["colorTone"].as_str().unwrap_or("default").to_owned();
                out.push(ExportBlock::Callout { icon: icon.to_owned(), tone, runs: page_runs(block, &text), indent: level });
            }
            "quote" => out.push(ExportBlock::Paragraph {
                runs: page_runs(block, &text), indent: level, align: Align::Left, quote: true,
            }),
            "codeBlock" => out.push(ExportBlock::Code {
                language: block["codeLanguage"].as_str().unwrap_or("text").to_owned(), text,
            }),
            "equation" => out.push(ExportBlock::Equation { expression: text }),
            "divider" => out.push(ExportBlock::Divider),
            "columnList" => {
                for column in block["columns"].as_array().map(Vec::as_slice).unwrap_or_default() {
                    let children = column["blocks"].as_array().map(Vec::as_slice).unwrap_or_default();
                    page_blocks(conn, children, level, out);
                }
                continue;
            }
            "subpageLink" => {
                let label = if text.trim().is_empty() { "子页面".to_owned() } else { text.clone() };
                let link = block["targetPageId"].as_str().map(|id| format!("note://workspace/{id}"));
                out.push(ExportBlock::Bullet {
                    runs: vec![ExportRun::plain(label).linked(link)], indent: level,
                });
            }
            "syncedBlock" => {
                let children = block["children"].as_array().map(Vec::as_slice).unwrap_or_default();
                if children.is_empty() {
                    if let Some(source) = block["syncedSourceId"].as_str().filter(|value| !value.trim().is_empty()) {
                        out.push(ExportBlock::Note { text: format!("[同步块：{source}]"), link: None });
                    }
                } else {
                    page_blocks(conn, children, indent, out);
                }
                continue;
            }
            "inlineDatabase" => {
                let label = if text.trim().is_empty() { "嵌入数据库".to_owned() } else { format!("嵌入数据库：{text}") };
                let link = block["inlineDatabaseId"].as_str().map(|id| format!("note://database/{id}"));
                out.push(ExportBlock::Paragraph {
                    runs: vec![ExportRun::plain(label).linked(link)], indent: level, align: Align::Left, quote: false,
                });
            }
            "mindMapEmbed" => {
                let label = if text.trim().is_empty() { "思维导图" } else { &text };
                out.push(ExportBlock::Note { text: format!("🧠 思维导图：{label}"), link: None });
            }
            "flowchartEmbed" | "canvasEmbed" => {
                let is_canvas = kind == "canvasEmbed";
                let fallback = if is_canvas { "画板" } else { "流程图" };
                let label = if text.trim().is_empty() { fallback.to_owned() } else { text.clone() };
                let id = block["embeddedEntityId"].as_str().unwrap_or("");
                match diagram_preview(conn, id) {
                    Some(svg) => out.push(ExportBlock::Image {
                        data_uri: svg_data_uri(&svg), alt: label, width_px: None,
                    }),
                    None => out.push(ExportBlock::Note { text: format!("[{fallback}：{label}]"), link: None }),
                }
            }
            "image" => {
                let name = block["metadata"]["imageName"].as_str().filter(|value| !value.trim().is_empty())
                    .unwrap_or("图片").to_owned();
                match image_data(block) {
                    Some(uri) => {
                        let width = block["metadata"]["imageWidth"].as_str()
                            .and_then(|value| value.trim().parse::<f64>().ok())
                            .filter(|value| *value >= 40.0)
                            .or_else(|| (block["metadata"]["imageSize"].as_str() == Some("small")).then_some(360.0));
                        out.push(ExportBlock::Image { data_uri: uri, alt: name, width_px: width });
                    }
                    None => out.push(ExportBlock::Note { text: format!("[图片：{name}]"), link: None }),
                }
            }
            "tableOfContents" => continue,
            "bookmark" => {
                let url = block["bookmarkURL"].as_str().unwrap_or("").to_owned();
                let title = if text.trim().is_empty() { url.clone() } else { text.clone() };
                out.push(ExportBlock::Bookmark {
                    url, title,
                    description: block["metadata"]["description"].as_str().filter(|value| !value.trim().is_empty()).map(str::to_owned),
                });
            }
            "simpleTable" => {
                let rows = crate::pages::blocks::table_rows(block);
                let header = block["metadata"]["tableHasHeaderRow"].as_str() != Some("0");
                out.push(ExportBlock::Table { header, rows });
            }
            _ => {
                if !text.trim().is_empty() {
                    out.push(ExportBlock::Paragraph {
                        runs: page_runs(block, &text), indent: level, align: Align::Left, quote: false,
                    });
                }
            }
        }
        let children = block["children"].as_array().map(Vec::as_slice).unwrap_or_default();
        if !children.is_empty() {
            page_blocks(conn, children, level.saturating_add(1), out);
        }
    }
}

fn block_text(block: &Value) -> String {
    crate::pages::blocks::own_text(block)
}

fn plain_block_text(block: &Value) -> String {
    crate::pages::blocks::own_text(block)
}

fn table_rows(rows: &[Value]) -> Vec<Vec<String>> {
    rows.iter().map(|row| row.as_array().map(|cells| {
        cells.iter().map(|cell| cell.as_str().map(str::to_owned)
            .unwrap_or_else(|| cell.to_string())).collect()
    }).unwrap_or_default()).collect()
}

fn attachment_data(conn: &Connection, id: &str) -> Option<(String, String, String)> {
    let record = crate::assets::raw_get(conn, id).ok()?;
    let mime = record["mimeType"].as_str()?.to_owned();
    let name = record["filename"].as_str().unwrap_or("附件").to_owned();
    let relative = record["relativePath"].as_str()?;
    let path = crate::asset_files::resolved(conn, relative).ok()?;
    let bytes = fs::read(path).ok()?;
    let encoded = base64::engine::general_purpose::STANDARD.encode(bytes);
    Some((format!("data:{mime};base64,{encoded}"), name, mime))
}

fn is_image_attachment(name: &str, mime: &str) -> bool {
    mime.starts_with("image/") || {
        let lower = name.to_ascii_lowercase();
        [".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg", ".bmp"].iter().any(|ext| lower.ends_with(ext))
    }
}

fn image_data(block: &Value) -> Option<String> {
    let data = block["metadata"]["imageData"].as_str()?.trim();
    (data.starts_with("data:image/") && data.len() > 32).then(|| data.to_owned())
}

fn svg_data_uri(svg: &str) -> String {
    let encoded = base64::engine::general_purpose::STANDARD.encode(svg.as_bytes());
    format!("data:image/svg+xml;base64,{encoded}")
}

fn diagram_preview(conn: &Connection, id: &str) -> Option<String> {
    if id.trim().is_empty() { return None; }
    let svg: Option<String> = conn.query_row(
        "SELECT svg_preview FROM drawio_diagrams WHERE id=?1", [id], |row| row.get(0),
    ).ok().flatten();
    svg.filter(|value| !value.trim().is_empty())
}

fn sketch_svg(sketch: &Value) -> Option<String> {
    let data = sketch.get("sketchData")?;
    let height = data["canvasHeight"].as_f64().unwrap_or(240.0).clamp(120.0, 1400.0);
    let paper = match data["paperStyle"].as_str().unwrap_or("blank") {
        "lined" => "#f7f7f5", "grid" => "#f7f8fa", "dotted" => "#f8f8f8", _ => "#ffffff",
    };
    let mut body = format!("<rect width=\"800\" height=\"{height:.0}\" fill=\"{paper}\"/>");
    for stroke in data["strokes"].as_array()? {
        let raw_color = stroke["colorHex"].as_str().filter(|value| safe_hex(value)).unwrap_or("#1C1C1E");
        let color = if raw_color.eq_ignore_ascii_case("#1C1C1E") { "#1c1c1e" } else { raw_color };
        let width = stroke["lineWidth"].as_f64().unwrap_or(2.5).clamp(0.5, 40.0);
        let opacity = stroke["opacity"].as_f64().unwrap_or(1.0).clamp(0.0, 1.0);
        let points: Vec<String> = stroke["points"].as_array().into_iter().flatten().filter_map(|point| {
            let x = point["x"].as_f64()?;
            let y = point["y"].as_f64()?;
            (x.is_finite() && y.is_finite()).then(|| format!("{x:.2},{y:.2}"))
        }).collect();
        if points.is_empty() { continue; }
        body.push_str(&format!(
            "<polyline points=\"{}\" fill=\"none\" stroke=\"{color}\" stroke-width=\"{width:.2}\" opacity=\"{opacity:.2}\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>",
            points.join(" ")
        ));
    }
    Some(format!(
        "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"800\" height=\"{height:.0}\" viewBox=\"0 0 800 {height:.0}\">{body}</svg>"
    ))
}

fn safe_hex(value: &str) -> bool {
    let bytes = value.as_bytes();
    matches!(bytes.len(), 4 | 7) && bytes.first() == Some(&b'#') && bytes[1..].iter().all(u8::is_ascii_hexdigit)
}

fn normalize_hex(value: &str) -> Option<String> {
    let trimmed = value.trim().trim_start_matches('#');
    if matches!(trimmed.len(), 3 | 6 | 8) && trimmed.bytes().all(|byte| byte.is_ascii_hexdigit()) {
        if trimmed.len() == 3 {
            let expanded: String = trimmed.chars().flat_map(|c| [c, c]).collect();
            return Some(expanded.to_ascii_uppercase());
        }
        return Some(trimmed.chars().take(6).collect::<String>().to_ascii_uppercase());
    }
    None
}

fn named_highlight(name: &str) -> Option<String> {
    Some(match name {
        "purple" => "EBD9FA",
        "pink" => "FFD6E0",
        "orange" => "FFE5C2",
        "mint" => "CCF5F2",
        "blue" => "D1E7FF",
        "yellow" => "FFF3BF",
        "red" => "FFDCDB",
        "green" => "D4F3D9",
        "indigo" => "DCDBFF",
        "gray" => "E8E8EA",
        _ => return None,
    }.to_owned())
}

fn callout_palette(tone: &str) -> (&'static str, &'static str) {
    match tone {
        "blue" => ("EAF2FF", "3370FF"),
        "green" => ("EAF7EE", "34C724"),
        "yellow" => ("FFF7E0", "FFB400"),
        "orange" => ("FFF1E5", "FF8800"),
        "red" => ("FFECE8", "F54A45"),
        "purple" => ("F3EEFF", "7F3BF5"),
        "pink" => ("FFEEF5", "F54A9C"),
        "brown" => ("F5EEE8", "8F5B34"),
        "gray" => ("F5F6F7", "646A73"),
        _ => ("F2F6FF", "3370FF"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::io::Read;

    fn tiny_png() -> String {
        // 1x1 transparent PNG.
        "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==".to_owned()
    }

    fn archive_document(bytes: &[u8]) -> (Vec<String>, String, String) {
        let mut archive = zip::ZipArchive::new(std::io::Cursor::new(bytes)).expect("valid zip");
        let mut names = Vec::new();
        let mut document = String::new();
        let mut rels = String::new();
        for index in 0..archive.len() {
            let mut file = archive.by_index(index).unwrap();
            names.push(file.name().to_owned());
            let mut content = String::new();
            if file.name() == "word/document.xml" || file.name() == "word/_rels/document.xml.rels" {
                file.read_to_string(&mut content).unwrap();
                if file.name() == "word/document.xml" { document = content; } else { rels = content; }
            }
        }
        (names, document, rels)
    }

    #[test]
    fn note_export_renders_html_and_docx_with_images_tables_and_formatting() {
        let conn = Connection::open_in_memory().unwrap();
        let note = json!({
            "id": "n1", "title": "测试笔记",
            "document": {
                "schemaVersion": 1,
                "segments": [
                    {"richText": {"id": "s1", "paragraphs": [
                        {"id": "p1", "style": "title", "runs": [{"id": "r1", "text": "测试笔记"}], "isChecked": false, "indentLevel": 0, "alignment": "leading"},
                        {"id": "p2", "style": "heading", "runs": [{"id": "r2", "text": "章节一"}], "isChecked": false, "indentLevel": 0, "alignment": "leading"},
                        {"id": "p3", "style": "body", "runs": [
                            {"id": "r3", "text": "粗体", "isBold": true},
                            {"id": "r4", "text": " 链接", "link": {"url": {"_0": "https://example.com/a?b=1&c=2"}}},
                            {"id": "r5", "text": " 危险", "link": {"url": {"_0": "javascript:alert(1)"}}},
                            {"id": "r7", "text": " 混淆", "link": {"url": {"_0": "java\tscript:alert(2)"}}},
                            {"id": "r8", "text": " 数据", "link": {"url": {"_0": "data:image/svg+xml;base64,PHN2Zy8+"}}}
                        ], "isChecked": false, "indentLevel": 0, "alignment": "leading"},
                        {"id": "p4", "style": "checklist", "runs": [{"id": "r6", "text": "待办"}], "isChecked": true, "indentLevel": 0, "alignment": "leading"}
                    ]}},
                    {"table": {"id": "t1", "data": {"rows": [["A", "B"], ["1", "2"]], "hasHeaderRow": true}}},
                    {"attachment": {"id": "a1", "attachmentId": "missing-image", "displaySize": "large", "displayWidth": 320}},
                    {"divider": {"id": "d1"}},
                    {"latex": {"id": "l1", "expression": "E=mc^2"}}
                ]
            }
        });
        let html = note_html(&conn, &note).unwrap();
        assert!(html.contains("<h1>测试笔记</h1>"));
        assert!(html.contains("<h2>章节一</h2>"));
        assert!(html.contains("<strong>粗体</strong>"));
        assert!(html.contains("https://example.com/a?b=1&amp;c=2"));
        assert!(!html.contains("javascript:alert"));
        assert!(!html.contains("script:alert(2)"), "obfuscated scheme must not survive");
        assert!(!html.contains("data:image/svg+xml;base64,PHN2Zy8+"), "data: hyperlink must not survive");
        assert!(html.contains("<table class=\"ax-table\">"));
        assert!(html.contains("☑"));

        let bytes = note_docx(&conn, &note).unwrap();
        assert!(bytes.starts_with(b"PK"));
        let (names, document, rels) = archive_document(&bytes);
        assert!(names.contains(&"[Content_Types].xml".to_owned()));
        assert!(names.contains(&"word/document.xml".to_owned()));
        assert!(names.contains(&"word/styles.xml".to_owned()));
        assert!(document.contains("测试笔记"));
        assert!(document.contains("<w:tbl>"));
        assert!(document.contains("<w:b/>"));
        assert!(document.contains("Heading2"));
        assert!(rels.contains("https://example.com/a?b=1&amp;c=2"));
        assert!(!rels.contains("javascript:alert"));
        assert!(!rels.contains("script:alert(2)"), "obfuscated scheme must not survive");
        assert!(!rels.contains("data:image/svg+xml"), "data: hyperlink must not survive");
    }

    #[test]
    fn page_export_renders_html_and_docx_with_embedded_image() {
        let conn = Connection::open_in_memory().unwrap();
        let page = json!({
            "id": "p1", "title": "块页面", "icon": "📄", "properties": {"状态": "进行中", "_hidden": "x"},
            "blocks": [
                {"id": "b1", "type": "heading1", "text": "标题", "richRuns": [], "children": [], "columns": [], "metadata": {}},
                {"id": "b2", "type": "callout", "text": "提示内容", "calloutIcon": "💡", "colorTone": "blue", "richRuns": [], "children": [], "columns": [], "metadata": {}},
                {"id": "b3", "type": "codeBlock", "text": "print(1)\nprint(2)", "codeLanguage": "python", "richRuns": [], "children": [], "columns": [], "metadata": {}},
                {"id": "b4", "type": "simpleTable", "text": "", "richRuns": [], "children": [], "columns": [], "metadata": {"tableRowsJSON": "[[\"列1\",\"列2\"],[\"a|b\",\"c\"]]", "tableHasHeaderRow": "1"}},
                {"id": "b5", "type": "image", "text": "", "richRuns": [], "children": [], "columns": [], "metadata": {"imageData": tiny_png(), "imageName": "示意图", "imageWidth": "240"}},
                {"id": "b6", "type": "equation", "text": "a^2+b^2=c^2", "richRuns": [], "children": [], "columns": [], "metadata": {}}
            ]
        });
        let html = page_html(&conn, &page).unwrap();
        assert!(html.contains("<h1>📄 块页面</h1>"));
        assert!(html.contains("ax-properties"));
        assert!(html.contains("width:240px"));
        assert!(html.contains("class=\"ax-callout\""));
        assert!(html.contains("language-python"));
        assert!(html.contains("ax-equation"));

        let bytes = page_docx(&conn, &page).unwrap();
        let (names, document, _rels) = archive_document(&bytes);
        assert!(names.iter().any(|name| name.starts_with("word/media/image1.")));
        assert!(document.contains("📄 块页面"));
        assert!(document.contains("print(1)"));
        assert!(document.contains("<w:tbl>"));
        assert!(document.contains("<w:drawing>"));
        assert!(document.contains("cx=\"2286000\"")); // 240px * 9525 EMU
        assert!(document.contains("a^2+b^2=c^2"));
    }
}