//! Native selection for the GUI's independent workspace. Only a validated
//! imported directory name or a host-picked custom workspace folder is
//! persisted. External paths never consult this file.
use std::{
    env, fs,
    io::{ErrorKind, Read, Write},
    path::{Component, Path, PathBuf},
    sync::{Arc, Mutex},
};

use note_core::{default_database_path, NoteStore};
use serde_json::{json, Value};
use tempfile::NamedTempFile;
use uuid::Uuid;

const SELECTION_FILE_V1: &str = "workspace-selection-v1";
const SELECTION_FILE: &str = "workspace-selection-v2";
/// Plain-text folder chosen on the Windows installer's data-location page.
/// Only consulted while no managed selection has been persisted yet.
const INSTALL_HINT_FILE: &str = "installer-workspace.txt";
const MAX_INSTALL_HINT_BYTES: usize = 32 * 1024;
const IMPORTS: &str = "ImportedWorkspaces";
const DATABASE: &str = "Notes.sqlite";
const CUSTOM_DATABASE: &str = "notes.sqlite";
const PREFIX: &str = "Imported-";
const LABEL_BYTES: usize = PREFIX.len() + 36;
const MAX_SELECTION_BYTES: u64 = 64 * 1024;

#[derive(Clone, Debug, PartialEq, Eq)]
enum Selection {
    Imported(String),
    Custom(PathBuf),
}

#[derive(Clone)]
pub(crate) struct Selector(Option<Arc<Managed>>);

struct Managed {
    data: PathBuf,
    root: PathBuf,
    selected: Mutex<Option<Selection>>,
}

impl Selector {
    pub(crate) fn open(explicit: Option<PathBuf>) -> Result<(Self, NoteStore), String> {
        if let Some(path) = explicit {
            return Self::external(path);
        }

        // Let the core expand the override exactly as it does for the CLI.
        let default = default_database_path();
        if env::var_os("NOTE_DB_PATH").is_some_and(|value| !value.is_empty()) {
            return Self::external(default);
        }
        if !default.is_absolute() || default.components().any(|part| matches!(part, Component::ParentDir)) {
            return Err("The independent application data directory is unavailable.".to_owned());
        }
        if env::var_os("NOTE_ATTACHMENTS_DIR").is_some_and(|value| !value.is_empty()) {
            return Self::external(default);
        }

        let parent = default.parent().ok_or_else(|| "The default workspace has no parent.".to_owned())?;
        fs::create_dir_all(parent).map_err(|error| format!("Cannot prepare application data: {error}"))?;
        let data = canonical_directory(parent)?;
        let root = data.join(IMPORTS);
        let (selected, from_installer) = resolve_initial_selection(&data)?;
        // A malformed selector or missing imported/custom workspace is an error.
        // Never open or initialize the default database as a recovery side effect.
        let store = match &selected {
            Some(Selection::Imported(label)) => {
                require_unchanged_directory(&root)?;
                NoteStore::open_managed_import(&root.join(label).join(DATABASE), &root)
            }
            Some(Selection::Custom(directory)) => {
                require_unchanged_directory(directory)?;
                NoteStore::open_managed_custom(&directory.join(CUSTOM_DATABASE))
            }
            None => NoteStore::open_managed_default(),
        }.map_err(|error| format!("Cannot open the selected workspace: {error}"))?;
        let managed = Managed { data, root, selected: Mutex::new(selected) };
        if from_installer {
            // Promote an installer-chosen folder into the regular selection file
            // so later in-app relocation starts from a consistent state. If this
            // write fails the hint file keeps selecting the same folder.
            if let Some(selection) = managed.selected.lock().ok().and_then(|guard| guard.clone()) {
                let _ = managed.save_selection(&selection, &None, "Cannot persist the installer-selected workspace");
            }
        }
        Ok((Self(Some(Arc::new(managed))), store))
    }

    fn external(path: PathBuf) -> Result<(Self, NoteStore), String> {
        let store = NoteStore::open(path).map_err(|error| error.to_string())?;
        Ok((Self(None), store))
    }

    fn managed(&self) -> Result<&Managed, String> {
        self.0.as_deref().ok_or_else(|| {
            "Workspace switching is unavailable with an explicit database or attachment directory.".to_owned()
        })
    }

    pub(crate) fn is_managed(&self) -> bool {
        self.0.is_some()
    }

    pub(crate) fn mode(&self) -> &'static str {
        let Some(managed) = &self.0 else { return "external"; };
        let selected = managed.selected.lock().ok().and_then(|guard| guard.clone());
        match selected {
            Some(Selection::Custom(_)) => "custom",
            Some(Selection::Imported(_)) => "imported",
            None => "default",
        }
    }

    pub(crate) fn managed_root(&self) -> Result<&Path, String> {
        let managed = self.managed()?;
        require_unchanged_directory(&managed.data)?;
        // The core allocates this directory on the first isolated import.
        match fs::symlink_metadata(&managed.root) {
            Ok(_) => require_unchanged_directory(&managed.root)?,
            Err(error) if error.kind() == ErrorKind::NotFound => {}
            Err(error) => return Err(format!("Cannot inspect the managed workspace root: {error}")),
        }
        Ok(&managed.root)
    }

    /// Call with pending.store().path() while holding the shared Store lock.
    /// Once this returns Ok, commit and swap the candidate without another
    /// fallible step. A failure leaves the previous selection in place.
    pub(crate) fn persist(&self, db_path: &Path) -> Result<(), String> {
        let managed = self.managed()?;
        let root = self.managed_root()?;
        require_unchanged_directory(root)?;
        let directory = db_path.parent().ok_or_else(invalid_selection)?;
        let label = directory.file_name().and_then(|name| name.to_str()).ok_or_else(invalid_selection)?;
        validate_label(label)?;
        let expected = root.join(label).join(DATABASE);
        if db_path.as_os_str() != expected.as_os_str() {
            return Err(invalid_selection());
        }
        require_unchanged_directory(directory)?;
        let metadata = fs::symlink_metadata(db_path)
            .map_err(|error| format!("Cannot inspect the imported database: {error}"))?;
        require_regular(&metadata)?;

        let mut selected = managed.selected.lock()
            .map_err(|_| "Workspace selection is unavailable after a failed operation.".to_owned())?;
        let previous = selected.clone();
        let next = Selection::Imported(label.to_owned());
        managed.save_selection(&next, &previous, "Cannot activate the imported workspace")?;
        *selected = Some(next);
        Ok(())
    }

    /// Persist a user-picked workspace directory after the host has copied the
    /// workspace there and validated the new store. Holding the Store lock keeps
    /// the selection in step with the swapped database.
    pub(crate) fn persist_custom(&self, workspace_dir: &Path) -> Result<(), String> {
        let managed = self.managed()?;
        let directory = canonical_directory(workspace_dir)?;
        if directory != workspace_dir {
            return Err("The selected workspace directory changed.".to_owned());
        }
        let database = directory.join(CUSTOM_DATABASE);
        let metadata = fs::symlink_metadata(&database)
            .map_err(|error| format!("Cannot inspect the new workspace database: {error}"))?;
        require_regular(&metadata)?;
        match fs::symlink_metadata(directory.join("Attachments")) {
            Ok(metadata) => {
                if !metadata.is_dir() || is_link(&metadata) {
                    return Err("The new workspace attachments folder is invalid.".to_owned());
                }
            }
            Err(error) if error.kind() == ErrorKind::NotFound => {}
            Err(error) => return Err(format!("Cannot inspect the new workspace attachments: {error}")),
        }
        let mut selected = managed.selected.lock()
            .map_err(|_| "Workspace selection is unavailable after a failed operation.".to_owned())?;
        let previous = selected.clone();
        let next = Selection::Custom(directory);
        managed.save_selection(&next, &previous, "Cannot activate the new workspace location")?;
        *selected = Some(next);
        Ok(())
    }
}

impl Managed {
    fn save_selection(&self, next: &Selection, previous: &Option<Selection>, context: &str) -> Result<(), String> {
        let destination = self.data.join(SELECTION_FILE);
        let existing = read_selection_v2(&destination)?;
        let encoded = match next {
            Selection::Imported(label) => json!({"kind": "imported", "value": label}),
            Selection::Custom(path) => {
                let text = path.to_str().ok_or_else(|| format!("{context}: the folder path is not valid UTF-8."))?;
                json!({"kind": "custom", "value": text})
            }
        };
        let payload = serde_json::to_vec(&encoded).map_err(|error| format!("{context}: {error}"))?;
        let mut staged = NamedTempFile::new_in(&self.data)
            .map_err(|error| format!("Cannot stage the workspace selection: {error}"))?;
        staged.write_all(&payload).and_then(|()| staged.as_file().sync_all())
            .map_err(|error| format!("Cannot save the workspace selection: {error}"))?;
        if read_current_selection(&self.data)?.as_ref() != previous.as_ref() {
            return Err("The workspace selection changed elsewhere. Reopen the application before switching.".to_owned());
        }
        // Publish a complete, synced sibling in one filesystem operation.
        // Never truncate an existing file or follow a destination link.
        if existing.is_some() {
            staged.persist(&destination)
        } else {
            staged.persist_noclobber(&destination)
        }.map_err(|error| format!("{context}: {error}"))?;
        Ok(())
    }
}

impl Selection {
}

fn read_current_selection(data: &Path) -> Result<Option<Selection>, String> {
    if let Some(selection) = read_selection_v2(&data.join(SELECTION_FILE))? {
        return Ok(Some(selection));
    }
    Ok(read_selection_v1(&data.join(SELECTION_FILE_V1))?.map(Selection::Imported))
}

/// Resolve which managed workspace to open and whether it came from the
/// installer hint (and therefore still needs to be persisted).
fn resolve_initial_selection(data: &Path) -> Result<(Option<Selection>, bool), String> {
    match read_current_selection(data)? {
        Some(selection) => Ok((Some(selection), false)),
        None => Ok((admit_install_hint(data), true)),
    }
}

/// Decode the installer hint file. NSIS writes UTF-16LE with a BOM; UTF-8
/// (with or without BOM) is accepted as well so the file can be edited by hand.
fn decode_install_hint(bytes: &[u8]) -> Option<String> {
    if let Some(body) = bytes.strip_prefix(&[0xFF, 0xFE]) {
        if body.len() % 2 != 0 {
            return None;
        }
        let units: Vec<u16> = body.chunks_exact(2).map(|pair| u16::from_le_bytes([pair[0], pair[1]])).collect();
        return String::from_utf16(&units).ok();
    }
    let body = bytes.strip_prefix(&[0xEF, 0xBB, 0xBF]).unwrap_or(bytes);
    std::str::from_utf8(body).ok().map(str::to_owned)
}

/// Read the folder recorded by the installer's data-location page. Anything
/// malformed is ignored so a damaged hint can never block startup.
fn admit_install_hint(data: &Path) -> Option<Selection> {
    let bytes = fs::read(data.join(INSTALL_HINT_FILE)).ok()?;
    if bytes.is_empty() || bytes.len() > MAX_INSTALL_HINT_BYTES {
        return None;
    }
    let text = decode_install_hint(&bytes)?;
    let text = text.trim_matches(|c: char| c.is_whitespace() || c == '\0');
    if text.is_empty() {
        return None;
    }
    let path = PathBuf::from(text);
    if !path.is_absolute() || path.components().any(|part| matches!(part, Component::ParentDir | Component::CurDir)) {
        return None;
    }
    fs::create_dir_all(&path).ok()?;
    let directory = canonical_directory(&path).ok()?;
    Some(Selection::Custom(directory))
}

fn read_selection_v2(path: &Path) -> Result<Option<Selection>, String> {
    let metadata = match fs::symlink_metadata(path) {
        Ok(metadata) => metadata,
        Err(error) if error.kind() == ErrorKind::NotFound => return Ok(None),
        Err(error) => return Err(format!("Cannot inspect the saved workspace selection: {error}")),
    };
    require_regular(&metadata)?;
    if metadata.len() == 0 || metadata.len() > MAX_SELECTION_BYTES {
        return Err(invalid_selection());
    }
    let mut raw = String::new();
    fs::File::open(path)
        .and_then(|file| file.take(MAX_SELECTION_BYTES + 1).read_to_string(&mut raw))
        .map_err(|error| format!("Cannot read the saved workspace selection: {error}"))?;
    let value: Value = serde_json::from_str(&raw).map_err(|_| invalid_selection())?;
    let object = value.as_object().ok_or_else(invalid_selection)?;
    if object.len() != 2 {
        return Err(invalid_selection());
    }
    let kind = object.get("kind").and_then(Value::as_str).ok_or_else(invalid_selection)?;
    let text = object.get("value").and_then(Value::as_str).ok_or_else(invalid_selection)?;
    match kind {
        "imported" => {
            validate_label(text)?;
            Ok(Some(Selection::Imported(text.to_owned())))
        }
        "custom" => {
            let path = PathBuf::from(text);
            validate_custom_path(&path)?;
            Ok(Some(Selection::Custom(path)))
        }
        _ => Err(invalid_selection()),
    }
}

fn read_selection_v1(path: &Path) -> Result<Option<String>, String> {
    let metadata = match fs::symlink_metadata(path) {
        Ok(metadata) => metadata,
        Err(error) if error.kind() == ErrorKind::NotFound => return Ok(None),
        Err(error) => return Err(format!("Cannot inspect the saved workspace selection: {error}")),
    };
    require_regular(&metadata)?;
    if metadata.len() != LABEL_BYTES as u64 {
        return Err(invalid_selection());
    }
    let mut label = String::with_capacity(LABEL_BYTES);
    fs::File::open(path)
        .and_then(|file| file.take((LABEL_BYTES + 1) as u64).read_to_string(&mut label))
        .map_err(|error| format!("Cannot read the saved workspace selection: {error}"))?;
    validate_label(&label)?;
    Ok(Some(label))
}

fn validate_label(label: &str) -> Result<(), String> {
    let id = label.strip_prefix(PREFIX).and_then(|value| Uuid::parse_str(value).ok())
        .ok_or_else(invalid_selection)?;
    if label != format!("{PREFIX}{}", id.hyphenated().to_string().to_ascii_uppercase()) {
        return Err(invalid_selection());
    }
    Ok(())
}

fn validate_custom_path(path: &Path) -> Result<(), String> {
    if !path.is_absolute() || path.as_os_str().is_empty() {
        return Err(invalid_selection());
    }
    if path.components().any(|part| matches!(part, Component::ParentDir | Component::CurDir)) {
        return Err(invalid_selection());
    }
    Ok(())
}

fn invalid_selection() -> String {
    "The saved workspace selection does not identify a valid managed workspace.".to_owned()
}

fn canonical_directory(path: &Path) -> Result<PathBuf, String> {
    let metadata = fs::symlink_metadata(path)
        .map_err(|error| format!("Cannot inspect workspace directory {}: {error}", path.display()))?;
    if !metadata.is_dir() || is_link(&metadata) {
        return Err(format!("Expected a private workspace directory at {}.", path.display()));
    }
    path.canonicalize().map_err(|error| format!("Cannot resolve workspace directory: {error}"))
}

fn require_unchanged_directory(path: &Path) -> Result<(), String> {
    if canonical_directory(path)? != path {
        return Err("The managed workspace directory changed.".to_owned());
    }
    Ok(())
}

fn require_regular(metadata: &fs::Metadata) -> Result<(), String> {
    if !metadata.is_file() || is_link(metadata) {
        return Err(invalid_selection());
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        if metadata.nlink() != 1 {
            return Err(invalid_selection());
        }
    }
    Ok(())
}

#[cfg(windows)]
fn is_link(metadata: &fs::Metadata) -> bool {
    use std::os::windows::fs::MetadataExt;
    const FILE_ATTRIBUTE_REPARSE_POINT: u32 = 0x0400;
    metadata.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT != 0
}

#[cfg(not(windows))]
fn is_link(metadata: &fs::Metadata) -> bool {
    metadata.file_type().is_symlink()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_root() -> PathBuf {
        tempfile::tempdir().unwrap().keep().canonicalize().unwrap()
    }

    #[test]
    fn legacy_v1_import_selection_is_still_read() {
        let data = temp_root();
        let label = format!("Imported-{}", Uuid::new_v4().hyphenated().to_string().to_uppercase());
        fs::write(data.join(SELECTION_FILE_V1), label.as_bytes()).unwrap();
        assert_eq!(read_current_selection(&data).unwrap(), Some(Selection::Imported(label)));
    }

    #[test]
    fn v2_selection_switches_between_custom_and_imported_atomically() {
        let data = temp_root();
        let root = data.join(IMPORTS);
        let managed = Arc::new(Managed { data: data.clone(), root: root.clone(), selected: Mutex::new(None) });
        let selector = Selector(Some(managed));

        let custom = temp_root();
        fs::write(custom.join(CUSTOM_DATABASE), b"placeholder").unwrap();
        selector.persist_custom(&custom).unwrap();
        assert_eq!(selector.mode(), "custom");
        assert_eq!(read_current_selection(&data).unwrap(), Some(Selection::Custom(custom.clone())));

        let label = format!("Imported-{}", Uuid::new_v4().hyphenated().to_string().to_uppercase());
        let imported_dir = root.join(&label);
        fs::create_dir_all(&imported_dir).unwrap();
        let db = imported_dir.join(DATABASE);
        fs::write(&db, b"placeholder").unwrap();
        selector.persist(&db).unwrap();
        assert_eq!(selector.mode(), "imported");
        assert_eq!(read_current_selection(&data).unwrap(), Some(Selection::Imported(label)));

        // Traversal-shaped custom selectors are rejected instead of followed.
        fs::write(data.join(SELECTION_FILE), r#"{"kind":"custom","value":"relative/path"}"#).unwrap();
        assert!(read_current_selection(&data).is_err());
        let traversal = format!("{}{}..{}escape", data.display(), std::path::MAIN_SEPARATOR, std::path::MAIN_SEPARATOR);
        fs::write(data.join(SELECTION_FILE), serde_json::to_vec(&json!({"kind": "custom", "value": traversal})).unwrap()).unwrap();
        assert!(read_current_selection(&data).is_err());
    }

    #[test]
    fn custom_persist_requires_a_regular_database_file() {
        let data = temp_root();
        let managed = Arc::new(Managed { data: data.clone(), root: data.join(IMPORTS), selected: Mutex::new(None) });
        let selector = Selector(Some(managed));
        let empty = temp_root();
        assert!(selector.persist_custom(&empty).is_err());
        assert_eq!(read_current_selection(&data).unwrap(), None);
    }

    fn utf16le_bom(text: &str) -> Vec<u8> {
        let mut bytes = vec![0xFF, 0xFE];
        for unit in text.encode_utf16() {
            bytes.extend_from_slice(&unit.to_le_bytes());
        }
        bytes
    }

    #[test]
    fn installer_hint_selects_and_creates_a_custom_workspace() {
        let data = temp_root();
        let parent = temp_root();
        let folder = parent.join("NoteData");
        fs::write(data.join(INSTALL_HINT_FILE), utf16le_bom(&folder.to_string_lossy())).unwrap();
        assert_eq!(resolve_initial_selection(&data).unwrap(), (Some(Selection::Custom(folder.canonicalize().unwrap())), true));
        assert!(folder.is_dir(), "the installer-selected folder should be created on first start");

        // UTF-8 without BOM is accepted too, and an existing folder is kept as is.
        fs::write(data.join(INSTALL_HINT_FILE), folder.to_string_lossy().as_bytes()).unwrap();
        assert_eq!(admit_install_hint(&data), Some(Selection::Custom(folder.canonicalize().unwrap())));
    }

    #[test]
    fn installer_hint_rejects_unsafe_or_malformed_values() {
        let data = temp_root();
        assert_eq!(admit_install_hint(&data), None, "missing hint file must be ignored");
        for bad in ["", "relative\\folder", "..\\escape", "C:\\data\\..\\escape"] {
            fs::write(data.join(INSTALL_HINT_FILE), utf16le_bom(bad)).unwrap();
            assert_eq!(admit_install_hint(&data), None, "unsafe hint should be rejected: {bad:?}");
        }
        fs::write(data.join(INSTALL_HINT_FILE), [0xFF, 0xFE, 0x41]).unwrap();
        assert_eq!(admit_install_hint(&data), None, "odd-length UTF-16 must be rejected");
    }

    #[test]
    fn stored_selection_wins_over_installer_hint() {
        let data = temp_root();
        let hinted = temp_root().join("Hinted");
        fs::write(data.join(INSTALL_HINT_FILE), utf16le_bom(&hinted.to_string_lossy())).unwrap();
        let chosen = temp_root();
        fs::write(data.join(SELECTION_FILE), serde_json::to_vec(&json!({"kind": "custom", "value": chosen.to_string_lossy()})).unwrap()).unwrap();
        assert_eq!(resolve_initial_selection(&data).unwrap(), (Some(Selection::Custom(chosen)), false));
        assert!(!hinted.exists(), "an ignored hint must not create folders");
    }
}