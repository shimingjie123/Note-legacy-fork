//! The import-artifact cleanup strips `[00000]` anchors, raw Markdown heading
//! markers and BOMs from stored notes/pages exactly once, keeps search data in
//! sync and leaves ordinary content untouched.
use note_core::{NoteStore, Result};
use rusqlite::{params, Connection};
use serde_json::{json, Value};
use uuid::Uuid;

fn new_id() -> String { Uuid::new_v4().to_string().to_uppercase() }

fn run(run_id: &str, text: &str) -> Value {
    json!({"id": run_id, "text": text, "isBold": false, "isItalic": false, "isUnderline": false,
           "isStrikethrough": false, "isInlineCode": false, "fontSizeDelta": 0})
}

fn paragraph(style: &str, runs: Vec<Value>) -> Value {
    json!({"id": new_id(), "style": style, "isChecked": false, "indentLevel": 0, "isCollapsed": false,
           "alignment": "leading", "runs": runs})
}

fn artifact_document() -> Value {
    json!({"schemaVersion": 1, "segments": [{"richText": {"id": new_id(), "paragraphs": [
        paragraph("title", vec![run(&new_id(), "[00000] ### 写在最前面：这份资料怎么用")]),
        paragraph("body", vec![run(&new_id(), "[00001] 版本：2026-11-09 首版")]),
        paragraph("body", vec![run(&new_id(), "[00002] ### 1. 先建立一张地图")]),
        paragraph("body", vec![run(&new_id(), "[00003] #    │ ASCII 图保留原样")]),
        paragraph("body", vec![run(&new_id(), "# 示例：这一行是注释，解释这条命令在干什么")]),
        paragraph("monostyled", vec![run(&new_id(), "# 验证：/proc 占多少磁盘？\ndf -h /proc")]),
        paragraph("body", vec![run(&new_id(), "普通正文保持不动")]),
    ]}}]})
}

fn paragraph_texts(raw: &Value) -> Vec<String> {
    raw["segments"][0]["richText"]["paragraphs"]
        .as_array()
        .unwrap()
        .iter()
        .map(|paragraph| {
            paragraph["runs"]
                .as_array()
                .unwrap()
                .iter()
                .filter_map(|run| run["text"].as_str())
                .collect::<String>()
        })
        .collect()
}

#[test]
fn cleanup_strips_import_artifacts_once_and_keeps_search_in_sync() -> Result<()> {
    let temp = tempfile::tempdir()?;
    let path = temp.path().join("artifacts.sqlite");
    let (note_id, page_id, updated_at) = {
        let mut store = NoteStore::open(&path)?;
        let note = store.execute("note.create", json!({"text": "初始标题"}))?;
        let note_id = note["id"].as_str().unwrap().to_owned();
        let page_id = new_id();
        let db = Connection::open(store.path())?;
        // Write legacy artifact-filled rows exactly as the old import produced them.
        db.execute(
            "UPDATE notes SET title=?1, plain_text=?2, snippet=?3, document_json=?4, updated_at=?5 WHERE id=?6",
            params![
                "[00000] ### 写在最前面：这份资料怎么用",
                "[00000] ### 写在最前面：这份资料怎么用\n[00001] 版本：2026-11-09 首版",
                "[00001] 版本：2026-11-09 首版",
                serde_json::to_vec(&artifact_document())?,
                1700000000.0_f64,
                note_id,
            ],
        )?;
        db.execute(
            "UPDATE notes SET updated_at=1700000000.0 WHERE id=?1", [&note_id],
        )?;
        db.execute(
            "INSERT INTO block_pages(id,title,blocks_json,created_at,updated_at) VALUES(?1,?2,'[]',1,1)",
            params![page_id, "\u{feff}# 嵌入式面试通关宝典 · 总纲"],
        )?;
        (note_id, page_id, 1700000000.0_f64)
    };

    // Re-opening runs the one-time migration.
    let store = NoteStore::open(&path)?;
    let db = Connection::open(store.path())?;
    let (title, plain, snippet, document_json, note_updated): (String, String, String, Vec<u8>, f64) = db.query_row(
        "SELECT title, plain_text, snippet, document_json, updated_at FROM notes WHERE id=?1",
        [&note_id],
        |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?, row.get(4)?)),
    )?;
    assert_eq!(title, "写在最前面：这份资料怎么用");
    assert!(!plain.contains("[0000"));
    assert!(plain.contains("版本：2026-11-09 首版"));
    assert!(!plain.contains("###"));
    assert!(!snippet.contains("[0000"));
    let document: Value = serde_json::from_slice(&document_json)?;
    assert_eq!(paragraph_texts(&document), vec![
        "写在最前面：这份资料怎么用",
        "版本：2026-11-09 首版",
        "1. 先建立一张地图",
        "#    │ ASCII 图保留原样",
        "# 示例：这一行是注释，解释这条命令在干什么",
        "# 验证：/proc 占多少磁盘？\ndf -h /proc",
        "普通正文保持不动",
    ]);
    assert!((note_updated - updated_at).abs() < f64::EPSILON, "recent order must be preserved");

    let page_title: String = db.query_row("SELECT title FROM block_pages WHERE id=?1", [&page_id], |row| row.get(0))?;
    assert_eq!(page_title, "嵌入式面试通关宝典 · 总纲");

    // Search mirror follows the cleaned text.
    let fts_title: String = db.query_row("SELECT title FROM notes_fts WHERE note_id=?1", [&note_id], |row| row.get(0))?;
    assert_eq!(fts_title, "写在最前面：这份资料怎么用");
    drop(db);

    // A second open must not touch anything again (marker recorded).
    let store = NoteStore::open(&path)?;
    let db = Connection::open(store.path())?;
    let title_again: String = db.query_row("SELECT title FROM notes WHERE id=?1", [&note_id], |row| row.get(0))?;
    assert_eq!(title_again, "写在最前面：这份资料怎么用");
    Ok(())
}