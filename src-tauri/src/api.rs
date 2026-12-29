//! Local REST API for Open Calc Studio.
//!
//! Runs an axum HTTP server on 127.0.0.1:9742 (the WS bridge uses 9741).
//! Anything the UI can do is reachable here:
//!   - GET endpoints serve a snapshot of the live state (the webview pushes
//!     state updates into a `Mutex<ApiSnapshot>` via `Manager::state()`).
//!   - POST/PATCH/PUT/DELETE endpoints emit the same `mcp-mutation` Tauri
//!     event used by the WebSocket bridge, so the existing mcpBridge.ts
//!     handler applies the change to the Zustand store.
//!
//! Auth: loopback-only binding + an `Authorization: Bearer <key>` header with
//! the key of this start (see `local_key`). Only `health` and `openapi.json`
//! answer without it. No TLS (loopback only).

use crate::local_key::LocalKey;
use axum::{
    extract::{Path, Request, State},
    http::{HeaderMap, StatusCode},
    middleware::{self, Next},
    response::{IntoResponse, Json, Response},
    routing::{delete, get, patch, post, put},
    Router,
};
use log::{error, info, warn};
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter};

/// Port the REST API listens on.
const API_PORT: u16 = 9742;

/// Snapshot of the live UI state. The webview pushes updates here via a
/// Tauri command (see `api_push_state` in lib.rs). GET endpoints read from
/// this snapshot; if empty, they return 503 with a hint to interact with
/// the UI first.
#[derive(Default)]
pub struct ApiSnapshot {
    pub schedule: Option<Value>,
    pub items: Vec<Value>,
    pub company_info: Option<Value>,
    pub sub_sheets: Vec<Value>,
    pub branches: Vec<Value>,
    pub branches_enabled: bool,
    pub active_branch_id: Option<String>,
    pub resource_library: Vec<Value>,
    pub documents: Vec<Value>,
    pub active_document_id: Option<String>,
    pub staart_breakdown: Option<Value>,
}

impl ApiSnapshot {
    /// Take over what the webview pushed. A field that is not there did not
    /// change and stays as it is; `null` means that it has no value now.
    pub fn apply(&mut self, changes: Map<String, Value>) {
        for (field, value) in changes {
            match field.as_str() {
                "schedule" => self.schedule = value_or_none(value),
                "items" => self.items = list(value),
                "companyInfo" => self.company_info = value_or_none(value),
                "subSheets" => self.sub_sheets = list(value),
                "branches" => self.branches = list(value),
                "branchesEnabled" => self.branches_enabled = value == Value::Bool(true),
                "activeBranchId" => self.active_branch_id = text(value),
                "resourceLibrary" => self.resource_library = list(value),
                "documents" => self.documents = list(value),
                "activeDocumentId" => self.active_document_id = text(value),
                "staartBreakdown" => self.staart_breakdown = value_or_none(value),
                _ => warn!("api_push_state: unknown field {field}"),
            }
        }
    }
}

fn value_or_none(value: Value) -> Option<Value> {
    Some(value).filter(|v| !v.is_null())
}

fn text(value: Value) -> Option<String> {
    match value {
        Value::String(text) => Some(text),
        _ => None,
    }
}

fn list(value: Value) -> Vec<Value> {
    match value {
        Value::Array(values) => values,
        _ => Vec::new(),
    }
}

pub type SharedSnapshot = Arc<Mutex<ApiSnapshot>>;

/// Antwoorden waarop een REST-aanroep wacht, per `requestId`. Exports
/// (PDF, IFC) worden door de webview uitgevoerd; die meldt het resultaat
/// terug via het Tauri-commando `api_export_result` (lib.rs), zodat de
/// aanroeper een echte fout ziet in plaats van altijd "success".
pub type PendingResults = Arc<Mutex<HashMap<String, tokio::sync::oneshot::Sender<Value>>>>;

/// Hoelang een export-aanroep op de webview wacht.
const EXPORT_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(90);

#[derive(Clone)]
struct AppState {
    app: AppHandle,
    snapshot: SharedSnapshot,
    pending: PendingResults,
}

/// What a request has to pass; see `require_key`.
#[derive(Clone)]
struct Gate {
    key: Arc<LocalKey>,
    port: u16,
}

pub fn api_port() -> u16 {
    std::env::var("OCS_API_PORT").ok().and_then(|v| v.parse::<u16>().ok()).unwrap_or(API_PORT)
}

/// Spawn the REST API server on a background tokio task.
pub fn start_api_server(app: AppHandle, snapshot: SharedSnapshot, pending: PendingResults, key: Arc<LocalKey>) {
    let port = api_port();
    let state = AppState { app, snapshot, pending };
    let gate = Gate { key: key.clone(), port };

    tauri::async_runtime::spawn(async move {
        let app = build_router(state, gate);

        let addr = format!("127.0.0.1:{}", port);
        match tokio::net::TcpListener::bind(&addr).await {
            Ok(listener) => {
                info!("[REST API] Listening on http://{}", addr);
                if let Err(e) = key.publish(port) {
                    error!("[REST API] Cannot write the key, so no program can connect: {}", e);
                }
                if let Err(e) = axum::serve(listener, app).await {
                    error!("[REST API] Server crashed: {}", e);
                }
            }
            Err(e) => {
                error!("[REST API] Failed to bind to {}: {}", addr, e);
            }
        }
    });
}

fn build_router(state: AppState, gate: Gate) -> Router {
    Router::new()
        .route("/api/v1/command", post(post_command).layer(axum::extract::DefaultBodyLimit::max(150 * 1024 * 1024)))
        // Budget
        .route("/api/v1/budget", get(get_budget))
        .route("/api/v1/budget/summary", get(get_budget_summary))
        .route("/api/v1/budget/recalculate", post(post_recalculate))
        // Items
        .route("/api/v1/items", get(get_items).post(post_item))
        .route("/api/v1/items/:id", get(get_item).patch(patch_item).delete(delete_item))
        .route("/api/v1/items/:id/move", post(post_item_move))
        // Schedule
        .route("/api/v1/schedule", get(get_schedule).patch(patch_schedule))
        // Company info
        .route("/api/v1/company-info", get(get_company_info).put(put_company_info))
        // Staart
        .route("/api/v1/staart", get(get_staart).put(put_staart))
        // Sheets
        .route("/api/v1/sheets", get(get_sheets).post(post_sheet))
        .route("/api/v1/sheets/:id", patch(patch_sheet).delete(delete_sheet))
        .route("/api/v1/sheets/:id/cells", get(get_cells))
        .route("/api/v1/sheets/:id/cells/:cell_ref", put(put_cell))
        // Branches
        .route("/api/v1/branches", get(get_branches).post(post_branch))
        .route("/api/v1/branches/:id", delete(delete_branch))
        // Resources
        .route("/api/v1/resources", get(get_resources).post(post_resource))
        // Files
        .route("/api/v1/open", post(post_open))
        .route("/api/v1/save", post(post_save))
        // Exports
        .route("/api/v1/export/pdf", post(post_export_pdf))
        .route("/api/v1/export/ifc", post(post_export_ifc))
        // Imports
        .route("/api/v1/import/cuf", post(post_import_cuf))
        .route("/api/v1/import/wpcalc", post(post_import_wpcalc))
        .route("/api/v1/import/xtb", post(post_import_xtb))
        // Documents (tabs)
        .route("/api/v1/documents", get(get_documents).post(post_document))
        .route("/api/v1/documents/:id", delete(delete_document))
        // Every address above asks for the key, before it reads the request.
        .route_layer(middleware::from_fn_with_state(gate, require_key))
        // Meta: these answer without it.
        .route("/api/v1/health", get(health))
        .route("/api/v1/openapi.json", get(openapi_spec))
        .with_state(state)
}

// ─── Auth ───────────────────────────────────────────────────────────────

async fn require_key(State(gate): State<Gate>, request: Request, next: Next) -> Result<Response, ApiError> {
    gate.check(request.headers())?;
    Ok(next.run(request).await)
}

impl Gate {
    fn check(&self, headers: &HeaderMap) -> Result<(), ApiError> {
        let header = |name: &str| headers.get(name).and_then(|h| h.to_str().ok());
        // A web page can give its own name this address (DNS rebinding); then that name is still in `Host`.
        if header("host").is_some_and(|host| !matches!(host.split(':').next(), Some("127.0.0.1" | "localhost"))) {
            return Err(ApiError::new(StatusCode::FORBIDDEN, "use http://127.0.0.1"));
        }
        if !self.key.accepts(header("authorization")) {
            return Err(ApiError::with_detail(StatusCode::UNAUTHORIZED, "missing or invalid Authorization header", self.key.refusal(self.port)));
        }
        Ok(())
    }
}

// ─── Error helper ───────────────────────────────────────────────────────

#[derive(Debug, Serialize)]
struct ApiError {
    error: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    detail: Option<String>,
    #[serde(skip)]
    status: StatusCode,
}

impl ApiError {
    fn new(status: StatusCode, msg: impl Into<String>) -> Self {
        Self { error: msg.into(), detail: None, status }
    }
    fn with_detail(status: StatusCode, msg: impl Into<String>, detail: impl Into<String>) -> Self {
        Self { error: msg.into(), detail: Some(detail.into()), status }
    }
    fn unavailable() -> Self {
        Self::with_detail(
            StatusCode::SERVICE_UNAVAILABLE,
            "no state snapshot available",
            "interact with the UI once so the snapshot is populated",
        )
    }
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        let status = self.status;
        (status, Json(self)).into_response()
    }
}

// ─── Helpers ────────────────────────────────────────────────────────────

fn emit_mutation(state: &AppState, action: &str, data: Value) -> Result<(), ApiError> {
    #[derive(Serialize, Clone)]
    struct Payload {
        action: String,
        data: Value,
    }
    state
        .app
        .emit("mcp-mutation", Payload { action: action.to_string(), data })
        .map_err(|e| {
            warn!("[REST API] emit failed for action {}: {}", action, e);
            ApiError::new(StatusCode::INTERNAL_SERVER_ERROR, format!("emit failed: {}", e))
        })
}

/// Stuur een mutatie naar de webview en wacht op het resultaat dat die via
/// `api_export_result` terugmeldt. `data` krijgt een `requestId` mee.
/// Fout uit de webview → 500 met de melding; geen antwoord → 504.
async fn emit_and_await(state: &AppState, action: &str, mut data: Value) -> Result<Value, ApiError> {
    let request_id = format!("{:016x}{:016x}", rand::random::<u64>(), rand::random::<u64>());
    let (tx, rx) = tokio::sync::oneshot::channel();
    state
        .pending
        .lock()
        .map_err(|_| ApiError::new(StatusCode::INTERNAL_SERVER_ERROR, "pending lock poisoned"))?
        .insert(request_id.clone(), tx);
    if let Value::Object(map) = &mut data {
        map.insert("requestId".into(), Value::String(request_id.clone()));
    }
    if let Err(e) = emit_mutation(state, action, data) {
        if let Ok(mut p) = state.pending.lock() { p.remove(&request_id); }
        return Err(e);
    }
    match tokio::time::timeout(EXPORT_TIMEOUT, rx).await {
        Ok(Ok(result)) => {
            if result.get("success").and_then(|v| v.as_bool()).unwrap_or(false) {
                Ok(result)
            } else {
                let msg = result.get("error").and_then(|v| v.as_str()).unwrap_or("export failed");
                Err(ApiError::new(StatusCode::INTERNAL_SERVER_ERROR, msg))
            }
        }
        Ok(Err(_)) => Err(ApiError::new(StatusCode::INTERNAL_SERVER_ERROR, "UI dropped the request")),
        Err(_) => {
            if let Ok(mut p) = state.pending.lock() { p.remove(&request_id); }
            Err(ApiError::new(
                StatusCode::GATEWAY_TIMEOUT,
                "no response from the UI within 90 s (is the app window open and a budget loaded?)",
            ))
        }
    }
}

/// Aangeroepen vanuit het Tauri-commando `api_export_result`: lever het
/// antwoord af bij de wachtende REST-aanroep. Onbekende ids (time-out al
/// verstreken) worden genegeerd.
pub fn resolve_pending(pending: &PendingResults, request_id: &str, result: Value) {
    if let Some(tx) = pending.lock().ok().and_then(|mut p| p.remove(request_id)) {
        let _ = tx.send(result);
    }
}

fn snapshot_or_unavailable(state: &AppState) -> Result<std::sync::MutexGuard<'_, ApiSnapshot>, ApiError> {
    let guard = state
        .snapshot
        .lock()
        .map_err(|_| ApiError::new(StatusCode::INTERNAL_SERVER_ERROR, "snapshot poisoned"))?;
    if guard.schedule.is_none() && guard.items.is_empty() {
        return Err(ApiError::unavailable());
    }
    Ok(guard)
}

// ─── Meta handlers ──────────────────────────────────────────────────────

async fn health() -> Json<Value> {
    Json(json!({
        "status": "ok",
        "version": env!("CARGO_PKG_VERSION"),
        "api": "v1",
    }))
}

async fn openapi_spec() -> Json<Value> {
    // Inline minimal OpenAPI 3.0 spec; the full doc lives in docs/api/openapi.json.
    Json(json!({
        "openapi": "3.0.3",
        "info": {
            "title": "Open Calc Studio Local API",
            "version": env!("CARGO_PKG_VERSION"),
            "description": "Loopback REST API. Companion to the MCP server (port 9741)."
        },
        "servers": [{ "url": "http://127.0.0.1:9742" }],
        "components": { "securitySchemes": { "key": { "type": "http", "scheme": "bearer", "description": "New at every start of the app; see docs/api/README.md for the file it is in." } } },
        "security": [{ "key": [] }],
        "paths": openapi_paths()
    }))
}

fn openapi_paths() -> Value {
    json!({
        "/api/v1/health": { "get": { "summary": "Liveness probe", "responses": { "200": { "description": "OK" } } } },
        "/api/v1/budget": { "get": { "summary": "Full project (schedule + items + companyInfo)", "responses": { "200": { "description": "OK" } } } },
        "/api/v1/budget/summary": { "get": { "summary": "Chapter totals + staart breakdown", "responses": { "200": { "description": "OK" } } } },
        "/api/v1/items": {
            "get": { "summary": "List items (optional ?rowType= ?parentId=)" },
            "post": { "summary": "Create an item" }
        },
        "/api/v1/items/{id}": {
            "get": { "summary": "Get one item" },
            "patch": { "summary": "Update fields of an item" },
            "delete": { "summary": "Delete an item (+ descendants)" }
        },
        "/api/v1/items/{id}/move": { "post": { "summary": "Move item (body: targetId, position)" } },
        "/api/v1/budget/recalculate": { "post": { "summary": "Trigger recalculation" } },
        "/api/v1/schedule": { "get": {}, "patch": {} },
        "/api/v1/company-info": { "get": {}, "put": {} },
        "/api/v1/staart": { "get": {}, "put": {} },
        "/api/v1/sheets": { "get": {}, "post": {} },
        "/api/v1/sheets/{id}": { "patch": {}, "delete": {} },
        "/api/v1/sheets/{id}/cells": { "get": {} },
        "/api/v1/sheets/{id}/cells/{ref}": { "put": {} },
        "/api/v1/branches": { "get": {}, "post": {} },
        "/api/v1/branches/{id}": { "delete": {} },
        "/api/v1/resources": { "get": {}, "post": {} },
        "/api/v1/open": { "post": { "summary": "Open a file (body: { filePath })" } },
        "/api/v1/save": { "post": { "summary": "Save current budget (body: { filePath })" } },
        "/api/v1/export/pdf": { "post": {} },
        "/api/v1/export/ifc": { "post": {} },
        "/api/v1/import/cuf": { "post": {} },
        "/api/v1/import/wpcalc": { "post": {} },
        "/api/v1/import/xtb": { "post": {} },
        "/api/v1/documents": { "get": {}, "post": {} },
        "/api/v1/documents/{id}": { "delete": {} }
    })
}

// ─── GET endpoints (read from snapshot) ─────────────────────────────────

async fn get_budget(State(state): State<AppState>) -> Result<Json<Value>, ApiError> {
    let snap = snapshot_or_unavailable(&state)?;
    Ok(Json(json!({
        "schedule": snap.schedule,
        "items": snap.items,
        "companyInfo": snap.company_info,
    })))
}

async fn get_budget_summary(State(state): State<AppState>) -> Result<Json<Value>, ApiError> {
    let snap = snapshot_or_unavailable(&state)?;
    let chapters: Vec<&Value> = snap.items.iter()
        .filter(|i| i.get("parentId").map(|v| v.is_null()).unwrap_or(false)
            && i.get("rowType").and_then(|v| v.as_str()) == Some("chapter"))
        .collect();
    Ok(Json(json!({
        "schedule": snap.schedule,
        "itemCount": snap.items.len(),
        "chapterCount": chapters.len(),
        "chapters": chapters,
        "staart": snap.staart_breakdown,
    })))
}

async fn get_items(
    State(state): State<AppState>,
    axum::extract::Query(params): axum::extract::Query<std::collections::HashMap<String, String>>,
) -> Result<Json<Value>, ApiError> {
    let snap = snapshot_or_unavailable(&state)?;
    let row_type_filter = params.get("rowType").cloned();
    let parent_id_filter = params.get("parentId").cloned();
    let filtered: Vec<Value> = snap.items.iter().filter(|i| {
        if let Some(rt) = &row_type_filter {
            if i.get("rowType").and_then(|v| v.as_str()) != Some(rt) {
                return false;
            }
        }
        if let Some(pid) = &parent_id_filter {
            if pid == "root" {
                if !i.get("parentId").map(|v| v.is_null()).unwrap_or(false) {
                    return false;
                }
            } else if i.get("parentId").and_then(|v| v.as_str()) != Some(pid) {
                return false;
            }
        }
        true
    }).cloned().collect();
    Ok(Json(json!({ "count": filtered.len(), "items": filtered })))
}

async fn get_item(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<Json<Value>, ApiError> {
    let snap = snapshot_or_unavailable(&state)?;
    snap.items
        .iter()
        .find(|i| i.get("id").and_then(|v| v.as_str()) == Some(&id))
        .cloned()
        .map(Json)
        .ok_or_else(|| ApiError::new(StatusCode::NOT_FOUND, format!("item {} not found", id)))
}

async fn get_schedule(State(state): State<AppState>) -> Result<Json<Value>, ApiError> {
    let snap = snapshot_or_unavailable(&state)?;
    snap.schedule.clone().map(Json).ok_or_else(ApiError::unavailable)
}

async fn get_company_info(State(state): State<AppState>) -> Result<Json<Value>, ApiError> {
    let snap = snapshot_or_unavailable(&state)?;
    snap.company_info.clone().map(Json).ok_or_else(ApiError::unavailable)
}

async fn get_staart(State(state): State<AppState>) -> Result<Json<Value>, ApiError> {
    let snap = snapshot_or_unavailable(&state)?;
    let items: Vec<Value> = snap.items.iter()
        .filter(|i| i.get("rowType").and_then(|v| v.as_str())
            .map(|rt| rt.starts_with("staart_"))
            .unwrap_or(false))
        .cloned().collect();
    Ok(Json(json!({
        "staartItems": items,
        "breakdown": snap.staart_breakdown,
    })))
}

async fn get_sheets(State(state): State<AppState>) -> Result<Json<Value>, ApiError> {
    let snap = snapshot_or_unavailable(&state)?;
    Ok(Json(json!({ "count": snap.sub_sheets.len(), "sheets": snap.sub_sheets })))
}

async fn get_cells(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<Json<Value>, ApiError> {
    let snap = snapshot_or_unavailable(&state)?;
    let sheet = snap.sub_sheets.iter()
        .find(|s| s.get("id").and_then(|v| v.as_str()) == Some(&id))
        .ok_or_else(|| ApiError::new(StatusCode::NOT_FOUND, format!("sheet {} not found", id)))?;
    Ok(Json(sheet.get("cells").cloned().unwrap_or(json!({}))))
}

async fn get_branches(State(state): State<AppState>) -> Result<Json<Value>, ApiError> {
    let snap = snapshot_or_unavailable(&state)?;
    Ok(Json(json!({
        "enabled": snap.branches_enabled,
        "activeBranchId": snap.active_branch_id,
        "count": snap.branches.len(),
        "branches": snap.branches,
    })))
}

async fn get_resources(State(state): State<AppState>) -> Result<Json<Value>, ApiError> {
    let snap = snapshot_or_unavailable(&state)?;
    Ok(Json(json!({ "count": snap.resource_library.len(), "items": snap.resource_library })))
}

async fn get_documents(State(state): State<AppState>) -> Result<Json<Value>, ApiError> {
    let snap = snapshot_or_unavailable(&state)?;
    Ok(Json(json!({
        "activeDocumentId": snap.active_document_id,
        "count": snap.documents.len(),
        "documents": snap.documents,
    })))
}

// ─── Write endpoints (emit `mcp-mutation`) ──────────────────────────────

async fn post_item(
    State(state): State<AppState>,
    Json(body): Json<Value>,
) -> Result<Json<Value>, ApiError> {
    emit_mutation(&state, "add_item", body.clone())?;
    Ok(Json(json!({ "success": true, "queued": body })))
}

async fn patch_item(
    State(state): State<AppState>,
    Path(id): Path<String>,
    Json(body): Json<Value>,
) -> Result<Json<Value>, ApiError> {
    let mut data = body;
    if let Value::Object(ref mut m) = data {
        m.insert("id".into(), Value::String(id.clone()));
    } else {
        data = json!({ "id": id });
    }
    emit_mutation(&state, "update_item", data.clone())?;
    Ok(Json(json!({ "success": true, "id": id, "queued": data })))
}

async fn delete_item(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<Json<Value>, ApiError> {
    emit_mutation(&state, "remove_item", json!({ "id": id }))?;
    Ok(Json(json!({ "success": true, "id": id })))
}

async fn post_item_move(
    State(state): State<AppState>,
    Path(id): Path<String>,
    Json(body): Json<Value>,
) -> Result<Json<Value>, ApiError> {
    let target = body.get("targetId").and_then(|v| v.as_str())
        .ok_or_else(|| ApiError::new(StatusCode::BAD_REQUEST, "targetId required"))?;
    let position = body.get("position").and_then(|v| v.as_str()).unwrap_or("after");
    emit_mutation(&state, "move_items", json!({
        "ids": [id.clone()], "targetId": target, "position": position,
    }))?;
    Ok(Json(json!({ "success": true, "id": id })))
}

async fn post_recalculate(State(state): State<AppState>) -> Result<Json<Value>, ApiError> {
    emit_mutation(&state, "recalculate", json!({}))?;
    Ok(Json(json!({ "success": true })))
}

async fn patch_schedule(
    State(state): State<AppState>,
    Json(body): Json<Value>,
) -> Result<Json<Value>, ApiError> {
    emit_mutation(&state, "update_schedule", body)?;
    Ok(Json(json!({ "success": true })))
}

async fn put_company_info(
    State(state): State<AppState>,
    Json(body): Json<Value>,
) -> Result<Json<Value>, ApiError> {
    emit_mutation(&state, "update_company_info", body)?;
    Ok(Json(json!({ "success": true })))
}

async fn put_staart(
    State(state): State<AppState>,
    Json(body): Json<Value>,
) -> Result<Json<Value>, ApiError> {
    // body: { preset?: "bouw1"|"custom", items?: [...] }
    emit_mutation(&state, "set_staart", body)?;
    Ok(Json(json!({ "success": true })))
}

async fn post_sheet(
    State(state): State<AppState>,
    Json(body): Json<Value>,
) -> Result<Json<Value>, ApiError> {
    let name = body.get("name").and_then(|v| v.as_str()).map(|s| s.to_string());
    emit_mutation(&state, "add_sheet", json!({ "name": name }))?;
    Ok(Json(json!({ "success": true })))
}

async fn patch_sheet(
    State(state): State<AppState>,
    Path(id): Path<String>,
    Json(body): Json<Value>,
) -> Result<Json<Value>, ApiError> {
    if let Some(name) = body.get("name").and_then(|v| v.as_str()) {
        emit_mutation(&state, "rename_sheet", json!({ "id": id, "name": name }))?;
    }
    Ok(Json(json!({ "success": true, "id": id })))
}

async fn delete_sheet(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<Json<Value>, ApiError> {
    emit_mutation(&state, "remove_sheet", json!({ "id": id }))?;
    Ok(Json(json!({ "success": true, "id": id })))
}

async fn put_cell(
    State(state): State<AppState>,
    Path((sheet_id, cell_ref)): Path<(String, String)>,
    Json(body): Json<Value>,
) -> Result<Json<Value>, ApiError> {
    let value = body.get("value").and_then(|v| v.as_str()).unwrap_or("").to_string();
    emit_mutation(&state, "set_cell", json!({
        "sheetId": sheet_id, "ref": cell_ref.to_uppercase(), "value": value,
    }))?;
    Ok(Json(json!({ "success": true })))
}

async fn post_branch(
    State(state): State<AppState>,
    Json(body): Json<Value>,
) -> Result<Json<Value>, ApiError> {
    let name = body.get("name").and_then(|v| v.as_str())
        .ok_or_else(|| ApiError::new(StatusCode::BAD_REQUEST, "name required"))?;
    let parent_id = body.get("parentId").and_then(|v| v.as_str());
    emit_mutation(&state, "add_branch", json!({
        "name": name, "parentId": parent_id,
    }))?;
    Ok(Json(json!({ "success": true })))
}

async fn delete_branch(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<Json<Value>, ApiError> {
    emit_mutation(&state, "remove_branch", json!({ "id": id }))?;
    Ok(Json(json!({ "success": true, "id": id })))
}

async fn post_resource(
    State(state): State<AppState>,
    Json(body): Json<Value>,
) -> Result<Json<Value>, ApiError> {
    emit_mutation(&state, "add_resource", json!({ "item": body }))?;
    Ok(Json(json!({ "success": true })))
}

async fn post_open(
    State(state): State<AppState>,
    Json(body): Json<Value>,
) -> Result<Json<Value>, ApiError> {
    let file_path = body.get("filePath").and_then(|v| v.as_str())
        .ok_or_else(|| ApiError::new(StatusCode::BAD_REQUEST, "filePath required"))?;
    emit_mutation(&state, "open_file_request", json!({ "filePath": file_path }))?;
    Ok(Json(json!({ "success": true, "filePath": file_path })))
}

async fn post_save(
    State(state): State<AppState>,
    Json(body): Json<Value>,
) -> Result<Json<Value>, ApiError> {
    let file_path = body.get("filePath").and_then(|v| v.as_str());
    emit_mutation(&state, "save_file_request", json!({ "filePath": file_path }))?;
    Ok(Json(json!({ "success": true })))
}

#[derive(Deserialize)]
struct ExportPdfBody {
    #[serde(default = "default_report_view")]
    report_view: String,
    output_path: Option<String>,
    #[serde(default)]
    page_size: Option<String>,
    #[serde(default)]
    page_orientation: Option<String>,
}
fn default_report_view() -> String { "bouw1".to_string() }

async fn post_export_pdf(
    State(state): State<AppState>,
    Json(body): Json<ExportPdfBody>,
) -> Result<Json<Value>, ApiError> {
    let result = emit_and_await(&state, "export_pdf_request", json!({
        "reportView": body.report_view,
        "outputPath": body.output_path,
        "pageSize": body.page_size,
        "pageOrientation": body.page_orientation,
    })).await?;
    Ok(Json(result))
}

async fn post_export_ifc(
    State(state): State<AppState>,
    Json(body): Json<Value>,
) -> Result<Json<Value>, ApiError> {
    // Body: { "output_path": "..." } (optioneel; anders naast de begroting)
    let data = if body.is_object() { body } else { json!({}) };
    let result = emit_and_await(&state, "export_ifc_request", data).await?;
    Ok(Json(result))
}

async fn post_import_cuf(
    State(state): State<AppState>,
    body: String,
) -> Result<Json<Value>, ApiError> {
    emit_mutation(&state, "import_cuf_xml", json!({ "xmlContent": body }))?;
    Ok(Json(json!({ "success": true, "bytes": body.len() })))
}

async fn post_import_wpcalc(
    State(state): State<AppState>,
    body: axum::body::Bytes,
) -> Result<Json<Value>, ApiError> {
    emit_mutation(&state, "import_wpcalc_binary", json!({ "size": body.len() }))?;
    Ok(Json(json!({ "success": true, "bytes": body.len(), "note": "binary streaming through MCP bridge is not yet wired; please post a filePath via /open instead" })))
}

async fn post_import_xtb(
    State(state): State<AppState>,
    body: axum::body::Bytes,
) -> Result<Json<Value>, ApiError> {
    emit_mutation(&state, "import_xtb_binary", json!({ "size": body.len() }))?;
    Ok(Json(json!({ "success": true, "bytes": body.len(), "note": "binary streaming through MCP bridge is not yet wired; please post a filePath via /open instead" })))
}

async fn post_document(
    State(state): State<AppState>,
    Json(body): Json<Value>,
) -> Result<Json<Value>, ApiError> {
    emit_mutation(&state, "add_document", body)?;
    Ok(Json(json!({ "success": true })))
}

async fn delete_document(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<Json<Value>, ApiError> {
    emit_mutation(&state, "remove_document", json!({ "id": id }))?;
    Ok(Json(json!({ "success": true, "id": id })))
}

/// Acknowledged desktop action: reply only after the webview has executed it.
async fn post_command(State(state): State<AppState>, headers: HeaderMap, Json(data): Json<Value>) -> Result<Json<Value>, ApiError> {
    // MCP uses Node HTTP without Origin. Browser pages must never invoke this
    // broad local desktop API using the user's ambient network access.
    if headers.contains_key("origin") {
        return Err(ApiError::new(StatusCode::FORBIDDEN, "desktop commands require a local MCP client"));
    }
    if !data.get("action").and_then(Value::as_str).is_some() {
        return Err(ApiError::new(StatusCode::BAD_REQUEST, "action is required"));
    }
    Ok(Json(emit_and_await(&state, "desktop_command_request", data).await?))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Read, Write};

    #[test]
    fn a_pushed_null_clears_a_field_and_a_missing_field_keeps_it() {
        let mut snapshot = ApiSnapshot::default();
        let mut push = |changes: Value| {
            let Value::Object(changes) = changes else { panic!("not an object") };
            snapshot.apply(changes);
            (
                snapshot.schedule.clone(),
                snapshot.items.len(),
                snapshot.active_branch_id.clone(),
                snapshot.active_document_id.clone(),
            )
        };
        let schedule = Some(json!({ "name": "A" }));
        let id = |id: &str| Some(id.to_string());

        let first = push(json!({
            "schedule": { "name": "A" }, "items": [{ "id": "1" }], "activeBranchId": "v1", "activeDocumentId": "d1",
        }));
        assert_eq!(first, (schedule.clone(), 1, id("v1"), id("d1")));
        // Not sent: everything stays.
        assert_eq!(push(json!({})), first);
        // Another document, with all variants shown: no active variant any more.
        assert_eq!(push(json!({ "activeBranchId": null, "activeDocumentId": "d2" })), (schedule, 1, None, id("d2")));
        assert_eq!(push(json!({ "schedule": null, "items": [], "activeDocumentId": null })), (None, 0, None, None));
    }

    #[tokio::test]
    async fn a_request_without_the_key_or_for_another_host_is_refused() {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let key = Arc::new(LocalKey::new());
        let router: Router = Router::new()
            .route("/items", post(|Json(_): Json<Value>| async { "done" }))
            .route_layer(middleware::from_fn_with_state(Gate { key: key.clone(), port }, require_key))
            .route("/health", get(|| async { "ok" }));
        tokio::spawn(async move { axum::serve(listener, router).await });

        let right = key.header();
        tokio::task::spawn_blocking(move || {
            // A refused request is answered without reading its body, and then the system may reset the connection
            // before the answer is read (seen on macOS). That says nothing about the answer, so ask again.
            let ask = |line: &str, host: &str, key: &str, body: &str| {
                (0..5).find_map(|_| {
                    let mut stream = std::net::TcpStream::connect(("127.0.0.1", port)).unwrap();
                    write!(stream, "{line} HTTP/1.1\r\nHost: {host}\r\nAuthorization: {key}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len()).ok()?;
                    let mut answer = String::new();
                    stream.read_to_string(&mut answer).ok()?;
                    answer.split(' ').nth(1).map(str::to_string)
                })
                .expect("an answer within five requests")
            };
            let own = format!("127.0.0.1:{port}");
            assert_eq!(ask("POST /items", &own, &right, "{}"), "200");
            assert_eq!(ask("POST /items", &format!("localhost:{port}"), &right, "{}"), "200");
            // The key comes first: a body that is not JSON does not change the answer.
            assert_eq!(ask("POST /items", &own, "Bearer 0", "{"), "401");
            assert_eq!(ask("POST /items", &format!("example.org:{port}"), &right, "{}"), "403");
            assert_eq!(ask("GET /health", &own, "none", ""), "200");
        })
        .await
        .unwrap();
    }
}
