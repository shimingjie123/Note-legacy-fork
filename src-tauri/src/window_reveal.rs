//! Reveals the main workspace window only after the frontend shell has committed its first frame.
//!
//! The window starts hidden (`visible: false`) so WebView2 can load the bundle without showing a
//! blank or half-painted window. A fallback timer guarantees the window still appears when the
//! frontend fails to report readiness (for example a script error during startup).

use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use tauri::{AppHandle, Manager, WebviewWindow};

/// How long the main window may stay hidden waiting for the frontend handshake.
const REVEAL_FALLBACK_DELAY: Duration = Duration::from_millis(2800);

#[derive(Default)]
pub(crate) struct MainWindowReveal(AtomicBool);

fn audit_active(app: &AppHandle) -> bool {
    #[cfg(debug_assertions)]
    {
        crate::audit::is_active(app)
    }
    #[cfg(not(debug_assertions))]
    {
        let _ = app;
        false
    }
}

fn reveal(window: &WebviewWindow) {
    let _ = window.show();
    let _ = window.set_focus();
}

/// Reveals the main window at most once. Returns whether this call performed the reveal.
pub(crate) fn reveal_once(app: &AppHandle, window: &WebviewWindow) -> bool {
    if window.label() != "main" || audit_active(app) {
        return false;
    }
    let Some(state) = app.try_state::<MainWindowReveal>() else {
        reveal(window);
        return true;
    };
    if state.0.swap(true, Ordering::AcqRel) {
        return false;
    }
    reveal(window);
    true
}

/// Fallback reveal so a broken frontend can never leave the app running invisibly.
pub(crate) fn schedule_fallback(app: &AppHandle) {
    let handle = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(REVEAL_FALLBACK_DELAY);
        let inner = handle.clone();
        let _ = handle.run_on_main_thread(move || {
            if let Some(window) = inner.get_webview_window("main") {
                reveal_once(&inner, &window);
            }
        });
    });
}

/// Called by the main workspace frontend once its shell is committed and ready to be shown.
#[tauri::command]
pub(crate) fn reveal_main_window(app: AppHandle, window: WebviewWindow) -> Result<(), String> {
    reveal_once(&app, &window);
    Ok(())
}