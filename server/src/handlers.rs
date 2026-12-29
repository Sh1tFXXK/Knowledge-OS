//! HTTP handlers. Each one mirrors the response status/body of the Vite
//! middleware it replaces, so the React client needs no changes.

use std::convert::Infallible;
use std::time::Duration;

use axum::body::{Body, Bytes};
use axum::extract::{RawQuery, Request, State};
use axum::http::header::{
    ACCEPT_ENCODING, ALLOW, CACHE_CONTROL, CONNECTION, CONTENT_ENCODING, CONTENT_TYPE, ETAG,
    IF_MATCH, VARY,
};
use axum::http::{HeaderMap, StatusCode};
use axum::response::Response;
use serde_json::{Value, json};

use crate::compression::{append_vary, compress, negotiate};
use crate::data::{parse_json_body, query_param};
use crate::imports::MAX_PROXY_BODY;
use crate::state::{AppState, BatchOutcome, NodePut, PutDataOutcome, is_known_file};

pub fn json_response(status: StatusCode, body: Value) -> Response {
    let bytes = serde_json::to_vec(&body).unwrap_or_else(|_| b"{}".to_vec());
    Response::builder()
        .status(status)
        .header(CONTENT_TYPE, "application/json; charset=utf-8")
        .body(Body::from(bytes))
        .expect("valid response")
}

pub fn json_error(status: StatusCode, message: impl Into<String>) -> Response {
    json_response(status, json!({ "error": message.into() }))
}

fn no_content_allow(allow: &'static str) -> Response {
    Response::builder()
        .status(StatusCode::NO_CONTENT)
        .header(ALLOW, allow)
        .body(Body::empty())
        .expect("valid response")
}

fn method_not_allowed(allow: Option<&'static str>) -> Response {
    let mut builder = Response::builder().status(StatusCode::METHOD_NOT_ALLOWED);
    if let Some(allow) = allow {
        builder = builder.header(ALLOW, allow);
    }
    builder
        .header(CONTENT_TYPE, "application/json; charset=utf-8")
        .body(Body::from(r#"{"error":"Method not allowed."}"#))
        .expect("valid response")
}

enum FileQuery {
    Resolved(String),
    Missing,
    Forbidden,
}

fn resolve_file(raw_query: Option<&str>) -> FileQuery {
    match query_param(raw_query, "file") {
        None => FileQuery::Missing,
        Some(filename) if filename.is_empty() => FileQuery::Missing,
        Some(filename) if !is_known_file(&filename) => FileQuery::Forbidden,
        Some(filename) => FileQuery::Resolved(filename),
    }
}

fn require_node_id(raw_query: Option<&str>) -> Option<String> {
    match query_param(raw_query, "id") {
        Some(id) if !id.is_empty() => Some(id),
        _ => None,
    }
}

// ── /api/data ──────────────────────────────────────────────────────────────

pub async fn get_data(
    State(state): State<AppState>,
    RawQuery(raw_query): RawQuery,
    headers: HeaderMap,
) -> Response {
    let filename = match resolve_file(raw_query.as_deref()) {
        FileQuery::Resolved(filename) => filename,
        FileQuery::Missing => {
            return json_error(StatusCode::BAD_REQUEST, "Missing file parameter.");
        }
        FileQuery::Forbidden => return json_error(StatusCode::FORBIDDEN, "Access denied."),
    };

    let accept = headers
        .get(ACCEPT_ENCODING)
        .and_then(|value| value.to_str().ok())
        .map(str::to_string);

    match state.serve_data_file(&filename, accept.as_deref()).await {
        Ok(served) => {
            let mut builder = Response::builder()
                .status(StatusCode::OK)
                .header(CONTENT_TYPE, "application/json; charset=utf-8")
                .header(VARY, append_vary(None, "Accept-Encoding"));
            if let Some(encoding) = served.encoding {
                builder = builder.header(CONTENT_ENCODING, encoding.as_str());
            }
            builder
                .body(Body::from(served.bytes))
                .expect("valid response")
        }
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            json_error(StatusCode::NOT_FOUND, format!("File {filename} not found."))
        }
        Err(error) => {
            tracing::error!("[data-file-api] GET {filename} failed: {error}");
            json_error(
                StatusCode::INTERNAL_SERVER_ERROR,
                "Data file API request failed.",
            )
        }
    }
}

pub async fn put_data(
    State(state): State<AppState>,
    RawQuery(raw_query): RawQuery,
    body: Bytes,
) -> Response {
    let filename = match resolve_file(raw_query.as_deref()) {
        FileQuery::Resolved(filename) => filename,
        FileQuery::Missing => {
            return json_error(StatusCode::BAD_REQUEST, "Missing file parameter.");
        }
        FileQuery::Forbidden => return json_error(StatusCode::FORBIDDEN, "Access denied."),
    };

    match state.put_data_file(&filename, &body).await {
        PutDataOutcome::Ok => {
            json_response(StatusCode::OK, json!({ "ok": true, "file": filename }))
        }
        PutDataOutcome::Conflict {
            mtime_ms,
            served_ms,
        } => json_response(
            StatusCode::CONFLICT,
            json!({
                "error": format!(
                    "File {filename} was modified externally (mtime {mtime_ms} > served {served_ms}). Refresh the browser to load the latest data, then retry."
                ),
                "code": "EXTERNAL_MODIFICATION",
            }),
        ),
        PutDataOutcome::InvalidPayload => json_error(
            StatusCode::BAD_REQUEST,
            format!("Invalid payload for {filename}."),
        ),
        PutDataOutcome::Failed => json_error(
            StatusCode::INTERNAL_SERVER_ERROR,
            "Data file API request failed.",
        ),
    }
}

pub async fn options_data() -> Response {
    no_content_allow("GET, PUT, OPTIONS")
}

pub async fn data_method_not_allowed() -> Response {
    method_not_allowed(None)
}

// ── /api/data-events ───────────────────────────────────────────────────────

pub async fn data_events(State(state): State<AppState>) -> Response {
    let mut receiver = state.subscribe_events();
    let stream = async_stream::stream! {
        yield Ok::<Bytes, Infallible>(Bytes::from_static(b"retry: 2000\n\n"));
        let mut heartbeat = tokio::time::interval(Duration::from_secs(20));
        heartbeat.tick().await; // consume the immediate first tick
        loop {
            tokio::select! {
                message = receiver.recv() => match message {
                    Ok(payload) => yield Ok(Bytes::from(format!("data: {payload}\n\n"))),
                    Err(tokio::sync::broadcast::error::RecvError::Lagged(_)) => continue,
                    Err(_) => break,
                },
                _ = heartbeat.tick() => yield Ok(Bytes::from_static(b":hb\n\n")),
            }
        }
    };

    Response::builder()
        .status(StatusCode::OK)
        .header(CONTENT_TYPE, "text/event-stream; charset=utf-8")
        .header(CACHE_CONTROL, "no-cache")
        .header(CONNECTION, "keep-alive")
        .body(Body::from_stream(stream))
        .expect("valid response")
}

// ── /api/node ──────────────────────────────────────────────────────────────

pub async fn get_node(
    State(state): State<AppState>,
    RawQuery(raw_query): RawQuery,
    headers: HeaderMap,
) -> Response {
    serve_node(state, raw_query, headers, false).await
}

pub async fn head_node(
    State(state): State<AppState>,
    RawQuery(raw_query): RawQuery,
    headers: HeaderMap,
) -> Response {
    serve_node(state, raw_query, headers, true).await
}

async fn serve_node(
    state: AppState,
    raw_query: Option<String>,
    headers: HeaderMap,
    head: bool,
) -> Response {
    let Some(node_id) = require_node_id(raw_query.as_deref()) else {
        return json_error(StatusCode::BAD_REQUEST, "Missing id parameter.");
    };

    let content = match state.node_get(&node_id).await {
        Ok(Some(content)) => content,
        Ok(None) => return json_error(StatusCode::NOT_FOUND, format!("Node {node_id} not found.")),
        Err(error) if error.is_not_found() => {
            return json_error(StatusCode::NOT_FOUND, "node-pool.json not found.");
        }
        Err(error) => {
            tracing::error!("[data-file-api] /api/node failed (id={node_id}): {error}");
            return json_error(
                StatusCode::INTERNAL_SERVER_ERROR,
                "Node content request failed.",
            );
        }
    };

    let accept = headers
        .get(ACCEPT_ENCODING)
        .and_then(|value| value.to_str().ok())
        .map(str::to_string);

    let mut body = content.bytes;
    let mut used_encoding = None;
    if !head && let Some(encoding) = negotiate(accept.as_deref()) {
        let data = body.clone();
        if let Ok(Ok(compressed)) =
            tokio::task::spawn_blocking(move || compress(&data, encoding)).await
        {
            body = Bytes::from(compressed);
            used_encoding = Some(encoding);
        }
    }

    let mut builder = Response::builder()
        .status(StatusCode::OK)
        .header(CONTENT_TYPE, "application/json; charset=utf-8")
        .header(ETAG, content.etag)
        .header(CACHE_CONTROL, "no-cache")
        .header(VARY, append_vary(None, "Accept-Encoding"));
    if let Some(encoding) = used_encoding {
        builder = builder.header(CONTENT_ENCODING, encoding.as_str());
    }

    builder
        .body(if head {
            Body::empty()
        } else {
            Body::from(body)
        })
        .expect("valid response")
}

pub async fn put_node(
    State(state): State<AppState>,
    RawQuery(raw_query): RawQuery,
    headers: HeaderMap,
    body: Bytes,
) -> Response {
    let Some(node_id) = require_node_id(raw_query.as_deref()) else {
        return json_error(StatusCode::BAD_REQUEST, "Missing id parameter.");
    };

    let patch: Value = match parse_json_body(&body) {
        Ok(value) => value,
        Err(_) => {
            return json_error(
                StatusCode::INTERNAL_SERVER_ERROR,
                "Node content request failed.",
            );
        }
    };
    if !patch.is_object() {
        return json_error(
            StatusCode::BAD_REQUEST,
            "Body must be a JSON object of node fields.",
        );
    }

    let if_match = headers
        .get(IF_MATCH)
        .and_then(|value| value.to_str().ok())
        .filter(|value| !value.is_empty());

    match state.node_put(&node_id, &patch, if_match).await {
        Ok(NodePut::Ok { etag }) => {
            let mut response = json_response(
                StatusCode::OK,
                json!({ "ok": true, "id": node_id, "etag": etag }),
            );
            response
                .headers_mut()
                .insert(ETAG, etag.parse().expect("ETag is a valid header value"));
            response
        }
        Ok(NodePut::NotFound) => {
            json_error(StatusCode::NOT_FOUND, format!("Node {node_id} not found."))
        }
        Ok(NodePut::Conflict { etag, server }) => json_response(
            StatusCode::CONFLICT,
            json!({
                "error": format!("Node {node_id} changed on the server."),
                "code": "NODE_CONFLICT",
                "etag": etag,
                "server": server,
            }),
        ),
        Err(error) if error.is_not_found() => {
            json_error(StatusCode::NOT_FOUND, "node-pool.json not found.")
        }
        Err(error) => {
            tracing::error!("[data-file-api] PUT /api/node failed (id={node_id}): {error}");
            json_error(
                StatusCode::INTERNAL_SERVER_ERROR,
                "Node content request failed.",
            )
        }
    }
}

pub async fn options_node() -> Response {
    no_content_allow("GET, HEAD, PUT, OPTIONS")
}

pub async fn node_method_not_allowed() -> Response {
    method_not_allowed(Some("GET, HEAD, PUT, OPTIONS"))
}

// ── /api/pool-batch ────────────────────────────────────────────────────────

pub async fn post_pool_batch(State(state): State<AppState>, body: Bytes) -> Response {
    let ops: Value = match parse_json_body(&body) {
        Ok(value) => value,
        Err(_) => {
            return json_error(StatusCode::INTERNAL_SERVER_ERROR, "Node batch failed.");
        }
    };

    match state.node_batch(&ops).await {
        Ok(BatchOutcome::Ok { skipped }) => {
            json_response(StatusCode::OK, json!({ "ok": true, "skipped": skipped }))
        }
        Ok(BatchOutcome::InvalidCreate(id)) => batch_error("invalid_create", id),
        Ok(BatchOutcome::InvalidPatch(id)) => batch_error("invalid_patch", id),
        Ok(BatchOutcome::NotFound(id)) => batch_error("not_found", Some(id)),
        Err(error) => {
            tracing::error!("[data-file-api] /api/pool-batch failed: {error}");
            json_error(StatusCode::INTERNAL_SERVER_ERROR, "Node batch failed.")
        }
    }
}

fn batch_error(reason: &str, id: Option<String>) -> Response {
    let mut payload = json!({ "error": reason });
    if let (Some(id), Some(object)) = (id, payload.as_object_mut()) {
        object.insert("id".to_string(), Value::from(id));
    }
    json_response(StatusCode::BAD_REQUEST, payload)
}

pub async fn options_pool_batch() -> Response {
    no_content_allow("POST, OPTIONS")
}

pub async fn pool_batch_method_not_allowed() -> Response {
    method_not_allowed(Some("POST, OPTIONS"))
}

// ── import proxy + health ─────────────────────────────────────────────────

pub async fn proxy_imports(State(state): State<AppState>, request: Request) -> Response {
    let Some(sidecar) = state.sidecar() else {
        return json_error(
            StatusCode::SERVICE_UNAVAILABLE,
            "Import sidecar is not running. Start with KNOWLEDGE_OS_IMPORT_SIDECAR=on (requires Node.js).",
        );
    };

    let (parts, body) = request.into_parts();
    let body = match axum::body::to_bytes(body, MAX_PROXY_BODY).await {
        Ok(body) => body,
        Err(error) => {
            return json_error(
                StatusCode::PAYLOAD_TOO_LARGE,
                format!("Import request body rejected: {error}"),
            );
        }
    };
    sidecar
        .proxy_parts(&parts.method, &parts.headers, &parts.uri, body)
        .await
}

pub async fn healthz() -> Response {
    json_response(
        StatusCode::OK,
        json!({ "ok": true, "service": "knowledge-os-server" }),
    )
}

pub async fn api_not_found() -> Response {
    json_error(StatusCode::NOT_FOUND, "Not found.")
}
