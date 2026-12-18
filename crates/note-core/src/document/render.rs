//! Portable renderers for the original Swift document model.
use super::{paragraph_text, validate};
use crate::search::escape_html;
use crate::{Error, Result};
use base64::Engine;
use rusqlite::Connection;
use serde_json::Value;
use std::fs;

fn markdown_alt(value: &str) -> String {
    value.replace(['\r', '\n'], " ").replace(['[', ']'], " ").replace(['*', '_', '`'], " ")
}

fn attachment_data(conn: &Connection, id: &str) -> Option<(String, String, String)> {
    let record = crate::assets::raw_get(conn, id).ok()?;
    let mime = record["mimeType"].as_str()?.to_owned();
    let name = record["filename"].as_str().unwrap_or("Attachment").to_owned();
    let relative = record["relativePath"].as_str()?;
    let path = crate::asset_files::resolved(conn, relative).ok()?;
    let bytes = fs::read(path).ok()?;
    let encoded = base64::engine::general_purpose::STANDARD.encode(bytes);
    Some((format!("data:{mime};base64,{encoded}"), name, mime))
}

fn is_image_attachment(name: &str, mime: &str) -> bool {
    mime.starts_with("image/") || {
        let lower = name.to_ascii_lowercase();
        [".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg", ".avif", ".heic"].iter().any(|ext| lower.ends_with(ext))
    }
}

fn svg_data_uri(svg: &str) -> String {
    let encoded = base64::engine::general_purpose::STANDARD.encode(svg.as_bytes());
    format!("data:image/svg+xml;base64,{encoded}")
}

fn diagram_preview(conn: &Connection, id: &str) -> Option<String> {
    let svg: Option<String> = conn.query_row(
        "SELECT svg_preview FROM drawio_diagrams WHERE id=?1", [id], |row| row.get(0),
    ).ok().flatten();
    svg.filter(|value| !value.trim().is_empty())
}

fn safe_hex(value: &str) -> bool {
    let bytes = value.as_bytes();
    matches!(bytes.len(), 4 | 7 | 9) && bytes.first() == Some(&b'#') && bytes[1..].iter().all(u8::is_ascii_hexdigit)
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

pub(crate) fn to_markdown(conn: Option<&Connection>, document: &Value) -> Result<String> {
    validate(document)?;
    let mut output = Vec::new();
    if let Some(segments) = document["segments"].as_array() {
        for segment in segments {
            if let Some(paragraphs) = segment["richText"]["paragraphs"].as_array() {
                let mut number = 0_usize;
                for paragraph in paragraphs {
                    let style = paragraph["style"].as_str().unwrap_or("body");
                    if style == "numberedList" { number += 1; } else { number = 0; }
                    let text = paragraph["runs"].as_array().map(|runs| runs.iter().map(markdown_run).collect::<String>()).unwrap_or_default();
                    let indent = "  ".repeat(paragraph["indentLevel"].as_u64().unwrap_or(0).min(64) as usize);
                    output.push(match style {
                        "title" => format!("# {text}"),
                        "heading" => format!("## {text}"),
                        "subheading" => format!("### {text}"),
                        "heading4" => format!("#### {text}"),
                        "heading5" => format!("##### {text}"),
                        "heading6" => format!("###### {text}"),
                        "monostyled" => format!("\u{0060}\u{0060}\u{0060}{}\n{}\n\u{0060}\u{0060}\u{0060}",paragraph["codeLanguage"].as_str().unwrap_or(""),paragraph_text(paragraph)),
                        "blockQuote" => format!("{indent}> {text}"),
                        "checklist" => format!("{indent}- [{}] {text}",if paragraph["isChecked"].as_bool().unwrap_or(false) {"x"} else {" "}),
                        "bulletList" | "dashedList" => format!("{indent}- {text}"),
                        "numberedList" => format!("{indent}{number}. {text}"),
                        _ => format!("{indent}{text}"),
                    });
                }
                continue;
            }
            if let Some(table) = segment.get("table") {
                let rows = table["data"]["rows"].as_array().cloned().unwrap_or_default();
                let width = rows.iter().filter_map(Value::as_array).map(Vec::len).max().unwrap_or(0);
                let mut lines = Vec::new();
                for (index,row) in rows.iter().enumerate() {
                    let cells: Vec<String> = (0..width).map(|column| row[column].as_str().unwrap_or("").to_owned()).collect();
                    lines.push(format!("| {} |",cells.join(" | ")));
                    if index == 0 { lines.push(format!("| {} |",vec!["---";width].join(" | "))); }
                }
                output.push(lines.join("\n"));
            } else if let Some(attachment) = segment.get("attachment") {
                let id = attachment["attachmentId"].as_str().unwrap_or("");
                match conn.and_then(|conn| attachment_data(conn, id)) {
                    Some((uri, name, mime)) if is_image_attachment(&name, &mime) => output.push(format!("![{}]({uri})", markdown_alt(&name))),
                    Some((_uri, name, _mime)) => output.push(format!("[{name}](attachment:{id})")),
                    None => output.push(format!("![Attachment]({id})")),
                }
            } else if let Some(sketch) = segment.get("sketch") {
                match sketch_svg(sketch) {
                    Some(svg) => output.push(format!("![Sketch]({})", svg_data_uri(&svg))),
                    None => output.push("_[Inline Sketch]_".into()),
                }
            } else if let Some(audio) = segment.get("audio") {
                let seconds = audio["duration"].as_f64().unwrap_or(0.0).round() as i64;
                output.push(match audio["transcript"].as_str().filter(|text| !text.is_empty()) {
                    Some(transcript) => format!("_[Audio Recording ({seconds}s)]: {transcript}_"),
                    None => format!("_[Audio Recording ({seconds}s)]_"),
                });
            } else if let Some(bookmark) = segment.get("bookmark") {
                let url = bookmark["url"].as_str().unwrap_or("");
                let title = bookmark["title"].as_str().filter(|title| !title.is_empty()).unwrap_or(url);
                output.push(format!("[{title}]({url})"));
            } else if segment.get("divider").is_some() {
                output.push("---".into());
            } else if let Some(database) = segment.get("database") {
                output.push(format!("_[Embedded Database ({}): {}]_",view_name(database["preferredViewType"].as_str()),database["databaseId"].as_str().unwrap_or("")));
            } else if let Some(diagram) = segment.get("drawioDiagram") {
                let is_canvas = diagram["mode"].as_str() == Some("canvas");
                let fallback = if is_canvas { "Note Pad Canvas" } else { "Note Pad Diagram" };
                let caption = diagram["caption"].as_str().filter(|text| !text.is_empty()).unwrap_or(fallback);
                let diagram_id = diagram["diagramId"].as_str().unwrap_or("");
                match conn.and_then(|conn| diagram_preview(conn, diagram_id)) {
                    Some(svg) => {
                        output.push(format!("![{}]({})", markdown_alt(caption), svg_data_uri(&svg)));
                    }
                    None => output.push(format!("_[Embedded Note Pad{} ({}): {}]_", if is_canvas { " Canvas" } else { " Diagram" }, caption, diagram_id)),
                }
            } else if let Some(latex) = segment.get("latex") {
                output.push(format!("\u{0024}\u{0024}\n{}\n\u{0024}\u{0024}",latex["expression"].as_str().unwrap_or("")));
            } else {
                return Err(Error::Message("This document has a segment unsupported by Markdown export; use JSON to preserve it.".into()));
            }
        }
    }
    Ok(output.join("\n"))
}

fn markdown_run(run: &Value) -> String {
    let raw = run["text"].as_str().unwrap_or("");
    if let Some(latex) = run["latexExpression"].as_str().filter(|text| !text.is_empty()) {
        return format!("\u{0024}{latex}\u{0024}");
    }
    let mut text = raw.to_owned();
    if run["isInlineCode"].as_bool().unwrap_or(false) { text = format!("\u{0060}{text}\u{0060}"); }
    if run["isBold"].as_bool().unwrap_or(false) { text = format!("**{text}**"); }
    if run["isItalic"].as_bool().unwrap_or(false) { text = format!("*{text}*"); }
    if run["isStrikethrough"].as_bool().unwrap_or(false) { text = format!("~~{text}~~"); }
    if run["isSuperscript"].as_bool().unwrap_or(false) { text = format!("<sup>{text}</sup>"); }
    if run["isSubscript"].as_bool().unwrap_or(false) { text = format!("<sub>{text}</sub>"); }
    if let Some(url) = run["link"]["url"]["_0"].as_str() {
        text = format!("[{raw}]({url})");
    } else if let Some(note) = run["link"].get("note") {
        text = format!("[[{}]]",note["title"].as_str().unwrap_or(raw));
    }
    text
}

pub(crate) fn to_html(conn: Option<&Connection>, document: &Value, title: &str) -> Result<String> {
    validate(document)?;
    let mut blocks = Vec::new();
    if let Some(segments) = document["segments"].as_array() {
        for segment in segments {
            if let Some(paragraphs) = segment["richText"]["paragraphs"].as_array() {
                for paragraph in paragraphs {
                    let text = paragraph["runs"].as_array().map(|runs| runs.iter().map(html_run).collect::<String>()).unwrap_or_default();
                    let indent = paragraph["indentLevel"].as_u64().unwrap_or(0).saturating_mul(20);
                    let attribute = if indent == 0 { String::new() } else { format!(" style=\"margin-left:{indent}px\"") };
                    blocks.push(match paragraph["style"].as_str().unwrap_or("body") {
                        "title" => format!("<h1{attribute}>{text}</h1>"),
                        "heading" => format!("<h2{attribute}>{text}</h2>"),
                        "subheading" => format!("<h3{attribute}>{text}</h3>"),
                        "heading4" => format!("<h4{attribute}>{text}</h4>"),
                        "heading5" => format!("<h5{attribute}>{text}</h5>"),
                        "heading6" => format!("<h6{attribute}>{text}</h6>"),
                        "monostyled" => format!("<pre{attribute}><code>{}</code></pre>",escape_html(&paragraph_text(paragraph))),
                        "blockQuote" => format!("<blockquote{attribute}>{text}</blockquote>"),
                        "checklist" => {
                            let checked = paragraph["isChecked"].as_bool().unwrap_or(false);
                            format!("<div class=\"checklist\"{attribute}><input type=\"checkbox\" disabled{}> <span{}>{text}</span></div>",if checked {" checked"} else {""},if checked {" class=\"checked\""} else {""})
                        }
                        "bulletList" | "dashedList" => format!("<ul{attribute}><li>{text}</li></ul>"),
                        "numberedList" => format!("<ol{attribute}><li>{text}</li></ol>"),
                        _ => format!("<p{attribute}>{}</p>",if text.is_empty() {"&nbsp;"} else {&text}),
                    });
                }
            } else if let Some(table) = segment.get("table") {
                let mut html = String::from("<table>");
                if let Some(rows) = table["data"]["rows"].as_array() {
                    for (index,row) in rows.iter().enumerate() {
                        html.push_str("<tr>");
                        let tag = if index == 0 && table["data"]["hasHeaderRow"].as_bool().unwrap_or(false) {"th"} else {"td"};
                        if let Some(cells) = row.as_array() {
                            for cell in cells { html.push_str(&format!("<{tag}>{}</{tag}>",escape_html(cell.as_str().unwrap_or("")))); }
                        }
                        html.push_str("</tr>");
                    }
                }
                html.push_str("</table>");
                blocks.push(html);
            } else if let Some(bookmark) = segment.get("bookmark") {
                let url = bookmark["url"].as_str().unwrap_or("");
                let title = bookmark["title"].as_str().unwrap_or(url);
                let description = bookmark["descriptionText"].as_str().map(|text| format!("<div class=\"bookmark-desc\">{}</div>",escape_html(text))).unwrap_or_default();
                blocks.push(format!("<div class=\"bookmark\"><a href=\"{}\">{}</a>{description}</div>",escape_html(url),escape_html(title)));
            } else if let Some(attachment) = segment.get("attachment") {
                let id = attachment["attachmentId"].as_str().unwrap_or("");
                match conn.and_then(|conn| attachment_data(conn, id)) {
                    Some((uri, name, mime)) if is_image_attachment(&name, &mime) => {
                        let style = match attachment["displayWidth"].as_f64().filter(|value| *value >= 60.0) {
                            Some(width) => format!(" style=\"width:{}px;max-width:100%;height:auto\"", width.round() as i64),
                            None if attachment["displaySize"].as_str() == Some("small") => " style=\"max-width:280px;height:auto\"".to_owned(),
                            None => String::new(),
                        };
                        blocks.push(format!(
                            "<figure class=\"attachment\"><img src=\"{}\" alt=\"{}\"{}><figcaption>{}</figcaption></figure>",
                            escape_html(&uri), escape_html(&name), style, escape_html(&name)
                        ));
                    }
                    Some((_uri, name, _mime)) => blocks.push(format!("<p class=\"attachment\">Attachment: {}</p>", escape_html(&name))),
                    None => blocks.push(format!("<p class=\"attachment\">Attachment: {}</p>",escape_html(id))),
                }
            } else if let Some(sketch) = segment.get("sketch") {
                match sketch_svg(sketch) {
                    Some(svg) => blocks.push(format!("<figure class=\"sketch\"><img src=\"{}\" alt=\"Sketch\"></figure>", escape_html(&svg_data_uri(&svg)))),
                    None => blocks.push("<p class=\"attachment\">[Sketch]</p>".into()),
                }
            } else if let Some(audio) = segment.get("audio") {
                let fallback = format!("Audio Recording ({}s)",audio["duration"].as_f64().unwrap_or(0.0).round() as i64);
                blocks.push(format!("<p class=\"attachment\">{}</p>",escape_html(audio["transcript"].as_str().unwrap_or(&fallback))));
            } else if segment.get("divider").is_some() {
                blocks.push("<hr>".into());
            } else if let Some(database) = segment.get("database") {
                blocks.push(format!("<div class=\"embedded-database\" data-database-id=\"{}\">[Embedded Database: {}]</div>",escape_html(database["databaseId"].as_str().unwrap_or("")),view_name(database["preferredViewType"].as_str())));
            } else if let Some(diagram) = segment.get("drawioDiagram") {
                let is_canvas = diagram["mode"].as_str() == Some("canvas");
                let fallback = if is_canvas { "Note Pad Canvas" } else { "Note Pad Diagram" };
                let caption = diagram["caption"].as_str().filter(|text| !text.is_empty()).unwrap_or(fallback);
                let diagram_id = diagram["diagramId"].as_str().unwrap_or("");
                match conn.and_then(|conn| diagram_preview(conn, diagram_id)) {
                    Some(svg) => blocks.push(format!(
                        "<figure class=\"embedded-drawio\" data-diagram-id=\"{}\"><img src=\"{}\" alt=\"{}\"><figcaption>{}</figcaption></figure>",
                        escape_html(diagram_id), escape_html(&svg_data_uri(&svg)), escape_html(caption), escape_html(caption)
                    )),
                    None => blocks.push(format!("<div class=\"embedded-drawio\" data-diagram-id=\"{}\">[Embedded Note Pad{}: {}]</div>",escape_html(diagram_id), if is_canvas { " Canvas" } else { "" }, escape_html(caption))),
                }
            } else if let Some(latex) = segment.get("latex") {
                blocks.push(format!("<div class=\"math-block\">\u{0024}\u{0024}{}\u{0024}\u{0024}</div>",escape_html(latex["expression"].as_str().unwrap_or(""))));
            } else {
                return Err(Error::Message("This document has a segment unsupported by HTML export; use JSON to preserve it.".into()));
            }
        }
    }
    Ok(format!("<!DOCTYPE html><html lang=\"en\"><head><meta charset=\"utf-8\"><title>{}</title><style>\n{}\n</style></head><body>\n{}\n</body></html>",escape_html(title),HTML_STYLE,blocks.join("\n")))
}

fn html_run(run: &Value) -> String {
    if let Some(latex) = run["latexExpression"].as_str().filter(|text| !text.is_empty()) {
        return format!("<span class=\"math-inline\">\u{0024}{}\u{0024}</span>",escape_html(latex));
    }
    let mut text = escape_html(run["text"].as_str().unwrap_or(""));
    for (field,tag) in [("isInlineCode","code"),("isBold","strong"),("isItalic","em"),("isUnderline","u"),("isStrikethrough","s"),("isSuperscript","sup"),("isSubscript","sub")] {
        if run[field].as_bool().unwrap_or(false) { text = format!("<{tag}>{text}</{tag}>"); }
    }
    if let Some(color) = run["highlight"].as_str() {
        let palette = match color {
            "purple" => Some(("#AF52DE","#EBD9FA")),
            "pink" => Some(("#FF2D55","#FFD6E0")),
            "orange" => Some(("#FF9500","#FFE5C2")),
            "mint" => Some(("#00C7BE","#CCF5F2")),
            "blue" => Some(("#007AFF","#D1E7FF")),
            _ => None,
        };
        if let Some((ink,background)) = palette {
            text = format!("<mark style=\"background:{background};color:{ink}\">{text}</mark>");
        }
    }
    if let Some(url) = run["link"]["url"]["_0"].as_str() {
        text = format!("<a href=\"{}\">{text}</a>",escape_html(url));
    }
    text
}

const HTML_STYLE: &str = r##"body{font-family:-apple-system,BlinkMacSystemFont,"SF Pro Text",sans-serif;max-width:740px;margin:40px auto;padding:0 24px;color:#1c1c1e;line-height:1.6}h1{font-size:28px;margin-bottom:12px}h2{font-size:21px;margin-top:22px}h3{font-size:17px;margin-top:16px}h4{font-size:15px;margin-top:14px}h5{font-size:14px;margin-top:12px}h6{font-size:13px;margin-top:10px;color:#555}
pre{background:#f4f4f6;padding:12px 14px;border-radius:8px;overflow-x:auto;font-family:ui-monospace,SFMono-Regular,Menlo,monospace}code{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;background:#f0f0f2;padding:1px 4px;border-radius:4px}blockquote{border-left:3px solid #e5a900;padding-left:12px;color:#555;margin-left:0}
table{border-collapse:collapse;width:100%;margin:14px 0}th,td{border:1px solid #d1d1d6;padding:8px 10px;text-align:left}th{background:#fbf5db}.checked{text-decoration:line-through;color:#8e8e93}hr{border:none;border-top:1px solid #e5e5ea;margin:20px 0}
figure{margin:16px 0}figure img{display:block;max-width:100%;height:auto;border-radius:8px}figcaption{margin-top:6px;font-size:12px;color:#6e6e73;text-align:center}"##;

fn view_name(value: Option<&str>) -> &str {
    match value { Some("list") => "List", Some("board") => "Board", Some("table") => "Table", Some("calendar") => "Calendar", Some("gallery") => "Gallery", _ => "Default" }
}
