//! HTML import: converts semantic HTML (single-file study documents, exported
//! web pages, generated reports) into native NoteDocument blocks instead of
//! flattening everything to plain text. Embedded `data:` images become real
//! image attachments that the editor renders inline.
use super::validate;
use crate::util::new_id;
use base64::Engine;
use html5ever::tendril::TendrilSink;
use markup5ever_rcdom::{Handle, NodeData, RcDom};
use serde_json::{json, Value};

/// An image decoded from an inline `data:` URI. Persisted as an attachment
/// record once the owning note has been inserted.
pub(crate) struct PendingImage {
    pub id: String,
    pub filename: String,
    pub mime_type: String,
    pub bytes: Vec<u8>,
}

pub(crate) struct HtmlImport {
    pub document: Value,
    pub images: Vec<PendingImage>,
}

/// Decode HTML bytes: UTF-8 first, then the common mainland-Chinese legacy
/// encoding so GBK pages do not fail to import.
pub(crate) fn decode_bytes(bytes: &[u8]) -> String {
    let bytes = bytes.strip_prefix(b"\xef\xbb\xbf").unwrap_or(bytes);
    match std::str::from_utf8(bytes) {
        Ok(text) => text.to_owned(),
        Err(_) => encoding_rs::GB18030.decode(bytes).0.into_owned(),
    }
}

pub(crate) fn from_html(html: &str) -> HtmlImport {
    let cleaned = html.strip_prefix('\u{feff}').unwrap_or(html);
    let dom = html5ever::parse_document(RcDom::default(), Default::default())
        .from_utf8()
        .read_from(&mut cleaned.as_bytes())
        .unwrap_or_else(|_| RcDom::default());
    let mut builder = Builder::new();
    let root = find_body(&dom.document).unwrap_or_else(|| dom.document.clone());
    builder.walk_blocks(&root, Ctx::default(), 0);
    builder.finish()
}

fn find_body(node: &Handle) -> Option<Handle> {
    if tag_of(node).is_some_and(|tag| tag == "body") {
        return Some(node.clone());
    }
    for child in node.children.borrow().iter() {
        if let Some(found) = find_body(child) {
            return Some(found);
        }
    }
    None
}

fn tag_of(node: &Handle) -> Option<String> {
    if let NodeData::Element { name, .. } = &node.data {
        Some(name.local.to_string())
    } else {
        None
    }
}

fn text_of(node: &Handle) -> Option<String> {
    if let NodeData::Text { contents } = &node.data {
        Some(contents.borrow().to_string())
    } else {
        None
    }
}

fn attr(node: &Handle, wanted: &str) -> Option<String> {
    if let NodeData::Element { attrs, .. } = &node.data {
        attrs
            .borrow()
            .iter()
            .find(|item| &*item.name.local == wanted)
            .map(|item| item.value.to_string())
    } else {
        None
    }
}

fn has_attr(node: &Handle, wanted: &str) -> bool {
    if let NodeData::Element { attrs, .. } = &node.data {
        attrs.borrow().iter().any(|item| &*item.name.local == wanted)
    } else {
        false
    }
}

const SKIP_TAGS: &[&str] = &[
    "script", "style", "head", "title", "meta", "link", "noscript", "template", "canvas",
    "iframe", "object", "embed", "dialog", "button", "select", "option", "optgroup", "textarea",
    "input", "colgroup", "col", "nav",
];

const INLINE_TAGS: &[&str] = &[
    "a", "abbr", "b", "bdi", "bdo", "big", "cite", "code", "data", "del", "dfn", "em", "font", "i",
    "ins", "kbd", "label", "mark", "q", "s", "samp", "small", "span", "strike", "strong", "sub",
    "sup", "time", "tt", "u", "var", "wbr",
];

fn is_block_tag(tag: &str) -> bool {
    matches!(
        tag,
        "p" | "div" | "section" | "article" | "header" | "footer" | "nav" | "aside" | "main"
            | "figure" | "figcaption" | "h1" | "h2" | "h3" | "h4" | "h5" | "h6" | "ul" | "ol"
            | "menu" | "table" | "pre" | "blockquote" | "hr" | "dl" | "dt" | "dd" | "details"
            | "summary" | "form" | "fieldset" | "legend" | "address" | "center" | "hgroup" | "tr"
            | "td" | "th" | "thead" | "tbody" | "tfoot" | "caption" | "li"
    )
}

fn is_hidden(node: &Handle) -> bool {
    if has_attr(node, "hidden") || attr(node, "aria-hidden").is_some_and(|value| value.trim().eq_ignore_ascii_case("true")) {
        return true;
    }
    if let Some(style) = attr(node, "style") {
        let compact: String = style.chars().filter(|c| !c.is_whitespace()).collect::<String>().to_ascii_lowercase();
        if compact.contains("display:none") || compact.contains("visibility:hidden") {
            return true;
        }
    }
    false
}

fn has_block_children(node: &Handle) -> bool {
    for child in node.children.borrow().iter() {
        if let Some(tag) = tag_of(child) {
            if is_hidden(child) || SKIP_TAGS.contains(&tag.as_str()) {
                continue;
            }
            if is_block_tag(&tag) || has_block_children(child) {
                return true;
            }
        }
    }
    false
}

#[derive(Clone, Copy, Default)]
struct Ctx {
    quote: bool,
    list: Option<&'static str>,
    indent: u32,
    checked: bool,
}

fn block_style(ctx: Ctx) -> &'static str {
    match ctx.list {
        Some(style) => style,
        None if ctx.quote => "blockQuote",
        None => "body",
    }
}

#[derive(Clone)]
struct ParaCtx {
    style: &'static str,
    indent: u32,
    checked: bool,
    code_language: Option<String>,
}

#[derive(Clone, Default, PartialEq)]
struct InlineStyle {
    bold: bool,
    italic: bool,
    underline: bool,
    strike: bool,
    code: bool,
    highlight: bool,
    link: Option<String>,
}

fn make_run(text: &str, style: &InlineStyle) -> Value {
    let mut value = json!({
        "id": new_id(), "text": text, "isBold": style.bold, "isItalic": style.italic,
        "isUnderline": style.underline, "isStrikethrough": style.strike,
        "isInlineCode": style.code, "fontSizeDelta": 0
    });
    if style.highlight {
        value["highlight"] = json!("orange");
    }
    if let Some(link) = &style.link {
        value["link"] = json!({"url": {"_0": link}});
    }
    value
}

fn run_matches(run: &Value, style: &InlineStyle) -> bool {
    run["isBold"].as_bool().unwrap_or(false) == style.bold
        && run["isItalic"].as_bool().unwrap_or(false) == style.italic
        && run["isUnderline"].as_bool().unwrap_or(false) == style.underline
        && run["isStrikethrough"].as_bool().unwrap_or(false) == style.strike
        && run["isInlineCode"].as_bool().unwrap_or(false) == style.code
        && (run["highlight"].is_string()) == style.highlight
        && run["link"]["url"]["_0"].as_str().map(str::to_owned) == style.link
}

fn link_target(raw: &str) -> Option<String> {
    let href = raw.trim();
    if href.is_empty() || href.starts_with('#') {
        return None;
    }
    if super::url::is_blocked_href(href) {
        return None;
    }
    Some(href.to_owned())
}

fn collapse_ws(raw: &str) -> String {
    let mut result = String::with_capacity(raw.len());
    let mut pending_space = false;
    for character in raw.chars() {
        if character == '\u{feff}' || character == '\u{200b}' {
            continue;
        }
        if character.is_whitespace() {
            pending_space = !result.is_empty();
        } else {
            if pending_space {
                result.push(' ');
                pending_space = false;
            }
            result.push(character);
        }
    }
    result
}

struct Builder {
    segments: Vec<Value>,
    paragraphs: Vec<Value>,
    images: Vec<PendingImage>,
    title_assigned: bool,
    emitted_any: bool,
    image_counter: usize,
    figure_label: Option<String>,
}

impl Builder {
    fn new() -> Self {
        Self { segments: Vec::new(), paragraphs: Vec::new(), images: Vec::new(), title_assigned: false, emitted_any: false, image_counter: 0, figure_label: None }
    }

    fn finish(mut self) -> HtmlImport {
        self.flush_paragraphs();
        let mut document = json!({"schemaVersion": 1, "segments": self.segments});
        promote_first_paragraph(&mut document);
        let _ = validate(&document);
        HtmlImport { document, images: self.images }
    }

    fn flush_paragraphs(&mut self) {
        if self.paragraphs.is_empty() {
            return;
        }
        let paragraphs = std::mem::take(&mut self.paragraphs);
        self.segments.push(json!({"richText": {"id": new_id(), "paragraphs": paragraphs}}));
    }

    fn push_segment(&mut self, segment: Value) {
        self.flush_paragraphs();
        self.emitted_any = true;
        self.segments.push(segment);
    }

    fn push_paragraph(&mut self, style: &str, indent: u32, checked: bool, runs: Vec<Value>, code_language: Option<String>) {
        if runs.is_empty() {
            return;
        }
        let mut item = json!({
            "id": new_id(), "style": style, "runs": runs, "isChecked": checked,
            "indentLevel": indent, "isCollapsed": false, "alignment": "leading"
        });
        if let Some(language) = code_language.filter(|value| !value.is_empty()) {
            item["codeLanguage"] = json!(language);
        }
        if style == "title" {
            self.title_assigned = true;
        }
        self.emitted_any = true;
        self.paragraphs.push(item);
    }

    fn flush_runs(&mut self, runs: &mut Vec<Value>, para: &ParaCtx) {
        while let Some(last) = runs.last_mut() {
            let text = last["text"].as_str().unwrap_or("").to_owned();
            let trimmed = text.trim_end().to_owned();
            if trimmed.is_empty() {
                runs.pop();
                continue;
            }
            if trimmed != text {
                last["text"] = json!(trimmed);
            }
            break;
        }
        if runs.is_empty() {
            return;
        }
        let taken = std::mem::take(runs);
        self.push_paragraph(para.style, para.indent, para.checked, taken, para.code_language.clone());
    }

    fn push_text(runs: &mut Vec<Value>, raw: &str, style: &InlineStyle) {
        let mut collapsed = String::new();
        let mut last_space = true;
        for character in raw.chars() {
            if character == '\u{feff}' || character == '\u{200b}' {
                continue;
            }
            if character.is_whitespace() {
                if !last_space && !collapsed.is_empty() {
                    collapsed.push(' ');
                }
                last_space = true;
            } else {
                collapsed.push(character);
                last_space = false;
            }
        }
        let mut text = collapsed.as_str();
        if runs.is_empty() {
            text = text.trim_start_matches(' ');
        }
        if text.is_empty() {
            return;
        }
        if let Some(last) = runs.last_mut() {
            if run_matches(last, style) {
                let mut text = text;
                if text.starts_with(' ') && last["text"].as_str().is_some_and(|existing| existing.ends_with(' ')) {
                    text = text.trim_start_matches(' ');
                }
                if !text.is_empty() {
                    let mut combined = last["text"].as_str().unwrap_or("").to_owned();
                    combined.push_str(text);
                    last["text"] = json!(combined);
                }
                return;
            }
        }
        runs.push(make_run(text, style));
    }

    // ----------------------------------------------------------------- blocks

    fn walk_blocks(&mut self, node: &Handle, ctx: Ctx, depth: usize) {
        if depth > 180 {
            return;
        }
        let para = ParaCtx { style: block_style(ctx), indent: ctx.indent, checked: ctx.checked, code_language: None };
        let mut runs: Vec<Value> = Vec::new();
        let children = node.children.borrow().clone();
        for child in &children {
            if let Some(raw) = text_of(child) {
                Self::push_text(&mut runs, &raw, &InlineStyle::default());
                continue;
            }
            let Some(tag) = tag_of(child) else { continue };
            if is_hidden(child) || SKIP_TAGS.contains(&tag.as_str()) {
                continue;
            }
            match tag.as_str() {
                "h1" => { self.flush_runs(&mut runs, &para); self.heading(child, 1, ctx, depth + 1); }
                "h2" => { self.flush_runs(&mut runs, &para); self.heading(child, 2, ctx, depth + 1); }
                "h3" => { self.flush_runs(&mut runs, &para); self.heading(child, 3, ctx, depth + 1); }
                "h4" => { self.flush_runs(&mut runs, &para); self.heading(child, 4, ctx, depth + 1); }
                "h5" => { self.flush_runs(&mut runs, &para); self.heading(child, 5, ctx, depth + 1); }
                "h6" => { self.flush_runs(&mut runs, &para); self.heading(child, 6, ctx, depth + 1); }
                "p" => { self.flush_runs(&mut runs, &para); self.element_paragraph(child, ctx, depth + 1, None, false); }
                "ul" | "menu" | "ol" => {
                    self.flush_runs(&mut runs, &para);
                    let list_ctx = Ctx { quote: ctx.quote, list: None, indent: ctx.indent, checked: false };
                    self.walk_list(child, list_ctx, depth + 1);
                }
                "blockquote" => {
                    self.flush_runs(&mut runs, &para);
                    let quote_ctx = Ctx { quote: true, list: None, indent: 0, checked: false };
                    self.walk_blocks(child, quote_ctx, depth + 1);
                }
                "pre" => { self.flush_runs(&mut runs, &para); self.code_block(child, ctx); }
                "table" => { self.flush_runs(&mut runs, &para); self.table(child, ctx, depth + 1); }
                "hr" => { self.flush_runs(&mut runs, &para); self.push_segment(json!({"divider": {"id": new_id()}})); }
                "figure" => {
                    self.flush_runs(&mut runs, &para);
                    let previous = self.figure_label.take();
                    self.figure_label = figure_caption(child);
                    self.walk_blocks(child, ctx, depth + 1);
                    self.figure_label = previous;
                }
                "svg" => { self.flush_runs(&mut runs, &para); self.svg_image(child); }
                "img" => { self.flush_runs(&mut runs, &para); self.image(child); }
                "br" => { self.flush_runs(&mut runs, &para); }
                "summary" | "dt" => {
                    self.flush_runs(&mut runs, &para);
                    self.element_paragraph(child, ctx, depth + 1, None, true);
                }
                "dd" => { self.flush_runs(&mut runs, &para); self.element_paragraph(child, ctx, depth + 1, None, false); }
                "li" => {
                    self.flush_runs(&mut runs, &para);
                    let inherited = block_style(ctx);
                    let style: &'static str = if matches!(inherited, "bulletList" | "numberedList" | "checklist") { inherited } else { "bulletList" };
                    self.list_item(child, style, ctx, depth + 1);
                }
                _ if INLINE_TAGS.contains(&tag.as_str()) => {
                    self.collect_inline_node(child, &InlineStyle::default(), &mut runs, &para, ctx, depth + 1);
                }
                _ => {
                    self.flush_runs(&mut runs, &para);
                    if has_block_children(child) {
                        self.walk_blocks(child, ctx, depth + 1);
                    } else {
                        self.element_paragraph(child, ctx, depth + 1, None, false);
                    }
                }
            }
        }
        self.flush_runs(&mut runs, &para);
    }

    fn element_paragraph(&mut self, el: &Handle, ctx: Ctx, depth: usize, style_override: Option<&'static str>, bold: bool) {
        let para = ParaCtx {
            style: style_override.unwrap_or_else(|| block_style(ctx)),
            indent: ctx.indent,
            checked: ctx.checked,
            code_language: None,
        };
        let style = InlineStyle { bold, ..InlineStyle::default() };
        let mut runs = Vec::new();
        self.collect_inline_children(el, &style, &mut runs, &para, ctx, depth);
        self.flush_runs(&mut runs, &para);
    }

    fn heading(&mut self, el: &Handle, level: u8, ctx: Ctx, depth: usize) {
        let style = if level == 1 {
            if !self.emitted_any && !self.title_assigned { "title" } else { "heading" }
        } else {
            match level {
                2 => "heading",
                3 => "subheading",
                4 => "heading4",
                5 => "heading5",
                _ => "heading6",
            }
        };
        let para = ParaCtx { style, indent: ctx.indent, checked: false, code_language: None };
        let mut runs = Vec::new();
        self.collect_inline_children(el, &InlineStyle::default(), &mut runs, &para, ctx, depth);
        self.flush_runs(&mut runs, &para);
    }

    fn code_block(&mut self, pre: &Handle, ctx: Ctx) {
        let mut raw = String::new();
        collect_pre_text(pre, &mut raw);
        let raw = raw.replace("\r\n", "\n").replace('\r', "\n");
        let text = raw.trim_end_matches(['\n', ' ', '\t']).trim_start_matches('\n').to_owned();
        if text.trim().is_empty() {
            return;
        }
        let run = make_run(&text, &InlineStyle::default());
        let mut item = json!({
            "id": new_id(), "style": "monostyled", "runs": [run], "isChecked": false,
            "indentLevel": ctx.indent, "isCollapsed": false, "alignment": "leading"
        });
        if let Some(language) = code_language(pre) {
            item["codeLanguage"] = json!(language);
        }
        self.emitted_any = true;
        self.paragraphs.push(item);
    }

    // ------------------------------------------------------------------ lists

    fn walk_list(&mut self, list: &Handle, ctx: Ctx, depth: usize) {
        let numbered = tag_of(list).is_some_and(|tag| tag == "ol");
        let kind: &'static str = if numbered { "numberedList" } else { "bulletList" };
        let children = list.children.borrow().clone();
        for child in &children {
            if let Some(tag) = tag_of(child) {
                if is_hidden(child) {
                    continue;
                }
                if tag == "li" {
                    self.list_item(child, kind, ctx, depth + 1);
                } else if matches!(tag.as_str(), "ul" | "ol" | "menu") {
                    self.walk_list(child, ctx, depth + 1);
                } else if !SKIP_TAGS.contains(&tag.as_str()) {
                    self.walk_blocks(child, Ctx { list: Some(kind), indent: ctx.indent, quote: ctx.quote, checked: false }, depth + 1);
                }
            } else if let Some(raw) = text_of(child) {
                if raw.trim().is_empty() {
                    continue;
                }
                let para = ParaCtx { style: kind, indent: ctx.indent, checked: false, code_language: None };
                let mut runs = Vec::new();
                Self::push_text(&mut runs, &raw, &InlineStyle::default());
                self.flush_runs(&mut runs, &para);
            }
        }
    }

    fn list_item(&mut self, li: &Handle, kind: &'static str, ctx: Ctx, depth: usize) {
        // Task list items: a checkbox input marks a checklist paragraph.
        let checkbox = checkbox_state(li);
        let style: &'static str = if checkbox.is_some() { "checklist" } else { kind };
        let checked = checkbox.unwrap_or(false);
        let para = ParaCtx { style, indent: ctx.indent, checked, code_language: None };
        let mut runs: Vec<Value> = Vec::new();
        let blocks_ctx = Ctx { list: Some(style), indent: ctx.indent, quote: ctx.quote, checked };
        let children = li.children.borrow().clone();
        for child in &children {
            if let Some(raw) = text_of(child) {
                Self::push_text(&mut runs, &raw, &InlineStyle::default());
                continue;
            }
            let Some(tag) = tag_of(child) else { continue };
            if is_hidden(child) || SKIP_TAGS.contains(&tag.as_str()) {
                continue;
            }
            match tag.as_str() {
                "ul" | "ol" | "menu" => {
                    self.flush_runs(&mut runs, &para);
                    let nested = Ctx { quote: ctx.quote, list: None, indent: ctx.indent + 1, checked: false };
                    self.walk_list(child, nested, depth + 1);
                }
                "p" => {
                    self.flush_runs(&mut runs, &para);
                    let inner = ParaCtx { style, indent: ctx.indent, checked, code_language: None };
                    let mut inner_runs = Vec::new();
                    self.collect_inline_children(child, &InlineStyle::default(), &mut inner_runs, &inner, blocks_ctx, depth + 1);
                    self.flush_runs(&mut inner_runs, &inner);
                }
                "pre" => { self.flush_runs(&mut runs, &para); self.code_block(child, blocks_ctx); }
                "table" => { self.flush_runs(&mut runs, &para); self.table(child, blocks_ctx, depth + 1); }
                "blockquote" => {
                    self.flush_runs(&mut runs, &para);
                    let quote_ctx = Ctx { quote: true, list: None, indent: 0, checked: false };
                    self.walk_blocks(child, quote_ctx, depth + 1);
                }
                "hr" => { self.flush_runs(&mut runs, &para); self.push_segment(json!({"divider": {"id": new_id()}})); }
                "svg" => { self.flush_runs(&mut runs, &para); self.svg_image(child); }
                "img" => { self.flush_runs(&mut runs, &para); self.image(child); }
                "br" => { self.flush_runs(&mut runs, &para); }
                _ if INLINE_TAGS.contains(&tag.as_str()) => {
                    self.collect_inline_node(child, &InlineStyle::default(), &mut runs, &para, blocks_ctx, depth + 1);
                }
                _ if has_block_children(child) => {
                    self.flush_runs(&mut runs, &para);
                    self.walk_blocks(child, blocks_ctx, depth + 1);
                }
                _ => {
                    let inner = ParaCtx { style, indent: ctx.indent, checked, code_language: None };
                    let mut inner_runs = Vec::new();
                    self.collect_inline_children(child, &InlineStyle::default(), &mut inner_runs, &inner, blocks_ctx, depth + 1);
                    self.flush_runs(&mut inner_runs, &inner);
                }
            }
        }
        self.flush_runs(&mut runs, &para);
    }

    // ------------------------------------------------------------------ table

    fn table(&mut self, el: &Handle, ctx: Ctx, depth: usize) {
        if table_is_layout(el) {
            self.walk_blocks(el, Ctx { list: None, quote: ctx.quote, indent: 0, checked: false }, depth);
            return;
        }
        let mut rows: Vec<HtmlRow> = Vec::new();
        collect_rows(el, false, &mut rows);
        rows.retain(|row| row.cells.iter().any(|cell| !cell.trim().is_empty()));
        if rows.is_empty() {
            return;
        }
        let header_flag = rows[0].from_thead || rows[0].all_th;
        let width = rows.iter().map(|row| row.cells.len()).max().unwrap_or(0);
        if width == 0 {
            return;
        }
        let rows_json: Vec<Value> = rows
            .iter()
            .map(|row| {
                let mut cells = row.cells.clone();
                cells.resize(width, String::new());
                json!(cells)
            })
            .collect();
        let has_header = header_flag && rows.len() > 1;
        self.push_segment(json!({"table": {"id": new_id(), "data": {"rows": rows_json, "hasHeaderRow": has_header}}}));
    }

    // ----------------------------------------------------------------- images

    fn image(&mut self, el: &Handle) {
        let Some(source) = image_source(el) else { return };
        let Some((mime, bytes)) = decode_data_uri(&source) else { return };
        if bytes.len() < 128 {
            // Tracking pixels and spacer GIFs carry no content.
            return;
        }
        let extension = extension_for_mime(&mime);
        self.image_counter += 1;
        let label = self.attachment_label(el);
        let filename = if label.is_empty() { format!("image-{}.{}", self.image_counter, extension) } else { format!("{}.{}", label, extension) };
        let attachment_id = new_id();
        self.images.push(PendingImage { id: attachment_id.clone(), filename, mime_type: mime, bytes });
        self.push_segment(json!({"attachment": {"id": new_id(), "attachmentId": attachment_id, "displaySize": "large"}}));
    }

    /// Inline `<svg>` figures are self-contained diagrams in study documents;
    /// keep them as real image attachments instead of dropping them.
    fn svg_image(&mut self, el: &Handle) {
        let Some(markup) = serialize_standalone_svg(el) else { return };
        let bytes = markup.into_bytes();
        if bytes.len() < 64 {
            return;
        }
        self.image_counter += 1;
        let label = self.attachment_label(el);
        let stem = if label.is_empty() { format!("diagram-{}", self.image_counter) } else { label };
        let attachment_id = new_id();
        self.images.push(PendingImage { id: attachment_id.clone(), filename: format!("{stem}.svg"), mime_type: "image/svg+xml".to_owned(), bytes });
        self.push_segment(json!({"attachment": {"id": new_id(), "attachmentId": attachment_id, "displaySize": "large"}}));
    }

    /// A short, filename-safe caption for an imported graphic.
    fn attachment_label(&self, el: &Handle) -> String {
        let from_attr = ["alt", "aria-label", "title"]
            .iter()
            .find_map(|name| attr(el, name))
            .map(|value| collapse_ws(&value).trim().to_owned())
            .filter(|value| !value.is_empty());
        let raw = from_attr
            .or_else(|| self.figure_label.clone())
            .or_else(|| svg_title(el))
            .unwrap_or_default();
        sanitize_stem(&raw)
    }

    // ---------------------------------------------------------------- inline

    fn collect_inline_children(&mut self, el: &Handle, style: &InlineStyle, runs: &mut Vec<Value>, para: &ParaCtx, block_ctx: Ctx, depth: usize) {
        if depth > 180 {
            return;
        }
        let children = el.children.borrow().clone();
        for child in &children {
            self.collect_inline_node(child, style, runs, para, block_ctx, depth + 1);
        }
    }

    fn collect_inline_node(&mut self, node: &Handle, style: &InlineStyle, runs: &mut Vec<Value>, para: &ParaCtx, block_ctx: Ctx, depth: usize) {
        if depth > 180 {
            return;
        }
        if let Some(raw) = text_of(node) {
            Self::push_text(runs, &raw, style);
            return;
        }
        let Some(tag) = tag_of(node) else { return };
        if is_hidden(node) || SKIP_TAGS.contains(&tag.as_str()) {
            return;
        }
        match tag.as_str() {
            "br" => self.flush_runs(runs, para),
            "img" => {
                self.flush_runs(runs, para);
                self.image(node);
            }
            "svg" => {
                self.flush_runs(runs, para);
                self.svg_image(node);
            }
            "hr" => {
                self.flush_runs(runs, para);
                self.push_segment(json!({"divider": {"id": new_id()}}));
            }
            "ul" | "ol" | "menu" => {
                self.flush_runs(runs, para);
                let nested = Ctx { quote: block_ctx.quote, list: None, indent: block_ctx.indent + 1, checked: false };
                self.walk_list(node, nested, depth + 1);
            }
            "table" => {
                self.flush_runs(runs, para);
                self.table(node, block_ctx, depth + 1);
            }
            "pre" => {
                self.flush_runs(runs, para);
                self.code_block(node, block_ctx);
            }
            "blockquote" => {
                self.flush_runs(runs, para);
                let quote_ctx = Ctx { quote: true, list: None, indent: 0, checked: false };
                self.walk_blocks(node, quote_ctx, depth + 1);
            }
            "h1" | "h2" | "h3" | "h4" | "h5" | "h6" => {
                self.flush_runs(runs, para);
                let level = tag.as_bytes()[1].saturating_sub(b'0');
                self.heading(node, level, block_ctx, depth + 1);
            }
            "p" => {
                self.flush_runs(runs, para);
                self.element_paragraph(node, block_ctx, depth + 1, None, false);
            }
            _ if INLINE_TAGS.contains(&tag.as_str()) => {
                let mut next = style.clone();
                match tag.as_str() {
                    "b" | "strong" => next.bold = true,
                    "i" | "em" | "cite" | "dfn" | "var" => next.italic = true,
                    "u" | "ins" => next.underline = true,
                    "s" | "strike" | "del" => next.strike = true,
                    "code" | "kbd" | "samp" | "tt" => next.code = true,
                    "mark" => next.highlight = true,
                    "a" => {
                        if let Some(href) = attr(node, "href").and_then(|value| link_target(&value)) {
                            next.link = Some(href);
                        }
                    }
                    _ => {}
                }
                self.collect_inline_children(node, &next, runs, para, block_ctx, depth + 1);
            }
            _ => {
                self.flush_runs(runs, para);
                if has_block_children(node) {
                    self.walk_blocks(node, block_ctx, depth + 1);
                } else {
                    self.element_paragraph(node, block_ctx, depth + 1, None, false);
                }
            }
        }
    }
}

/// `Some(checked)` when the list item carries a task-list checkbox input.
fn checkbox_state(li: &Handle) -> Option<bool> {
    fn visit(node: &Handle, depth: usize, found: &mut Option<bool>) {
        if found.is_some() || depth > 3 {
            return;
        }
        for child in node.children.borrow().iter() {
            let Some(tag) = tag_of(child) else { continue };
            if tag == "input" && attr(child, "type").is_some_and(|value| value.trim().eq_ignore_ascii_case("checkbox")) {
                *found = Some(has_attr(child, "checked"));
                return;
            }
            if depth < 2 && matches!(tag.as_str(), "p" | "div" | "span" | "label") {
                visit(child, depth + 1, found);
            }
        }
    }
    let mut found = None;
    visit(li, 0, &mut found);
    found
}

fn promote_first_paragraph(document: &mut Value) {
    let Some(segments) = document["segments"].as_array() else { return };
    let mut has_title = false;
    let mut first: Option<(usize, usize)> = None;
    for (segment_index, segment) in segments.iter().enumerate() {
        if let Some(paragraphs) = segment["richText"]["paragraphs"].as_array() {
            for (paragraph_index, item) in paragraphs.iter().enumerate() {
                if item["style"].as_str() == Some("title") {
                    has_title = true;
                }
                if first.is_none() {
                    first = Some((segment_index, paragraph_index));
                }
            }
        }
    }
    if has_title {
        return;
    }
    if let Some((segment_index, paragraph_index)) = first {
        let style = document["segments"][segment_index]["richText"]["paragraphs"][paragraph_index]["style"].as_str().map(str::to_owned);
        if style.as_deref() == Some("body") {
            document["segments"][segment_index]["richText"]["paragraphs"][paragraph_index]["style"] = json!("title");
        }
    }
}

// ------------------------------------------------------------- code helpers

fn collect_pre_text(node: &Handle, out: &mut String) {
    for child in node.children.borrow().iter() {
        if let Some(raw) = text_of(child) {
            out.push_str(&raw);
            continue;
        }
        if let Some(tag) = tag_of(child) {
            match tag.as_str() {
                "br" => out.push('\n'),
                "script" | "style" => {}
                _ => collect_pre_text(child, out),
            }
        }
    }
}

fn code_language(pre: &Handle) -> Option<String> {
    fn visit(node: &Handle) -> Option<String> {
        if let Some(tag) = tag_of(node) {
            if tag == "code" || tag == "pre" {
                if let Some(class) = attr(node, "class") {
                    for token in class.split_whitespace() {
                        let lower = token.to_ascii_lowercase();
                        if let Some(raw) = lower.strip_prefix("language-").or_else(|| lower.strip_prefix("lang-")) {
                            let language: String = raw.chars().filter(|c| c.is_ascii_alphanumeric() || matches!(c, '+' | '#' | '-' | '_' | '.')).collect();
                            if !language.is_empty() {
                                return Some(language);
                            }
                        }
                    }
                }
            }
        }
        for child in node.children.borrow().iter() {
            if let Some(found) = visit(child) {
                return Some(found);
            }
        }
        None
    }
    visit(pre)
}

// -------------------------------------------------------------- table helpers

struct HtmlRow {
    cells: Vec<String>,
    from_thead: bool,
    all_th: bool,
}

fn collect_rows(node: &Handle, in_thead: bool, rows: &mut Vec<HtmlRow>) {
    for child in node.children.borrow().iter() {
        let Some(tag) = tag_of(child) else { continue };
        if is_hidden(child) {
            continue;
        }
        match tag.as_str() {
            "thead" => collect_rows(child, true, rows),
            "tbody" | "tfoot" => collect_rows(child, false, rows),
            "tr" => {
                let mut cells = Vec::new();
                let mut all_th = true;
                let mut has_cell = false;
                for cell in child.children.borrow().iter() {
                    let Some(cell_tag) = tag_of(cell) else { continue };
                    if cell_tag == "td" || cell_tag == "th" {
                        has_cell = true;
                        if cell_tag != "th" {
                            all_th = false;
                        }
                        cells.push(cell_text(cell));
                    }
                }
                if has_cell {
                    rows.push(HtmlRow { cells, from_thead: in_thead, all_th });
                }
            }
            _ => {}
        }
    }
}

fn cell_text(cell: &Handle) -> String {
    fn flat(node: &Handle, out: &mut String) {
        for child in node.children.borrow().iter() {
            if let Some(raw) = text_of(child) {
                out.push_str(&raw);
                continue;
            }
            let Some(tag) = tag_of(child) else { continue };
            if is_hidden(child) || matches!(tag.as_str(), "script" | "style" | "noscript" | "template" | "svg") {
                continue;
            }
            if tag == "br" || is_block_tag(&tag) {
                out.push(' ');
            }
            flat(child, out);
            if is_block_tag(&tag) {
                out.push(' ');
            }
        }
    }
    let mut raw = String::new();
    flat(cell, &mut raw);
    collapse_ws(&raw).trim().to_owned()
}

fn table_is_layout(table: &Handle) -> bool {
    for child in table.children.borrow().iter() {
        let Some(tag) = tag_of(child) else { continue };
        if tag == "tr" {
            if row_is_complex(child) {
                return true;
            }
        } else if matches!(tag.as_str(), "thead" | "tbody" | "tfoot") {
            for row in child.children.borrow().iter() {
                if tag_of(row).is_some_and(|name| name == "tr") && row_is_complex(row) {
                    return true;
                }
            }
        }
    }
    false
}

fn row_is_complex(row: &Handle) -> bool {
    for cell in row.children.borrow().iter() {
        let Some(tag) = tag_of(cell) else { continue };
        if (tag == "td" || tag == "th") && cell_has_complex_content(cell) {
            return true;
        }
    }
    false
}

fn cell_has_complex_content(node: &Handle) -> bool {
    for child in node.children.borrow().iter() {
        let Some(tag) = tag_of(child) else { continue };
        if is_hidden(child) {
            continue;
        }
        if matches!(
            tag.as_str(),
            "table" | "div" | "ul" | "ol" | "pre" | "blockquote" | "section" | "article"
                | "header" | "footer" | "figure" | "h1" | "h2" | "h3" | "h4" | "h5" | "h6" | "hr" | "dl" | "form"
        ) {
            return true;
        }
        if cell_has_complex_content(child) {
            return true;
        }
    }
    false
}

// -------------------------------------------------------------- figure / svg helpers

fn figure_caption(figure: &Handle) -> Option<String> {
    for child in figure.children.borrow().iter() {
        if tag_of(child).is_some_and(|tag| tag == "figcaption") {
            let text = cell_text(child);
            if !text.is_empty() {
                return Some(text);
            }
        }
    }
    None
}

fn svg_title(node: &Handle) -> Option<String> {
    for child in node.children.borrow().iter() {
        if tag_of(child).is_some_and(|tag| tag == "title") {
            let mut raw = String::new();
            collect_pre_text(child, &mut raw);
            let text = collapse_ws(&raw).trim().to_owned();
            if !text.is_empty() {
                return Some(text);
            }
        }
    }
    None
}

/// Keep attachment names short and valid on Windows/macOS filesystems.
fn sanitize_stem(raw: &str) -> String {
    let mut cleaned = String::new();
    let mut pending_space = false;
    for character in raw.chars() {
        let invalid = character.is_control() || matches!(character, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|');
        if invalid || character.is_whitespace() {
            if !cleaned.is_empty() {
                pending_space = true;
            }
            continue;
        }
        if pending_space {
            cleaned.push(' ');
            pending_space = false;
        }
        cleaned.push(character);
        if cleaned.chars().count() >= 42 {
            break;
        }
    }
    cleaned.trim_matches(['.', ' ']).to_owned()
}

/// Serialize an inline `<svg>` subtree as a standalone SVG document so it can
/// be stored as an ordinary image attachment. Scripts and event handlers are
/// dropped; the attachment is only ever rendered inside an `<img>` element.
fn serialize_standalone_svg(root: &Handle) -> Option<String> {
    if tag_of(root)? != "svg" {
        return None;
    }
    let mut out = String::from("<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n");
    if !write_svg_node(root, &mut out, true) {
        return None;
    }
    Some(out)
}

fn write_svg_node(node: &Handle, out: &mut String, root: bool) -> bool {
    match &node.data {
        NodeData::Element { name, attrs, .. } => {
            let tag = name.local.to_string();
            if tag.eq_ignore_ascii_case("script") {
                return true;
            }
            out.push('<');
            out.push_str(&tag);
            let attrs = attrs.borrow();
            for attribute in attrs.iter() {
                let local: &str = &attribute.name.local;
                if root && local == "xmlns" {
                    continue;
                }
                if local.len() > 2 && local[..2].eq_ignore_ascii_case("on") {
                    continue;
                }
                let value = attribute.value.to_string();
                if local == "href" || local.ends_with(":href") {
                    // Navigation-bearing elements must not keep script or data
                    // targets; `<image>` keeps its data: raster payload.
                    let navigates = tag.eq_ignore_ascii_case("a") || tag.eq_ignore_ascii_case("use");
                    let blocked = if navigates {
                        super::url::is_blocked_href(&value)
                    } else {
                        super::url::is_script_url(&value)
                    };
                    if blocked {
                        continue;
                    }
                }
                out.push(' ');
                if let Some(prefix) = &attribute.name.prefix {
                    out.push_str(prefix);
                    out.push(':');
                }
                out.push_str(local);
                out.push_str("=\"");
                push_escaped_attr(out, &value);
                out.push('"');
            }
            if root {
                out.push_str(" xmlns=\"http://www.w3.org/2000/svg\"");
            }
            out.push('>');
            for child in node.children.borrow().iter() {
                if !write_svg_node(child, out, false) {
                    return false;
                }
            }
            out.push_str("</");
            out.push_str(&tag);
            out.push('>');
            true
        }
        NodeData::Text { contents } => {
            push_escaped_text(out, &contents.borrow());
            true
        }
        _ => true,
    }
}

fn push_escaped_text(out: &mut String, raw: &str) {
    for character in raw.chars() {
        match character {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            _ => out.push(character),
        }
    }
}

fn push_escaped_attr(out: &mut String, raw: &str) {
    for character in raw.chars() {
        match character {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\n' => out.push_str("&#10;"),
            '\r' => out.push_str("&#13;"),
            '\t' => out.push_str("&#9;"),
            _ => out.push(character),
        }
    }
}

// -------------------------------------------------------------- image helpers

fn image_source(el: &Handle) -> Option<String> {
    if let Some(src) = attr(el, "src") {
        let trimmed = src.trim();
        if trimmed.starts_with("data:") {
            return Some(trimmed.to_owned());
        }
    }
    if let Some(srcset) = attr(el, "srcset") {
        for candidate in srcset.split(',') {
            let url = candidate.split_whitespace().next().unwrap_or("");
            if url.starts_with("data:") {
                return Some(url.to_owned());
            }
        }
    }
    None
}

fn decode_data_uri(uri: &str) -> Option<(String, Vec<u8>)> {
    let rest = uri.strip_prefix("data:")?;
    let (meta, payload) = rest.split_once(',')?;
    let meta_lower = meta.to_ascii_lowercase();
    if !meta_lower.contains(";base64") {
        return None;
    }
    let raw_mime = meta_lower.split(';').next().unwrap_or("").trim().to_owned();
    let mime = match raw_mime.as_str() {
        "" if !raw_mime.contains('/') => "image/png".to_owned(),
        "image/jpg" => "image/jpeg".to_owned(),
        other if other.starts_with("image/") => other.to_owned(),
        _ => return None,
    };
    let cleaned: String = payload.chars().filter(|c| !c.is_whitespace()).collect();
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(cleaned.as_bytes())
        .or_else(|_| base64::engine::general_purpose::STANDARD_NO_PAD.decode(cleaned.trim_end_matches('=').as_bytes()))
        .ok()?;
    if bytes.is_empty() {
        return None;
    }
    Some((mime, bytes))
}

fn extension_for_mime(mime: &str) -> &'static str {
    match mime {
        "image/png" => "png",
        "image/jpeg" => "jpg",
        "image/gif" => "gif",
        "image/webp" => "webp",
        "image/svg+xml" => "svg",
        "image/bmp" => "bmp",
        "image/avif" => "avif",
        "image/x-icon" | "image/vnd.microsoft.icon" => "ico",
        "image/tiff" => "tif",
        _ => "img",
    }
}

// ------------------------------------------------------------ legacy helpers

pub(crate) fn decode_entities(raw: &str) -> String {
    let mut result = String::new();
    let mut remaining = raw;
    while let Some(start) = remaining.find('&') {
        result.push_str(&remaining[..start]);
        let tail = &remaining[start + 1..];
        let Some(end) = tail.find(';').filter(|end| *end <= 32) else {
            result.push('&');
            remaining = tail;
            continue;
        };
        let entity = &tail[..end];
        let decoded = if let Some(hex) = entity.strip_prefix("#x").or_else(|| entity.strip_prefix("#X")) {
            u32::from_str_radix(hex,16).ok().and_then(char::from_u32)
        } else if let Some(decimal) = entity.strip_prefix('#') {
            decimal.parse::<u32>().ok().and_then(char::from_u32)
        } else {
            match entity {
                "amp"=>Some('&'),"lt"=>Some('<'),"gt"=>Some('>'),"quot"=>Some('"'),"apos"=>Some('\''),
                "nbsp"=>Some('\u{00a0}'),"copy"=>Some('©'),"reg"=>Some('®'),"trade"=>Some('™'),
                "ndash"=>Some('–'),"mdash"=>Some('—'),"hellip"=>Some('…'),"bull"=>Some('•'),
                "lsquo"=>Some('‘'),"rsquo"=>Some('’'),"ldquo"=>Some('“'),"rdquo"=>Some('”'),
                "euro"=>Some('€'),"pound"=>Some('£'),"yen"=>Some('¥'),"cent"=>Some('¢'),
                "times"=>Some('×'),"divide"=>Some('÷'),"minus"=>Some('−'),"plusmn"=>Some('±'),
                "laquo"=>Some('«'),"raquo"=>Some('»'),"middot"=>Some('·'),
                _=>None
            }
        };
        if let Some(character) = decoded {
            result.push(character);
            remaining = &tail[end + 1..];
        } else {
            result.push('&');
            remaining = tail;
        }
    }
    result.push_str(remaining);
    result
}