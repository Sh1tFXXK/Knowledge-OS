//! Knowledge-OS Rust backend.
//!
//! Serves the built React frontend plus the same `/api/*` contract the Vite
//! middleware used to provide. See `server/README.md` for the parity notes.

pub mod compression;
pub mod data;
pub mod handlers;
pub mod imports;
pub mod state;

use axum::Router;
use axum::extract::DefaultBodyLimit;
use axum::routing::{any, get, post};
use tower_http::services::{ServeDir, ServeFile};

pub use state::{AppState, Config};

/// Build the complete application router (API + static SPA fallback).
pub fn build_app(state: AppState) -> Router {
    let dist = state.dist_dir();
    let index = dist.join("index.html");
    let static_files = ServeDir::new(&dist).fallback(ServeFile::new(&index));

    Router::new()
        .route("/healthz", get(handlers::healthz))
        .route(
            "/api/data",
            get(handlers::get_data)
                .head(handlers::data_method_not_allowed)
                .put(handlers::put_data)
                .options(handlers::options_data)
                .fallback(handlers::data_method_not_allowed),
        )
        .route("/api/data-events", any(handlers::data_events))
        .route(
            "/api/node",
            get(handlers::get_node)
                .head(handlers::head_node)
                .put(handlers::put_node)
                .options(handlers::options_node)
                .fallback(handlers::node_method_not_allowed),
        )
        .route(
            "/api/pool-batch",
            post(handlers::post_pool_batch)
                .options(handlers::options_pool_batch)
                .fallback(handlers::pool_batch_method_not_allowed),
        )
        .route("/api/import-link", any(handlers::proxy_imports))
        .route("/api/import-document", any(handlers::proxy_imports))
        .route("/api/import-java-source", any(handlers::proxy_imports))
        .route("/api/{*rest}", any(handlers::api_not_found))
        // Data files reach ~24 MB; pool-batch bodies can be large as well.
        .layer(DefaultBodyLimit::max(256 * 1024 * 1024))
        .fallback_service(static_files)
        .with_state(state)
}
