use std::sync::Mutex;

use tauri::{AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

pub(crate) const LABEL: &str = "settings";
const TAB_COUNT: usize = 5;

#[derive(Default)]
pub(crate) struct ImportDestination(Mutex<Option<uuid::Uuid>>);

/// Tab requested while the Settings window is being created; read once by the settings page.
#[derive(Default)]
pub(crate) struct PendingSettingsTab(Mutex<Option<usize>>);

impl PendingSettingsTab {
    fn store(&self, tab: Option<usize>) -> Result<(), String> {
        *self.0.lock().map_err(|error| error.to_string())? = tab.filter(|tab| *tab < TAB_COUNT);
        Ok(())
    }

    fn take(&self) -> Result<Option<usize>, String> {
        Ok(self.0.lock().map_err(|error| error.to_string())?.take())
    }
}

#[tauri::command]
pub(crate) fn take_settings_tab(
    window: WebviewWindow,
    pending: State<'_, PendingSettingsTab>,
) -> Result<Option<usize>, String> {
    if window.label() != LABEL {
        return Err("Only the settings window reads its initial tab.".to_owned());
    }
    pending.take()
}

#[tauri::command]
pub(crate) fn set_settings_import_folder(
    window: WebviewWindow,
    destination: State<'_, ImportDestination>,
    folder_id: Option<uuid::Uuid>,
) -> Result<(), String> {
    if window.label() != "main" {
        return Err("Only the main workspace sets the settings import folder.".to_owned());
    }
    *destination.0.lock().map_err(|error| error.to_string())? = folder_id;
    Ok(())
}

#[tauri::command]
pub(crate) fn get_settings_import_folder(
    window: WebviewWindow,
    destination: State<'_, ImportDestination>,
) -> Result<Option<uuid::Uuid>, String> {
    if window.label() != LABEL {
        return Err("Only the settings window reads its import folder.".to_owned());
    }
    Ok(*destination.0.lock().map_err(|error| error.to_string())?)
}

#[tauri::command]
pub(crate) async fn open_settings_window(app: AppHandle, title: String, tab: Option<usize>) -> Result<(), String> {
    if crate::lifecycle::is_global_barrier_pending(&app) {
        return Err("Wait for the workspace save before opening Settings.".to_owned());
    }
    #[cfg(debug_assertions)]
    let hidden = crate::audit::is_active(&app);
    #[cfg(not(debug_assertions))]
    let hidden = false;
    if let Some(window) = app.get_webview_window(LABEL) {
        let _ = window.set_title(&title);
        reveal(&window, hidden)?;
        if let Some(tab) = tab.filter(|tab| *tab < TAB_COUNT) {
            let _ = window.emit("note://settings-tab", tab);
        }
        return Ok(());
    }
    app.state::<PendingSettingsTab>().store(tab)?;
    let builder = WebviewWindowBuilder::new(&app, LABEL, WebviewUrl::App("index.html".into()))
        .title(&title)
        .theme(crate::menu::current_theme(&app))
        .background_color(crate::menu::window_background_color(&app))
        .inner_size(620.0, 600.0)
        .min_inner_size(500.0, 540.0)
        .max_inner_size(680.0, 760.0)
        .maximizable(false)
        .center()
        .visible(false)
        .focused(false);
    match builder.build() {
        Ok(window) => {
            #[cfg(not(target_os = "macos"))]
            let _ = window.remove_menu();
            reveal(&window, hidden)
        }
        Err(error) => match app.get_webview_window(LABEL) {
            Some(window) => {
                let _ = window.set_title(&title);
                reveal(&window, hidden)?;
                if let Some(tab) = tab.filter(|tab| *tab < TAB_COUNT) {
                    let _ = window.emit("note://settings-tab", tab);
                }
                Ok(())
            }
            None => Err(format!("Could not open Settings: {error}")),
        },
    }
}

fn reveal(window: &WebviewWindow, hidden: bool) -> Result<(), String> {
    if hidden { return Ok(()); }
    window.unminimize().and_then(|()| window.show()).and_then(|()| window.set_focus())
        .map_err(|error| error.to_string())
}
