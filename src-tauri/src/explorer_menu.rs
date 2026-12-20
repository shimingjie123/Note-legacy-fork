//! Per-user Windows Explorer context menu integration: "用 Note 打开"
//! on supported note files and on folders.
//!
//! Entries live under `HKCU\Software\Classes` (no administrator rights), are
//! rewritten on every launch so the verb always targets the executable that is
//! actually running, and only cover types the workspace can open: documents in
//! `gui_links::FILE_EXTENSIONS` and directories (which become a folder import).
#![cfg(target_os = "windows")]
#![cfg_attr(debug_assertions, allow(dead_code))]

use std::ffi::OsStr;
use std::os::windows::ffi::OsStrExt;
use windows::core::PCWSTR;
use windows::Win32::Foundation::ERROR_SUCCESS;
use windows::Win32::System::Registry::{
    RegCloseKey, RegCreateKeyExW, RegSetValueExW, HKEY, HKEY_CURRENT_USER, KEY_SET_VALUE,
    REG_OPTION_NON_VOLATILE, REG_SZ,
};

const VERB: &str = "Note";
const MENU_LABEL: &str = "用 Note 打开";

fn wide(text: &str) -> Vec<u16> {
    OsStr::new(text).encode_wide().chain(std::iter::once(0)).collect()
}

/// Create (or open) a key under HKCU and set its REG_SZ values (`""` is the
/// key's default value).
fn write_strings(path: &str, values: &[(&str, &str)]) -> Result<(), String> {
    let path_w = wide(path);
    let mut key = HKEY::default();
    let status = unsafe {
        RegCreateKeyExW(
            HKEY_CURRENT_USER,
            PCWSTR(path_w.as_ptr()),
            None,
            PCWSTR::null(),
            REG_OPTION_NON_VOLATILE,
            KEY_SET_VALUE,
            None,
            &mut key,
            None,
        )
    };
    if status != ERROR_SUCCESS {
        return Err(format!("cannot open HKCU\\{path}: {}", status.0));
    }
    let mut failure = None;
    for (name, value) in values {
        let name_w = if name.is_empty() { None } else { Some(wide(name)) };
        let data = wide(value);
        // SAFETY: `data` is a live, NUL-terminated UTF-16 buffer and REG_SZ stores its bytes.
        let bytes = unsafe { std::slice::from_raw_parts(data.as_ptr().cast::<u8>(), std::mem::size_of_val(data.as_slice())) };
        let name_ptr = name_w.as_ref().map_or(PCWSTR::null(), |w| PCWSTR(w.as_ptr()));
        let status = unsafe { RegSetValueExW(key, name_ptr, None, REG_SZ, Some(bytes)) };
        if status != ERROR_SUCCESS {
            failure = Some(format!("cannot write HKCU\\{path}\\{name}: {}", status.0));
            break;
        }
    }
    let _ = unsafe { RegCloseKey(key) };
    failure.map_or(Ok(()), Err)
}

fn register(exe: &str) -> Result<(), String> {
    let icon = format!("\"{exe}\",0");
    // Files: right-click a supported document → 用 Note 打开.
    for extension in crate::gui_links::FILE_EXTENSIONS {
        let verb = format!("Software\\Classes\\SystemFileAssociations\\.{extension}\\shell\\{VERB}");
        write_strings(&verb, &[("", MENU_LABEL), ("Icon", &icon)])?;
        write_strings(&format!("{verb}\\command"), &[("", &format!("\"{exe}\" \"%1\""))])?;
    }
    // Folders: right-click a folder itself (`%1`) or the empty background of an
    // open folder (`%V`); both import that directory.
    for (classes, argument) in [("Directory", "%1"), ("Directory\\Background", "%V")] {
        let verb = format!("Software\\Classes\\{classes}\\shell\\{VERB}");
        write_strings(&verb, &[("", MENU_LABEL), ("Icon", &icon)])?;
        write_strings(&format!("{verb}\\command"), &[("", &format!("\"{exe}\" \"{argument}\""))])?;
    }
    Ok(())
}

/// Register the context-menu verbs for the current user. Failures never block
/// start-up; they are only reported on stderr.
pub(crate) fn ensure_registered() {
    let Ok(exe) = std::env::current_exe() else { return; };
    let Some(exe) = exe.to_str() else { return; };
    if let Err(error) = register(exe) {
        eprintln!("Unable to register the Explorer context menu: {error}");
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn registry_verbs_match_the_supported_file_extensions() {
        for extension in crate::gui_links::FILE_EXTENSIONS {
            assert!(crate::gui_links::accepts_extension(extension), "{extension}");
        }
    }

    /// The installer hook writes the same per-type verbs as the app, so both
    /// lists must stay identical or uninstalling would leave keys behind.
    #[test]
    fn installer_hook_registers_and_removes_every_supported_type() {
        let script = include_str!("../nsis/open-with.nsh");
        for extension in crate::gui_links::FILE_EXTENSIONS {
            let key = format!("SystemFileAssociations\\.{extension}\\shell\\Note");
            assert!(
                script.contains(&format!("WriteRegStr ${{ROOT}} \"Software\\Classes\\{key}\" \"\" \"用 Note 打开\"")),
                "installer hook does not register {extension}"
            );
            assert!(
                script.contains(&format!("DeleteRegKey ${{ROOT}} \"Software\\Classes\\{key}\"")),
                "installer hook does not unregister {extension}"
            );
        }
        assert!(script.contains("Software\\Classes\\Directory\\shell\\Note"));
        assert!(script.contains("Software\\Classes\\Directory\\Background\\shell\\Note"));
        assert!(script.contains("!insertmacro AxesRegisterContextMenu HKCU"));
        assert!(script.contains("!insertmacro AxesUnregisterContextMenu HKCU"));
    }
}