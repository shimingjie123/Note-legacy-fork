use super::{callout_palette, safe_href, Align, ExportBlock, ExportDocument, ExportRun};
use crate::{Error, Result};
use base64::Engine;
use std::io::{Cursor, Write};

const CONTENT_WIDTH_TWIPS: u32 = 9026; // A4 minus 1 inch margins
const CONTENT_WIDTH_PX: f64 = 650.0;
const EMU_PER_PX: f64 = 9525.0;
const BODY_SIZE: u16 = 21;

struct Docx {
    body: String,
    rels: Vec<(String, String, String, bool)>,
    media: Vec<(String, Vec<u8>)>,
    next_rel: usize,
    next_drawing: usize,
}

impl Docx {
    fn new() -> Self {
        Self {
            body: String::new(),
            rels: vec![(
                "rId1".to_owned(),
                "http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles".to_owned(),
                "styles.xml".to_owned(),
                false,
            )],
            media: Vec::new(),
            next_rel: 2,
            next_drawing: 1,
        }
    }

    fn add_rel(&mut self, kind: &str, target: &str, external: bool) -> String {
        let id = format!("rId{}", self.next_rel);
        self.next_rel += 1;
        self.rels.push((id.clone(), kind.to_owned(), target.to_owned(), external));
        id
    }

    fn push_paragraph(&mut self, props: &str, content: &str) {
        if props.is_empty() {
            self.body.push_str(&format!("<w:p>{content}</w:p>"));
        } else {
            self.body.push_str(&format!("<w:p><w:pPr>{props}</w:pPr>{content}</w:p>"));
        }
    }

    fn run(&mut self, run: &ExportRun, size: u16, base_color: Option<&str>, force_bold: bool, mono: bool) -> String {
        if run.text.is_empty() { return String::new(); }
        let link = run.link.as_deref().and_then(|url| safe_href(url).safe().map(str::to_owned));
        let mut rpr = String::new();
        if mono || run.inline_code {
            rpr.push_str("<w:rFonts w:ascii=\"Consolas\" w:hAnsi=\"Consolas\" w:eastAsia=\"Microsoft YaHei\" w:cs=\"Consolas\"/>");
        } else {
            rpr.push_str("<w:rFonts w:ascii=\"Calibri\" w:hAnsi=\"Calibri\" w:eastAsia=\"Microsoft YaHei\" w:cs=\"Microsoft YaHei\"/>");
        }
        if force_bold || run.bold { rpr.push_str("<w:b/><w:bCs/>"); }
        if run.italic { rpr.push_str("<w:i/><w:iCs/>"); }
        if run.strike { rpr.push_str("<w:strike/>"); }
        let color = if links_safe(&link) { Some("3370FF") }
            else { run.color.as_deref().or(base_color) };
        if let Some(color) = color {
            rpr.push_str(&format!("<w:color w:val=\"{color}\"/>"));
        }
        rpr.push_str(&format!("<w:sz w:val=\"{size}\"/><w:szCs w:val=\"{size}\"/>"));
        if run.underline || links_safe(&link) {
            rpr.push_str("<w:u w:val=\"single\"/>");
        }
        let shading = run.highlight.clone().or_else(|| run.inline_code.then(|| "F2F3F5".to_owned()));
        if let Some(highlight) = shading {
            rpr.push_str(&format!("<w:shd w:val=\"clear\" w:color=\"auto\" w:fill=\"{highlight}\"/>"));
        }
        if run.superscript {
            rpr.push_str("<w:vertAlign w:val=\"superscript\"/>");
        } else if run.subscript {
            rpr.push_str("<w:vertAlign w:val=\"subscript\"/>");
        }
        let inner = format!("<w:r><w:rPr>{rpr}</w:rPr>{}</w:r>", text_nodes(&run.text));
        if let Some(url) = link.filter(|url| !url.is_empty()) {
            let rel = self.add_rel(
                "http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink",
                &url, true,
            );
            format!("<w:hyperlink r:id=\"{rel}\" w:history=\"1\">{inner}</w:hyperlink>")
        } else {
            inner
        }
    }

    fn runs(&mut self, runs: &[ExportRun], size: u16, base_color: Option<&str>, force_bold: bool, mono: bool) -> String {
        let mut output = String::new();
        for run in runs {
            output.push_str(&self.run(run, size, base_color, force_bold, mono));
        }
        output
    }
}

fn links_safe(link: &Option<String>) -> bool {
    link.as_deref().is_some_and(|url| !url.is_empty())
}

fn xml_escape(value: &str) -> String {
    let mut output = String::with_capacity(value.len() + 8);
    for character in value.chars() {
        match character {
            '&' => output.push_str("&amp;"),
            '<' => output.push_str("&lt;"),
            '>' => output.push_str("&gt;"),
            '"' => output.push_str("&quot;"),
            '\'' => output.push_str("&apos;"),
            '\t' => output.push('\t'),
            '\n' => output.push('\n'),
            '\r' => {},
            c if (c as u32) < 0x20 => {},
            c => output.push(c),
        }
    }
    output
}

fn text_nodes(text: &str) -> String {
    let mut output = String::new();
    for (index, line) in text.replace('\r', "").split('\n').enumerate() {
        if index > 0 { output.push_str("<w:br/>"); }
        let mut first = true;
        for part in line.split('\t') {
            if !first { output.push_str("<w:tab/>"); }
            first = false;
            if !part.is_empty() {
                output.push_str(&format!("<w:t xml:space=\"preserve\">{}</w:t>", xml_escape(part)));
            }
        }
    }
    output
}

fn heading_size(level: u8) -> u16 {
    match level {
        1 => 40,
        2 => 32,
        3 => 28,
        4 => 25,
        5 => 23,
        _ => 22,
    }
}

fn indent_twips(indent: u8) -> u32 {
    u32::from(indent.min(8)) * 360
}

pub(crate) fn render(document: &ExportDocument) -> Result<Vec<u8>> {
    let mut docx = Docx::new();
    for block in &document.blocks {
        render_block(&mut docx, block)?;
    }
    if docx.body.is_empty() {
        docx.push_paragraph("", "<w:r><w:t xml:space=\"preserve\"> </w:t></w:r>");
    }
    let document_xml = format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><w:document xmlns:w=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\" xmlns:r=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships\" xmlns:wp=\"http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing\" xmlns:a=\"http://schemas.openxmlformats.org/drawingml/2006/main\" xmlns:pic=\"http://schemas.openxmlformats.org/drawingml/2006/picture\"><w:body>{}<w:sectPr><w:pgSz w:w=\"11906\" w:h=\"16838\"/><w:pgMar w:top=\"1440\" w:right=\"1440\" w:bottom=\"1440\" w:left=\"1440\" w:header=\"720\" w:footer=\"720\" w:gutter=\"0\"/><w:cols w:space=\"720\"/><w:docGrid w:linePitch=\"360\"/></w:sectPr></w:body></w:document>",
        docx.body
    );
    build_archive(&docx, &document_xml, &document.title)
}

fn render_block(docx: &mut Docx, block: &ExportBlock) -> Result<()> {
    match block {
        ExportBlock::Heading { level, runs } => {
            let level = (*level).clamp(1, 6);
            let before = match level { 1 => 240, 2 => 280, 3 => 220, _ => 160 };
            let after = match level { 1 => 160, _ => 100 };
            let props = format!(
                "<w:pStyle w:val=\"Heading{level}\"/><w:keepNext/><w:spacing w:before=\"{before}\" w:after=\"{after}\" w:line=\"360\" w:lineRule=\"auto\"/><w:outlineLvl w:val=\"{}\"/>",
                level - 1
            );
            let content = docx.runs(runs, heading_size(level), Some("1F2329"), true, false);
            docx.push_paragraph(&props, &content);
        }
        ExportBlock::Paragraph { runs, indent, align, quote } => {
            let mut props = String::new();
            if *quote {
                props.push_str("<w:pBdr><w:left w:val=\"single\" w:sz=\"18\" w:space=\"8\" w:color=\"D0D3D6\"/></w:pBdr>");
            }
            props.push_str("<w:spacing w:after=\"120\" w:line=\"360\" w:lineRule=\"auto\"/>");
            let left = indent_twips(*indent) + if *quote { 240 } else { 0 };
            if left > 0 || *quote {
                props.push_str(&format!("<w:ind w:left=\"{}\"/>", left.max(240)));
            }
            match align {
                Align::Left => {},
                Align::Center => props.push_str("<w:jc w:val=\"center\"/>"),
                Align::Right => props.push_str("<w:jc w:val=\"right\"/>"),
            }
            let color = (*quote).then_some("4E5969");
            let content = docx.runs(runs, BODY_SIZE, color, false, false);
            let content = if content.is_empty() {
                "<w:r><w:t xml:space=\"preserve\"> </w:t></w:r>".to_owned()
            } else { content };
            docx.push_paragraph(&props, &content);
        }
        ExportBlock::Checklist { checked, runs, indent } => {
            let left = indent_twips(*indent) + 360;
            let props = format!("<w:spacing w:after=\"60\" w:line=\"340\" w:lineRule=\"auto\"/><w:ind w:left=\"{left}\" w:hanging=\"300\"/>");
            let marker = if *checked { "☑ " } else { "☐ " };
            let mut content = docx.run(&ExportRun::plain(marker), BODY_SIZE, Some("3370FF"), false, false);
            if *checked {
                // Strike-through keeps checked items visually consistent across platforms.
                let mut struck = runs.to_vec();
                for run in &mut struck { run.strike = true; }
                content.push_str(&docx.runs(&struck, BODY_SIZE, Some("8F959E"), false, false));
            } else {
                content.push_str(&docx.runs(runs, BODY_SIZE, None, false, false));
            }
            docx.push_paragraph(&props, &content);
        }
        ExportBlock::Bullet { runs, indent } => {
            let left = indent_twips(*indent) + 360;
            let props = format!("<w:spacing w:after=\"60\" w:line=\"340\" w:lineRule=\"auto\"/><w:ind w:left=\"{left}\" w:hanging=\"300\"/>");
            let mut content = docx.run(&ExportRun::plain("• "), BODY_SIZE, Some("646A73"), false, false);
            content.push_str(&docx.runs(runs, BODY_SIZE, None, false, false));
            docx.push_paragraph(&props, &content);
        }
        ExportBlock::Numbered { marker, runs, indent } => {
            let left = indent_twips(*indent) + 360;
            let props = format!("<w:spacing w:after=\"60\" w:line=\"340\" w:lineRule=\"auto\"/><w:ind w:left=\"{left}\" w:hanging=\"300\"/>");
            let mut content = docx.run(&ExportRun::plain(format!("{marker} ")), BODY_SIZE, Some("646A73"), false, false);
            content.push_str(&docx.runs(runs, BODY_SIZE, None, false, false));
            docx.push_paragraph(&props, &content);
        }
        ExportBlock::Callout { icon, tone, runs, indent } => {
            let (background, border) = callout_palette(tone);
            let left = indent_twips(*indent) + 200;
            let props = format!(
                "<w:pBdr><w:left w:val=\"single\" w:sz=\"24\" w:space=\"8\" w:color=\"{border}\"/></w:pBdr><w:shd w:val=\"clear\" w:color=\"auto\" w:fill=\"{background}\"/><w:spacing w:before=\"100\" w:after=\"140\" w:line=\"340\" w:lineRule=\"auto\"/><w:ind w:left=\"{left}\" w:right=\"120\"/>"
            );
            let mut content = docx.run(&ExportRun::plain(format!("{icon} ")), BODY_SIZE, None, false, false);
            content.push_str(&docx.runs(runs, BODY_SIZE, None, false, false));
            docx.push_paragraph(&props, &content);
        }
        ExportBlock::Properties { entries } => {
            let rows: Vec<Vec<String>> = entries.iter().map(|(key, value)| vec![key.clone(), value.clone()]).collect();
            render_table(docx, rows, false, true);
        }
        ExportBlock::Code { text, .. } => {
            let normalized = text.replace('\r', "");
            let lines: Vec<&str> = normalized.split('\n').collect();
            for line in lines {
                let props = "<w:shd w:val=\"clear\" w:color=\"auto\" w:fill=\"F5F6F7\"/><w:spacing w:before=\"0\" w:after=\"0\" w:line=\"280\" w:lineRule=\"auto\"/><w:ind w:left=\"160\" w:right=\"160\"/>";
                let content = if line.is_empty() {
                    "<w:r><w:rPr><w:rFonts w:ascii=\"Consolas\" w:hAnsi=\"Consolas\" w:eastAsia=\"Microsoft YaHei\"/><w:sz w:val=\"19\"/><w:szCs w:val=\"19\"/></w:rPr><w:t xml:space=\"preserve\"> </w:t></w:r>".to_owned()
                } else {
                    let run = ExportRun::plain(line);
                    docx.run(&run, 19, Some("1F2329"), false, true)
                };
                docx.push_paragraph(props, &content);
            }
            docx.push_paragraph("<w:spacing w:after=\"60\"/>", "");
        }
        ExportBlock::Table { header, rows } => {
            render_table(docx, rows.clone(), *header, false);
        }
        ExportBlock::Image { data_uri, alt, width_px } => {
            match decode_image(data_uri) {
                Some((extension, bytes)) => {
                    let dimensions = image_dimensions(&bytes, &extension);
                    let natural = dimensions.unwrap_or((480.0, 300.0));
                    let target_width = width_px.filter(|value| value.is_finite() && *value >= 40.0)
                        .unwrap_or(natural.0);
                    let width = target_width.clamp(48.0, CONTENT_WIDTH_PX).min(CONTENT_WIDTH_PX);
                    let scale = if natural.0 > 0.0 { width / natural.0 } else { 1.0 };
                    let height = (natural.1 * scale).max(12.0);
                    let cx = (width * EMU_PER_PX).round() as u64;
                    let cy = (height * EMU_PER_PX).round() as u64;
                    let index = docx.media.len() + 1;
                    let name = format!("image{index}.{extension}");
                    let target = format!("media/{name}");
                    let rel = docx.add_rel(
                        "http://schemas.openxmlformats.org/officeDocument/2006/relationships/image",
                        &target, false,
                    );
                    docx.media.push((name.clone(), bytes));
                    let drawing_id = docx.next_drawing;
                    docx.next_drawing += 1;
                    let drawing = format!(
                        "<w:r><w:drawing><wp:inline distT=\"0\" distB=\"0\" distL=\"0\" distR=\"0\"><wp:extent cx=\"{cx}\" cy=\"{cy}\"/><wp:docPr id=\"{drawing_id}\" name=\"图片 {drawing_id}\" descr=\"{}\"/><wp:cNvGraphicFramePr/><a:graphic><a:graphicData uri=\"http://schemas.openxmlformats.org/drawingml/2006/picture\"><pic:pic><pic:nvPicPr><pic:cNvPr id=\"{drawing_id}\" name=\"{}\"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed=\"{rel}\"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x=\"0\" y=\"0\"/><a:ext cx=\"{cx}\" cy=\"{cy}\"/></a:xfrm><a:prstGeom prst=\"rect\"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>",
                        xml_escape(alt), xml_escape(&name)
                    );
                    docx.push_paragraph("<w:keepNext/><w:spacing w:before=\"120\" w:after=\"40\" w:line=\"240\" w:lineRule=\"auto\"/><w:jc w:val=\"center\"/>", &drawing);
                    if !alt.trim().is_empty() {
                        let caption = docx.run(&ExportRun::plain(alt.clone()), 18, Some("8F959E"), false, false);
                        docx.push_paragraph("<w:spacing w:after=\"160\" w:line=\"240\" w:lineRule=\"auto\"/><w:jc w:val=\"center\"/>", &caption);
                    }
                }
                None => {
                    let text = format!("[图片：{}]", alt.trim());
                    let content = docx.run(&ExportRun::plain(text), 19, Some("8F959E"), false, false);
                    docx.push_paragraph("<w:spacing w:after=\"120\"/>", &content);
                }
            }
        }
        ExportBlock::Divider => {
            docx.push_paragraph("<w:pBdr><w:bottom w:val=\"single\" w:sz=\"6\" w:space=\"1\" w:color=\"DEE0E3\"/></w:pBdr><w:spacing w:before=\"120\" w:after=\"160\"/>", "");
        }
        ExportBlock::Equation { expression } => {
            let content = docx.run(&ExportRun::plain(expression.replace('\n', " ")), 22, Some("1F2329"), false, true);
            docx.push_paragraph("<w:shd w:val=\"clear\" w:color=\"auto\" w:fill=\"FAFBFC\"/><w:spacing w:before=\"120\" w:after=\"140\"/><w:jc w:val=\"center\"/>", &content);
        }
        ExportBlock::Bookmark { url, title, description } => {
            let link = safe_href(url).safe().map(str::to_owned);
            let title_run = ExportRun::plain(title.clone()).linked(link.clone());
            let content = docx.run(&title_run, BODY_SIZE, None, true, false);
            docx.push_paragraph("<w:shd w:val=\"clear\" w:color=\"auto\" w:fill=\"FAFBFC\"/><w:spacing w:before=\"100\" w:after=\"20\" w:line=\"320\" w:lineRule=\"auto\"/><w:ind w:left=\"120\" w:right=\"120\"/>", &content);
            let mut extra = String::new();
            if let Some(description) = description {
                extra.push_str(&docx.run(&ExportRun::plain(description.clone()), 19, Some("4E5969"), false, false));
                if !url.is_empty() { extra.push_str("<w:r><w:br/></w:r>"); }
            }
            if !url.is_empty() {
                extra.push_str(&docx.run(&ExportRun::plain(url.clone()), 18, Some("8F959E"), false, false));
            }
            if !extra.is_empty() {
                docx.push_paragraph("<w:spacing w:after=\"140\" w:line=\"300\" w:lineRule=\"auto\"/><w:ind w:left=\"120\" w:right=\"120\"/>", &extra);
            }
        }
        ExportBlock::Note { text, link } => {
            let target: Option<String> = link.as_deref().and_then(|url| safe_href(url).safe().map(str::to_owned));
            let run = ExportRun::plain(text.clone()).linked(target);
            let content = docx.run(&run, 19, Some("8F959E"), false, false);
            docx.push_paragraph("<w:spacing w:before=\"40\" w:after=\"100\" w:line=\"300\" w:lineRule=\"auto\"/>", &content);
        }
    }
    Ok(())
}

fn render_table(docx: &mut Docx, rows: Vec<Vec<String>>, header: bool, properties: bool) {
    if rows.is_empty() { return; }
    let columns = rows.iter().map(Vec::len).max().unwrap_or(0).max(1);
    let widths: Vec<u32> = if properties && columns == 2 {
        vec![2300, CONTENT_WIDTH_TWIPS - 2300]
    } else {
        vec![CONTENT_WIDTH_TWIPS / columns as u32; columns]
    };
    let border_color = if properties { "EDEEF0" } else { "DEE0E3" };
    docx.body.push_str(&format!(
        "<w:tbl><w:tblPr><w:tblW w:w=\"5000\" w:type=\"pct\"/><w:tblBorders><w:top w:val=\"single\" w:sz=\"4\" w:space=\"0\" w:color=\"{border_color}\"/><w:left w:val=\"single\" w:sz=\"4\" w:space=\"0\" w:color=\"{border_color}\"/><w:bottom w:val=\"single\" w:sz=\"4\" w:space=\"0\" w:color=\"{border_color}\"/><w:right w:val=\"single\" w:sz=\"4\" w:space=\"0\" w:color=\"{border_color}\"/><w:insideH w:val=\"single\" w:sz=\"4\" w:space=\"0\" w:color=\"{border_color}\"/><w:insideV w:val=\"single\" w:sz=\"4\" w:space=\"0\" w:color=\"{border_color}\"/></w:tblBorders><w:tblCellMar><w:top w:w=\"70\" w:type=\"dxa\"/><w:left w:w=\"100\" w:type=\"dxa\"/><w:bottom w:w=\"70\" w:type=\"dxa\"/><w:right w:w=\"100\" w:type=\"dxa\"/></w:tblCellMar></w:tblPr><w:tblGrid>"
    ));
    for width in &widths {
        docx.body.push_str(&format!("<w:gridCol w:w=\"{width}\"/>"));
    }
    docx.body.push_str("</w:tblGrid>");
    for (row_index, row) in rows.iter().enumerate() {
        let is_header = header && row_index == 0;
        docx.body.push_str("<w:tr>");
        if is_header { docx.body.push_str("<w:trPr><w:tblHeader/></w:trPr>"); }
        for column in 0..columns {
            let cell = row.get(column).map(String::as_str).unwrap_or("");
            let width = widths.get(column).copied().unwrap_or(1400);
            let fill = if is_header || (properties && column == 0) { "F5F6F7" } else { "FFFFFF" };
            docx.body.push_str(&format!("<w:tc><w:tcPr><w:tcW w:w=\"{width}\" w:type=\"dxa\"/><w:shd w:val=\"clear\" w:color=\"auto\" w:fill=\"{fill}\"/></w:tcPr>"));
            let props = "<w:spacing w:before=\"0\" w:after=\"0\" w:line=\"300\" w:lineRule=\"auto\"/>";
            let color = if properties && column == 0 { Some("646A73") } else { None };
            let force_bold = is_header || (properties && column == 0);
            let mut content = String::new();
            for (index, line) in cell.split('\n').enumerate() {
                if index > 0 { content.push_str("<w:r><w:br/></w:r>"); }
                let run = ExportRun::plain(line);
                content.push_str(&docx.run(&run, 20, color, force_bold, false));
            }
            if content.is_empty() {
                content.push_str("<w:r><w:t xml:space=\"preserve\"> </w:t></w:r>");
            }
            docx.push_paragraph(props, &content);
            docx.body.push_str("</w:tc>");
        }
        docx.body.push_str("</w:tr>");
    }
    docx.body.push_str("</w:tbl>");
    docx.push_paragraph("<w:spacing w:after=\"40\"/>", "");
}

fn decode_image(uri: &str) -> Option<(&'static str, Vec<u8>)> {
    let rest = uri.strip_prefix("data:")?;
    let (meta, data) = rest.split_once(',')?;
    let mime = meta.split(';').next()?.trim().to_ascii_lowercase();
    if !meta.split(';').any(|part| part.trim().eq_ignore_ascii_case("base64")) { return None; }
    let extension = match mime.as_str() {
        "image/png" => "png",
        "image/jpeg" | "image/jpg" => "jpeg",
        "image/gif" => "gif",
        "image/webp" => "webp",
        "image/bmp" => "bmp",
        _ => return None,
    };
    let bytes = base64::engine::general_purpose::STANDARD.decode(data.trim()).ok()?;
    if bytes.is_empty() { return None; }
    Some((extension, bytes))
}

fn image_dimensions(bytes: &[u8], extension: &str) -> Option<(f64, f64)> {
    match extension {
        "png" => {
            if bytes.len() >= 24 && bytes.starts_with(&[0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A]) {
                let width = u32::from_be_bytes(bytes[16..20].try_into().ok()?);
                let height = u32::from_be_bytes(bytes[20..24].try_into().ok()?);
                if width > 0 && height > 0 { return Some((width as f64, height as f64)); }
            }
            None
        }
        "gif" => {
            if bytes.len() >= 10 && (bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a")) {
                let width = u16::from_le_bytes(bytes[6..8].try_into().ok()?);
                let height = u16::from_le_bytes(bytes[8..10].try_into().ok()?);
                if width > 0 && height > 0 { return Some((width as f64, height as f64)); }
            }
            None
        }
        "jpeg" => {
            if bytes.len() < 4 || bytes[0] != 0xFF || bytes[1] != 0xD8 { return None; }
            let mut offset = 2_usize;
            while offset + 4 <= bytes.len() {
                if bytes[offset] != 0xFF { offset += 1; continue; }
                let mut marker = bytes[offset + 1];
                while marker == 0xFF && offset + 2 < bytes.len() { offset += 1; marker = bytes[offset + 1]; }
                if marker == 0xD8 || marker == 0x01 || (0xD0..=0xD7).contains(&marker) { offset += 2; continue; }
                if marker == 0xD9 || marker == 0xDA { break; }
                let length = u16::from_be_bytes(bytes[offset + 2..offset + 4].try_into().ok()?) as usize;
                if length < 2 { break; }
                let is_sof = matches!(marker, 0xC0 | 0xC1 | 0xC2 | 0xC3 | 0xC5 | 0xC6 | 0xC7 | 0xC9 | 0xCA | 0xCB | 0xCD | 0xCE | 0xCF);
                if is_sof && offset + 9 <= bytes.len() {
                    let height = u16::from_be_bytes(bytes[offset + 5..offset + 7].try_into().ok()?) as f64;
                    let width = u16::from_be_bytes(bytes[offset + 7..offset + 9].try_into().ok()?) as f64;
                    if width > 0.0 && height > 0.0 { return Some((width, height)); }
                }
                offset = offset.checked_add(2 + length)?;
            }
            None
        }
        "webp" => {
            if bytes.len() < 30 || &bytes[0..4] != b"RIFF" || &bytes[8..12] != b"WEBP" { return None; }
            let chunk = &bytes[12..16];
            if chunk == b"VP8X" {
                let width = 1 + (u32::from(bytes[24]) | (u32::from(bytes[25]) << 8) | (u32::from(bytes[26]) << 16));
                let height = 1 + (u32::from(bytes[27]) | (u32::from(bytes[28]) << 8) | (u32::from(bytes[29]) << 16));
                if width > 0 && height > 0 { return Some((width as f64, height as f64)); }
            } else if chunk == b"VP8 " && bytes.len() >= 30 && bytes[23] == 0x9D && bytes[24] == 0x01 && bytes[25] == 0x2A {
                let width = f64::from(u16::from_le_bytes([bytes[26], bytes[27]]) & 0x3FFF);
                let height = f64::from(u16::from_le_bytes([bytes[28], bytes[29]]) & 0x3FFF);
                if width > 0.0 && height > 0.0 { return Some((width, height)); }
            } else if chunk == b"VP8L" && bytes.len() >= 25 && bytes[20] == 0x2F {
                let bits = u32::from_le_bytes([bytes[21], bytes[22], bytes[23], bytes[24]]);
                let width = f64::from((bits & 0x3FFF) + 1);
                let height = f64::from(((bits >> 14) & 0x3FFF) + 1);
                if width > 0.0 && height > 0.0 { return Some((width, height)); }
            }
            None
        }
        "bmp" => {
            if bytes.len() >= 26 && &bytes[0..2] == b"BM" {
                let width = i32::from_le_bytes(bytes[18..22].try_into().ok()?).unsigned_abs() as f64;
                let height = i32::from_le_bytes(bytes[22..26].try_into().ok()?).unsigned_abs() as f64;
                if width > 0.0 && height > 0.0 { return Some((width, height)); }
            }
            None
        }
        _ => None,
    }
}

fn build_archive(docx: &Docx, document_xml: &str, title: &str) -> Result<Vec<u8>> {
    let content_types = "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><Types xmlns=\"http://schemas.openxmlformats.org/package/2006/content-types\"><Default Extension=\"rels\" ContentType=\"application/vnd.openxmlformats-package.relationships+xml\"/><Default Extension=\"xml\" ContentType=\"application/xml\"/><Default Extension=\"png\" ContentType=\"image/png\"/><Default Extension=\"jpeg\" ContentType=\"image/jpeg\"/><Default Extension=\"gif\" ContentType=\"image/gif\"/><Default Extension=\"webp\" ContentType=\"image/webp\"/><Default Extension=\"bmp\" ContentType=\"image/bmp\"/><Override PartName=\"/word/document.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml\"/><Override PartName=\"/word/styles.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml\"/><Override PartName=\"/docProps/core.xml\" ContentType=\"application/vnd.openxmlformats-package.core-properties+xml\"/><Override PartName=\"/docProps/app.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.extended-properties+xml\"/></Types>";
    let root_rels = "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"><Relationship Id=\"rId1\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument\" Target=\"word/document.xml\"/><Relationship Id=\"rId2\" Type=\"http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties\" Target=\"docProps/core.xml\"/><Relationship Id=\"rId3\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties\" Target=\"docProps/app.xml\"/></Relationships>";
    let mut document_rels = String::from(
        "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\">",
    );
    for (id, kind, target, external) in &docx.rels {
        let mode = if *external { " TargetMode=\"External\"" } else { "" };
        document_rels.push_str(&format!(
            "<Relationship Id=\"{id}\" Type=\"{kind}\" Target=\"{}\"{mode}/>",
            xml_escape(target)
        ));
    }
    document_rels.push_str("</Relationships>");
    let now = chrono::Utc::now().format("%Y-%m-%dT%H:%M:%SZ").to_string();
    let core_xml = format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><cp:coreProperties xmlns:cp=\"http://schemas.openxmlformats.org/package/2006/metadata/core-properties\" xmlns:dc=\"http://purl.org/dc/elements/1.1/\" xmlns:dcterms=\"http://purl.org/dc/terms/\" xmlns:dcmitype=\"http://purl.org/dc/dcmitype/\" xmlns:xsi=\"http://www.w3.org/2001/XMLSchema-instance\"><dc:title>{}</dc:title><dc:creator>Note Note</dc:creator><cp:lastModifiedBy>Note Note</cp:lastModifiedBy><dcterms:created xsi:type=\"dcterms:W3CDTF\">{now}</dcterms:created><dcterms:modified xsi:type=\"dcterms:W3CDTF\">{now}</dcterms:modified></cp:coreProperties>",
        xml_escape(title)
    );
    let app_xml = "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><Properties xmlns=\"http://schemas.openxmlformats.org/officeDocument/2006/extended-properties\" xmlns:vt=\"http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes\"><Application>Note Note</Application></Properties>";
    let styles_xml = STYLES_XML;

    let mut cursor = Cursor::new(Vec::new());
    {
        let mut zip = zip::ZipWriter::new(&mut cursor);
        let options = zip::write::SimpleFileOptions::default()
            .compression_method(zip::CompressionMethod::Deflated);
        {
            let mut write = |name: &str, data: &[u8]| -> Result<()> {
                zip.start_file(name, options).map_err(zip_error)?;
                zip.write_all(data).map_err(|error| Error::Message(format!("Cannot write DOCX entry {name}: {error}")))
            };
            write("[Content_Types].xml", content_types.as_bytes())?;
            write("_rels/.rels", root_rels.as_bytes())?;
            write("word/document.xml", document_xml.as_bytes())?;
            write("word/styles.xml", styles_xml.as_bytes())?;
            write("word/_rels/document.xml.rels", document_rels.as_bytes())?;
            write("docProps/core.xml", core_xml.as_bytes())?;
            write("docProps/app.xml", app_xml.as_bytes())?;
            for (name, bytes) in &docx.media {
                write(&format!("word/media/{name}"), bytes)?;
            }
        }
        zip.finish().map_err(zip_error)?;
    }
    Ok(cursor.into_inner())
}

fn zip_error(error: zip::result::ZipError) -> Error {
    Error::Message(format!("Word export packaging failed: {error}"))
}

const STYLES_XML: &str = r##"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Microsoft YaHei" w:cs="Microsoft YaHei"/><w:sz w:val="21"/><w:szCs w:val="21"/><w:color w:val="1F2329"/><w:lang w:val="en-US" w:eastAsia="zh-CN"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="360" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>
<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="240" w:after="160"/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:sz w:val="40"/><w:szCs w:val="40"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="280" w:after="100"/><w:outlineLvl w:val="1"/></w:pPr><w:rPr><w:b/><w:sz w:val="32"/><w:szCs w:val="32"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading3"><w:name w:val="heading 3"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="220" w:after="100"/><w:outlineLvl w:val="2"/></w:pPr><w:rPr><w:b/><w:sz w:val="28"/><w:szCs w:val="28"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading4"><w:name w:val="heading 4"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="160" w:after="80"/><w:outlineLvl w:val="3"/></w:pPr><w:rPr><w:b/><w:sz w:val="25"/><w:szCs w:val="25"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading5"><w:name w:val="heading 5"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="160" w:after="80"/><w:outlineLvl w:val="4"/></w:pPr><w:rPr><w:b/><w:sz w:val="23"/><w:szCs w:val="23"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading6"><w:name w:val="heading 6"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="160" w:after="80"/><w:outlineLvl w:val="5"/></w:pPr><w:rPr><w:b/><w:sz w:val="22"/><w:szCs w:val="22"/></w:rPr></w:style>
</w:styles>"##;
