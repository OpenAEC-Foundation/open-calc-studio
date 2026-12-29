//! An AI model of the user's own for the estimating assistant: Claude, OpenAI, a local model (Ollama) or another
//! address that speaks the OpenAI chat format.
//!
//! The requests go out from here and not from the webview, so the key never has to be in the page. The key is in the
//! credential store of the operating system. It goes in through `ai_model_set_key` and no command gives it back; the
//! page only learns whether there is one. A key belongs to one server: another address does not get it, also when
//! something else changes the settings.

use reqwest::header::{HeaderMap, HeaderValue, AUTHORIZATION};
use reqwest::Url;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::time::Duration;

const KEYRING_SERVICE: &str = "open-calc-studio-ai-model";
/// Room for a proposal of up to a hundred lines, and for the thinking that Claude counts as output.
const MAX_ANSWER_TOKENS: u32 = 16_000;

#[derive(Deserialize, Clone, Copy, PartialEq, Eq, Debug)]
#[serde(rename_all = "lowercase")]
pub enum Provider {
    Anthropic,
    Openai,
    Local,
    Other,
}

/// What the settings say (`OwnModel` in src/services/assistant/ownModel.ts). There is no key in it.
#[derive(Deserialize, Clone, Debug)]
pub struct ModelChoice {
    pub provider: Provider,
    #[serde(default)]
    pub address: String,
    #[serde(default)]
    pub model: String,
}

#[derive(Deserialize, Serialize, Clone, Debug)]
pub struct ChatTurn {
    pub role: String,
    pub content: String,
}

#[derive(Serialize, Debug, PartialEq)]
pub struct Answer {
    pub text: String,
    /// The answer ran into the limit; a proposal in it is not complete.
    pub truncated: bool,
}

/// `code` picks the text the user reads (`settings:aiModel.err…`); `detail` is what the server said.
#[derive(Serialize, Debug, PartialEq)]
pub struct AiError {
    pub code: &'static str,
    pub detail: String,
}

fn error(code: &'static str, detail: impl Into<String>) -> AiError {
    AiError { code, detail: detail.into() }
}

// ── Address ─────────────────────────────────────────────────────────────

fn is_this_computer(url: &Url) -> bool {
    matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"))
}

/// The address of the service, without the path of the request. HTTPS, or HTTP to this computer.
fn base_address(choice: &ModelChoice) -> Result<Url, AiError> {
    let typed = choice.address.trim();
    let text = match choice.provider {
        Provider::Anthropic => "https://api.anthropic.com",
        Provider::Openai => "https://api.openai.com/v1",
        Provider::Local if typed.is_empty() => "http://localhost:11434",
        Provider::Local | Provider::Other => typed,
    };
    let url = Url::parse(text).map_err(|_| error("address", ""))?;
    let here = is_this_computer(&url);
    let safe = url.scheme() == "https" || (url.scheme() == "http" && here);
    if !safe
        || url.host_str().is_none()
        || !url.username().is_empty()
        || url.password().is_some()
        || url.query().is_some()
        || url.fragment().is_some()
        // "Local" promises that nothing leaves this computer.
        || (choice.provider == Provider::Local && !here)
    {
        return Err(error("address", ""));
    }
    Ok(url)
}

/// The address the question goes to.
fn endpoint(choice: &ModelChoice) -> Result<Url, AiError> {
    let mut url = base_address(choice)?;
    let path = url.path().trim_end_matches('/').to_string();
    let path = match choice.provider {
        Provider::Anthropic => "/v1/messages".to_string(),
        Provider::Openai => "/v1/chat/completions".to_string(),
        // Ollama's own format: only there can we ask for enough context, its OpenAI format cuts a large estimate off.
        Provider::Local => {
            let root = path.strip_suffix("/v1").or_else(|| path.strip_suffix("/api")).unwrap_or(&path);
            format!("{root}/api/chat")
        }
        Provider::Other if path.ends_with("/chat/completions") => path,
        Provider::Other if path.is_empty() => "/v1/chat/completions".to_string(),
        Provider::Other => format!("{path}/chat/completions"),
    };
    url.set_path(&path);
    Ok(url)
}

/// The name of the key in the credential store: the server it is for, such as `https://api.openai.com`.
fn key_name(choice: &ModelChoice) -> Result<String, AiError> {
    Ok(base_address(choice)?.origin().ascii_serialization())
}

// ── Key ─────────────────────────────────────────────────────────────────

fn read_key(name: &str) -> Result<Option<String>, AiError> {
    match keyring::Entry::new(KEYRING_SERVICE, name).and_then(|entry| entry.get_password()) {
        Ok(key) => Ok(Some(key)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(error("keyStore", e.to_string())),
    }
}

fn write_key(name: &str, key: Option<&str>) -> Result<(), AiError> {
    let entry = keyring::Entry::new(KEYRING_SERVICE, name).map_err(|e| error("keyStore", e.to_string()))?;
    let done = match key {
        Some(key) => entry.set_password(key),
        None => match entry.delete_credential() {
            Err(keyring::Error::NoEntry) => Ok(()),
            other => other,
        },
    };
    done.map_err(|e| error("keyStore", e.to_string()))
}

/// The credential store may wait for the user (a locked keychain), so it gets a thread of its own.
async fn in_background<T: Send + 'static>(work: impl FnOnce() -> Result<T, AiError> + Send + 'static) -> Result<T, AiError> {
    tauri::async_runtime::spawn_blocking(work).await.map_err(|e| error("keyStore", e.to_string()))?
}

fn cleaned(key: Option<String>) -> Option<String> {
    key.map(|k| k.trim().to_string()).filter(|k| !k.is_empty())
}

// ── Request ─────────────────────────────────────────────────────────────

/// Context for Ollama: the text, counted generously, plus room for the answer, in steps so that the model is not
/// loaded again for every question.
fn context_size(system: &str, messages: &[ChatTurn]) -> usize {
    let characters = system.chars().count() + messages.iter().map(|m| m.content.chars().count()).sum::<usize>();
    (characters / 3 + 4096).next_power_of_two().clamp(8192, 131_072)
}

fn request_body(choice: &ModelChoice, system: &str, messages: &[ChatTurn]) -> Value {
    let model = choice.model.trim();
    // An empty message is refused by some services.
    let turns: Vec<&ChatTurn> = messages.iter().filter(|m| !m.content.trim().is_empty()).collect();
    if choice.provider == Provider::Anthropic {
        let mut body = json!({ "model": model, "max_tokens": MAX_ANSWER_TOKENS, "messages": turns });
        if !system.is_empty() {
            body["system"] = system.into();
        }
        return body;
    }
    let mut all = Vec::new();
    if !system.is_empty() {
        all.push(json!({ "role": "system", "content": system }));
    }
    all.extend(turns.iter().map(|m| json!(m)));
    if choice.provider == Provider::Local {
        // Say it when the estimate does not fit, instead of leaving half of it out in silence.
        return json!({ "model": model, "messages": all, "stream": false, "truncate": false, "shift": false,
            "options": { "num_ctx": context_size(system, messages) } });
    }
    // No limit on the answer: the name of that field differs per service.
    json!({ "model": model, "messages": all, "stream": false })
}

fn request_headers(provider: Provider, key: Option<&str>) -> Result<HeaderMap, AiError> {
    let mut headers = HeaderMap::new();
    if provider == Provider::Anthropic {
        headers.insert("anthropic-version", HeaderValue::from_static("2023-06-01"));
    }
    let needs_key = matches!(provider, Provider::Anthropic | Provider::Openai);
    match key {
        Some(key) if provider != Provider::Local => {
            let (name, text) = if provider == Provider::Anthropic {
                (reqwest::header::HeaderName::from_static("x-api-key"), key.to_string())
            } else {
                (AUTHORIZATION, format!("Bearer {key}"))
            };
            let mut value = HeaderValue::from_str(&text).map_err(|_| error("key", ""))?;
            value.set_sensitive(true);
            headers.insert(name, value);
        }
        None if needs_key => return Err(error("key", "")),
        _ => {}
    }
    Ok(headers)
}

fn client(choice: &ModelChoice, url: &Url) -> Result<reqwest::Client, AiError> {
    // A model on this computer without a graphics card is slow.
    let patience = if choice.provider == Provider::Local { 900 } else { 300 };
    let mut builder = reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(15))
        .timeout(Duration::from_secs(patience))
        // A redirect would take the key and the estimate to an address the user did not choose.
        .redirect(reqwest::redirect::Policy::none());
    if is_this_computer(url) {
        // What stays on this computer does not go through a proxy.
        builder = builder.no_proxy();
    }
    builder.build().map_err(|e| error("other", e.to_string()))
}

// ── Answer ──────────────────────────────────────────────────────────────

/// What the server said, short and without the key.
fn detail_of(status: u16, message: &str, key: Option<&str>) -> String {
    let mut text = message.trim().to_string();
    if let Some(key) = key.filter(|k| !k.is_empty()) {
        text = text.replace(key, "…");
    }
    if text.is_empty() {
        return format!("HTTP {status}");
    }
    text.chars().take(300).collect()
}

/// `{"error":{"message","type","code"}}` (Claude, OpenAI), `{"error":"…"}` (Ollama) or `{"message":"…"}`.
fn server_message(body: &Value) -> (String, String) {
    let text = |v: &Value| v.as_str().unwrap_or("").to_string();
    let found = &body["error"];
    if found.is_object() {
        return (text(&found["message"]), format!("{} {}", text(&found["type"]), text(&found["code"])));
    }
    let message = [found, &body["message"], &body["detail"]].iter().map(|v| text(v)).find(|t| !t.is_empty());
    (message.unwrap_or_default(), String::new())
}

fn read_error(status: u16, body: &Value, key: Option<&str>) -> AiError {
    let (message, kind) = server_message(body);
    let all = format!("{kind} {message}").to_lowercase();
    let has = |parts: &[&str]| parts.iter().any(|part| all.contains(part));
    let code = if status == 401 || has(&["authentication_error", "invalid_api_key"]) {
        "key"
    } else if status == 402 || has(&["insufficient_quota", "billing_error", "credit balance", "exceeded your current quota"]) {
        "quota"
    } else if status == 413 || has(&["context_length_exceeded", "context length", "context window", "prompt is too long", "request_too_large"]) {
        "tooLarge"
    } else if has(&["model_not_found"])
        || (has(&["model"]) && has(&["not_found", "not found", "does not exist", "invalid model"]))
    {
        "model"
    } else if matches!(status, 408 | 429 | 502 | 503 | 504 | 529) || has(&["overloaded", "rate_limit"]) {
        "busy"
    } else {
        "other"
    };
    // Services repeat a part of the key when they refuse it; that text adds nothing.
    error(code, if code == "key" { String::new() } else { detail_of(status, &message, key) })
}

fn read_answer(provider: Provider, status: u16, body: &str, key: Option<&str>) -> Result<Answer, AiError> {
    let value: Value = serde_json::from_str(body).unwrap_or(Value::Null);
    // Some services report an error with status 200.
    if !(200..300).contains(&status) || !value["error"].is_null() {
        return Err(read_error(status, &value, key));
    }
    let unreadable = || error("other", "The answer is not in the expected format.");
    let parts = |blocks: &Vec<Value>| {
        blocks.iter().filter(|b| b["type"] == "text").filter_map(|b| b["text"].as_str()).collect::<String>()
    };
    match provider {
        Provider::Anthropic => {
            let stop = value["stop_reason"].as_str().unwrap_or("");
            if stop == "refusal" {
                let why = value["stop_details"]["explanation"].as_str().unwrap_or("");
                return Err(error("other", detail_of(status, &format!("refusal. {why}"), key)));
            }
            let text = parts(value["content"].as_array().ok_or_else(unreadable)?);
            Ok(Answer { text, truncated: matches!(stop, "max_tokens" | "model_context_window_exceeded") })
        }
        Provider::Local => {
            let text = value["message"]["content"].as_str().ok_or_else(unreadable)?.to_string();
            Ok(Answer { text, truncated: value["done_reason"] == "length" })
        }
        Provider::Openai | Provider::Other => {
            let choice = &value["choices"][0];
            let message = choice["message"].as_object().ok_or_else(unreadable)?;
            if let Some(why) = message.get("refusal").and_then(Value::as_str).filter(|w| !w.is_empty()) {
                return Err(error("other", detail_of(status, why, key)));
            }
            let text = match message.get("content") {
                Some(Value::String(text)) => text.clone(),
                Some(Value::Array(blocks)) => parts(blocks),
                _ => String::new(),
            };
            Ok(Answer { text, truncated: choice["finish_reason"] == "length" })
        }
    }
}

fn read_failure(e: reqwest::Error) -> AiError {
    let code = if e.is_timeout() && !e.is_connect() { "busy" } else { "unreachable" };
    error(code, e.without_url().to_string())
}

// ── Commands ────────────────────────────────────────────────────────────

/// Ask the model. `key` is only for trying a key that is not saved yet: empty means "without a key"; when it is left
/// out, the saved key of this server is used.
#[tauri::command]
pub async fn ai_model_ask(
    choice: ModelChoice,
    system: String,
    messages: Vec<ChatTurn>,
    key: Option<String>,
) -> Result<Answer, AiError> {
    let url = endpoint(&choice)?;
    let key = if choice.provider == Provider::Local {
        None
    } else if key.is_some() {
        cleaned(key)
    } else {
        let name = key_name(&choice)?;
        in_background(move || read_key(&name)).await?
    };
    let headers = request_headers(choice.provider, key.as_deref())?;
    let response = client(&choice, &url)?
        .post(url)
        .headers(headers)
        .json(&request_body(&choice, &system, &messages))
        .send()
        .await
        .map_err(read_failure)?;
    let status = response.status().as_u16();
    let body = response.text().await.map_err(read_failure)?;
    read_answer(choice.provider, status, &body, key.as_deref())
}

/// Whether there is a key for this server; never the key itself.
#[tauri::command]
pub async fn ai_model_has_key(choice: ModelChoice) -> Result<bool, AiError> {
    let name = key_name(&choice)?;
    in_background(move || read_key(&name)).await.map(|key| key.is_some())
}

/// Save the key for this server, or remove it when `key` is empty.
#[tauri::command]
pub async fn ai_model_set_key(choice: ModelChoice, key: Option<String>) -> Result<(), AiError> {
    let name = key_name(&choice)?;
    in_background(move || write_key(&name, cleaned(key).as_deref())).await
}

#[cfg(test)]
mod tests {
    use super::*;

    fn choice(provider: Provider, address: &str, model: &str) -> ModelChoice {
        ModelChoice { provider, address: address.into(), model: model.into() }
    }
    fn turn(role: &str, content: &str) -> ChatTurn {
        ChatTurn { role: role.into(), content: content.into() }
    }
    fn code(provider: Provider, status: u16, body: &str) -> &'static str {
        read_answer(provider, status, body, Some("sk-secret")).unwrap_err().code
    }

    #[test]
    fn sends_each_service_its_own_format() {
        let talk = [turn("user", "Total?"), turn("assistant", " "), turn("user", "Hours?")];

        let claude = choice(Provider::Anthropic, "", " claude-opus-5-5 ");
        assert_eq!(endpoint(&claude).unwrap().as_str(), "https://api.anthropic.com/v1/messages");
        let body = request_body(&claude, "The estimate", &talk);
        assert_eq!(body["model"], "claude-opus-5-5");
        assert_eq!(body["system"], "The estimate");
        assert_eq!(body["max_tokens"], 16_000);
        assert_eq!(body["messages"], json!([{ "role": "user", "content": "Total?" }, { "role": "user", "content": "Hours?" }]));
        let headers = request_headers(Provider::Anthropic, Some("sk-secret")).unwrap();
        assert_eq!(headers["x-api-key"], "sk-secret");
        assert_eq!(headers["anthropic-version"], "2023-06-01");
        assert!(!format!("{headers:?}").contains("sk-secret"));

        let openai = choice(Provider::Openai, "http://ignored.example", "a-model");
        assert_eq!(endpoint(&openai).unwrap().as_str(), "https://api.openai.com/v1/chat/completions");
        let body = request_body(&openai, "The estimate", &talk);
        assert_eq!(body["messages"][0], json!({ "role": "system", "content": "The estimate" }));
        assert_eq!(body["messages"].as_array().unwrap().len(), 3);
        assert_eq!(request_headers(Provider::Openai, Some("sk-secret")).unwrap()[AUTHORIZATION], "Bearer sk-secret");

        let local = choice(Provider::Local, "", "llama");
        assert_eq!(endpoint(&local).unwrap().as_str(), "http://localhost:11434/api/chat");
        let body = request_body(&local, &"x".repeat(60_000), &talk);
        assert_eq!(body["options"]["num_ctx"], 32_768);
        assert_eq!(body["truncate"], false);
        // A key is never sent to a local model.
        assert!(request_headers(Provider::Local, Some("sk-secret")).unwrap().is_empty());
    }

    #[test]
    fn finds_the_chat_address_of_another_service() {
        for (typed, expected) in [
            ("https://ai.example.com", "https://ai.example.com/v1/chat/completions"),
            ("https://ai.example.com/api/v1/", "https://ai.example.com/api/v1/chat/completions"),
            ("https://ai.example.com/v1/chat/completions", "https://ai.example.com/v1/chat/completions"),
            ("http://localhost:1234/v1", "http://localhost:1234/v1/chat/completions"),
        ] {
            assert_eq!(endpoint(&choice(Provider::Other, typed, "m")).unwrap().as_str(), expected);
        }
        for typed in ["http://127.0.0.1:11434/v1", "http://127.0.0.1:11434/", "http://127.0.0.1:11434/api"] {
            assert_eq!(endpoint(&choice(Provider::Local, typed, "m")).unwrap().as_str(), "http://127.0.0.1:11434/api/chat");
        }
    }

    #[test]
    fn refuses_an_unsafe_address() {
        for typed in [
            "", "not an address", "http://ai.example.com", "http://192.168.1.5:11434", "http://localhost.example.com",
            "ftp://localhost", "https://user:password@ai.example.com", "https://ai.example.com/v1?key=secret",
        ] {
            assert_eq!(endpoint(&choice(Provider::Other, typed, "m")).unwrap_err().code, "address", "accepted {typed}");
        }
        assert_eq!(endpoint(&choice(Provider::Local, "https://ai.example.com", "m")).unwrap_err().code, "address");
    }

    #[test]
    fn a_key_belongs_to_one_server() {
        let name = |provider, address| key_name(&choice(provider, address, "m")).unwrap();
        assert_eq!(name(Provider::Openai, ""), "https://api.openai.com");
        assert_eq!(name(Provider::Other, "https://ai.example.com/v1"), "https://ai.example.com");
        assert_ne!(name(Provider::Other, "https://ai.example.com:8443"), name(Provider::Other, "https://ai.example.com"));
        assert_ne!(name(Provider::Anthropic, ""), name(Provider::Openai, ""));
    }

    #[test]
    fn asks_for_a_key_where_one_is_needed() {
        assert_eq!(request_headers(Provider::Anthropic, None).unwrap_err().code, "key");
        assert_eq!(request_headers(Provider::Openai, None).unwrap_err().code, "key");
        assert!(request_headers(Provider::Other, None).unwrap().is_empty());
        assert_eq!(request_headers(Provider::Openai, Some("two\nlines")).unwrap_err().code, "key");
        assert_eq!(cleaned(Some("  ".into())), None);
        assert_eq!(cleaned(Some(" sk \n".into())), Some("sk".into()));
    }

    #[test]
    fn reads_the_answer_of_each_service() {
        let answer = |text: &str, truncated| Answer { text: text.into(), truncated };
        let claude = r#"{"content":[{"type":"thinking","thinking":""},{"type":"text","text":"Hel"},{"type":"text","text":"lo"}],"stop_reason":"end_turn"}"#;
        assert_eq!(read_answer(Provider::Anthropic, 200, claude, None).unwrap(), answer("Hello", false));
        let cut = r#"{"content":[{"type":"text","text":"Hel"}],"stop_reason":"max_tokens"}"#;
        assert_eq!(read_answer(Provider::Anthropic, 200, cut, None).unwrap(), answer("Hel", true));
        let openai = r#"{"choices":[{"message":{"role":"assistant","content":"Hello"},"finish_reason":"stop"}],"error":null}"#;
        assert_eq!(read_answer(Provider::Openai, 200, openai, None).unwrap(), answer("Hello", false));
        let cut = r#"{"choices":[{"message":{"content":[{"type":"text","text":"Hel"}]},"finish_reason":"length"}]}"#;
        assert_eq!(read_answer(Provider::Other, 200, cut, None).unwrap(), answer("Hel", true));
        let local = r#"{"message":{"role":"assistant","content":"Hello"},"done":true,"done_reason":"stop"}"#;
        assert_eq!(read_answer(Provider::Local, 200, local, None).unwrap(), answer("Hello", false));
        assert_eq!(code(Provider::Other, 200, "<html>sign in</html>"), "other");
        assert_eq!(code(Provider::Anthropic, 200, r#"{"content":[],"stop_reason":"refusal"}"#), "other");
    }

    #[test]
    fn tells_errors_apart() {
        use Provider::*;
        assert_eq!(code(Anthropic, 401, r#"{"type":"error","error":{"type":"authentication_error","message":"invalid x-api-key"}}"#), "key");
        assert_eq!(code(Openai, 401, r#"{"error":{"message":"Incorrect API key provided: sk-se***ret.","code":"invalid_api_key"}}"#), "key");
        assert_eq!(code(Anthropic, 404, r#"{"error":{"type":"not_found_error","message":"model: claude-nope"}}"#), "model");
        assert_eq!(code(Openai, 404, r#"{"error":{"message":"The model `nope` does not exist","code":"model_not_found"}}"#), "model");
        assert_eq!(code(Local, 404, r#"{"error":"model 'nope' not found"}"#), "model");
        assert_eq!(code(Anthropic, 400, r#"{"error":{"type":"invalid_request_error","message":"Your credit balance is too low to access the Anthropic API."}}"#), "quota");
        assert_eq!(code(Openai, 429, r#"{"error":{"message":"You exceeded your current quota","type":"insufficient_quota"}}"#), "quota");
        assert_eq!(code(Openai, 429, r#"{"error":{"message":"Rate limit reached for the model","type":"requests"}}"#), "busy");
        assert_eq!(code(Anthropic, 529, r#"{"error":{"type":"overloaded_error","message":"Overloaded"}}"#), "busy");
        assert_eq!(code(Local, 400, r#"{"error":"the input length exceeds the context length"}"#), "tooLarge");
        assert_eq!(code(Anthropic, 400, r#"{"error":{"type":"invalid_request_error","message":"prompt is too long: 1200000 tokens"}}"#), "tooLarge");
        assert_eq!(code(Other, 200, r#"{"error":{"message":"Provider returned error","code":502}}"#), "other");
        assert_eq!(read_answer(Other, 404, "404 page not found", None).unwrap_err(), error("other", "HTTP 404"));
        assert_eq!(read_answer(Other, 301, "", None).unwrap_err(), error("other", "HTTP 301"));
    }

    #[test]
    fn never_repeats_the_key() {
        let echo = r#"{"error":{"message":"Header Authorization: Bearer sk-secret is not allowed"}}"#;
        let shown = read_answer(Provider::Other, 400, echo, Some("sk-secret")).unwrap_err();
        assert_eq!(shown, error("other", "Header Authorization: Bearer … is not allowed"));
        let refused = read_answer(Provider::Openai, 401, r#"{"error":{"message":"Incorrect API key provided: sk-se***ret"}}"#, Some("sk-secret"));
        assert_eq!(refused.unwrap_err(), error("key", ""));
    }

    #[test]
    fn says_so_when_nothing_answers() {
        // Port 9 of this computer: nothing listens there.
        let ask = ai_model_ask(choice(Provider::Local, "http://127.0.0.1:9", "m"), String::new(), vec![turn("user", "Hi")], None);
        assert_eq!(tauri::async_runtime::block_on(ask).unwrap_err().code, "unreachable");
    }
}
