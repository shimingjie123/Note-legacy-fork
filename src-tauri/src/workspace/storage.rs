//! User-visible storage location: show the active workspace folder and copy
//! the workspace into an empty host-picked folder, then switch to it in place.
use std::fs;
use std::path::{Path, PathBuf};

use note_core::NoteStore;
use serde::Serialize;
use serde_json::Value;
use tauri::{AppHandle, Manager, WebviewWindow};
use tauri_plugin_dialog::DialogExt;

use super::Selector;
use crate::{auth::NativeAuth, auth_service::AuthScope, events, lifecycle, note_output, routing::Store, speech::SpeechState};

const OPERATION: &str = "workspace.relocate";

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct StorageView {
    mode: String,
    database_path: String,
    workspace_path: String,
    attachments_path: String,
    can_relocate: bool,
}

fn display_path(path: &Path) -> String {
    let text = path.to_string_lossy();
    if let Some(rest) = text.strip_prefix(r"\\?\UNC\") {
        format!(r"\\{rest}")
    } else if let Some(rest) = text.strip_prefix(r"\\?\") {
        rest.to_owned()
    } else {
        text.into_owned()
    }
}

#[tauri::command]
pub(crate) fn workspace_storage_info(app: AppHandle, window: WebviewWindow) -> Result<StorageView, String> {
    if window.label() != "main" && window.label() != crate::settings_window::LABEL {
        return Err("View the storage location from Settings.".to_owned());
    }
    let selector = app.state::<Selector>();
    let store = app.state::<Store>().snapshot();
    let current = store.0.lock().map_err(|_| "The workspace store is unavailable.".to_owned())?;
    let database = current.path().to_path_buf();
    let workspace = database.parent().filter(|path| !path.as_os_str().is_empty())
        .ok_or_else(|| "The workspace folder is unavailable.".to_owned())?
        .to_path_buf();
    let attachments = workspace.join("Attachments");
    #[cfg(debug_assertions)]
    let can_relocate = selector.is_managed() && !crate::audit::is_active(&app);
    #[cfg(not(debug_assertions))]
    let can_relocate = selector.is_managed();
    Ok(StorageView {
        mode: selector.mode().to_owned(),
        database_path: display_path(&database),
        workspace_path: display_path(&workspace),
        attachments_path: display_path(&attachments),
        can_relocate,
    })
}

fn linked(meta: &fs::Metadata) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        const REPARSE_POINT: u32 = 0x0000_0400;
        meta.file_attributes() & REPARSE_POINT != 0
    }
    #[cfg(not(windows))]
    {
        meta.file_type().is_symlink()
    }
}

fn prepare_target(chosen: &Path) -> Result<PathBuf, String> {
    if !chosen.is_absolute() {
        return Err("Select an absolute folder for the workspace.".to_owned());
    }
    let meta = fs::symlink_metadata(chosen)
        .map_err(|error| format!("Cannot inspect the selected folder: {error}"))?;
    if !meta.is_dir() || linked(&meta) {
        return Err("The new workspace location must be a regular folder.".to_owned());
    }
    let target = chosen.canonicalize().map_err(|error| format!("Cannot resolve the selected folder: {error}"))?;
    if fs::read_dir(&target).map_err(|error| format!("Cannot read the selected folder: {error}"))?.next().is_some() {
        return Err("The selected folder is not empty. Choose an empty folder, or create a new folder for Note's workspace.".to_owned());
    }
    Ok(target)
}

fn cleanup_copied(target: &Path) {
    let _ = fs::remove_file(target.join("notes.sqlite"));
    for suffix in ["-wal", "-shm", "-journal"] {
        let _ = fs::remove_file(target.join(format!("notes.sqlite{suffix}")));
    }
    let _ = fs::remove_dir_all(target.join("Attachments"));
}

/// Best-effort removal of the previous workspace's app-owned data after a
/// successful relocation: the SQLite database (plus WAL/SHM/journal sidecars)
/// and its Attachments folder. Unrelated files the user placed in the folder
/// are never touched, and the folder itself is removed only when empty.
fn remove_old_workspace(database: &Path, new_workspace: &Path) -> (bool, Option<String>) {
    use std::io::ErrorKind;

    let Some(directory) = database.parent().filter(|path| !path.as_os_str().is_empty()) else {
        return (false, Some("The previous workspace folder is unavailable.".to_owned()));
    };
    let canonical_dir = match directory.canonicalize() {
        Ok(path) => path,
        Err(error) if error.kind() == ErrorKind::NotFound => return (true, None),
        Err(error) => return (false, Some(format!("Cannot inspect the previous workspace folder: {error}"))),
    };
    if canonical_dir == new_workspace || new_workspace.starts_with(&canonical_dir) {
        return (false, Some("Refused to remove a folder that contains the new workspace.".to_owned()));
    }
    let new_database = new_workspace.join("notes.sqlite");
    if database.canonicalize().ok().is_some_and(|path| path == new_database) {
        return (true, None);
    }

    let mut failures: Vec<String> = Vec::new();
    for suffix in ["", "-wal", "-shm", "-journal"] {
        let mut raw = database.as_os_str().to_os_string();
        raw.push(suffix);
        let candidate = PathBuf::from(raw);
        match fs::symlink_metadata(&candidate) {
            Ok(meta) if meta.is_file() && !linked(&meta) => {
                if let Err(error) = fs::remove_file(&candidate) {
                    failures.push(format!("{}: {error}", candidate.display()));
                }
            }
            Ok(_) => failures.push(format!("{} is not a regular file", candidate.display())),
            Err(error) if error.kind() == ErrorKind::NotFound => {}
            Err(error) => failures.push(format!("{}: {error}", candidate.display())),
        }
    }
    let attachments = canonical_dir.join("Attachments");
    match fs::symlink_metadata(&attachments) {
        Ok(meta) if meta.is_dir() && !linked(&meta) => {
            if let Err(error) = fs::remove_dir_all(&attachments) {
                failures.push(format!("{}: {error}", attachments.display()));
            }
        }
        Ok(_) => failures.push(format!("{} is not a regular folder", attachments.display())),
        Err(error) if error.kind() == ErrorKind::NotFound => {}
        Err(error) => failures.push(format!("{}: {error}", attachments.display())),
    }
    // Remove only an empty folder; the default data directory still holds the
    // workspace selection file and is therefore intentionally kept.
    let _ = fs::remove_dir(&canonical_dir);
    if failures.is_empty() {
        (true, None)
    } else {
        (false, Some(format!("Some previous workspace files could not be removed: {}", failures.join("; "))))
    }
}

fn relocate(app: &AppHandle, store: &Store, target: &Path) -> Result<Value, String> {
    let selector = app.state::<Selector>();
    let scope = app.state::<AuthScope>();
    let mut auth = scope.acquire()?;
    let mut current = store.0.lock().map_err(|_| "The workspace store is unavailable.".to_owned())?;
    store.require_current()?;
    if !selector.is_managed() {
        return Err("Changing the workspace location is unavailable with an explicit path override.".to_owned());
    }
    let mut summary = current.copy_workspace_into(target).map_err(|error| error.details().to_string())?;
    let previous_database = current.path().to_path_buf();
    let database = PathBuf::from(summary["path"].as_str()
        .ok_or_else(|| "The workspace copy did not return a database path.".to_owned())?);
    let mut next = match NoteStore::open_managed_custom(&database) {
        Ok(next) => next,
        Err(error) => {
            cleanup_copied(target);
            return Err(error.details().to_string());
        }
    };
    let next_auth = match NativeAuth::new(next.path()) {
        Ok(next_auth) => next_auth,
        Err(error) => {
            drop(next);
            cleanup_copied(target);
            return Err(error);
        }
    };
    if let Err(error) = selector.persist_custom(target) {
        drop(next);
        cleanup_copied(target);
        return Err(error);
    }
    // Last fallible step. Prior failures leave the old workspace untouched.
    app.state::<SpeechState>().cancel_all();
    next.set_host_managed_session_expiry(true);
    let attachments = next.path().parent().map(|parent| parent.join("Attachments"));
    *current = next;
    *auth = next_auth;
    store.advance_generation();
    drop(auth);

    // The new workspace is active, persisted and validated; now remove the
    // previous workspace's database and attachments. Any cleanup failure is
    // reported as a warning instead of turning the committed switch into an error.
    let (old_workspace_removed, cleanup_warning) = remove_old_workspace(&previous_database, target);
    if let Value::Object(fields) = &mut summary {
        fields.insert("oldWorkspaceRemoved".to_owned(), Value::Bool(old_workspace_removed));
        fields.insert(
            "oldWorkspacePath".to_owned(),
            Value::String(previous_database.parent().map(|path| path.to_string_lossy().into_owned()).unwrap_or_default()),
        );
        if let Some(warning) = &cleanup_warning {
            fields.insert("cleanupWarning".to_owned(), Value::String(warning.clone()));
        }
    }
    if let Some(warning) = &cleanup_warning {
        events::native_error(app, "workspace.relocate.cleanup", None, warning);
    }

    if let Some(attachments) = attachments {
        if let Err(error) = app.asset_protocol_scope().allow_directory(&attachments, true) {
            events::native_error(app, "workspace.assetScope", None, &error.to_string());
        }
    }
    if let Err(error) = note_output::reset_quick_note_owner(app) {
        events::native_error(app, "quickNote.reset", None, &error);
    }
    events::store_replaced(app, OPERATION);
    Ok(summary)
}

#[tauri::command]
pub(crate) async fn choose_workspace_location(
    app: AppHandle,
    window: WebviewWindow,
) -> Result<Option<Value>, String> {
    if window.label() != "main" && window.label() != crate::settings_window::LABEL {
        return Err("Change the storage location from Settings.".to_owned());
    }
    #[cfg(debug_assertions)]
    if crate::audit::is_active(&app) {
        return Err("Workspace relocation is disabled during native audit.".to_owned());
    }
    if !app.state::<Selector>().is_managed() {
        return Err("Restart without a database or attachment path override to change the workspace location.".to_owned());
    }
    if lifecycle::is_global_barrier_pending(&app) {
        return Err("Wait until the current workspace operation finishes.".to_owned());
    }
    let (sender, mut receiver) = tauri::async_runtime::channel(1);
    app.dialog().file()
        .set_parent(&window)
        .set_title("Choose an empty folder for Note's workspace")
        .pick_folder(move |choice| {
            let _ = sender.try_send(choice);
        });
    let choice = receiver.recv().await
        .ok_or_else(|| "The system folder picker closed unexpectedly.".to_owned())?;
    let Some(choice) = choice else { return Ok(None); };
    let chosen = choice.into_path().map_err(|error| error.to_string())?;
    let target = prepare_target(&chosen)?;
    let store = app.state::<Store>().snapshot();
    store.require_current()?;
    let permit = lifecycle::prepare_store_replacement(&app, window.label()).await?;
    // The worker owns the barrier even if the requesting WebView disconnects.
    tauri::async_runtime::spawn_blocking(move || {
        let summary = relocate(&app, &store, &target)?;
        events::changed(&app, OPERATION, None);
        if let Err(error) = permit.finish() {
            // Do not turn a committed relocation into a retryable command failure.
            events::native_error(&app, "workspace.barrier.finish", None, &error);
        }
        Ok(Some(summary))
    }).await.map_err(|error| format!("The workspace relocation worker failed: {error}"))?
}
#[cfg(test)]
mod tests {
    use super::{display_path, remove_old_workspace};
    use std::fs;
    use std::path::{Path, PathBuf};

    #[test]
    fn storage_display_path_hides_windows_extended_prefix() {
        assert_eq!(display_path(Path::new(r"\\?\D:\Data\Note笔记数据")), r"D:\Data\Note笔记数据");
        assert_eq!(display_path(Path::new(r"\\?\UNC\server\share\notes")), r"\\server\share\notes");
        assert_eq!(display_path(Path::new(r"D:\Data\Note笔记数据")), r"D:\Data\Note笔记数据");
    }

    fn temp_dir(name: &str) -> PathBuf {
        let dir = tempfile::tempdir().unwrap().keep();
        let dir = dir.canonicalize().unwrap();
        if !name.is_empty() {
            let nested = dir.join(name);
            fs::create_dir(&nested).unwrap();
            return nested;
        }
        dir
    }

    #[test]
    fn relocation_cleanup_removes_app_data_and_keeps_unrelated_files() {
        let old = temp_dir("old");
        let new = temp_dir("new");
        let database = old.join("notes.sqlite");
        fs::write(&database, b"db").unwrap();
        fs::write(old.join("notes.sqlite-wal"), b"wal").unwrap();
        fs::write(old.join("notes.sqlite-shm"), b"shm").unwrap();
        fs::write(old.join("notes.sqlite-journal"), b"journal").unwrap();
        fs::create_dir(old.join("Attachments")).unwrap();
        fs::write(old.join("Attachments").join("file.bin"), b"data").unwrap();
        fs::write(old.join("keep.txt"), b"mine").unwrap();

        let (removed, warning) = remove_old_workspace(&database, &new);
        assert!(removed, "cleanup should succeed: {warning:?}");
        assert!(warning.is_none());
        assert!(!database.exists());
        assert!(!old.join("notes.sqlite-wal").exists());
        assert!(!old.join("notes.sqlite-shm").exists());
        assert!(!old.join("notes.sqlite-journal").exists());
        assert!(!old.join("Attachments").exists());
        assert_eq!(fs::read(old.join("keep.txt")).unwrap(), b"mine");
        assert!(old.is_dir(), "non-empty old folder must be preserved");
    }

    #[test]
    fn relocation_cleanup_removes_empty_workspace_folder_but_keeps_selector_files() {
        let old = temp_dir("old");
        let new = temp_dir("new");
        let database = old.join("notes.sqlite");
        fs::write(&database, b"db").unwrap();
        fs::create_dir(old.join("Attachments")).unwrap();
        fs::write(old.join("Attachments").join("file.bin"), b"data").unwrap();

        let (removed, warning) = remove_old_workspace(&database, &new);
        assert!(removed, "{warning:?}");
        assert!(!old.exists(), "empty custom workspace folder should be removed");

        // Default data directory keeps the workspace selection file alongside its database.
        let default_dir = temp_dir("default");
        let default_db = default_dir.join("notes.sqlite");
        fs::write(&default_db, b"db").unwrap();
        fs::write(default_dir.join("workspace-selection-v2"), b"{}").unwrap();
        let (removed, warning) = remove_old_workspace(&default_db, &new);
        assert!(removed, "{warning:?}");
        assert!(!default_db.exists());
        assert!(default_dir.join("workspace-selection-v2").is_file());
    }

    #[test]
    fn relocation_cleanup_refuses_to_delete_a_folder_containing_the_new_workspace() {
        let old = temp_dir("old");
        let new = old.join("nested-new");
        fs::create_dir(&new).unwrap();
        let database = old.join("notes.sqlite");
        fs::write(&database, b"db").unwrap();
        fs::create_dir(old.join("Attachments")).unwrap();
        fs::write(old.join("Attachments").join("keep.bin"), b"data").unwrap();

        let (removed, warning) = remove_old_workspace(&database, &new);
        assert!(!removed);
        assert!(warning.is_some());
        assert!(database.is_file());
        assert!(old.join("Attachments").join("keep.bin").is_file());
    }
}
