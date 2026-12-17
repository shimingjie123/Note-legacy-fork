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
        database_path: database.to_string_lossy().into_owned(),
        workspace_path: workspace.to_string_lossy().into_owned(),
        attachments_path: attachments.to_string_lossy().into_owned(),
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

fn relocate(app: &AppHandle, store: &Store, target: &Path) -> Result<Value, String> {
    let selector = app.state::<Selector>();
    let scope = app.state::<AuthScope>();
    let mut auth = scope.acquire()?;
    let mut current = store.0.lock().map_err(|_| "The workspace store is unavailable.".to_owned())?;
    store.require_current()?;
    if !selector.is_managed() {
        return Err("Changing the workspace location is unavailable with an explicit path override.".to_owned());
    }
    let summary = current.copy_workspace_into(target).map_err(|error| error.details().to_string())?;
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
    // Last fallible step. The old workspace folder stays untouched as a backup.
    app.state::<SpeechState>().cancel_all();
    next.set_host_managed_session_expiry(true);
    let attachments = next.path().parent().map(|parent| parent.join("Attachments"));
    *current = next;
    *auth = next_auth;
    store.advance_generation();
    drop(auth);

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