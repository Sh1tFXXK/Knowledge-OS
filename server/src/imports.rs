//! Transitional bridge for the document / link / Java import endpoints.
//!
//! The data plane (read/write, node content, batch merge, SSE) is native Rust.
//! The importers are large, mature Node modules (readability, turndown, PDF,
//! DOCX, MinerU OCR, JDK introspection, translation). Rather than regress those
//! flows, the Rust server starts them as a loopback-only sidecar and proxies
//! `/api/import-*` to it. The sidecar speaks the exact same HTTP contract the
//! Vite middleware did, so the frontend needs no changes.
//!
//! Set `KNOWLEDGE_OS_IMPORT_SIDECAR=off` to run without Node; import endpoints
//! then answer 503 with a clear message while everything else keeps working.

use std::path::Path;
use std::sync::Arc;
use std::time::Duration;

use axum::body::Body;
use axum::response::Response;
use tokio::process::{Child, Command};
use tokio::sync::Mutex;

use crate::handlers::json_error;

pub const MAX_PROXY_BODY: usize = 128 * 1024 * 1024;

pub struct ImportSidecar {
    base_url: String,
    client: reqwest::Client,
    child: Mutex<Option<Child>>,
}

impl ImportSidecar {
    pub async fn start(project_root: &Path) -> Option<Self> {
        let script = project_root.join("scripts/rust-import-sidecar.mjs");
        if !script.is_file() {
            tracing::warn!(
                "[import-sidecar] {} not found; import endpoints disabled",
                script.display()
            );
            return None;
        }

        let node_bin = std::env::var("KNOWLEDGE_OS_NODE_BIN").unwrap_or_else(|_| "node".into());
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.ok()?;
        let port = listener.local_addr().ok()?.port();
        drop(listener);

        let mut command = Command::new(&node_bin);
        command
            .arg(&script)
            .current_dir(project_root)
            .env("KNOWLEDGE_OS_IMPORT_PORT", port.to_string())
            .stdin(std::process::Stdio::null())
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::inherit())
            .kill_on_drop(true);

        let mut child = match command.spawn() {
            Ok(child) => child,
            Err(error) => {
                tracing::warn!("[import-sidecar] failed to spawn {node_bin}: {error}");
                return None;
            }
        };

        let client = match reqwest::Client::builder()
            .connect_timeout(Duration::from_secs(2))
            .build()
        {
            Ok(client) => client,
            Err(error) => {
                tracing::warn!("[import-sidecar] cannot build HTTP client: {error}");
                let _ = child.kill().await;
                return None;
            }
        };

        let base_url = format!("http://127.0.0.1:{port}");
        let health_url = format!("{base_url}/health");
        let probe = reqwest::Client::builder()
            .timeout(Duration::from_secs(1))
            .build()
            .ok()?;

        let mut ready = false;
        for _ in 0..150 {
            if let Ok(Some(status)) = child.try_wait() {
                tracing::warn!("[import-sidecar] exited during startup with {status}");
                break;
            }
            if let Ok(response) = probe.get(&health_url).send().await
                && response.status().is_success()
            {
                ready = true;
                break;
            }
            tokio::time::sleep(Duration::from_millis(100)).await;
        }

        if !ready {
            tracing::warn!("[import-sidecar] did not become ready; import endpoints disabled");
            let _ = child.kill().await;
            return None;
        }

        tracing::info!("[import-sidecar] ready at {base_url}");
        Some(Self {
            base_url,
            client,
            child: Mutex::new(Some(child)),
        })
    }

    pub async fn proxy_parts(
        &self,
        method: &axum::http::Method,
        headers: &axum::http::HeaderMap,
        uri: &axum::http::Uri,
        body: bytes::Bytes,
    ) -> Response {
        let method = match reqwest::Method::from_bytes(method.as_str().as_bytes()) {
            Ok(method) => method,
            Err(_) => {
                return json_error(
                    axum::http::StatusCode::METHOD_NOT_ALLOWED,
                    "Method not allowed.",
                );
            }
        };
        let path_and_query = uri
            .path_and_query()
            .map(|value| value.as_str())
            .unwrap_or("/");
        let url = format!("{}{}", self.base_url, path_and_query);

        let mut builder = self.client.request(method, url);
        for (name, value) in headers {
            if matches!(
                name.as_str(),
                "host" | "content-length" | "connection" | "transfer-encoding"
            ) {
                continue;
            }
            builder = builder.header(name.clone(), value.clone());
        }
        if !body.is_empty() {
            builder = builder.body(body);
        }

        let upstream = match builder.send().await {
            Ok(response) => response,
            Err(error) => {
                tracing::error!("[import-sidecar] proxy failed: {error}");
                return json_error(
                    axum::http::StatusCode::BAD_GATEWAY,
                    format!("Import sidecar request failed: {error}"),
                );
            }
        };

        let status = axum::http::StatusCode::from_u16(upstream.status().as_u16())
            .unwrap_or(axum::http::StatusCode::BAD_GATEWAY);
        let upstream_headers = upstream.headers().clone();
        let body = match upstream.bytes().await {
            Ok(body) => body,
            Err(error) => {
                tracing::error!("[import-sidecar] reading upstream body failed: {error}");
                return json_error(
                    axum::http::StatusCode::BAD_GATEWAY,
                    format!("Import sidecar response failed: {error}"),
                );
            }
        };

        let mut response = Response::builder().status(status);
        for (name, value) in &upstream_headers {
            if matches!(
                name.as_str(),
                "content-length" | "transfer-encoding" | "connection"
            ) {
                continue;
            }
            response = response.header(name.clone(), value.clone());
        }
        response.body(Body::from(body)).unwrap_or_else(|_| {
            json_error(
                axum::http::StatusCode::INTERNAL_SERVER_ERROR,
                "Import sidecar response invalid.",
            )
        })
    }

    pub async fn shutdown(&self) {
        let mut guard = self.child.lock().await;
        if let Some(mut child) = guard.take() {
            let _ = child.kill().await;
        }
    }
}

/// Wrapper so state can hold `Arc<ImportSidecar>` without exposing mutability.
pub type SharedSidecar = Arc<ImportSidecar>;
