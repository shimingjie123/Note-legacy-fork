//! Copy a live workspace (SQLite snapshot + private Attachments) into an empty
//! folder chosen by the user so the desktop app can keep working there.
use std::fs;
use std::io::ErrorKind;
use std::path::{Component, Path, PathBuf};

use rusqlite::Connection;
use serde_json::{json, Value};

use crate::{asset_files, backups, Error, Result};

const DATABASE_FILE: &str = "notes.sqlite";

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

/// Resolve an existing prefix canonically while keeping not-yet-created leaves.
fn resolved_future(path: &Path) -> Result<PathBuf> {
    let path = if path.is_absolute() { path.to_path_buf() } else { std::env::current_dir()?.join(path) };
    if path.exists() {
        return Ok(path.canonicalize()?);
    }
    let mut current = path.as_path();
    let mut leaves = Vec::new();
    loop {
        match fs::symlink_metadata(current) {
            Ok(_) => {
                let mut resolved = current.canonicalize()?;
                for leaf in leaves.iter().rev() {
                    resolved.push(leaf);
                }
                return Ok(resolved);
            }
            Err(error) if error.kind() == ErrorKind::NotFound => {
                let Some(name) = current.file_name() else {
                    return Err(Error::Message("Invalid filesystem path".into()));
                };
                leaves.push(name.to_os_string());
                current = current.parent().ok_or_else(|| Error::Message("Invalid filesystem path".into()))?;
            }
            Err(error) => return Err(error.into()),
        }
    }
}

fn copy_tree(source: &Path, destination: &Path, files: &mut usize) -> Result<()> {
    fs::create_dir(destination)?;
    for entry in fs::read_dir(source)? {
        let entry = entry?;
        let meta = fs::symlink_metadata(entry.path())?;
        if linked(&meta) {
            return Err(Error::Message(format!(
                "Attachments contain a symbolic link that cannot be copied: {}",
                entry.path().display(),
            )));
        }
        let target = destination.join(entry.file_name());
        if meta.is_dir() {
            copy_tree(&entry.path(), &target, files)?;
        } else if meta.is_file() {
            fs::copy(entry.path(), &target)?;
            *files += 1;
        }
    }
    Ok(())
}

fn cleanup_failed_destination(destination: &Path, existed: bool) {
    if existed {
        let _ = fs::remove_file(destination.join(DATABASE_FILE));
        for suffix in ["-wal", "-shm", "-journal"] {
            let _ = fs::remove_file(destination.join(format!("{DATABASE_FILE}{suffix}")));
        }
        let _ = fs::remove_dir_all(destination.join("Attachments"));
    } else {
        let _ = fs::remove_dir_all(destination);
    }
}

pub(crate) fn copy_workspace(conn: &Connection, destination: &Path) -> Result<Value> {
    let source_path = conn.path().filter(|path| !path.is_empty() && *path != ":memory:")
        .ok_or_else(|| Error::Message("Only a persistent workspace can be relocated.".into()))?;
    let database = resolved_future(Path::new(source_path))?;
    let database_dir = database.parent().ok_or_else(|| Error::Message("The workspace database has no folder.".into()))?;

    if !destination.is_absolute() || destination.components().any(|part| matches!(part, Component::ParentDir)) {
        return Err(Error::Message("Choose an absolute folder for the new workspace location.".into()));
    }
    let destination_existed = match fs::symlink_metadata(destination) {
        Ok(meta) => {
            if linked(&meta) || !meta.is_dir() {
                return Err(Error::Message("The new workspace location must be a regular folder.".into()));
            }
            if fs::read_dir(destination)?.next().is_some() {
                return Err(Error::Message("Choose an empty folder for the new workspace location.".into()));
            }
            true
        }
        Err(error) if error.kind() == ErrorKind::NotFound => {
            fs::create_dir_all(destination)?;
            false
        }
        Err(error) => return Err(error.into()),
    };
    let destination = destination.canonicalize()?;

    let attachments = asset_files::root(conn)?;
    let attachments = resolved_future(&attachments)?;
    if let Ok(meta) = fs::symlink_metadata(&attachments) {
        if linked(&meta) || !meta.is_dir() {
            cleanup_failed_destination(&destination, destination_existed);
            return Err(Error::Message("The workspace Attachments path is not a regular folder.".into()));
        }
    }
    if destination == database_dir || destination.starts_with(database_dir) || destination == attachments || destination.starts_with(&attachments) {
        cleanup_failed_destination(&destination, destination_existed);
        return Err(Error::Message("Choose a folder outside the current workspace.".into()));
    }

    let result = (|| -> Result<Value> {
        let database_target = destination.join(DATABASE_FILE);
        backups::copy_live_database(conn, &database_target)?;
        let attachments_target = destination.join("Attachments");
        let mut attachment_files = 0usize;
        if fs::symlink_metadata(&attachments).is_ok() {
            copy_tree(&attachments, &attachments_target, &mut attachment_files)?;
        }
        backups::validate_attachment_references(conn, &attachments_target)?;
        let note_count: i64 = conn.query_row("SELECT COUNT(*) FROM notes;", [], |row| row.get(0))?;
        Ok(json!({
            "path": database_target,
            "workspacePath": destination,
            "attachmentsPath": attachments_target,
            "noteCount": note_count,
            "attachmentFiles": attachment_files,
        }))
    })();
    if result.is_err() {
        cleanup_failed_destination(&destination, destination_existed);
    }
    result
}