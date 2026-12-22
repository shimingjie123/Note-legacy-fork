//! Built-in AI assistant: provider settings (OpenAI-compatible base URL / model / key),
//! model discovery and streaming chat completions. The API key is protected with Windows
//! DPAPI before it is written to disk and is never returned to the webview in plain text.

use std::{
    collections::HashMap,
    fs,
    future::Future,
    io::ErrorKind,
    path::PathBuf,
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex, OnceLock,
    },
    time::Duration,
};

use base64::{engine::general_purpose::STANDARD, Engine as _};
use futures_util::future::{select, Either};
use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::{ipc::Channel, AppHandle, Manager};

const CONFIG_FILE_NAME: &str = "ai_config.json";
const CONNECT_TIMEOUT_SECS: u64 = 15;
const STREAM_READ_TIMEOUT_SECS: u64 = 180;
const TEST_READ_TIMEOUT_SECS: u64 = 60;
const MAX_MESSAGE_COUNT: usize = 200;
const MAX_TOTAL_MESSAGE_CHARS: usize = 2_000_000;

#[derive(Default)]
struct CancelToken {
    flag: AtomicBool,
    notify: tokio::sync::Notify,
}

impl CancelToken {
    fn cancel(&self) {
        self.flag.store(true, Ordering::SeqCst);
        self.notify.notify_one();
    }

    fn is_cancelled(&self) -> bool {
        self.flag.load(Ordering::SeqCst)
    }
}

fn cancellations() -> &'static Mutex<HashMap<String, Arc<CancelToken>>> {
    static MAP: OnceLock<Mutex<HashMap<String, Arc<CancelToken>>>> = OnceLock::new();
    MAP.get_or_init(|| Mutex::new(HashMap::new()))
}

/// Resolves to `None` as soon as the request is cancelled, otherwise to the future's output.
async fn cancellable<T>(future: impl Future<Output = T>, token: &CancelToken) -> Option<T> {
    if token.is_cancelled() {
        return None;
    }
    let notified = token.notify.notified();
    futures_util::pin_mut!(future);
    futures_util::pin_mut!(notified);
    match select(future, notified).await {
        Either::Left((value, _)) => Some(value),
        Either::Right(_) => None,
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct StoredAiConfig {
    #[serde(default)]
    base_url: String,
    #[serde(default)]
    model: String,
    /// DPAPI-protected API key (base64). Never expose this field to the frontend.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    api_key_protected: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct AiConfigView {
    base_url: String,
    model: String,
    has_key: bool,
    key_hint: String,
    configured: bool,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct AiConfigInput {
    base_url: String,
    model: String,
    /// `None` keeps the saved key, `Some("")` clears it, any other value replaces it.
    #[serde(default)]
    api_key: Option<String>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct AiProbeInput {
    #[serde(default)]
    base_url: Option<String>,
    #[serde(default)]
    model: Option<String>,
    /// `None` reuses the saved key; a provided value is used for this probe only.
    #[serde(default)]
    api_key: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub(crate) struct AiMessage {
    role: String,
    content: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub(crate) enum AiStreamEvent {
    Delta { text: String },
    Done { reason: Option<String>, model: Option<String> },
    Error { message: String },
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct AiTestResult {
    reply: String,
    model: String,
    latency_ms: u64,
}

fn config_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_local_data_dir()
        .map_err(|error| format!("无法定位配置目录：{error}"))?;
    fs::create_dir_all(&dir).map_err(|error| format!("无法创建配置目录：{error}"))?;
    Ok(dir.join(CONFIG_FILE_NAME))
}

fn read_stored(app: &AppHandle) -> Result<StoredAiConfig, String> {
    let path = config_path(app)?;
    match fs::read_to_string(&path) {
        Ok(raw) => serde_json::from_str(&raw).map_err(|_| "AI 配置文件格式损坏，请重新保存设置。".to_owned()),
        Err(error) if error.kind() == ErrorKind::NotFound => Ok(StoredAiConfig::default()),
        Err(error) => Err(format!("读取 AI 配置失败：{error}")),
    }
}

fn write_stored(app: &AppHandle, config: &StoredAiConfig) -> Result<(), String> {
    let path = config_path(app)?;
    let temporary = path.with_extension("json.tmp");
    let payload = serde_json::to_vec_pretty(config).map_err(|error| format!("序列化 AI 配置失败：{error}"))?;
    fs::write(&temporary, payload).map_err(|error| format!("写入 AI 配置失败：{error}"))?;
    fs::rename(&temporary, &path).map_err(|error| {
        let _ = fs::remove_file(&temporary);
        format!("保存 AI 配置失败：{error}")
    })
}

#[cfg(target_os = "windows")]
fn protect_secret(plain: &str) -> Result<String, String> {
    use windows::Win32::Foundation::{LocalFree, HLOCAL};
    use windows::Win32::Security::Cryptography::{
        CryptProtectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB,
    };
    let bytes = plain.as_bytes();
    let input = CRYPT_INTEGER_BLOB { cbData: bytes.len() as u32, pbData: bytes.as_ptr() as *mut u8 };
    let mut output = CRYPT_INTEGER_BLOB::default();
    unsafe {
        CryptProtectData(
            &input,
            windows::core::PCWSTR::null(),
            None,
            None,
            None,
            CRYPTPROTECT_UI_FORBIDDEN,
            &mut output,
        )
    }
    .map_err(|error| format!("系统凭据加密失败：{error}"))?;
    let protected = unsafe { std::slice::from_raw_parts(output.pbData, output.cbData as usize).to_vec() };
    unsafe {
        let _ = LocalFree(Some(HLOCAL(output.pbData as *mut core::ffi::c_void)));
    }
    Ok(STANDARD.encode(protected))
}

#[cfg(target_os = "windows")]
fn unprotect_secret(encoded: &str) -> Result<String, String> {
    use windows::Win32::Foundation::{LocalFree, HLOCAL};
    use windows::Win32::Security::Cryptography::{
        CryptUnprotectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB,
    };
    let blob = STANDARD.decode(encoded).map_err(|error| format!("凭据数据无法解码：{error}"))?;
    let input = CRYPT_INTEGER_BLOB { cbData: blob.len() as u32, pbData: blob.as_ptr() as *mut u8 };
    let mut output = CRYPT_INTEGER_BLOB::default();
    unsafe {
        CryptUnprotectData(&input, None, None, None, None, CRYPTPROTECT_UI_FORBIDDEN, &mut output)
    }
    .map_err(|error| format!("系统凭据解密失败：{error}"))?;
    let bytes = unsafe { std::slice::from_raw_parts(output.pbData, output.cbData as usize).to_vec() };
    unsafe {
        let _ = LocalFree(Some(HLOCAL(output.pbData as *mut core::ffi::c_void)));
    }
    String::from_utf8(bytes).map_err(|_| "凭据内容不是有效的文本。".to_owned())
}

#[cfg(not(target_os = "windows"))]
fn protect_secret(plain: &str) -> Result<String, String> {
    Ok(STANDARD.encode(plain.as_bytes()))
}

#[cfg(not(target_os = "windows"))]
fn unprotect_secret(encoded: &str) -> Result<String, String> {
    let bytes = STANDARD.decode(encoded).map_err(|error| format!("凭据数据无法解码：{error}"))?;
    String::from_utf8(bytes).map_err(|_| "凭据内容不是有效的文本。".to_owned())
}

fn key_hint(key: &str) -> String {
    let chars: Vec<char> = key.chars().collect();
    if chars.len() <= 8 {
        return "••••••".to_owned();
    }
    let head: String = chars[..3].iter().collect();
    let tail: String = chars[chars.len() - 4..].iter().collect();
    format!("{head}…{tail}")
}

fn saved_key(config: &StoredAiConfig) -> String {
    config
        .api_key_protected
        .as_deref()
        .and_then(|encoded| unprotect_secret(encoded).ok())
        .unwrap_or_default()
}

fn view_of(config: &StoredAiConfig) -> AiConfigView {
    let key = saved_key(config);
    let has_key = !key.is_empty();
    AiConfigView {
        base_url: config.base_url.clone(),
        model: config.model.clone(),
        key_hint: if has_key { key_hint(&key) } else { String::new() },
        configured: !config.base_url.trim().is_empty() && !config.model.trim().is_empty(),
        has_key,
    }
}

fn validate_base_url(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim().trim_end_matches('/').to_owned();
    if trimmed.is_empty() {
        return Err("请填写服务地址（Base URL）。".to_owned());
    }
    let url = reqwest::Url::parse(&trimmed).map_err(|_| "服务地址格式不正确，请填写完整的 http(s) 地址。".to_owned())?;
    if !matches!(url.scheme(), "http" | "https") {
        return Err("服务地址必须以 http:// 或 https:// 开头。".to_owned());
    }
    if url.host_str().is_none() {
        return Err("服务地址缺少主机名。".to_owned());
    }
    if url.query().is_some() || url.fragment().is_some() {
        return Err("服务地址不能包含 ? 或 # 参数，只需填写到 /v1 或 /chat/completions 即可。".to_owned());
    }
    if !url.username().is_empty() || url.password().is_some() {
        return Err("服务地址中不要直接包含用户名或密码，请在 API Key 中填写凭据。".to_owned());
    }
    Ok(trimmed)
}

/// Two base URLs are the same provider origin when scheme, host and port match.
fn same_origin(left: &str, right: &str) -> bool {
    match (reqwest::Url::parse(left.trim()), reqwest::Url::parse(right.trim())) {
        (Ok(a), Ok(b)) => {
            a.scheme() == b.scheme()
                && a.host_str().map(str::to_ascii_lowercase) == b.host_str().map(str::to_ascii_lowercase)
                && a.port_or_known_default() == b.port_or_known_default()
        }
        _ => false,
    }
}

/// Accepts a base URL (with or without `/v1`) or a full `/chat/completions` endpoint.
fn chat_endpoint(base_url: &str) -> String {
    let trimmed = base_url.trim().trim_end_matches('/');
    let path = reqwest::Url::parse(trimmed).map(|url| url.path().trim_end_matches('/').to_owned()).unwrap_or_default();
    if path.ends_with("/chat/completions") {
        return trimmed.to_owned();
    }
    if path.is_empty() {
        return format!("{trimmed}/v1/chat/completions");
    }
    format!("{trimmed}/chat/completions")
}

/// Derives the model list endpoint from the configured base URL.
fn models_endpoint(base_url: &str) -> String {
    let trimmed = base_url.trim().trim_end_matches('/');
    let path = reqwest::Url::parse(trimmed).map(|url| url.path().trim_end_matches('/').to_owned()).unwrap_or_default();
    if let Some(root) = path.strip_suffix("/chat/completions") {
        let root = root.trim_end_matches('/');
        let root = if root.is_empty() { "/v1".to_owned() } else { root.to_owned() };
        let host = trimmed_without_path(trimmed, &path);
        return format!("{host}{root}/models");
    }
    if path.is_empty() {
        return format!("{trimmed}/v1/models");
    }
    format!("{trimmed}/models")
}

fn trimmed_without_path(trimmed: &str, path: &str) -> String {
    trimmed.strip_suffix(path).unwrap_or(trimmed).trim_end_matches('/').to_owned()
}

fn is_local_host(raw: &str) -> bool {
    reqwest::Url::parse(raw)
        .ok()
        .and_then(|url| url.host_str().map(str::to_ascii_lowercase))
        .is_some_and(|host| host == "localhost" || host == "127.0.0.1" || host == "[::1]" || host == "::1")
}

fn describe_failure(status: reqwest::StatusCode, body: &str) -> String {
    let snippet = body.trim();
    let detail = serde_json::from_str::<Value>(snippet)
        .ok()
        .and_then(|value| {
            value
                .pointer("/error/message")
                .or_else(|| value.pointer("/error"))
                .or_else(|| value.pointer("/message"))
                .and_then(Value::as_str)
                .map(str::to_owned)
        })
        .unwrap_or_else(|| snippet.chars().take(400).collect());
    if detail.is_empty() {
        format!("AI 服务返回 HTTP {}。", status.as_u16())
    } else {
        format!("AI 服务返回 HTTP {}：{}", status.as_u16(), detail)
    }
}

fn build_client(read_timeout_secs: u64) -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .user_agent(format!("Note/{}", env!("CARGO_PKG_VERSION")))
        .connect_timeout(Duration::from_secs(CONNECT_TIMEOUT_SECS))
        .read_timeout(Duration::from_secs(read_timeout_secs))
        .build()
        .map_err(|error| format!("无法初始化网络客户端：{error}"))
}

fn ready_config(app: &AppHandle) -> Result<(StoredAiConfig, String), String> {
    let config = read_stored(app)?;
    if config.base_url.trim().is_empty() || config.model.trim().is_empty() {
        return Err("尚未配置 AI 助手。请先到「设置 → AI 助手」填写服务地址和模型。".to_owned());
    }
    let key = saved_key(&config);
    if key.is_empty() && !is_local_host(&config.base_url) {
        return Err("尚未填写 API Key。请到「设置 → AI 助手」填写后再试。".to_owned());
    }
    Ok((config, key))
}

fn request_builder(client: &reqwest::Client, endpoint: &str, key: &str) -> reqwest::RequestBuilder {
    let builder = client.post(endpoint).header("Content-Type", "application/json");
    if key.is_empty() {
        builder
    } else {
        builder.bearer_auth(key)
    }
}

#[derive(Debug, PartialEq)]
enum SseData {
    Delta(String),
    Error(String),
    Finished(Option<String>),
    Done,
    Ignore,
}

fn interpret_sse_data(data: &str) -> SseData {
    let payload = data.trim();
    if payload.is_empty() {
        return SseData::Ignore;
    }
    if payload == "[DONE]" {
        return SseData::Done;
    }
    let Ok(value) = serde_json::from_str::<Value>(payload) else {
        return SseData::Ignore;
    };
    if let Some(message) = value.pointer("/error/message").and_then(Value::as_str) {
        return SseData::Error(message.to_owned());
    }
    let choice = value.pointer("/choices/0");
    let finish = choice.and_then(|choice| choice.get("finish_reason")).and_then(Value::as_str).map(str::to_owned);
    let delta = choice
        .and_then(|choice| choice.pointer("/delta/content").or_else(|| choice.pointer("/message/content")))
        .and_then(Value::as_str)
        .map(str::to_owned);
    match delta {
        Some(text) if !text.is_empty() => SseData::Delta(text),
        _ => match finish {
            Some(reason) => SseData::Finished(Some(reason)),
            None => SseData::Ignore,
        },
    }
}

fn message_from_payload(value: &Value) -> (String, Option<String>, Option<String>) {
    let content = value
        .pointer("/choices/0/message/content")
        .and_then(Value::as_str)
        .unwrap_or_default()
        .to_owned();
    let finish = value.pointer("/choices/0/finish_reason").and_then(Value::as_str).map(str::to_owned);
    let model = value.get("model").and_then(Value::as_str).map(str::to_owned);
    (content, finish, model)
}

fn model_ids_from_payload(value: &Value) -> Vec<String> {
    let mut ids: Vec<String> = Vec::new();
    let mut push = |id: Option<&str>| {
        if let Some(id) = id.map(str::trim).filter(|id| !id.is_empty()) {
            if !ids.iter().any(|existing| existing == id) {
                ids.push(id.to_owned());
            }
        }
    };
    if let Some(list) = value.get("data").and_then(Value::as_array) {
        for entry in list {
            push(entry.get("id").or_else(|| entry.get("name")).and_then(Value::as_str));
        }
    }
    if let Some(list) = value.get("models").and_then(Value::as_array) {
        for entry in list {
            push(
                entry
                    .get("id")
                    .or_else(|| entry.get("name"))
                    .or_else(|| entry.get("model"))
                    .and_then(Value::as_str),
            );
        }
    }
    ids.sort_by_cached_key(|id| id.to_lowercase());
    ids
}

#[tauri::command]
pub(crate) async fn ai_config_get(app: AppHandle) -> Result<AiConfigView, String> {
    Ok(view_of(&read_stored(&app)?))
}

#[tauri::command]
pub(crate) async fn ai_config_set(app: AppHandle, input: AiConfigInput) -> Result<AiConfigView, String> {
    let base_url = validate_base_url(&input.base_url)?;
    let model = input.model.trim().to_owned();
    if model.is_empty() {
        return Err("请填写或选择模型名称（例如 deepseek-chat）。".to_owned());
    }
    let mut config = read_stored(&app)?;
    if input.api_key.is_none()
        && !config.api_key_protected.as_deref().is_none_or(str::is_empty)
        && !config.base_url.trim().is_empty()
        && !same_origin(&base_url, &config.base_url)
    {
        return Err("已更换服务地址，请重新填写 API Key 后再保存（不会把原 Key 发送到新的服务地址）。".to_owned());
    }
    config.base_url = base_url;
    config.model = model;
    if let Some(api_key) = input.api_key {
        let trimmed = api_key.trim();
        if trimmed.is_empty() {
            config.api_key_protected = None;
        } else {
            config.api_key_protected = Some(protect_secret(trimmed)?);
        }
    }
    write_stored(&app, &config)?;
    Ok(view_of(&config))
}

/// Resolves a draft-or-saved provider for probes (model discovery / connection test).
fn probe_target(app: &AppHandle, input: &AiProbeInput) -> Result<(String, String, String), String> {
    let config = read_stored(app)?;
    let draft_base = input.base_url.as_deref().map(str::trim).filter(|value| !value.is_empty());
    let base_url = match draft_base {
        Some(value) => validate_base_url(value)?,
        None => validate_base_url(&config.base_url)?,
    };
    // Only reuse the saved key for the saved provider; a draft pointing at another host must bring its own key.
    let reuse_saved = draft_base.is_none() || same_origin(&base_url, &config.base_url);
    let key = match input.api_key.as_deref().map(str::trim) {
        Some(value) if !value.is_empty() => value.to_owned(),
        Some(_) => String::new(),
        None if reuse_saved => saved_key(&config),
        None => String::new(),
    };
    if key.is_empty() && !is_local_host(&base_url) {
        return Err("请先填写 API Key。".to_owned());
    }
    let model = input.model.as_deref().map(str::trim).filter(|value| !value.is_empty()).map(str::to_owned).unwrap_or(config.model);
    Ok((base_url, key, model))
}

#[tauri::command]
pub(crate) async fn ai_models(app: AppHandle, input: AiProbeInput) -> Result<Vec<String>, String> {
    let (base_url, key, _) = probe_target(&app, &input)?;
    let endpoint = models_endpoint(&base_url);
    let client = build_client(TEST_READ_TIMEOUT_SECS)?;
    let mut request = client.get(&endpoint).header("Accept", "application/json");
    if !key.is_empty() {
        request = request.bearer_auth(&key);
    }
    let response = request
        .send()
        .await
        .map_err(|error| format!("无法获取模型列表：{}", friendly_transport_error(&error)))?;
    let status = response.status();
    let text = response.text().await.unwrap_or_default();
    if !status.is_success() {
        return Err(describe_failure(status, &text));
    }
    let value: Value = serde_json::from_str(&text).map_err(|_| "模型列表返回了无法识别的内容。".to_owned())?;
    let ids = model_ids_from_payload(&value);
    if ids.is_empty() {
        return Err("服务返回了空的模型列表，可直接手动填写模型名称。".to_owned());
    }
    Ok(ids)
}

fn normalize_reasoning_effort(value: Option<&str>) -> Option<&'static str> {
    match value.map(str::trim).map(str::to_ascii_lowercase).as_deref() {
        Some("none") => Some("none"),
        Some("minimal") => Some("minimal"),
        Some("low") => Some("low"),
        Some("medium") => Some("medium"),
        Some("high") => Some("high"),
        _ => None,
    }
}

/// Builds the OpenAI-compatible chat completion payload. `reasoning_effort` is
/// only sent when explicitly chosen by the user (auto leaves it to the provider).
fn chat_request_body(model: &str, messages: &[AiMessage], reasoning_effort: Option<&str>) -> Value {
    let mut body = json!({
        "model": model,
        "messages": messages.iter().map(|message| json!({ "role": message.role, "content": message.content })).collect::<Vec<_>>(),
        "stream": true,
    });
    if let Some(effort) = normalize_reasoning_effort(reasoning_effort) {
        body["reasoning_effort"] = Value::String(effort.to_owned());
    }
    body
}

#[tauri::command]
pub(crate) async fn ai_chat(
    app: AppHandle,
    request_id: String,
    model: Option<String>,
    reasoning_effort: Option<String>,
    messages: Vec<AiMessage>,
    on_event: Channel<AiStreamEvent>,
) -> Result<(), String> {
    let (config, key) = match ready_config(&app) {
        Ok(value) => value,
        Err(message) => {
            let _ = on_event.send(AiStreamEvent::Error { message });
            return Ok(());
        }
    };
    let model = model
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(str::to_owned)
        .unwrap_or_else(|| config.model.clone());
    if let Err(message) = validate_messages(&messages) {
        let _ = on_event.send(AiStreamEvent::Error { message });
        return Ok(());
    }
    let endpoint = chat_endpoint(&config.base_url);
    let client = build_client(STREAM_READ_TIMEOUT_SECS)?;
    let cancel = Arc::new(CancelToken::default());
    if let Ok(mut map) = cancellations().lock() {
        map.insert(request_id.clone(), cancel.clone());
    }
    struct CancelGuard(String);
    impl Drop for CancelGuard {
        fn drop(&mut self) {
            if let Ok(mut map) = cancellations().lock() {
                map.remove(&self.0);
            }
        }
    }
    let _guard = CancelGuard(request_id);
    let body = chat_request_body(&model, &messages, reasoning_effort.as_deref());
    let sending = request_builder(&client, &endpoint, &key)
        .header(reqwest::header::ACCEPT, "text/event-stream")
        .json(&body)
        .send();
    let response = match cancellable(sending, &cancel).await {
        None => {
            let _ = on_event.send(AiStreamEvent::Done { reason: Some("cancelled".to_owned()), model: Some(model) });
            return Ok(());
        }
        Some(Ok(response)) => response,
        Some(Err(error)) => {
            let _ = on_event.send(AiStreamEvent::Error { message: format!("无法连接 AI 服务：{}", friendly_transport_error(&error)) });
            return Ok(());
        }
    };
    let status = response.status();
    if !status.is_success() {
        let text = response.text().await.unwrap_or_default();
        let _ = on_event.send(AiStreamEvent::Error { message: describe_failure(status, &text) });
        return Ok(());
    }
    let is_event_stream = response
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .is_some_and(|value| value.to_ascii_lowercase().contains("text/event-stream"));
    let mut finish_reason: Option<String> = None;
    let mut stream_error: Option<String> = None;
    if is_event_stream {
        let mut stream = response.bytes_stream();
        let mut buffer: Vec<u8> = Vec::new();
        let mut finished = false;
        loop {
            let chunk = match cancellable(stream.next(), &cancel).await {
                None => {
                    finish_reason = Some("cancelled".to_owned());
                    break;
                }
                Some(chunk) => chunk,
            };
            let Some(chunk) = chunk else { break };
            let bytes = match chunk {
                Ok(bytes) => bytes,
                Err(error) => {
                    stream_error = Some(format!("AI 响应中断：{}", friendly_transport_error(&error)));
                    break;
                }
            };
            buffer.extend_from_slice(&bytes);
            while let Some(position) = buffer.iter().position(|byte| *byte == b'\n') {
                let raw_line: Vec<u8> = buffer.drain(..=position).collect();
                let line = String::from_utf8_lossy(&raw_line);
                let line = line.trim_end_matches(['\r', '\n']);
                let Some(data) = line.strip_prefix("data:") else { continue };
                match interpret_sse_data(data) {
                    SseData::Delta(text) => {
                        let _ = on_event.send(AiStreamEvent::Delta { text });
                    }
                    SseData::Error(message) => {
                        stream_error = Some(format!("AI 服务报错：{message}"));
                        finished = true;
                        break;
                    }
                    SseData::Finished(reason) => finish_reason = reason,
                    SseData::Done => finished = true,
                    SseData::Ignore => {}
                }
                if finished {
                    break;
                }
            }
            if finished {
                break;
            }
        }
    } else {
        let text = match cancellable(response.text(), &cancel).await {
            None => {
                let _ = on_event.send(AiStreamEvent::Done { reason: Some("cancelled".to_owned()), model: Some(model) });
                return Ok(());
            }
            Some(Ok(text)) => text,
            Some(Err(error)) => {
                let _ = on_event.send(AiStreamEvent::Error { message: format!("读取 AI 响应失败：{}", friendly_transport_error(&error)) });
                return Ok(());
            }
        };
        if text.trim_start().starts_with("data:") {
            for line in text.lines() {
                let Some(data) = line.trim_end_matches('\r').strip_prefix("data:") else { continue };
                match interpret_sse_data(data) {
                    SseData::Delta(delta) => {
                        let _ = on_event.send(AiStreamEvent::Delta { text: delta });
                    }
                    SseData::Error(message) => {
                        stream_error = Some(format!("AI 服务报错：{message}"));
                        break;
                    }
                    SseData::Finished(reason) => finish_reason = reason,
                    SseData::Done | SseData::Ignore => {}
                }
            }
        } else {
            match serde_json::from_str::<Value>(&text) {
                Ok(value) => {
                    if let Some(message) = value.pointer("/error/message").and_then(Value::as_str) {
                        stream_error = Some(format!("AI 服务报错：{message}"));
                    } else {
                        let (content, finish, _) = message_from_payload(&value);
                        let empty = content.is_empty();
                        if !empty {
                            let _ = on_event.send(AiStreamEvent::Delta { text: content });
                        }
                        finish_reason = finish;
                        if empty {
                            stream_error = Some(describe_failure(status, &text));
                        }
                    }
                }
                Err(_) => {
                    stream_error = Some("AI 服务返回了无法识别的内容。".to_owned());
                }
            }
        }
    }
    if let Some(message) = stream_error {
        let _ = on_event.send(AiStreamEvent::Error { message });
        return Ok(());
    }
    let _ = on_event.send(AiStreamEvent::Done { reason: finish_reason, model: Some(model) });
    Ok(())
}

fn friendly_transport_error(error: &reqwest::Error) -> String {
    if error.is_timeout() {
        return "请求超时，请检查网络或稍后再试。".to_owned();
    }
    if error.is_connect() {
        return "连接失败，请检查服务地址、网络或代理设置。".to_owned();
    }
    error.to_string()
}

fn validate_messages(messages: &[AiMessage]) -> Result<(), String> {
    if messages.is_empty() {
        return Err("消息列表为空。".to_owned());
    }
    if messages.len() > MAX_MESSAGE_COUNT {
        return Err("对话轮数过多，请清空对话后重试。".to_owned());
    }
    let mut total = 0usize;
    for message in messages {
        if !matches!(message.role.as_str(), "system" | "user" | "assistant") {
            return Err(format!("不支持的对话角色：{}", message.role));
        }
        total = total.saturating_add(message.content.len());
    }
    if total > MAX_TOTAL_MESSAGE_CHARS {
        return Err("对话内容过长，请清空对话或减少上下文后重试。".to_owned());
    }
    Ok(())
}

#[tauri::command]
pub(crate) async fn ai_abort(request_id: String) -> Result<(), String> {
    if let Ok(map) = cancellations().lock() {
        if let Some(token) = map.get(&request_id) {
            token.cancel();
        }
    }
    Ok(())
}

#[tauri::command]
pub(crate) async fn ai_test(app: AppHandle, input: AiProbeInput) -> Result<AiTestResult, String> {
    let (base_url, key, model) = probe_target(&app, &input)?;
    if model.trim().is_empty() {
        return Err("请先填写或选择模型名称。".to_owned());
    }
    let endpoint = chat_endpoint(&base_url);
    let client = build_client(TEST_READ_TIMEOUT_SECS)?;
    let body = json!({
        "model": model,
        "messages": [{ "role": "user", "content": "请只回复：连接成功" }],
        "stream": false,
        "max_tokens": 32,
    });
    let started = std::time::Instant::now();
    let response = request_builder(&client, &endpoint, &key)
        .json(&body)
        .send()
        .await
        .map_err(|error| format!("无法连接 AI 服务：{}", friendly_transport_error(&error)))?;
    let status = response.status();
    let text = response.text().await.map_err(|error| format!("读取 AI 响应失败：{}", friendly_transport_error(&error)))?;
    if !status.is_success() {
        return Err(describe_failure(status, &text));
    }
    let value: Value = serde_json::from_str(&text).map_err(|_| "AI 服务返回了无法识别的内容。".to_owned())?;
    let (content, _, reply_model) = message_from_payload(&value);
    Ok(AiTestResult {
        reply: content.trim().chars().take(80).collect(),
        model: reply_model.unwrap_or(model),
        latency_ms: started.elapsed().as_millis() as u64,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn endpoint_accepts_base_with_or_without_version() {
        assert_eq!(chat_endpoint("https://api.deepseek.com"), "https://api.deepseek.com/v1/chat/completions");
        assert_eq!(chat_endpoint("https://api.openai.com/v1/"), "https://api.openai.com/v1/chat/completions");
        assert_eq!(chat_endpoint("http://localhost:11434"), "http://localhost:11434/v1/chat/completions");
        assert_eq!(chat_endpoint("https://proxy.example.com/openai/v1/chat/completions"), "https://proxy.example.com/openai/v1/chat/completions");
        assert_eq!(chat_endpoint("https://proxy.example.com/api/v3"), "https://proxy.example.com/api/v3/chat/completions");
    }

    #[test]
    fn model_list_endpoint_is_derived() {
        assert_eq!(models_endpoint("https://api.deepseek.com"), "https://api.deepseek.com/v1/models");
        assert_eq!(models_endpoint("https://api.openai.com/v1"), "https://api.openai.com/v1/models");
        assert_eq!(models_endpoint("https://proxy.example.com/api/v3"), "https://proxy.example.com/api/v3/models");
        assert_eq!(models_endpoint("https://proxy.example.com/v1/chat/completions"), "https://proxy.example.com/v1/models");
    }

    #[test]
    fn model_ids_are_extracted_and_sorted() {
        let value: Value = serde_json::from_str(r#"{"data":[{"id":"qwen-plus"},{"id":"deepseek-chat"},{"id":"deepseek-chat"}]}"#).unwrap();
        assert_eq!(model_ids_from_payload(&value), vec!["deepseek-chat".to_owned(), "qwen-plus".to_owned()]);
        let ollama: Value = serde_json::from_str(r#"{"models":[{"name":"llama3.2:latest"}]}"#).unwrap();
        assert_eq!(model_ids_from_payload(&ollama), vec!["llama3.2:latest".to_owned()]);
    }

    #[test]
    fn sse_data_is_interpreted() {
        assert_eq!(interpret_sse_data("[DONE]"), SseData::Done);
        assert_eq!(interpret_sse_data(""), SseData::Ignore);
        assert_eq!(
            interpret_sse_data(r#"{"choices":[{"delta":{"content":"你好"},"finish_reason":null}]}"#),
            SseData::Delta("你好".to_owned())
        );
        assert_eq!(
            interpret_sse_data(r#"{"choices":[{"delta":{},"finish_reason":"stop"}]}"#),
            SseData::Finished(Some("stop".to_owned()))
        );
        assert_eq!(
            interpret_sse_data(r#"{"choices":[{"message":{"content":"完整回答"},"finish_reason":"stop"}]}"#),
            SseData::Delta("完整回答".to_owned())
        );
        assert_eq!(
            interpret_sse_data(r#"{"error":{"message":"invalid key"}}"#),
            SseData::Error("invalid key".to_owned())
        );
        assert_eq!(
            interpret_sse_data(r#"{"choices":[{"delta":{"content":"__ERROR__ 是正常正文"}}]}"#),
            SseData::Delta("__ERROR__ 是正常正文".to_owned())
        );
    }

    #[test]
    fn key_hint_masks_secret() {
        assert_eq!(key_hint("sk-1234567890abcdef"), "sk-…cdef");
        assert_eq!(key_hint("short"), "••••••");
    }

    #[test]
    fn base_url_validation_rejects_non_http() {
        assert!(validate_base_url("ftp://example.com").is_err());
        assert!(validate_base_url("https://api.deepseek.com/").unwrap() == "https://api.deepseek.com");
    }

    #[test]
    fn base_url_validation_rejects_query_fragment_and_credentials() {
        assert!(validate_base_url("https://api.example.com/v1?x=1").is_err());
        assert!(validate_base_url("https://api.example.com/v1#frag").is_err());
        assert!(validate_base_url("https://user:pass@api.example.com/v1").is_err());
        assert!(validate_base_url("https://user@api.example.com/v1").is_err());
        assert!(validate_base_url("https://api.example.com/v1/chat/completions").is_ok());
    }

    #[test]
    fn same_origin_compares_scheme_host_and_port_only() {
        assert!(same_origin("https://api.deepseek.com", "https://api.deepseek.com/v1"));
        assert!(same_origin("http://localhost:11434", "http://localhost:11434/v1"));
        assert!(!same_origin("https://api.deepseek.com", "https://api.moonshot.cn/v1"));
        assert!(!same_origin("http://localhost:11434", "https://localhost:11434"));
        assert!(!same_origin("https://api.deepseek.com", "https://api.deepseek.com:8443"));
        assert!(!same_origin("", "https://api.deepseek.com"));
    }

    #[test]
    fn chat_messages_are_validated() {
        assert!(validate_messages(&[]).is_err());
        assert!(validate_messages(&[AiMessage { role: "tool".to_owned(), content: "x".to_owned() }]).is_err());
        assert!(validate_messages(&[AiMessage { role: "user".to_owned(), content: "hi".to_owned() }]).is_ok());
    }

    #[test]
    fn reasoning_effort_is_optional_and_whitelisted() {
        let messages = [AiMessage { role: "user".to_owned(), content: "hi".to_owned() }];
        let auto = chat_request_body("deepseek-chat", &messages, None);
        assert!(auto.get("reasoning_effort").is_none());
        let invalid = chat_request_body("deepseek-chat", &messages, Some("ultra"));
        assert!(invalid.get("reasoning_effort").is_none());
        let high = chat_request_body("gpt-5", &messages, Some(" HIGH "));
        assert_eq!(high.get("reasoning_effort").and_then(Value::as_str), Some("high"));
        assert_eq!(high.get("model").and_then(Value::as_str), Some("gpt-5"));
        assert_eq!(normalize_reasoning_effort(Some("none")), Some("none"));
        assert_eq!(normalize_reasoning_effort(Some("minimal")), Some("minimal"));
    }

    #[cfg(target_os = "windows")]
    #[test]
    fn dpapi_roundtrip() {
        let protected = protect_secret("sk-test-secret-123").unwrap();
        assert_ne!(protected, "sk-test-secret-123");
        assert_eq!(unprotect_secret(&protected).unwrap(), "sk-test-secret-123");
    }
}