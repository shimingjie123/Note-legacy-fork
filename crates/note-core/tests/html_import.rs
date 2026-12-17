//! HTML imports keep document structure (headings, lists, tables, code, inline
//! formatting) and inline `data:` images become real image attachments.
use note_core::{NoteStore, Result};
use base64::Engine;
use serde_json::{json, Value};

fn inline_image_base64(len: usize) -> String {
    // A deterministic payload large enough to pass the spacer-image filter.
    let mut bytes = vec![0x89, b'P', b'N', b'G', 0x0d, 0x0a, 0x1a, 0x0a];
    bytes.extend((0..len.max(200)).map(|index| (index % 251) as u8));
    base64::engine::general_purpose::STANDARD.encode(bytes)
}

fn sample_html(image: &str) -> String {
    format!(
        r##"<!DOCTYPE html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>页面标题</title>
<style>body {{ font-family: sans-serif; }} .hidden {{ display:none }}</style>
<script>var ignored = "脚本不应导入";</script>
</head>
<body>
<header class="hero"><h1>FreeRTOS 入门详解</h1><div class="subtitle">零基础 · 图解 · 面试</div></header>
<nav class="toc"><a href="#s1">任务调度</a></nav>
<main>
<h2 id="s1">任务调度</h2>
<p>FreeRTOS 的调度器是 <strong>抢占式</strong> 的，也支持 <em>时间片</em> 轮转，配置项为 <code>configUSE_PREEMPTION</code>。</p>
<p>参考资料见 <a href="https://www.freertos.org">官网</a>，<br>下一行继续。</p>
<ul>
  <li>就绪列表</li>
  <li>阻塞列表
    <ul><li>延时任务</li></ul>
  </li>
  <li><input type="checkbox" checked disabled> 已掌握优先级继承</li>
  <li><input type="checkbox" disabled> 还没看事件组</li>
</ul>
<h3>API 速查</h3>
<ol><li>xTaskCreate</li><li>vTaskDelay</li></ol>
<table>
  <thead><tr><th>API</th><th>作用</th></tr></thead>
  <tbody>
    <tr><td>xTaskCreate</td><td>创建任务</td></tr>
    <tr><td>vTaskDelete</td><td>删除任务</td></tr>
  </tbody>
</table>
<pre><code class="language-c">void app_main(void) {{
    xTaskCreate(task, "demo", 1024, NULL, 5, NULL);
}}</code></pre>
<blockquote><p>优先级数值越大，优先级越高。</p></blockquote>
<figure><img src="data:image/png;base64,{image}" alt="任务状态图"><figcaption>图 1 任务状态迁移</figcaption></figure>
<hr>
<p>尾部段落 <mark>重点</mark> 与 <s>废弃</s>。</p>
<div class="hidden" style="display: none">隐藏内容不应出现</div>
<div hidden>hidden 属性内容不应出现</div>
</main>
<footer><p>© 2026</p></footer>
</body></html>"##
    )
}

#[test]
fn html_import_preserves_structure_and_inline_images() -> Result<()> {
    let root = std::env::temp_dir().join(format!("note-html-import-{}", std::process::id()));
    std::fs::create_dir_all(&root)?;
    let mut store = NoteStore::open(root.join("notes.sqlite"))?;
    let html = sample_html(&inline_image_base64(300));
    let note = store.execute("note.import", json!({"content": html, "format": "html"}))?;
    assert_eq!(note["title"], "FreeRTOS 入门详解");
    let id = note["id"].as_str().unwrap().to_owned();
    let document = store.execute("note.get", json!({"id": id}))?["document"].clone();
    let segments = document["segments"].as_array().unwrap();

    let mut styles: Vec<(String, String)> = Vec::new();
    let mut table_rows: Option<Vec<Vec<String>>> = None;
    let mut dividers = 0_usize;
    let mut attachments = Vec::new();
    for segment in segments {
        if let Some(paragraphs) = segment["richText"]["paragraphs"].as_array() {
            for paragraph in paragraphs {
                let text: String = paragraph["runs"].as_array().unwrap().iter().map(|run| run["text"].as_str().unwrap()).collect();
                styles.push((paragraph["style"].as_str().unwrap().to_owned(), text));
            }
        } else if let Some(table) = segment.get("table") {
            let rows = table["data"]["rows"].as_array().unwrap().iter()
                .map(|row| row.as_array().unwrap().iter().map(|cell| cell.as_str().unwrap().to_owned()).collect())
                .collect();
            assert_eq!(table["data"]["hasHeaderRow"], true);
            table_rows = Some(rows);
        } else if segment.get("divider").is_some() {
            dividers += 1;
        } else if let Some(attachment) = segment.get("attachment") {
            attachments.push(attachment["attachmentId"].as_str().unwrap().to_owned());
        }
    }

    let find = |style: &str, needle: &str| styles.iter().any(|(item_style, text)| item_style == style && text.contains(needle));
    assert!(find("title", "FreeRTOS 入门详解"), "h1 becomes the note title: {styles:?}");
    assert!(find("body", "零基础 · 图解 · 面试"), "subtitle div becomes a paragraph");
    assert!(find("heading", "任务调度"));
    assert!(find("subheading", "API 速查"));
    assert!(find("body", "抢占式"), "bold inline text kept");
    assert!(find("body", "下一行继续"), "br splits paragraphs instead of dropping text");
    assert!(find("bulletList", "就绪列表"));
    assert!(find("bulletList", "延时任务"));
    assert!(find("numberedList", "xTaskCreate"));
    assert!(find("checklist", "已掌握优先级继承"));
    assert!(find("monostyled", "xTaskCreate(task"));
    assert!(find("blockQuote", "优先级数值越大"));
    assert!(find("body", "图 1 任务状态迁移"));
    assert!(find("body", "尾部段落"));
    assert!(!find("body", "脚本不应导入"));
    assert!(!find("body", "隐藏内容不应出现"));
    assert!(!find("body", "hidden 属性内容不应出现"));
    assert!(!find("body", "页面标题"));

    let table_rows = table_rows.expect("content table converted to a native table segment");
    assert_eq!(table_rows, vec![vec!["API".to_owned(), "作用".to_owned()], vec!["xTaskCreate".to_owned(), "创建任务".to_owned()], vec!["vTaskDelete".to_owned(), "删除任务".to_owned()]]);
    assert_eq!(dividers, 1);
    assert_eq!(attachments.len(), 1, "inline data: image becomes an attachment segment");
    assert!(note["hasAttachments"].as_bool().unwrap_or(false) || document["segments"].as_array().unwrap().iter().any(|s| s.get("attachment").is_some()));

    // Rich run flags: bold/italic/inline code/link/highlight/strike survive.
    let runs: Vec<&Value> = segments.iter()
        .filter_map(|segment| segment["richText"]["paragraphs"].as_array())
        .flatten()
        .flat_map(|paragraph| paragraph["runs"].as_array().unwrap().iter())
        .collect();
    assert!(runs.iter().any(|run| run["isBold"] == true && run["text"].as_str().unwrap().contains("抢占式")));
    assert!(runs.iter().any(|run| run["isItalic"] == true && run["text"].as_str().unwrap().contains("时间片")));
    assert!(runs.iter().any(|run| run["isInlineCode"] == true && run["text"].as_str().unwrap().contains("configUSE_PREEMPTION")));
    assert!(runs.iter().any(|run| run["link"]["url"]["_0"] == "https://www.freertos.org"));
    assert!(runs.iter().any(|run| run["highlight"] == "orange"));
    assert!(runs.iter().any(|run| run["isStrikethrough"] == true));
    let code: Vec<_> = segments.iter()
        .filter_map(|segment| segment["richText"]["paragraphs"].as_array())
        .flatten()
        .filter(|paragraph| paragraph["style"] == "monostyled")
        .collect();
    assert_eq!(code[0]["codeLanguage"], "c");

    // The imported image is a real image attachment owned by the note.
    let attachments_json = store.execute("attachment.list", json!({"noteId": id}))?;
    let records = attachments_json.as_array().cloned().unwrap_or_default();
    assert_eq!(records.len(), 1, "attachment record persisted: {attachments_json}");
    assert_eq!(records[0]["kind"], "image");
    assert_eq!(records[0]["mimeType"], "image/png");
    assert_eq!(records[0]["id"].as_str().unwrap(), attachments[0]);

    // Sidebar rows expose the source format so the UI can draw an HTML icon.
    let tree = store.execute("tree.list", json!({"projection": "sidebar"}))?;
    let row = tree.as_array().unwrap().iter().find(|row| row["id"] == id.as_str()).unwrap();
    assert_eq!(row["icon"], "origin.html");
    Ok(())
}

#[test]
fn markdown_and_text_imports_tag_their_origin() -> Result<()> {
    let mut store = NoteStore::open(":memory:")?;
    let md = store.execute("note.import", json!({"content": "# 标题\n\n- 条目", "format": "markdown"}))?;
    let txt = store.execute("note.import", json!({"content": "第一行\n第二行", "format": "text"}))?;
    let native = store.execute("note.create", json!({"text": "手写笔记"}))?;
    let tree = store.execute("tree.list", json!({"projection": "sidebar"}))?;
    let icon = |id: &Value| tree.as_array().unwrap().iter().find(|row| row["id"].as_str() == id.as_str()).map(|row| row["icon"].as_str().unwrap().to_owned()).unwrap();
    assert_eq!(icon(&md["id"]), "origin.markdown");
    assert_eq!(icon(&txt["id"]), "origin.text");
    assert_eq!(icon(&native["id"]), "note.text");
    Ok(())
}

#[test]
fn legacy_notes_get_a_best_effort_origin_icon_on_reopen() -> Result<()> {
    let root = std::env::temp_dir().join(format!("note-origin-backfill-{}", std::process::id()));
    std::fs::create_dir_all(&root)?;
    let path = root.join("notes.sqlite");
    let _ = std::fs::remove_file(&path);
    let plain_id = {
        let mut store = NoteStore::open(&path)?;
        let plain = store.execute("note.create", json!({"text": "旧版导入的纯文本笔记\n第二行"}))?;
        let structured = store.execute("note.create", json!({"document": {
            "schemaVersion": 1,
            "segments": [{"richText": {"id": "SEG", "paragraphs": [
                {"id": "A", "style": "title", "runs": [{"id": "R1", "text": "结构化笔记"}], "isChecked": false, "indentLevel": 0, "isCollapsed": false, "alignment": "leading"},
                {"id": "B", "style": "bulletList", "runs": [{"id": "R2", "text": "要点"}], "isChecked": false, "indentLevel": 0, "isCollapsed": false, "alignment": "leading"}
            ]}}]
        }}))?;
        let later = store.execute("note.import", json!({"content": "# 新的 Markdown\n\n正文", "format": "markdown"}))?;
        // Explicit origins recorded at import time must not be overwritten by the backfill.
        (plain["id"].as_str().unwrap().to_owned(), structured["id"].as_str().unwrap().to_owned(), later["id"].as_str().unwrap().to_owned())
    };
    let (plain_id, structured_id, later_id) = plain_id;
    {
        let connection = rusqlite::Connection::open(&path)?;
        connection.execute("DELETE FROM metadata WHERE key='note.origin.backfill.v1'", [])?;
    }
    let mut store = NoteStore::open(&path)?;
    let _ = store.execute("tree.list", json!({}))?;
    let tree = store.execute("tree.list", json!({"projection": "sidebar"}))?;
    let icon = |id: &str| tree.as_array().unwrap().iter().find(|row| row["id"] == id).map(|row| row["icon"].as_str().unwrap().to_owned()).unwrap();
    assert_eq!(icon(&plain_id), "origin.text");
    assert_eq!(icon(&structured_id), "origin.markdown");
    assert_eq!(icon(&later_id), "origin.markdown");
    Ok(())
}

#[test]
fn syntax_highlight_spans_inside_pre_and_layout_tables_are_handled() -> Result<()> {
    let mut store = NoteStore::open(":memory:")?;
    let html = r##"<html><body>
<div class="page-wrapper">
  <div class="code-card">
    <div class="code-head"><span>demo.py</span><button>复制</button></div>
    <pre><code class="language-python"><span class="kw">def</span> <span class="fn">f</span>():
    <span class="k">return</span> 1</code></pre>
  </div>
</div>
<table><tbody><tr><td><div class="card"><h3>卡片标题</h3><p>卡片正文</p></div></td></tr></tbody></table>
</body></html>"##;
    let note = store.execute("note.import", json!({"content": html, "format": "html"}))?;
    let id = note["id"].as_str().unwrap().to_owned();
    let document = store.execute("note.get", json!({"id": id}))?["document"].clone();
    let segments = document["segments"].as_array().unwrap();
    let mut saw_table = false;
    let mut styles: Vec<(String, String, Option<String>)> = Vec::new();
    for segment in segments {
        if let Some(table) = segment.get("table") {
            saw_table = true;
            let _ = table;
        }
        if let Some(paragraphs) = segment["richText"]["paragraphs"].as_array() {
            for paragraph in paragraphs {
                let text: String = paragraph["runs"].as_array().unwrap().iter().map(|run| run["text"].as_str().unwrap()).collect();
                styles.push((paragraph["style"].as_str().unwrap().to_owned(), text, paragraph["codeLanguage"].as_str().map(str::to_owned)));
            }
        }
    }
    assert!(!saw_table, "layout table must not be squashed into a data table");
    let code = styles.iter().find(|(style, _, _)| style == "monostyled").expect("pre becomes monostyled");
    assert!(code.1.contains("def f():"), "highlight spans stay inside the code block: {:?}", code.1);
    assert!(code.1.contains("    return 1"), "indentation preserved: {:?}", code.1);
    assert_eq!(code.2.as_deref(), Some("python"));
    assert!(styles.iter().any(|(style, text, _)| style == "subheading" && text == "卡片标题"));
    assert!(styles.iter().any(|(style, text, _)| style == "body" && text == "卡片正文"));
    assert!(styles.iter().any(|(_, text, _)| text == "demo.py"), "code header text kept as a paragraph");
    assert!(!styles.iter().any(|(_, text, _)| text.contains("复制")), "buttons are skipped");
    Ok(())
}

#[test]
fn html_without_heading_falls_back_to_first_paragraph_title() -> Result<()> {
    let mut store = NoteStore::open(":memory:")?;
    let note = store.execute("note.import", json!({"content": "<html><body><p>只有正文</p><p>第二段</p></body></html>", "format": "html"}))?;
    assert_eq!(note["title"], "只有正文");
    Ok(())
}
#[test]
fn inline_svg_figures_become_image_attachments_and_nav_is_skipped() -> Result<()> {
    let root = std::env::temp_dir().join(format!("note-html-svg-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&root);
    std::fs::create_dir_all(&root)?;
    let mut store = NoteStore::open(root.join("notes.sqlite"))?;
    let html = r##"<html><body><h1>图解</h1>
<nav><a href="#a">第一项</a><a href="#b">第二项</a></nav>
<figure><svg xmlns="http://www.w3.org/2000/svg" width="320" height="120" viewBox="0 0 320 120"><rect x="1" y="1" width="318" height="118" fill="#eef"/><text x="20" y="60" fill="#123">任务切换</text><script>alert(1)</script></svg><figcaption>图 1 任务切换示意</figcaption></figure>
</body></html>"##;
    let note = store.execute("note.import", json!({"content": html, "format": "html"}))?;
    let id = note["id"].as_str().unwrap().to_owned();
    let document = store.execute("note.get", json!({"id": id}))?["document"].clone();
    let segments = document["segments"].as_array().unwrap();
    assert!(segments.iter().any(|segment| segment.get("attachment").is_some()), "inline SVG becomes an attachment segment");
    let paragraph_texts: Vec<String> = segments.iter()
        .filter_map(|segment| segment["richText"]["paragraphs"].as_array())
        .flatten()
        .map(|paragraph| paragraph["runs"].as_array().unwrap().iter().map(|run| run["text"].as_str().unwrap()).collect())
        .collect();
    assert!(!paragraph_texts.iter().any(|text| text.contains("第一项")), "navigation links are skipped: {paragraph_texts:?}");
    assert!(paragraph_texts.iter().any(|text| text.contains("图 1 任务切换示意")), "figcaption is kept as a paragraph");

    let attachments_json = store.execute("attachment.list", json!({"noteId": id}))?;
    let records = attachments_json.as_array().cloned().unwrap_or_default();
    assert_eq!(records.len(), 1, "SVG attachment persisted: {attachments_json}");
    assert_eq!(records[0]["kind"], "image");
    assert_eq!(records[0]["mimeType"], "image/svg+xml");
    assert_eq!(records[0]["filename"], "图 1 任务切换示意.svg");
    let data = store.execute("attachment.get", json!({"id": records[0]["id"], "includeData": true}))?;
    let encoded = data["dataBase64"].as_str().expect("attachment bytes returned");
    let decoded = base64::engine::general_purpose::STANDARD.decode(encoded).unwrap();
    let text = String::from_utf8(decoded).unwrap();
    assert!(text.contains("xmlns=\"http://www.w3.org/2000/svg\""), "standalone SVG declares its namespace: {text}");
    assert!(text.contains("任务切换"), "SVG text content preserved: {text}");
    assert!(!text.contains("script") && !text.contains("alert"), "scripts are stripped: {text}");
    Ok(())
}

#[test]
fn html_import_records_source_path_for_browser_open() -> Result<()> {
    let root = std::env::temp_dir().join(format!("note-html-source-{}", std::process::id()));
    std::fs::create_dir_all(&root)?;
    let source = root.join("sample.html");
    std::fs::write(&source, "<html><body><h1>来源</h1><p>正文</p></body></html>")?;
    let mut store = NoteStore::open(root.join("notes.sqlite"))?;
    let note = store.execute("note.import", json!({"path": source.to_string_lossy()}))?;
    let id = note["id"].as_str().unwrap().to_owned();
    let info = store.execute("note.sourcePath", json!({"id": id}))?;
    assert_eq!(info["origin"], "html");
    assert_eq!(info["path"], source.to_string_lossy().as_ref());
    let full = store.execute("note.get", json!({"id": id}))?;
    assert_eq!(full["origin"], "html");
    Ok(())
}
