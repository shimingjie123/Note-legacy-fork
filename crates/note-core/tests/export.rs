//! Note and block-page exports produce real DOCX archives, rich HTML and non-empty text.
use note_core::{NoteStore, Result};
use base64::Engine;
use serde_json::{json, Value};
use std::io::Read;

fn docx_names(bytes: &[u8]) -> (Vec<String>, String) {
    let mut archive = zip::ZipArchive::new(std::io::Cursor::new(bytes)).expect("valid docx archive");
    let mut names = Vec::new();
    let mut document = String::new();
    for index in 0..archive.len() {
        let mut file = archive.by_index(index).unwrap();
        names.push(file.name().to_owned());
        if file.name() == "word/document.xml" {
            file.read_to_string(&mut document).unwrap();
        }
    }
    (names, document)
}

#[test]
fn note_export_supports_markdown_html_docx_and_path_writing() -> Result<()> {
    let temp = tempfile::tempdir()?;
    let mut store = NoteStore::open(":memory:")?;
    let note = store.execute("note.create", json!({"title": "导出测试", "text": "导出测试\n正文 **粗体** 内容"}))?;
    let id = note["id"].clone();

    let markdown = store.execute("note.export", json!({"id": id, "format": "markdown"}))?;
    assert!(markdown["content"].as_str().unwrap().contains("正文"));

    let html = store.execute("note.export", json!({"id": id, "format": "html"}))?;
    let html_text = html["content"].as_str().unwrap();
    assert!(html_text.contains("<!DOCTYPE html>"));
    assert!(html_text.contains("ax-export"));
    assert!(html_text.contains("导出测试"));

    let docx = store.execute("note.export", json!({"id": id, "format": "docx"}))?;
    assert_eq!(docx["mimeType"], "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
    assert_eq!(docx["isBase64"], true);
    let bytes = base64::engine::general_purpose::STANDARD.decode(docx["data"].as_str().unwrap()).unwrap();
    let (names, document) = docx_names(&bytes);
    assert!(names.contains(&"word/document.xml".to_owned()));
    assert!(document.contains("导出测试"));
    assert!(document.contains("<w:b/>"));

    let destination = temp.path().join("note.docx");
    let written = store.execute("note.export", json!({"id": id, "format": "word", "path": destination.to_string_lossy()}))?;
    assert!(written.get("data").is_none());
    let file = std::fs::read(&destination).unwrap();
    assert!(file.starts_with(b"PK"));
    Ok(())
}

#[test]
fn block_page_export_supports_markdown_html_text_and_docx() -> Result<()> {
    let temp = tempfile::tempdir()?;
    let mut store = NoteStore::open(":memory:")?;
    let page = store.execute("pages.create", json!({
        "title": "块页面导出",
        "markdown": "# 第一节\n\n- 列表项 A\n- 列表项 B\n\n正文内容\n"
    }))?;
    let id = page["id"].clone();

    let markdown = store.execute("pages.export", json!({"id": id, "format": "markdown"}))?;
    let markdown_text = markdown["content"].as_str().unwrap();
    assert!(markdown_text.contains("列表项 A"));
    assert!(markdown_text.contains("正文内容"));

    let html = store.execute("pages.export", json!({"id": id, "format": "html"}))?;
    let html_text = html["content"].as_str().unwrap();
    assert!(html_text.contains("块页面导出"));
    assert!(html_text.contains("列表项 A"));

    // Regression: text export used to read a non-existent `plainText` field and returned empty output.
    let text = store.execute("pages.export", json!({"id": id, "format": "text"}))?;
    let text_value = text["content"].as_str().unwrap();
    assert!(text_value.contains("列表项 A"));
    assert!(text_value.contains("正文内容"));

    let docx = store.execute("pages.export", json!({"id": id, "format": "docx"}))?;
    let bytes = base64::engine::general_purpose::STANDARD.decode(docx["data"].as_str().unwrap()).unwrap();
    let (names, document) = docx_names(&bytes);
    assert!(names.contains(&"word/document.xml".to_owned()));
    assert!(document.contains("块页面导出"));
    assert!(document.contains("列表项 A"));

    let destination = temp.path().join("page.docx");
    store.execute("pages.export", json!({"id": id, "format": "docx", "path": destination.to_string_lossy()}))?;
    let file = std::fs::read(&destination).unwrap();
    let (_, written_document) = docx_names(&file);
    assert!(written_document.contains("正文内容"));

    // Unknown formats fail loudly instead of returning an empty document.
    assert!(store.execute("pages.export", json!({"id": id, "format": "pdf"})).is_err());
    let _: Value = docx;
    Ok(())
}