//! Workspace relocation public behavior.
use std::fs;
use std::path::PathBuf;

use note_core::NoteStore;
use serde_json::{json, Value};
use tempfile::TempDir;

struct Fixture {
    _temp: TempDir,
    root: PathBuf,
    database: PathBuf,
}

impl Fixture {
    fn new() -> note_core::Result<Self> {
        let temp = tempfile::tempdir()?;
        let root = temp.path().canonicalize()?;
        let workspace = root.join("workspace");
        fs::create_dir(&workspace)?;
        Ok(Self { _temp: temp, root, database: workspace.join("notes.sqlite") })
    }
}

fn id_of(value: &Value) -> String {
    value["id"].as_str().expect("missing note id").to_owned()
}

#[test]
fn workspace_copy_snapshots_database_and_attachments_into_empty_folder() -> note_core::Result<()> {
    let fixture = Fixture::new()?;
    let mut store = NoteStore::open(&fixture.database)?;
    let note = store.execute("note.create", json!({"text":"Relocated\nBody text"}))?;
    let note_id = id_of(&note);
    let attachment = store.execute("attachment.import", json!({
        "noteId": note_id, "filename": "data.bin", "dataBase64": "ZGF0YQ==", "appendToDocument": true,
    }))?;
    assert!(attachment["relativePath"].as_str().is_some());
    store.execute("note.delete", json!({"id": note_id}))?;
    let trashed = store.execute("note.create", json!({"text":"Trash me"}))?;
    let trashed_id = id_of(&trashed);
    let trash_asset = store.execute("attachment.import", json!({
        "noteId": trashed_id, "filename": "trash.bin", "dataBase64": "dHJhc2g=",
    }))?;
    store.execute("note.delete", json!({"id": trashed_id}))?;

    let target = fixture.root.join("custom-workspace");
    fs::create_dir(&target)?;
    let summary = store.copy_workspace_into(&target)?;
    assert_eq!(summary["noteCount"], 2);
    assert_eq!(summary["attachmentFiles"], 2);
    assert_eq!(PathBuf::from(summary["workspacePath"].as_str().unwrap()), target);
    let copied_db = target.join("notes.sqlite");
    assert!(copied_db.is_file());
    assert!(!target.join("notes.sqlite-wal").exists());
    let relative = trash_asset["relativePath"].as_str().unwrap().trim_start_matches("Attachments/");
    assert_eq!(fs::read(target.join("Attachments").join(relative))?, b"trash");

    // The new folder opens as an owned managed workspace with full data intact.
    let mut moved = NoteStore::open_managed_custom(&copied_db)?;
    let loaded = moved.execute("note.get", json!({"id": note_id}))?;
    assert_eq!(loaded["title"], "Relocated");
    let asset = moved.execute("attachment.get", json!({"id": attachment["id"], "includeData": true}))?;
    assert_eq!(asset["dataBase64"], "ZGF0YQ==");
    // Ownership enables the normal retention path on the new copy (ordinary
    // opens report skipped=true instead).
    let expired = moved.expire_deleted_notes()?;
    assert_ne!(expired["skipped"].as_bool(), Some(true));
    drop(moved);
    // The source workspace still holds its own deleted notes untouched.
    assert_eq!(store.expire_deleted_notes()?["skipped"], true);

    // Non-empty destinations are rejected without touching existing files.
    let occupied = fixture.root.join("occupied");
    fs::create_dir(&occupied)?;
    let sentinel = occupied.join("keep.txt");
    fs::write(&sentinel, "mine")?;
    assert!(store.copy_workspace_into(&occupied).is_err());
    assert_eq!(fs::read_to_string(&sentinel)?, "mine");
    assert!(!occupied.join("notes.sqlite").exists());

    // Rejects destinations inside the live workspace.
    let nested = fixture.root.join("workspace").join("nested");
    assert!(store.copy_workspace_into(&nested).is_err());
    assert!(!nested.exists());
    Ok(())
}