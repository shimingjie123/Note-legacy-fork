//! Process-level safety nets around Windows shutdown and single-instance startup.
//!
//! Tauri / WebView2 teardown can stall after the last top-level window is gone,
//! leaving an invisible process that still owns the single-instance mutex, so
//! every later launch is silently forwarded to a window that does not exist.
//! - [`arm_exit_watchdog`] bounds an approved exit: if teardown has not finished
//!   in a few seconds the process is terminated directly (all saves have already
//!   completed by the time an exit is approved).
//! - [`reap_stale_instance`] clears such a windowless instance before Tauri and
//!   the database are initialised, so the next launch takes over seamlessly.

use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

const EXIT_WATCHDOG_DELAY: Duration = Duration::from_secs(5);

static EXIT_WATCHDOG_ARMED: AtomicBool = AtomicBool::new(false);

/// Terminates the current process without waiting for DLL detach or runtime
/// teardown. Only used once an exit is approved or the instance is stale.
pub(crate) fn hard_exit(code: u32) -> ! {
    #[cfg(target_os = "windows")]
    unsafe {
        use windows::Win32::System::Threading::{GetCurrentProcess, TerminateProcess};
        let _ = TerminateProcess(GetCurrentProcess(), code);
    }
    std::process::exit(code as i32);
}

/// Arms a one-shot watchdog after the exit vote has passed. If the normal
/// teardown hangs (event loop already ended, window already gone), the process
/// is still guaranteed to terminate shortly after.
pub(crate) fn arm_exit_watchdog() {
    if EXIT_WATCHDOG_ARMED.swap(true, Ordering::AcqRel) {
        return;
    }
    let _ = std::thread::Builder::new()
        .name("note-exit-watchdog".to_owned())
        .spawn(|| {
            std::thread::sleep(EXIT_WATCHDOG_DELAY);
            hard_exit(0);
        });
}

#[cfg(target_os = "windows")]
mod windows_impl {
    use std::path::Path;
    use std::time::Duration;

    use windows::core::{BOOL, PWSTR};
    use windows::Win32::Foundation::{CloseHandle, HANDLE, HWND, LPARAM};
    use windows::Win32::System::Diagnostics::ToolHelp::{
        CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W,
        TH32CS_SNAPPROCESS,
    };
    use windows::Win32::System::Threading::{
        GetCurrentProcessId, OpenProcess, QueryFullProcessImageNameW, TerminateProcess,
        WaitForSingleObject, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION,
        PROCESS_SYNCHRONIZE, PROCESS_TERMINATE,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        EnumWindows, GetClassNameW, GetWindowTextW, GetWindowThreadProcessId,
    };

    /// How long a copy of this executable may stay alive without its
    /// single-instance helper window before it is treated as stale.
    const GRACE_POLLS: u32 = 10;
    const POLL_INTERVAL: Duration = Duration::from_millis(150);

    struct WindowSearch {
        exe_name: String,
        found: bool,
        pid: u32,
    }

    fn process_exe_name(process: HANDLE) -> Option<String> {
        let mut buffer = [0u16; 520];
        let mut length = buffer.len() as u32;
        unsafe {
            QueryFullProcessImageNameW(
                process,
                PROCESS_NAME_WIN32,
                PWSTR(buffer.as_mut_ptr()),
                &mut length,
            )
            .ok()?;
        }
        let path = String::from_utf16_lossy(&buffer[..length as usize]);
        Path::new(&path)
            .file_name()
            .and_then(|name| name.to_str())
            .map(str::to_owned)
    }

    fn process_matches(process: HANDLE, exe_name: &str) -> bool {
        process_exe_name(process).is_some_and(|name| name.eq_ignore_ascii_case(exe_name))
    }

    /// The single-instance plugin creates a top-level helper window named
    /// `<identifier>-sic` / `<identifier>-siw` that lives for the whole run.
    /// It is the authoritative signal that an instance is actually usable.
    unsafe extern "system" fn find_instance_window(hwnd: HWND, lparam: LPARAM) -> BOOL {
        let search = unsafe { &mut *(lparam.0 as *mut WindowSearch) };
        let mut class = [0u16; 128];
        let mut title = [0u16; 128];
        let class_len = unsafe { GetClassNameW(hwnd, &mut class) };
        let title_len = unsafe { GetWindowTextW(hwnd, &mut title) };
        if class_len > 0 && title_len > 0 {
            let class = String::from_utf16_lossy(&class[..class_len as usize]);
            let title = String::from_utf16_lossy(&title[..title_len as usize]);
            if class.ends_with("-sic") && title.ends_with("-siw") {
                let mut pid = 0u32;
                unsafe { GetWindowThreadProcessId(hwnd, Some(&mut pid)) };
                if pid != 0 {
                    if let Ok(process) = unsafe {
                        OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid)
                    } {
                        let matches = process_matches(process, &search.exe_name);
                        let _ = unsafe { CloseHandle(process) };
                        if matches {
                            search.found = true;
                            search.pid = pid;
                            return BOOL(0);
                        }
                    }
                }
            }
        }
        BOOL(1)
    }

    fn instance_window_exists(exe_name: &str) -> bool {
        let mut search = WindowSearch { exe_name: exe_name.to_owned(), found: false, pid: 0 };
        // EnumWindows stops when the callback returns FALSE; ignore the
        // "stopped early" error, the flag is the result.
        let _ = unsafe {
            EnumWindows(
                Some(find_instance_window),
                LPARAM(&mut search as *mut WindowSearch as isize),
            )
        };
        search.found
    }

    /// Handles of other live processes running the same executable file.
    fn sibling_processes(exe_name: &str) -> Vec<(u32, HANDLE)> {
        let self_pid = unsafe { GetCurrentProcessId() };
        let mut siblings = Vec::new();
        let Ok(snapshot) = (unsafe { CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) }) else {
            return siblings;
        };
        let mut entry = PROCESSENTRY32W {
            dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32,
            ..Default::default()
        };
        if unsafe { Process32FirstW(snapshot, &mut entry) }.is_ok() {
            loop {
                let pid = entry.th32ProcessID;
                if pid != 0 && pid != self_pid {
                    if let Ok(process) = unsafe {
                        OpenProcess(
                            PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_TERMINATE | PROCESS_SYNCHRONIZE,
                            false,
                            pid,
                        )
                    } {
                        if process_matches(process, exe_name) {
                            siblings.push((pid, process));
                        } else {
                            let _ = unsafe { CloseHandle(process) };
                        }
                    }
                }
                if unsafe { Process32NextW(snapshot, &mut entry) }.is_err() {
                    break;
                }
            }
        }
        let _ = unsafe { CloseHandle(snapshot) };
        siblings
    }

    fn close_all(handles: &mut Vec<(u32, HANDLE)>) {
        for (_, handle) in handles.drain(..) {
            let _ = unsafe { CloseHandle(handle) };
        }
    }

    /// Clears a windowless stale instance of this executable before Tauri
    /// boots. Returns immediately when no other copy is running or when a
    /// healthy instance (with its helper window) already exists.
    pub(super) fn reap() {
        let Some(exe_name) = std::env::current_exe()
            .ok()
            .and_then(|path| path.file_name().and_then(|name| name.to_str()).map(str::to_owned))
        else {
            return;
        };
        let mut siblings: Vec<(u32, HANDLE)> = Vec::new();
        let mut healthy = false;
        for _ in 0..GRACE_POLLS {
            if instance_window_exists(&exe_name) {
                healthy = true;
                break;
            }
            close_all(&mut siblings);
            siblings = sibling_processes(&exe_name);
            if siblings.is_empty() {
                break;
            }
            std::thread::sleep(POLL_INTERVAL);
        }
        if healthy || instance_window_exists(&exe_name) {
            close_all(&mut siblings);
            return;
        }
        // Other copies are alive but none owns a helper window: they are
        // stalled in startup or teardown. The highest PID among them (this
        // process) takes over and clears only older processes, so two
        // simultaneous fresh launches never terminate each other.
        let self_pid = std::process::id();
        for (pid, handle) in siblings.drain(..) {
            if pid < self_pid {
                unsafe {
                    let _ = TerminateProcess(handle, 1);
                    let _ = WaitForSingleObject(handle, 2000);
                }
            }
            let _ = unsafe { CloseHandle(handle) };
        }
    }
}

/// Windows-only startup self-healing for a stale single-instance lock holder.
pub(crate) fn reap_stale_instance() {
    #[cfg(target_os = "windows")]
    windows_impl::reap();
}