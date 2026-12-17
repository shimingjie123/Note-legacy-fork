//! One-way Markdown mirror: SQLite stays authoritative while every unlocked
//! live note is also written as an ordinary `.md` file into a chosen folder.
//! Locked notes are never written; deleted notes are removed from the mirror.
use std::collections::{HashMap, HashSet};
use std::fs;
use std::io::{ErrorKind, Write};
use std::path::{Component, Path, PathBuf};

use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::{asset_files, document, notes, settings, util, Error, Result};

const DIRECTORY_KEY: &str = "mirror.directory";
const MANIFEST_KEY: &str = "mirror.manifest";
const MAX_PATH_BYTES: usize = 32 * 1024;
const MAX_MANIFEST_BYTES: usize = 8 * 1024 * 1024;

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
struct Manifest {
    #[serde(default)]
    directory: String,
    #[serde(default)]
    files: HashMap<String, Entry>,
    #[serde(default)]
    last_synced_at: Option<f64>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
struct Entry {
    path: String,
    updated_at: f64,
    size: u64,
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

fn stored_directory(conn: &Connection) -> Result<Option<PathBuf>> {
    let Some(bytes) = settings::metadata(conn, DIRECTORY_KEY)? else {
        return Ok(None);
    };
    if bytes.is_empty() {
        return Ok(None);
    }
    if bytes.len() > MAX_PATH_BYTES {
        return Err(Error::Message("Mirror directory metadata is invalid.".into()));
    }
    let raw = String::from_utf8(bytes).map_err(|_| Error::Message("Mirror directory metadata is invalid.".into()))?;
    let path = PathBuf::from(raw);
    if !path.is_absolute() || path.components().any(|part| matches!(part, Component::ParentDir)) {
        return Err(Error::Message("Mirror directory metadata is invalid.".into()));
    }
    Ok(Some(path))
}

fn load_manifest(conn: &Connection) -> Result<Manifest> {
    let Some(bytes) = settings::metadata(conn, MANIFEST_KEY)? else {
        return Ok(Manifest::default());
    };
    if bytes.len() > MAX_MANIFEST_BYTES {
        return Err(Error::Message("Mirror manifest is too large.".into()));
    }
    serde_json::from_slice(&bytes).map_err(|error| Error::Message(format!("Mirror manifest is invalid: {error}")))
}

fn save_manifest(conn: &Connection, manifest: &Manifest) -> Result<()> {
    let bytes = serde_json::to_vec(manifest)?;
    settings::set_metadata(conn, MANIFEST_KEY, Some(&bytes))
}

fn validate_directory(conn: &Connection, raw: &str) -> Result<PathBuf> {
    let expanded = util::expanded_path(raw)?;
    if !expanded.is_absolute() || expanded.components().any(|part| matches!(part, Component::ParentDir)) {
        return Err(Error::Message("Choose an absolute folder for the Markdown mirror.".into()));
    }
    match fs::symlink_metadata(&expanded) {
        Ok(meta) => {
            if linked(&meta) || !meta.is_dir() {
                return Err(Error::Message("The Markdown mirror location must be a regular folder.".into()));
            }
        }
        Err(error) if error.kind() == ErrorKind::NotFound => {
            fs::create_dir_all(&expanded)?;
        }
        Err(error) => return Err(error.into()),
    }
    let canonical = expanded.canonicalize()?;
    let meta = fs::symlink_metadata(&canonical)?;
    if linked(&meta) || !meta.is_dir() {
        return Err(Error::Message("The Markdown mirror location must be a regular folder.".into()));
    }
    if let Ok(root) = asset_files::root(conn) {
        let root = resolved_future(&root)?;
        let root = if root.exists() { root.canonicalize()? } else { root };
        if canonical == root || canonical.starts_with(&root) {
            return Err(Error::Message("The Markdown mirror folder cannot be inside the workspace attachments.".into()));
        }
    }
    if let Some(path) = conn.path().filter(|path| !path.is_empty() && *path != ":memory:") {
        let database = resolved_future(Path::new(path))?;
        if let Some(parent) = database.parent() {
            let parent = if parent.exists() { parent.canonicalize()? } else { parent.to_path_buf() };
            if canonical == parent {
                return Err(Error::Message("Choose a folder outside the workspace data folder for the Markdown mirror.".into()));
            }
        }
    }
    Ok(canonical)
}

fn safe_relative(path: &str) -> bool {
    if path.is_empty() || path.contains(['/', '\\', ':', '\0']) || !path.to_ascii_lowercase().ends_with(".md") {
        return false;
    }
    let mut components = Path::new(path).components();
    matches!((components.next(), components.next()), (Some(Component::Normal(_)), None))
}

fn file_base(title: &str) -> String {
    let replaced: String = title.chars()
        .map(|ch| if "/\\:?%*|\"<>".contains(ch) || ch.is_control() { '-' } else { ch })
        .collect();
    let collapsed = replaced.split_whitespace().collect::<Vec<_>>().join(" ");
    let trimmed = collapsed.trim().trim_end_matches(['.', ' ']);
    let limited: String = trimmed.chars().take(80).collect();
    let limited = limited.trim_end_matches(['.', ' ']);
    let cleaned = asset_files::sanitize_filename(if limited.is_empty() { "Untitled" } else { limited });
    let cleaned = cleaned.trim().trim_end_matches(['.', ' ']);
    if cleaned.is_empty() || cleaned == "." || cleaned == ".." {
        "Untitled".to_owned()
    } else {
        cleaned.to_owned()
    }
}

fn short_id(id: &str) -> String {
    id.chars().filter(|ch| *ch != '-').take(8).collect::<String>().to_lowercase()
}

fn render_note(conn: &Connection, id: &str, title: &str) -> Result<String> {
    let note = notes::load(conn, id)?;
    if note["isLocked"].as_bool() == Some(true) {
        return Err(Error::Message("Locked notes cannot be mirrored.".into()));
    }
    let mut content = match document::to_markdown(&note["document"]) {
        Ok(markdown) => markdown,
        Err(_) => note["plainText"].as_str().unwrap_or_default().to_owned(),
    };
    if content.trim().is_empty() {
        content = format!("# {title}");
    }
    if !content.ends_with('\n') {
        content.push('\n');
    }
    Ok(content)
}

fn write_if_changed(path: &Path, bytes: &[u8]) -> Result<()> {
    if let Ok(meta) = fs::symlink_metadata(path) {
        if linked(&meta) {
            return Err(Error::Message("The mirror destination is a symbolic link.".into()));
        }
        if meta.is_dir() {
            return Err(Error::Message("The mirror destination is a folder.".into()));
        }
        if meta.is_file() && meta.len() == bytes.len() as u64 && fs::read(path).is_ok_and(|existing| existing == bytes) {
            return Ok(());
        }
    }
    let parent = path.parent().ok_or_else(|| Error::Message("The mirror path has no parent folder.".into()))?;
    let temp = parent.join(format!(".note-mirror-{}.tmp", util::new_id()));
    let result = (|| -> Result<()> {
        let mut file = fs::OpenOptions::new().write(true).create_new(true).open(&temp)?;
        file.write_all(bytes)?;
        file.sync_all()?;
        drop(file);
        if path.exists() {
            fs::remove_file(path)?;
        }
        fs::rename(&temp, path)?;
        Ok(())
    })();
    if result.is_err() {
        let _ = fs::remove_file(&temp);
    }
    result
}

fn cleanup_files(directory: &Path, files: &HashMap<String, Entry>, active: &HashSet<String>, warnings: &mut Vec<String>) {
    let Ok(root) = directory.canonicalize() else { return; };
    for entry in files.values() {
        if active.contains(&entry.path.to_lowercase()) || !safe_relative(&entry.path) {
            continue;
        }
        let path = directory.join(&entry.path);
        match fs::symlink_metadata(&path) {
            Ok(meta) if meta.is_file() && !linked(&meta) => {
                let contained = path.parent()
                    .and_then(|parent| parent.canonicalize().ok())
                    .is_some_and(|parent| parent.starts_with(&root));
                if !contained {
                    continue;
                }
                if let Err(error) = fs::remove_file(&path) {
                    if error.kind() != ErrorKind::NotFound {
                        warnings.push(format!("Could not remove {}: {error}", path.display()));
                    }
                }
            }
            Ok(_) => {}
            Err(error) if error.kind() == ErrorKind::NotFound => {}
            Err(error) => warnings.push(format!("Could not inspect {}: {error}", path.display())),
        }
    }
}

fn counts(conn: &Connection) -> Result<(i64, i64)> {
    conn.query_row(
        "SELECT COALESCE(SUM(CASE WHEN is_locked=1 AND is_deleted=0 THEN 1 ELSE 0 END),0),
                COALESCE(SUM(CASE WHEN is_deleted=1 THEN 1 ELSE 0 END),0) FROM notes;",
        [], |row| Ok((row.get(0)?, row.get(1)?)),
    ).map_err(Into::into)
}

pub(crate) fn status(conn: &Connection) -> Result<Value> {
    let directory = stored_directory(conn)?;
    let manifest = load_manifest(conn)?;
    let (locked, deleted) = counts(conn)?;
    Ok(json!({
        "enabled": directory.is_some(),
        "directory": directory.as_ref().map(|path| path.to_string_lossy().into_owned()),
        "mirroredCount": manifest.files.len(),
        "lockedCount": locked,
        "deletedCount": deleted,
        "lastSyncedAt": manifest.last_synced_at,
    }))
}

fn sync(conn: &Connection) -> Result<Value> {
    let directory = stored_directory(conn)?.ok_or_else(|| Error::Message("Markdown mirror is not configured.".into()))?;
    let directory_text = directory.to_str()
        .ok_or_else(|| Error::Message("The mirror directory must be valid UTF-8.".into()))?
        .to_owned();
    let meta = fs::symlink_metadata(&directory)
        .map_err(|_| Error::Message("The Markdown mirror folder is unavailable. Choose it again or recreate the folder.".into()))?;
    if linked(&meta) || !meta.is_dir() {
        return Err(Error::Message("The Markdown mirror path is not a regular folder.".into()));
    }
    if directory.canonicalize()? != directory {
        return Err(Error::Message("The Markdown mirror folder changed.".into()));
    }

    let mut manifest = load_manifest(conn)?;
    if manifest.directory != directory_text {
        // Never delete files from a manifest that belongs to a different folder.
        manifest = Manifest { directory: directory_text.clone(), files: HashMap::new(), last_synced_at: None };
    }
    let old_files = manifest.files.clone();
    let notes_rows: Vec<(String, String, f64)> = {
        let mut statement = conn.prepare("SELECT id,title,updated_at FROM notes WHERE is_deleted=0 AND is_locked=0 ORDER BY id;")?;
        let rows = statement.query_map([], |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)))?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        rows
    };

    let mut existing: HashSet<String> = HashSet::new();
    for entry in fs::read_dir(&directory)? {
        let entry = entry?;
        let Some(name) = entry.file_name().to_str().map(str::to_owned) else { continue; };
        if name.starts_with(".note-mirror-") && name.ends_with(".tmp") && entry.file_type().is_ok_and(|kind| kind.is_file()) {
            let _ = fs::remove_file(entry.path());
            continue;
        }
        existing.insert(name.to_lowercase());
    }
    let mut owned_old: HashSet<String> = HashSet::new();
    for entry in old_files.values() {
        if safe_relative(&entry.path) {
            owned_old.insert(entry.path.to_lowercase());
        }
    }
    // Files in the folder that this mirror did not create are never overwritten.
    let mut claimed: HashSet<String> = existing.iter().filter(|name| !owned_old.contains(*name)).cloned().collect();

    let mut bases: Vec<(String, String)> = Vec::with_capacity(notes_rows.len());
    let mut base_counts: HashMap<String, usize> = HashMap::new();
    for (id, title, _) in &notes_rows {
        let base = file_base(title);
        *base_counts.entry(base.to_lowercase()).or_default() += 1;
        bases.push((id.clone(), base));
    }
    let mut desired: HashMap<String, String> = HashMap::new();
    for (id, base) in &bases {
        let lower = base.to_lowercase();
        let duplicate = base_counts.get(&lower).copied().unwrap_or(0) > 1;
        let plain_taken = claimed.contains(&format!("{base}.md").to_lowercase());
        let mut candidate = if duplicate || plain_taken {
            format!("{base}-{}", short_id(id))
        } else {
            base.clone()
        };
        let mut filename_lower = format!("{candidate}.md").to_lowercase();
        let mut counter = 2u32;
        while claimed.contains(&filename_lower) {
            candidate = format!("{base}-{}-{counter}", short_id(id));
            filename_lower = format!("{candidate}.md").to_lowercase();
            counter += 1;
        }
        claimed.insert(filename_lower);
        desired.insert(id.clone(), format!("{candidate}.md"));
    }

    let mut next_files: HashMap<String, Entry> = HashMap::new();
    let mut warnings: Vec<String> = Vec::new();
    for (id, title, updated_at) in &notes_rows {
        let Some(filename) = desired.get(id) else { continue; };
        if let Some(old) = old_files.get(id) {
            if old.path == *filename && old.updated_at == *updated_at {
                let path = directory.join(filename);
                if fs::symlink_metadata(&path).is_ok_and(|meta| meta.is_file() && !linked(&meta) && meta.len() == old.size) {
                    next_files.insert(id.clone(), old.clone());
                    continue;
                }
            }
        }
        let content = match render_note(conn, id, title) {
            Ok(content) => content,
            Err(error) => {
                warnings.push(format!("{title}: {error}"));
                if let Some(old) = old_files.get(id) {
                    next_files.insert(id.clone(), old.clone());
                }
                continue;
            }
        };
        let bytes = content.as_bytes();
        let path = directory.join(filename);
        match write_if_changed(&path, bytes) {
            Ok(()) => {
                next_files.insert(id.clone(), Entry {
                    path: filename.clone(),
                    updated_at: *updated_at,
                    size: bytes.len() as u64,
                });
            }
            Err(error) => {
                warnings.push(format!("{title}: {error}"));
                if let Some(old) = old_files.get(id) {
                    next_files.insert(id.clone(), old.clone());
                }
            }
        }
    }

    let active: HashSet<String> = next_files.values().map(|entry| entry.path.to_lowercase()).collect();
    cleanup_files(&directory, &old_files, &active, &mut warnings);

    manifest.files = next_files;
    manifest.directory = directory_text;
    manifest.last_synced_at = Some(util::now());
    save_manifest(conn, &manifest)?;
    let (locked, deleted) = counts(conn)?;
    Ok(json!({
        "enabled": true,
        "directory": directory.to_string_lossy(),
        "mirroredCount": manifest.files.len(),
        "lockedCount": locked,
        "deletedCount": deleted,
        "lastSyncedAt": manifest.last_synced_at,
        "warnings": warnings,
    }))
}

pub(crate) fn sync_if_enabled(conn: &Connection) -> Result<Option<Value>> {
    if stored_directory(conn)?.is_none() {
        return Ok(None);
    }
    sync(conn).map(Some)
}

fn configure(conn: &Connection, raw: Option<&str>) -> Result<Value> {
    let previous_manifest_bytes = settings::metadata(conn, MANIFEST_KEY)?;
    let previous_directory_bytes = settings::metadata(conn, DIRECTORY_KEY)?;
    let previous_manifest = load_manifest(conn)?;
    let previous_directory = stored_directory(conn)?;
    let restore = |conn: &Connection| {
        let _ = settings::set_metadata(conn, DIRECTORY_KEY, previous_directory_bytes.as_deref());
        let _ = settings::set_metadata(conn, MANIFEST_KEY, previous_manifest_bytes.as_deref());
    };
    let Some(raw) = raw else {
        let mut warnings = Vec::new();
        if let Some(directory) = &previous_directory {
            cleanup_files(directory, &previous_manifest.files, &HashSet::new(), &mut warnings);
        }
        settings::set_metadata(conn, DIRECTORY_KEY, None)?;
        settings::set_metadata(conn, MANIFEST_KEY, None)?;
        let mut value = status(conn)?;
        value["warnings"] = json!(warnings);
        return Ok(value);
    };
    let directory = validate_directory(conn, raw)?;
    let text = directory.to_str()
        .ok_or_else(|| Error::Message("The mirror directory must be valid UTF-8.".into()))?
        .to_owned();
    let same = previous_directory.as_ref()
        .is_some_and(|old| old.canonicalize().ok().as_deref() == Some(directory.as_path()));
    let mut warnings = Vec::new();
    if same {
        if previous_manifest.directory != text {
            let mut manifest = previous_manifest;
            manifest.directory = text;
            save_manifest(conn, &manifest)?;
        }
    } else {
        settings::set_metadata(conn, DIRECTORY_KEY, Some(text.as_bytes()))?;
        let fresh = Manifest { directory: text.clone(), files: HashMap::new(), last_synced_at: None };
        save_manifest(conn, &fresh)?;
        if let Err(error) = sync(conn) {
            restore(conn);
            return Err(error);
        }
        if let Some(old_directory) = &previous_directory {
            let active: HashSet<String> = load_manifest(conn)?.files.values().map(|entry| entry.path.to_lowercase()).collect();
            cleanup_files(old_directory, &previous_manifest.files, &active, &mut warnings);
        }
    }
    let mut value = sync(conn)?;
    if let Some(existing) = value["warnings"].as_array_mut() {
        existing.extend(warnings.into_iter().map(Value::String));
    } else {
        value["warnings"] = json!(warnings);
    }
    Ok(value)
}

pub(crate) fn execute(conn: &Connection, operation: &str, payload: &Value) -> Result<Value> {
    match operation {
        "mirror.status" => status(conn),
        "mirror.configure" => {
            let raw = match payload.get("directory") {
                None | Some(Value::Null) => None,
                Some(Value::String(value)) => Some(value.as_str()),
                Some(_) => return Err(Error::Message("directory must be a string or null.".into())),
            };
            configure(conn, raw)
        }
        "mirror.sync" => sync_if_enabled(conn)?.ok_or_else(|| Error::Message("Markdown mirror is not configured.".into())),
        _ => Err(Error::Message(format!("Unknown mirror operation: {operation}"))),
    }
}

/// Mirror configuration is device-local and must not travel inside portable backups.
pub(crate) fn strip_from_backup(connection: &Connection) -> Result<()> {
    settings::set_metadata(connection, DIRECTORY_KEY, None)?;
    settings::set_metadata(connection, MANIFEST_KEY, None)
}

pub(crate) struct MirrorConfig {
    directory: Option<Vec<u8>>,
    manifest: Option<Vec<u8>>,
}

/// Capture the current device's mirror configuration before a restore/import
/// replaces the database contents.
pub(crate) fn capture_config(connection: &Connection) -> Result<MirrorConfig> {
    Ok(MirrorConfig {
        directory: settings::metadata(connection, DIRECTORY_KEY)?,
        manifest: settings::metadata(connection, MANIFEST_KEY)?,
    })
}

/// Keep this device's mirror setting after restore/import; an imported
/// database's foreign mirror path is discarded instead.
pub(crate) fn restore_config(connection: &Connection, config: MirrorConfig) -> Result<()> {
    settings::set_metadata(connection, DIRECTORY_KEY, config.directory.as_deref())?;
    settings::set_metadata(connection, MANIFEST_KEY, config.manifest.as_deref())
}