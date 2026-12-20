use std::{path::Path, sync::Mutex};

use tauri::{AppHandle, Emitter, Manager, Url, WebviewWindow};

#[derive(Default)]
pub(crate) struct Pending(Mutex<Vec<OpenTarget>>);

#[derive(serde::Serialize)]
#[serde(untagged)]
pub(crate) enum OpenTarget {
    Link(String),
    File { path: String },
    Folder { folder: String },
}

/// File extensions the workspace can open as a note from outside the app
/// (Explorer "Open with", Windows context menu, drag onto the executable).
pub(crate) const FILE_EXTENSIONS: &[&str] = &["drawio", "md", "markdown", "txt", "rtf"];

pub(crate) fn accepts_extension(extension: &str) -> bool {
    FILE_EXTENSIONS.iter().any(|accepted| extension.eq_ignore_ascii_case(accepted))
}

/// A directory launches a folder import; a file must be one of the document
/// formats the workspace can open as a note.
fn file_target(path: &Path) -> Option<OpenTarget> {
    if path.is_dir() {
        return Some(OpenTarget::Folder { folder: path.to_str()?.to_owned() });
    }
    let extension = path.extension()?.to_str()?;
    if !accepts_extension(extension) || !path.is_file() {
        return None;
    }
    Some(OpenTarget::File { path: path.to_str()?.to_owned() })
}

fn open_target_with_cwd(value: &str, cwd: Option<&Path>) -> Option<OpenTarget> {
    let path = Path::new(value);
    if path.is_absolute() {
        return file_target(path);
    }
    if let Ok(url) = Url::parse(value) {
        return match url.scheme() {
            "file" => file_target(&url.to_file_path().ok()?),
            "note-cross" | "notes" | "note" if url.host_str().is_some() => {
                Some(OpenTarget::Link(url.into()))
            }
            _ => None,
        };
    }
    if !value.is_empty() && !value.starts_with('-') {
        if let Some(base) = cwd {
            return file_target(&base.join(path));
        }
    }
    None
}

fn accept_with_cwd(app: &AppHandle, value: &str, cwd: Option<&Path>) -> bool {
    let Some(target) = open_target_with_cwd(value, cwd) else { return false };
    if let Ok(mut pending) = app.state::<Pending>().0.lock() {
        pending.push(target);
    }
    // The queue also covers URLs arriving before the renderer has subscribed.
    if let Err(error) = app.emit_to("main", "note://gui-open-pending", ()) {
        eprintln!("Unable to notify the workspace of an external link: {error}");
    }
    true
}

pub(crate) fn accept(app: &AppHandle, value: &str) {
    let _ = accept_with_cwd(app, value, std::env::current_dir().ok().as_deref());
}

#[cfg(target_os = "windows")]
pub(crate) fn forwarded(app: &AppHandle, args: Vec<String>, cwd: String) {
    let base = (!cwd.is_empty()).then(|| Path::new(&cwd));
    let mut handled = false;
    for target in args.iter().skip(1) {
        if accept_with_cwd(app, target, base) {
            handled = true;
        }
    }
    if !handled {
        if let Some(window) = app.get_webview_window("main") {
            if let Err(error) = show_main_workspace(window) {
                eprintln!("Unable to focus the workspace: {error}");
            }
        } else {
            let mut others = app.webview_windows().into_values();
            match others.next() {
                // Main is gone but another workspace window is still alive: raise it.
                Some(window) => {
                    let _ = window.unminimize().and_then(|()| window.show()).and_then(|()| window.set_focus());
                }
                // A forwarded launch reached an instance with no window at all:
                // it is stuck shutting down, so release the single-instance lock now.
                None => crate::process_guard::hard_exit(0),
            }
        }
    }
}

#[tauri::command]
pub(crate) fn show_main_workspace(window: WebviewWindow) -> Result<(), String> {
    if window.label() != "main" {
        return Err("Only the main window can be raised for an external link.".to_owned());
    }
    #[cfg(debug_assertions)]
    if crate::audit::is_active(window.app_handle()) {
        return Ok(());
    }
    window.unminimize().and_then(|()| window.show()).and_then(|()| window.set_focus())
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub(crate) fn pending_gui_links(window: WebviewWindow) -> Result<Vec<OpenTarget>, String> {
    if window.label() != "main" {
        return Err("External links can only be opened in the main window.".to_owned());
    }
    let state = window.state::<Pending>();
    let mut pending = state.0.lock().map_err(|_| "The external link queue is unavailable.")?;
    Ok(std::mem::take(&mut *pending))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn handles_associated_files_and_legacy_links() {
        let fixture = tempfile::tempdir().unwrap();
        for name in ["测试图.DRAWIO", "A note.md", "A note.markdown", "Note.txt", "Rich Note.rtf"] {
            let path = fixture.path().join(name);
            std::fs::File::create(&path).unwrap();
            assert!(matches!(open_target_with_cwd(path.to_str().unwrap(), None), Some(OpenTarget::File { .. })));
            assert!(matches!(open_target_with_cwd(name, Some(fixture.path())), Some(OpenTarget::File { .. })));
            let url = Url::from_file_path(&path).unwrap();
            let Some(OpenTarget::File { path: received }) = open_target_with_cwd(url.as_str(), None) else {
                panic!("Associated file URL did not open: {url}");
            };
            assert_eq!(Path::new(&received), path);
        }
        let unsupported = fixture.path().join("foreign.html");
        std::fs::File::create(&unsupported).unwrap();
        assert!(open_target_with_cwd(unsupported.to_str().unwrap(), None).is_none());
        // Directories opened from Explorer become a folder import, whatever they are named.
        let folder = fixture.path().join("要导入的笔记");
        std::fs::create_dir(&folder).unwrap();
        let Some(OpenTarget::Folder { folder: received }) = open_target_with_cwd(folder.to_str().unwrap(), None) else {
            panic!("Directories must open as folder imports");
        };
        assert_eq!(Path::new(&received), folder);
        let dotted_folder = fixture.path().join("not-a-file.md");
        std::fs::create_dir(&dotted_folder).unwrap();
        assert!(matches!(open_target_with_cwd(dotted_folder.to_str().unwrap(), None), Some(OpenTarget::Folder { .. })));
        let file_url = Url::from_directory_path(&folder).unwrap();
        assert!(matches!(open_target_with_cwd(file_url.as_str(), None), Some(OpenTarget::Folder { .. })));
        assert!(matches!(open_target_with_cwd("notes://new", None), Some(OpenTarget::Link(_))));
        assert!(open_target_with_cwd("https://example.com/not-a-local-note.md", None).is_none());
        assert!(open_target_with_cwd("--unknown-flag", Some(fixture.path())).is_none());
    }
}
