//! Markdown mirror and workspace relocation public behavior.
use std::fs;
use std::path::{Path, PathBuf};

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

    fn mirror(&self, name: &str) -> PathBuf {
        let path = self.root.join(name);
        fs::create_dir_all(&path).unwrap();
        path
    }
}

fn id_of(value: &Value) -> String {
    value["id"].as_str().expect("missing note id").to_owned()
}

fn file_names(dir: &Path) -> Vec<String> {
    let mut names: Vec<String> = fs::read_dir(dir).unwrap()
        .filter_map(|entry| entry.ok())
        .filter_map(|entry| entry.file_name().into_string().ok())
        .collect();
    names.sort();
    names
}

fn short(id: &str) -> String {
    id.chars().filter(|ch| *ch != '-').take(8).collect::<String>().to_lowercase()
}

#[test]
fn markdown_mirror_tracks_create_update_rename_delete_and_uniqueness() -> note_core::Result<()> {
    let fixture = Fixture::new()?;
    let mirror = fixture.mirror("Markdown");
    let foreign = mirror.join("Foreign.md");
    fs::write(&foreign, "keep my file\n")?;
    let mut store = NoteStore::open(&fixture.database)?;

    let alpha = store.execute("note.create", json!({"text":"Alpha\nFirst body"}))?;
    let alpha_id = id_of(&alpha);
    let status = store.execute("mirror.configure", json!({"directory": mirror.to_string_lossy()}))?;
    assert_eq!(status["enabled"], true);
    assert_eq!(status["mirroredCount"], 1);
    let alpha_file = mirror.join("Alpha.md");
    let content = fs::read_to_string(&alpha_file)?;
    assert!(content.contains("Alpha"));
    assert!(content.contains("First body"));

    // A newly created note appears as its own standalone file right after the save.
    let beta = store.execute("note.create", json!({"text":"Beta\nSecond body"}))?;
    let beta_id = id_of(&beta);
    let beta_file = mirror.join("Beta.md");
    assert!(beta_file.is_file());
    assert!(fs::read_to_string(&beta_file)?.contains("Second body"));
    assert!(!fs::read_to_string(&alpha_file)?.contains("Second body"));

    // Renaming and editing the note moves its file and leaves no stale copy.
    store.execute("note.update", json!({
        "id": alpha_id,
        "title": "Alpha Renamed",
        "markdown": "# Alpha Renamed\n\nUpdated body",
    }))?;
    assert!(!alpha_file.exists());
    let renamed = mirror.join("Alpha Renamed.md");
    let updated = fs::read_to_string(&renamed)?;
    assert!(updated.contains("Updated body"));
    assert!(!updated.contains("First body"));

    // Duplicate titles receive stable id suffixes instead of clobbering each other.
    let same_one = store.execute("note.create", json!({"text":"Same\nOne"}))?;
    let same_two = store.execute("note.create", json!({"text":"Same\nTwo"}))?;
    let one_file = mirror.join(format!("Same-{}.md", short(&id_of(&same_one))));
    let two_file = mirror.join(format!("Same-{}.md", short(&id_of(&same_two))));
    assert!(one_file.is_file() && two_file.is_file());
    assert!(fs::read_to_string(&one_file)?.contains("One"));
    assert!(fs::read_to_string(&two_file)?.contains("Two"));

    // A pre-existing file that the mirror did not create is never overwritten or removed.
    let mine = store.execute("note.create", json!({"text":"Foreign\nClipped"}))?;
    let my_file = mirror.join(format!("Foreign-{}.md", short(&id_of(&mine))));
    assert_eq!(fs::read_to_string(&foreign)?, "keep my file\n");
    assert!(my_file.is_file());

    // Trashing a note removes its mirror file.
    store.execute("note.delete", json!({"id": beta_id}))?;
    assert!(!beta_file.exists());

    // Disabling the mirror removes only files it generated.
    let disabled = store.execute("mirror.configure", json!({"directory": null}))?;
    assert_eq!(disabled["enabled"], false);
    assert_eq!(file_names(&mirror), vec!["Foreign.md".to_owned()]);
    assert_eq!(fs::read_to_string(&foreign)?, "keep my file\n");
    assert!(!store.execute("mirror.status", json!({}))?["enabled"].as_bool().unwrap());
    Ok(())
}

#[test]
fn markdown_mirror_never_writes_locked_notes_and_survives_missing_directories() -> note_core::Result<()> {
    let fixture = Fixture::new()?;
    let mirror = fixture.mirror("LockedMirror");
    let mut store = NoteStore::open(&fixture.database)?;
    let password = "mirror-password-123";
    store.execute("security.setPassword", json!({"password": password}))?;
    let secret = store.execute("note.create", json!({"text":"Secret\nTop secret body"}))?;
    let secret_id = id_of(&secret);
    store.execute("note.lock", json!({"id": secret_id, "password": password}))?;

    let status = store.execute("mirror.configure", json!({"directory": mirror.to_string_lossy()}))?;
    assert_eq!(status["mirroredCount"], 0);
    assert_eq!(status["lockedCount"], 1);
    assert!(file_names(&mirror).is_empty());

    // A note locked after being mirrored has its plaintext mirror removed.
    let visible = store.execute("note.create", json!({"text":"Visible\nNormal body"}))?;
    let visible_id = id_of(&visible);
    let visible_file = mirror.join("Visible.md");
    assert!(visible_file.is_file());
    store.execute("note.lock", json!({"id": visible_id, "password": password}))?;
    assert!(!visible_file.exists());
    assert!(file_names(&mirror).is_empty());

    // Losing the target folder is reported without breaking the committed save.
    fs::remove_dir_all(&mirror)?;
    let after = store.execute("note.create", json!({"text":"After\nStill saved"}))?;
    assert_eq!(after["title"], "After");
    let status = store.execute("mirror.status", json!({}))?;
    assert_eq!(status["enabled"], true);
    Ok(())
}

#[test]
fn mirror_setting_is_device_local_and_survives_same_device_restore() -> note_core::Result<()> {
    let fixture = Fixture::new()?;
    let mirror = fixture.mirror("BackupMirror");
    let mut store = NoteStore::open(&fixture.database)?;
    store.execute("note.create", json!({"text":"Before\nOriginal body"}))?;
    store.execute("mirror.configure", json!({"directory": mirror.to_string_lossy()}))?;
    assert!(mirror.join("Before.md").is_file());

    let backups = fixture.root.join("backups");
    fs::create_dir(&backups)?;
    let created = store.execute("backup.create", json!({"path": backups.to_string_lossy()}))?;
    let bundle = created["path"].as_str().expect("backup path").to_owned();

    store.execute("note.create", json!({"text":"After\nNewer body"}))?;
    assert!(mirror.join("After.md").is_file());
    let restored = store.execute("backup.restore", json!({"path": bundle}))?;
    assert_eq!(restored["restored"], true);
    // The device keeps its mirror setting and refreshes the folder to match the restored data.
    let status = store.execute("mirror.status", json!({}))?;
    assert_eq!(status["enabled"], true);
    assert_eq!(status["mirroredCount"], 1);
    assert!(!mirror.join("After.md").exists());
    assert!(mirror.join("Before.md").is_file());
    Ok(())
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
    assert!(store.copy_workspace_into(&fixture.root.join("workspace").join("nested")).is_err());
    assert!(!fixture.root.join("workspace").join("nested").exists());
    Ok(())
}