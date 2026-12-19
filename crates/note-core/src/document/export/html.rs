use super::{callout_palette, safe_href, Align, ExportBlock, ExportDocument, ExportRun};
use crate::search::escape_html;

pub(crate) fn render(document: &ExportDocument) -> String {
    let mut body = String::new();
    for block in &document.blocks {
        render_block(block, &mut body);
    }
    format!(
        "<!DOCTYPE html><html lang=\"zh-CN\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width, initial-scale=1\"><title>{}</title><style>{STYLE}</style></head><body><main class=\"ax-export\">{body}</main></body></html>",
        escape_html(&document.title)
    )
}

fn indent_style(indent: u8) -> String {
    if indent == 0 { String::new() } else { format!(" style=\"margin-left:{}px\"", u32::from(indent) * 24) }
}

fn render_blocks_inline(runs: &[ExportRun]) -> String {
    let mut output = String::new();
    for run in runs {
        if run.text.is_empty() { continue; }
        let mut text = escape_html(&run.text).replace('\n', "<br>");
        if run.superscript { text = format!("<sup>{text}</sup>"); }
        if run.subscript { text = format!("<sub>{text}</sub>"); }
        if run.inline_code { text = format!("<code>{text}</code>"); }
        if run.strike { text = format!("<s>{text}</s>"); }
        if run.underline { text = format!("<u>{text}</u>"); }
        if run.italic { text = format!("<em>{text}</em>"); }
        if run.bold { text = format!("<strong>{text}</strong>"); }
        let mut style = String::new();
        if let Some(highlight) = &run.highlight {
            style.push_str(&format!("background:#{highlight};padding:0 2px;border-radius:2px;"));
        }
        if let Some(color) = &run.color {
            style.push_str(&format!("color:#{color};"));
        }
        if !style.is_empty() {
            text = format!("<span style=\"{style}\">{text}</span>");
        }
        if let Some(url) = run.link.as_deref().and_then(|url| safe_href(url).safe().map(str::to_owned)) {
            text = format!("<a href=\"{}\" target=\"_blank\" rel=\"noopener noreferrer\">{text}</a>", escape_html(&url));
        }
        output.push_str(&text);
    }
    output
}

fn render_block(block: &ExportBlock, out: &mut String) {
    match block {
        ExportBlock::Heading { level, runs } => {
            let level = (*level).clamp(1, 6);
            out.push_str(&format!("<h{level}>{}</h{level}>", render_blocks_inline(runs)));
        }
        ExportBlock::Paragraph { runs, indent, align, quote } => {
            let align_style = match align {
                Align::Left => "",
                Align::Center => "text-align:center;",
                Align::Right => "text-align:right;",
            };
            let margin = if *indent == 0 { String::new() } else { format!("margin-left:{}px;", u32::from(*indent) * 24) };
            let content = if runs.is_empty() { "<br>".to_owned() } else { render_blocks_inline(runs) };
            if *quote {
                out.push_str(&format!("<blockquote style=\"{margin}\"><p style=\"{align_style}\">{content}</p></blockquote>"));
            } else if !margin.is_empty() || !align_style.is_empty() {
                out.push_str(&format!("<p style=\"{margin}{align_style}\">{content}</p>"));
            } else {
                out.push_str(&format!("<p>{content}</p>"));
            }
        }
        ExportBlock::Checklist { checked, runs, indent } => {
            let symbol = if *checked { "☑" } else { "☐" };
            let class = if *checked { "ax-check is-checked" } else { "ax-check" };
            out.push_str(&format!(
                "<div class=\"{class}\"{}><span class=\"ax-marker\">{symbol}</span><span class=\"ax-line\">{}</span></div>",
                indent_style(*indent), render_blocks_inline(runs)
            ));
        }
        ExportBlock::Bullet { runs, indent } => {
            out.push_str(&format!(
                "<div class=\"ax-list\"{}><span class=\"ax-marker\">•</span><span class=\"ax-line\">{}</span></div>",
                indent_style(*indent), render_blocks_inline(runs)
            ));
        }
        ExportBlock::Numbered { marker, runs, indent } => {
            out.push_str(&format!(
                "<div class=\"ax-list\"{}><span class=\"ax-marker\">{}</span><span class=\"ax-line\">{}</span></div>",
                indent_style(*indent), escape_html(marker), render_blocks_inline(runs)
            ));
        }
        ExportBlock::Callout { icon, tone, runs, indent } => {
            let (background, border) = callout_palette(tone);
            out.push_str(&format!(
                "<div class=\"ax-callout\"{} style=\"background:#{background};border-left-color:#{border}\"><span class=\"ax-callout-icon\">{}</span><div class=\"ax-callout-body\">{}</div></div>",
                indent_style(*indent), escape_html(icon), render_blocks_inline(runs)
            ));
        }
        ExportBlock::Properties { entries } => {
            out.push_str("<table class=\"ax-properties\"><tbody>");
            for (key, value) in entries {
                out.push_str(&format!(
                    "<tr><th>{}</th><td>{}</td></tr>",
                    escape_html(key), escape_html(value).replace('\n', "<br>")
                ));
            }
            out.push_str("</tbody></table>");
        }
        ExportBlock::Code { language, text } => {
            let language = language.trim();
            let class = if language.is_empty() { String::new() } else { format!(" class=\"language-{}\"", escape_html(language)) };
            out.push_str(&format!("<pre class=\"ax-code\"><code{class}>{}</code></pre>", escape_html(text)));
        }
        ExportBlock::Table { header, rows } => {
            if rows.is_empty() { return; }
            let columns = rows.iter().map(Vec::len).max().unwrap_or(0).max(1);
            out.push_str("<div class=\"ax-table-wrap\"><table class=\"ax-table\">");
            let mut start = 0;
            if *header {
                if let Some(first) = rows.first() {
                    out.push_str("<thead><tr>");
                    for index in 0..columns {
                        let cell = first.get(index).map(String::as_str).unwrap_or("");
                        out.push_str(&format!("<th>{}</th>", escape_html(cell).replace('\n', "<br>")));
                    }
                    out.push_str("</tr></thead>");
                    start = 1;
                }
            }
            out.push_str("<tbody>");
            for row in &rows[start..] {
                out.push_str("<tr>");
                for index in 0..columns {
                    let cell = row.get(index).map(String::as_str).unwrap_or("");
                    out.push_str(&format!("<td>{}</td>", escape_html(cell).replace('\n', "<br>")));
                }
                out.push_str("</tr>");
            }
            out.push_str("</tbody></table></div>");
        }
        ExportBlock::Image { data_uri, alt, width_px } => {
            let width = width_px.filter(|value| value.is_finite() && *value >= 40.0)
                .map(|value| format!(" style=\"width:{}px;max-width:100%;height:auto\"", value.round() as i64))
                .unwrap_or_default();
            out.push_str(&format!(
                "<figure class=\"ax-figure\"><img src=\"{}\" alt=\"{}\"{}>",
                escape_html(data_uri), escape_html(alt), width
            ));
            if !alt.trim().is_empty() {
                out.push_str(&format!("<figcaption>{}</figcaption>", escape_html(alt)));
            }
            out.push_str("</figure>");
        }
        ExportBlock::Divider => out.push_str("<hr>"),
        ExportBlock::Equation { expression } => {
            out.push_str(&format!("<div class=\"ax-equation\">{}</div>", escape_html(expression)));
        }
        ExportBlock::Bookmark { url, title, description } => {
            let href = safe_href(url).safe().map(str::to_owned);
            let title_html = match &href {
                Some(href) => format!("<a href=\"{}\" target=\"_blank\" rel=\"noopener noreferrer\">{}</a>", escape_html(href), escape_html(title)),
                None => escape_html(title),
            };
            let description = description.as_ref()
                .map(|text| format!("<div class=\"ax-bookmark-desc\">{}</div>", escape_html(text)))
                .unwrap_or_default();
            out.push_str(&format!(
                "<div class=\"ax-bookmark\"><div class=\"ax-bookmark-title\">{title_html}</div><div class=\"ax-bookmark-url\">{}</div>{description}</div>",
                escape_html(url)
            ));
        }
        ExportBlock::Note { text, link } => {
            let content = match link.as_deref().and_then(|url| safe_href(url).safe().map(str::to_owned)) {
                Some(href) => format!("<a href=\"{}\" target=\"_blank\" rel=\"noopener noreferrer\">{}</a>", escape_html(&href), escape_html(text)),
                None => escape_html(text),
            };
            out.push_str(&format!("<p class=\"ax-note\">{content}</p>"));
        }
    }
}

const STYLE: &str = r#"
:root{--ink:#1f2329;--muted:#646a73;--line:#dee0e3;--soft:#f5f6f7;--accent:#3370ff}
*{box-sizing:border-box}
html{background:#fff;-webkit-text-size-adjust:100%}
body{margin:0;background:#fff;color:var(--ink);font-family:"PingFang SC","Microsoft YaHei","Segoe UI",system-ui,-apple-system,sans-serif;font-size:15px;line-height:1.75;word-wrap:break-word}
.ax-export{max-width:860px;margin:0 auto;padding:48px 40px 72px}
h1,h2,h3,h4,h5,h6{margin:1.2em 0 .55em;line-height:1.35;font-weight:600;color:#1f2329;break-after:avoid;page-break-after:avoid}
h1{font-size:28px;margin-top:0;font-weight:700}
h2{font-size:22px;padding-bottom:6px;border-bottom:1px solid var(--line)}
h3{font-size:18px}
h4{font-size:16px}
h5{font-size:15px}
h6{font-size:14px;color:var(--muted)}
p{margin:.55em 0}
a{color:var(--accent);text-decoration:none;border-bottom:1px solid rgba(51,112,255,.35)}
strong{font-weight:600}
code{font-family:"SFMono-Regular",Consolas,"Cascadia Mono",Menlo,monospace;font-size:.92em;background:var(--soft);border-radius:4px;padding:1px 5px}
.ax-code{margin:12px 0;padding:12px 14px;background:#f5f6f7;border:1px solid #e4e6e9;border-radius:8px;white-space:pre-wrap;overflow-wrap:anywhere;break-inside:avoid;page-break-inside:avoid}
.ax-code code{background:transparent;padding:0;font-size:13px;line-height:1.65;color:#1f2329}
.ax-list,.ax-check{display:flex;align-items:flex-start;gap:6px;margin:.28em 0;padding-left:8px}
.ax-marker{flex:0 0 auto;min-width:16px;color:var(--muted);font-weight:500;text-align:center}
.ax-list .ax-marker{align-self:flex-start}
.ax-line{flex:1 1 auto;min-width:0}
.ax-check .ax-marker{color:#3370ff;font-size:15px}
.ax-check.is-checked .ax-line{color:var(--muted);text-decoration:line-through}
blockquote{margin:10px 0;padding:2px 0 2px 14px;border-left:3px solid #d0d3d6;color:#4e5969;background:#fafbfc}
blockquote p{margin:.35em 0}
.ax-callout{display:flex;gap:10px;margin:12px 0;padding:12px 14px;border-left:3px solid #3370ff;border-radius:6px;break-inside:avoid;page-break-inside:avoid}
.ax-callout-icon{flex:0 0 auto;font-size:16px;line-height:1.6}
.ax-callout-body{flex:1 1 auto;min-width:0}
.ax-properties{margin:10px 0 18px;border-collapse:collapse;width:100%;font-size:13.5px}
.ax-properties th{width:140px;text-align:left;font-weight:500;color:var(--muted);padding:5px 10px 5px 0;vertical-align:top;white-space:nowrap}
.ax-properties td{padding:5px 0;color:#1f2329}
.ax-table-wrap{margin:14px 0;overflow-x:auto}
.ax-table{border-collapse:collapse;width:100%;font-size:14px;line-height:1.6}
.ax-table th,.ax-table td{border:1px solid #dee0e3;padding:8px 10px;text-align:left;vertical-align:top}
.ax-table th{background:#f5f6f7;font-weight:600}
.ax-table tr{break-inside:avoid;page-break-inside:avoid}
.ax-figure{margin:16px 0;text-align:center;break-inside:avoid;page-break-inside:avoid}
.ax-figure img{display:inline-block;max-width:100%;height:auto;border-radius:6px}
.ax-figure figcaption{margin-top:6px;font-size:12.5px;color:var(--muted)}
hr{border:none;border-top:1px solid var(--line);margin:20px 0}
.ax-equation{margin:14px 0;padding:10px 14px;text-align:center;font-family:"Cambria Math","Times New Roman",serif;font-style:italic;font-size:16px;color:#1f2329;background:#fafbfc;border-radius:6px;white-space:pre-wrap}
.ax-bookmark{margin:12px 0;padding:10px 12px;border:1px solid var(--line);border-radius:8px;background:#fafbfc;break-inside:avoid;page-break-inside:avoid}
.ax-bookmark-title{font-weight:600}
.ax-bookmark-url{margin-top:2px;font-size:12.5px;color:var(--muted);word-break:break-all}
.ax-bookmark-desc{margin-top:4px;font-size:13px;color:#4e5969}
.ax-note{margin:.5em 0;color:var(--muted);font-size:14px}
@media print{
@page{size:A4;margin:0}
html,body{background:#fff}
body{font-size:11.5pt;line-height:1.7}
.ax-export{max-width:none;margin:0;padding:0}
a{color:#3370ff}
.ax-table-wrap{overflow:visible}
.ax-figure img{max-width:100%!important}
pre,blockquote,.ax-callout,.ax-properties,.ax-bookmark,.ax-table tr{break-inside:avoid;page-break-inside:avoid}
h1,h2,h3,h4,h5,h6{break-after:avoid;page-break-after:avoid}
}
"#;