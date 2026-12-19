use tauri::AppHandle;

use crate::rich_text::document::ExportSpan;

pub(super) async fn export_pdf(
    _app: &AppHandle,
    _html: String,
    _spans: Vec<ExportSpan>,
    _title: String,
) -> Result<Vec<u8>, String> {
    Err("Native document PDF export is available on Windows.".to_owned())
}

pub(super) async fn print(
    _app: &AppHandle,
    _html: String,
    _spans: Vec<ExportSpan>,
    _title: String,
) -> Result<Option<String>, String> {
    Err("Native document printing is available on Windows.".to_owned())
}

pub(super) async fn export_html_pdf(
    _app: &AppHandle,
    _html: String,
    _title: String,
) -> Result<Vec<u8>, String> {
    Err("Native document PDF export is available on Windows.".to_owned())
}