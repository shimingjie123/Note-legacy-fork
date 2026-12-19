//! Tags are explicit editor marks; plain text in imported documents must not
//! surface C directives, hex literals or shell comments as tags.
use note_core::{NoteStore, Result};
use serde_json::json;

#[test]
fn plain_text_hashes_are_not_indexed_as_tags() -> Result<()> {
    let mut store = NoteStore::open(":memory:")?;
    let note = store.execute("note.create", json!({
        "text": "Embedded\n#include <stdio.h>\n#define A 1\n# 统计程序行数\nmov r1, #0x53000000\n#ghost-tag is ordinary prose"
    }))?;
    assert_eq!(note["tags"], json!([]));

    let explicit = store.execute("note.create", json!({
        "text": "Explicit tag",
        "tags": ["嵌入式/STM32"]
    }))?;
    assert_eq!(explicit["tags"], json!(["嵌入式/STM32"]));
    let listed = store.execute("tag.list", json!({}))?;
    assert_eq!(listed, json!([{"name": "嵌入式/STM32", "count": 1}]));
    Ok(())
}

#[test]
fn legacy_inferred_tags_are_cleaned_on_open() -> Result<()> {
    let directory = tempfile::tempdir().unwrap();
    let path = directory.path().join("notes.sqlite");
    let note_id;
    {
        let mut store = NoteStore::open(&path)?;
        let note = store.execute("note.create", json!({
            "text": "Note\n#include <stdio.h>\n#define A 1",
            "tags": ["工作"]
        }))?;
        note_id = note["id"].as_str().unwrap().to_owned();
        assert_eq!(note["tags"], json!(["工作"]));
    }
    {
        let connection = rusqlite::Connection::open(&path).unwrap();
        connection.execute(
            "UPDATE notes SET tags_json=?1 WHERE id=?2",
            rusqlite::params![r#"["include","define","0x0","工作"]"#, &note_id],
        ).unwrap();
        connection.execute("DELETE FROM metadata WHERE key='note.tags.explicit.v1'", []).unwrap();
    }
    let mut store = NoteStore::open(&path)?;
    let note = store.execute("note.get", json!({"id": note_id}))?;
    assert_eq!(note["tags"], json!(["工作"]));
    let listed = store.execute("tag.list", json!({}))?;
    assert_eq!(listed, json!([{"name": "工作", "count": 1}]));
    Ok(())
}