//! Plain-text folder imports title each note by its file name (never by a
//! converter header line), keep every line of the text and collapse blank
//! page runs; legacy `SOURCE:`-titled text notes are fixed by a one-time
//! migration without touching other notes.
use note_core::Result;
use serde_json::json;

fn temp_root(tag: &str) -> std::path::PathBuf {
    let root = std::env::temp_dir().join(format!("note-text-import-{tag}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&root);
    std::fs::create_dir_all(&root).unwrap();
    root
}

const EXTRACTED: &str = "SOURCE: 各个公司面经\\嵌入式面经.pdf\r\n\r\n\r\n===== P1 =====\r\n嵌入式面经 \r\n \r\n \r\n\r\n\r\n===== P2 =====\r\n   \r\n\r\n\r\n===== P5 =====\r\n接下来是面试问题总结\r\n1, volatile 关键字的作用\r\n";

#[test]
fn text_file_import_is_titled_by_file_name_and_keeps_every_line() -> Result<()> {
    let root = temp_root("single");
    let source = root.join("各个公司面经_嵌入式面经.txt");
    std::fs::write(&source, EXTRACTED)?;
    let mut store = note_core::NoteStore::open(":memory:")?;
    let note = store.execute("note.import", json!({"path": source.to_string_lossy()}))?;
    assert_eq!(note["title"], "各个公司面经_嵌入式面经");
    let full = store.execute("note.get", json!({"id": note["id"]}))?;
    assert_eq!(full["origin"], "text");
    let plain = full["plainText"].as_str().unwrap();
    for line in ["SOURCE: 各个公司面经\\嵌入式面经.pdf", "===== P1 =====", "===== P5 =====", "接下来是面试问题总结", "1, volatile 关键字的作用"] {
        assert!(plain.contains(line), "missing line {line:?} in {plain:?}");
    }
    assert!(!plain.contains("\n\n\n"), "blank page runs collapse to one blank line: {plain:?}");
    let tree = store.execute("tree.list", json!({"projection": "sidebar"}))?;
    let row = tree.as_array().unwrap().iter().find(|row| row["id"] == note["id"]).unwrap();
    assert_eq!(row["icon"], "origin.text");
    Ok(())
}

#[test]
fn folder_import_titles_text_notes_from_their_file_names() -> Result<()> {
    let root = temp_root("folder");
    let folder = root.join("netdisk_extract");
    std::fs::create_dir_all(folder.join("子目录"))?;
    std::fs::write(folder.join("各个公司面经_嵌入式面经.txt"), EXTRACTED)?;
    std::fs::write(folder.join("子目录").join("ARM学习_-_知识整理.txt"), "H2\r\n\r\n\r\nARM 学习笔记\r\n")?;
    std::fs::write(folder.join("普通笔记.md"), "# 标题行\n\n正文")?;
    let mut store = note_core::NoteStore::open(":memory:")?;
    let summary = store.execute("note.importFolder", json!({"path": folder.to_string_lossy()}))?;
    assert_eq!(summary["notesImported"], 3);
    let notes = store.execute("note.list", json!({}))?;
    let titles: Vec<&str> = notes.as_array().unwrap().iter().map(|note| note["title"].as_str().unwrap()).collect();
    assert!(titles.contains(&"各个公司面经_嵌入式面经"), "{titles:?}");
    assert!(titles.contains(&"ARM学习_-_知识整理"), "{titles:?}");
    assert!(titles.contains(&"标题行"), "markdown keeps its heading title: {titles:?}");
    let text_note = notes.as_array().unwrap().iter().find(|note| note["title"] == "ARM学习_-_知识整理").unwrap();
    let full = store.execute("note.get", json!({"id": text_note["id"]}))?;
    assert_eq!(full["origin"], "text");
    let plain = full["plainText"].as_str().unwrap();
    assert!(plain.contains("H2") && plain.contains("ARM 学习笔记"), "{plain:?}");
    Ok(())
}

#[test]
fn legacy_source_titled_text_notes_are_retitled_once_without_losing_content() -> Result<()> {
    let root = temp_root("migrate");
    let path = root.join("notes.sqlite");
    let (legacy_id, native_id, markdown_id, legacy_updated_at) = {
        let mut store = note_core::NoteStore::open(&path)?;
        let legacy = store.execute("note.import", json!({
            "content": "SOURCE: 各个公司面经\\嵌入式面经.pdf\n\n\n\n===== P1 =====\n嵌入式面经\n\n\n\n\n===== P5 =====\n接下来是面试问题总结",
            "format": "text",
        }))?;
        let native = store.execute("note.create", json!({"text": "SOURCE: 手写的引用.pdf\n正文"}))?;
        let markdown = store.execute("note.import", json!({"content": "# SOURCE: keep.md\n\n正文", "format": "markdown"}))?;
        (
            legacy["id"].as_str().unwrap().to_owned(),
            native["id"].as_str().unwrap().to_owned(),
            markdown["id"].as_str().unwrap().to_owned(),
            legacy["updatedAt"].as_f64().unwrap(),
        )
    };
    {
        let connection = rusqlite::Connection::open(&path)?;
        connection.execute("DELETE FROM metadata WHERE key='note.source-title.v1'", [])?;
        // Simulate a long-lived database whose origin backfill already ran.
        connection.execute("INSERT OR IGNORE INTO metadata(key,value) VALUES('note.origin.backfill.v1', X'31')", [])?;
    }
    let mut store = note_core::NoteStore::open(&path)?;
    let fixed = store.execute("note.get", json!({"id": legacy_id}))?;
    assert_eq!(fixed["title"], "各个公司面经_嵌入式面经");
    assert_eq!(fixed["origin"], "text");
    assert_eq!(fixed["updatedAt"].as_f64().unwrap(), legacy_updated_at, "cleanup must not reorder recent notes");
    let plain = fixed["plainText"].as_str().unwrap();
    assert!(!plain.contains("SOURCE:"), "the header paragraph became the title: {plain:?}");
    for line in ["===== P1 =====", "嵌入式面经", "===== P5 =====", "接下来是面试问题总结"] {
        assert!(plain.contains(line), "missing {line:?} in {plain:?}");
    }
    assert!(!plain.contains("\n\n\n"), "blank runs collapse: {plain:?}");
    let native = store.execute("note.get", json!({"id": native_id}))?;
    assert_eq!(native["title"], "SOURCE: 手写的引用.pdf", "native notes keep their own title");
    let markdown = store.execute("note.get", json!({"id": markdown_id}))?;
    assert_eq!(markdown["title"], "SOURCE: keep.md", "non-text origins are untouched");
    drop(store);
    // Idempotent: a further open does not rewrite the note again.
    let mut again = note_core::NoteStore::open(&path)?;
    let second = again.execute("note.get", json!({"id": legacy_id}))?;
    assert_eq!(second["updatedAt"], fixed["updatedAt"]);
    Ok(())
}