//! Shared application state and the ported data-plane semantics.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use bytes::Bytes;
use notify::{RecursiveMode, Watcher};
use serde_json::Value;
use sha2::{Digest, Sha256};
use tokio::sync::{Mutex as AsyncMutex, broadcast};

use crate::compression::{CompressionCache, Encoding, negotiate};
use crate::data::{
    NODE_POOL, is_data_file, mtime_ms, parse_json_body, payload_matches, query_param,
    write_json_atomic,
};
use crate::imports::ImportSidecar;

#[derive(Clone, Debug)]
pub struct Config {
    pub data_dir: PathBuf,
    pub dist_dir: PathBuf,
    pub project_root: PathBuf,
    pub import_sidecar: bool,
}

impl Config {
    pub fn from_env(project_root: PathBuf) -> Self {
        let data_dir = std::env::var_os("KNOWLEDGE_OS_DATA_DIR")
            .map(PathBuf::from)
            .unwrap_or_else(|| project_root.join("data"));
        let dist_dir = std::env::var_os("KNOWLEDGE_OS_DIST_DIR")
            .map(PathBuf::from)
            .unwrap_or_else(|| project_root.join("dist"));
        let import_sidecar = std::env::var("KNOWLEDGE_OS_IMPORT_SIDECAR")
            .map(|value| {
                !matches!(
                    value.trim().to_ascii_lowercase().as_str(),
                    "0" | "off" | "false" | "no"
                )
            })
            .unwrap_or(true);
        Self {
            data_dir,
            dist_dir,
            project_root,
            import_sidecar,
        }
    }
}

#[derive(Clone)]
pub struct AppState {
    inner: Arc<Inner>,
}

struct Inner {
    data_dir: PathBuf,
    dist_dir: PathBuf,
    #[allow(dead_code)]
    project_root: PathBuf,
    write_locks: HashMap<&'static str, Arc<AsyncMutex<()>>>,
    served_mtimes: Mutex<HashMap<String, f64>>,
    self_written_mtimes: Mutex<HashMap<String, f64>>,
    events_tx: broadcast::Sender<String>,
    pool: AsyncMutex<PoolCache>,
    compression: CompressionCache,
    watcher: Mutex<Option<notify::RecommendedWatcher>>,
    sidecar: Option<Arc<ImportSidecar>>,
}

#[derive(Default)]
struct PoolCache {
    pool: Option<Arc<Value>>,
    mtime_ms: f64,
}

pub struct ServedData {
    pub bytes: Bytes,
    pub encoding: Option<Encoding>,
}

pub enum PutDataOutcome {
    Ok,
    Conflict { mtime_ms: f64, served_ms: f64 },
    InvalidPayload,
    Failed,
}

#[derive(Debug)]
pub enum StoreError {
    Io(std::io::Error),
    Json(serde_json::Error),
}

impl StoreError {
    pub fn is_not_found(&self) -> bool {
        matches!(self, StoreError::Io(error) if error.kind() == std::io::ErrorKind::NotFound)
    }
}

impl std::fmt::Display for StoreError {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            StoreError::Io(error) => write!(formatter, "{error}"),
            StoreError::Json(error) => write!(formatter, "{error}"),
        }
    }
}

impl std::error::Error for StoreError {}

impl From<std::io::Error> for StoreError {
    fn from(error: std::io::Error) -> Self {
        StoreError::Io(error)
    }
}

impl From<serde_json::Error> for StoreError {
    fn from(error: serde_json::Error) -> Self {
        StoreError::Json(error)
    }
}

pub struct NodeContent {
    pub bytes: Bytes,
    pub etag: String,
}

pub enum NodePut {
    Ok { etag: String },
    NotFound,
    Conflict { etag: String, server: Value },
}

pub enum BatchOutcome {
    Ok { skipped: bool },
    InvalidCreate(Option<String>),
    InvalidPatch(Option<String>),
    NotFound(String),
}

impl AppState {
    pub async fn new(config: Config) -> anyhow::Result<Self> {
        let (events_tx, _) = broadcast::channel(128);
        let sidecar = if config.import_sidecar {
            ImportSidecar::start(&config.project_root)
                .await
                .map(Arc::new)
        } else {
            None
        };

        let mut write_locks = HashMap::new();
        for filename in crate::data::DATA_FILES {
            write_locks.insert(filename, Arc::new(AsyncMutex::new(())));
        }

        let inner = Arc::new(Inner {
            data_dir: config.data_dir,
            dist_dir: config.dist_dir,
            project_root: config.project_root,
            write_locks,
            served_mtimes: Mutex::new(HashMap::new()),
            self_written_mtimes: Mutex::new(HashMap::new()),
            events_tx,
            pool: AsyncMutex::new(PoolCache::default()),
            compression: CompressionCache::new(),
            watcher: Mutex::new(None),
            sidecar,
        });

        let state = Self { inner };
        state.start_watcher();
        Ok(state)
    }

    pub fn data_dir(&self) -> &Path {
        &self.inner.data_dir
    }

    pub fn dist_dir(&self) -> PathBuf {
        self.inner.dist_dir.clone()
    }

    pub fn sidecar(&self) -> Option<&Arc<ImportSidecar>> {
        self.inner.sidecar.as_ref()
    }

    pub fn subscribe_events(&self) -> broadcast::Receiver<String> {
        self.inner.events_tx.subscribe()
    }

    // ── /api/data ──────────────────────────────────────────────────────────

    pub async fn serve_data_file(
        &self,
        filename: &str,
        accept_encoding: Option<&str>,
    ) -> std::io::Result<ServedData> {
        let path = self.inner.data_dir.join(filename);
        let bytes = crate::data::read_bytes(&path).await?;
        let metadata = crate::data::stat(&path).await?;
        let mtime = mtime_ms(&metadata);
        self.inner
            .served_mtimes
            .lock()
            .unwrap()
            .insert(filename.to_string(), mtime);

        if let Some(encoding) = negotiate(accept_encoding) {
            if let Some(variant) = self.inner.compression.peek(filename, mtime) {
                return Ok(ServedData {
                    bytes: variant.body(encoding),
                    encoding: Some(encoding),
                });
            }
            // Never block the response: warm the cache and send the raw bytes once.
            self.inner
                .compression
                .warm(filename, mtime, Bytes::from(bytes.clone()));
        }

        Ok(ServedData {
            bytes: Bytes::from(bytes),
            encoding: None,
        })
    }

    pub async fn put_data_file(&self, filename: &str, body: &Bytes) -> PutDataOutcome {
        let path = self.inner.data_dir.join(filename);

        if let Ok(metadata) = tokio::fs::metadata(&path).await {
            let mtime = mtime_ms(&metadata);
            let served = self
                .inner
                .served_mtimes
                .lock()
                .unwrap()
                .get(filename)
                .copied();
            if let Some(served) = served
                && mtime > served + 1.0
            {
                return PutDataOutcome::Conflict {
                    mtime_ms: mtime,
                    served_ms: served,
                };
            }
        }

        let value: Value = match parse_json_body(body) {
            Ok(value) => value,
            Err(_) => return PutDataOutcome::Failed,
        };
        if !payload_matches(filename, &value) {
            return PutDataOutcome::InvalidPayload;
        }

        match self.write_data_file(filename, &value).await {
            Ok(retried) => {
                if retried > 0 {
                    tracing::warn!(
                        "[data-file-api] PUT {filename} succeeded after {retried} fs-retries"
                    );
                }
                PutDataOutcome::Ok
            }
            Err(error) => {
                tracing::error!("[data-file-api] PUT {filename} failed: {error}");
                PutDataOutcome::Failed
            }
        }
    }

    /// Serialize + atomic write + mtime bookkeeping, serialized per file.
    pub async fn write_data_file(&self, filename: &str, value: &Value) -> std::io::Result<u32> {
        let lock = self
            .inner
            .write_locks
            .get(filename)
            .cloned()
            .unwrap_or_else(|| Arc::new(AsyncMutex::new(())));
        let _guard = lock.lock().await;

        let path = self.inner.data_dir.join(filename);
        let retried = write_json_atomic(&path, value).await?;

        if let Ok(metadata) = tokio::fs::metadata(&path).await {
            let mtime = mtime_ms(&metadata);
            self.inner
                .served_mtimes
                .lock()
                .unwrap()
                .insert(filename.to_string(), mtime);
            self.inner
                .self_written_mtimes
                .lock()
                .unwrap()
                .insert(filename.to_string(), mtime);
        }
        Ok(retried)
    }

    // ── /api/node ─────────────────────────────────────────────────────────

    async fn ensure_pool(&self) -> Result<Arc<Value>, StoreError> {
        let path = self.inner.data_dir.join(NODE_POOL);
        let metadata = tokio::fs::metadata(&path).await?;
        let mtime = mtime_ms(&metadata);

        let mut cache = self.inner.pool.lock().await;
        if let Some(pool) = cache.pool.as_ref()
            && cache.mtime_ms == mtime
        {
            return Ok(Arc::clone(pool));
        }

        let bytes = tokio::fs::read(&path).await?;
        let value: Value = serde_json::from_slice(&bytes)?;
        let pool = Arc::new(value);
        cache.pool = Some(Arc::clone(&pool));
        cache.mtime_ms = mtime;
        Ok(pool)
    }

    async fn invalidate_pool(&self) {
        let mut cache = self.inner.pool.lock().await;
        cache.pool = None;
        cache.mtime_ms = -1.0;
    }

    pub async fn node_get(&self, node_id: &str) -> Result<Option<NodeContent>, StoreError> {
        if node_id.is_empty() {
            return Ok(None);
        }
        let pool = self.ensure_pool().await?;
        let Some(node) = pool.get(node_id) else {
            return Ok(None);
        };
        let bytes = serde_json::to_vec(node)?;
        let etag = etag_of_bytes(&bytes);
        Ok(Some(NodeContent {
            bytes: Bytes::from(bytes),
            etag,
        }))
    }

    pub async fn node_put(
        &self,
        node_id: &str,
        patch: &Value,
        if_match: Option<&str>,
    ) -> Result<NodePut, StoreError> {
        if node_id.is_empty() {
            return Ok(NodePut::NotFound);
        }

        let current = self.ensure_pool().await?;
        let Some(existing) = current.get(node_id).cloned() else {
            return Ok(NodePut::NotFound);
        };
        let existing_etag = etag_of_value(&existing)?;
        if let Some(if_match) = if_match
            && if_match != existing_etag
        {
            return Ok(NodePut::Conflict {
                etag: existing_etag,
                server: existing,
            });
        }

        // Re-read before writing: concurrent writers to the same file base on
        // the freshest copy, exactly like the Node store.
        let latest = self.ensure_pool().await?;
        let base = latest.get(node_id).cloned().unwrap_or(existing);

        let mut next_node = base.as_object().cloned().unwrap_or_default();
        if let Some(object) = patch.as_object() {
            for (field, value) in object {
                next_node.insert(field.clone(), value.clone());
            }
        }

        let mut next_pool = latest.as_object().cloned().unwrap_or_default();
        next_pool.insert(node_id.to_string(), Value::Object(next_node));
        let next_value = Value::Object(next_pool);

        self.write_data_file(NODE_POOL, &next_value).await?;
        self.invalidate_pool().await;

        let fresh = self.ensure_pool().await?;
        let saved = fresh.get(node_id).cloned().unwrap_or(Value::Null);
        let etag = etag_of_value(&saved)?;
        Ok(NodePut::Ok { etag })
    }

    pub async fn node_batch(&self, ops: &Value) -> Result<BatchOutcome, StoreError> {
        let empty = Vec::new();
        let creates = ops
            .get("creates")
            .and_then(Value::as_array)
            .unwrap_or(&empty);
        let deletes = ops
            .get("deletes")
            .and_then(Value::as_array)
            .unwrap_or(&empty);
        let patches = ops
            .get("patches")
            .and_then(Value::as_array)
            .unwrap_or(&empty);

        if creates.is_empty() && deletes.is_empty() && patches.is_empty() {
            return Ok(BatchOutcome::Ok { skipped: true });
        }

        for node in creates {
            let valid = node.is_object()
                && node.get("id").and_then(Value::as_str).is_some()
                && node.get("card").is_some_and(|card| !card.is_null());
            if !valid {
                return Ok(BatchOutcome::InvalidCreate(
                    node.get("id").and_then(Value::as_str).map(str::to_string),
                ));
            }
        }

        let current = self.ensure_pool().await?;
        let mut next = current.as_object().cloned().unwrap_or_default();
        let mut changed = false;

        for id in deletes {
            if let Some(id) = id.as_str()
                && next.remove(id).is_some()
            {
                changed = true;
            }
        }

        for node in creates {
            let mut object = node.as_object().cloned().unwrap_or_default();
            object.remove("tabCount");
            object.remove("hasRoot");
            let id = node
                .get("id")
                .and_then(Value::as_str)
                .expect("creates were validated")
                .to_string();
            let rest = Value::Object(object);
            if let Some(previous) = next.get(&id)
                && compact(previous) == compact(&rest)
            {
                continue;
            }
            next.insert(id, rest);
            changed = true;
        }

        for item in patches {
            let Some(id) = item.get("id").and_then(Value::as_str) else {
                return Ok(BatchOutcome::InvalidPatch(None));
            };
            let Some(base) = next.get(id).cloned() else {
                return Ok(BatchOutcome::NotFound(id.to_string()));
            };

            let mut patch = item
                .get("patch")
                .and_then(Value::as_object)
                .cloned()
                .unwrap_or_default();
            patch.remove("tabCount");
            patch.remove("hasRoot");
            if matches!(patch.get("card"), Some(Value::Null)) {
                patch.remove("card");
            }

            let mut merged = base.as_object().cloned().unwrap_or_default();
            for (field, value) in patch {
                merged.insert(field, value);
            }
            let merged = Value::Object(merged);
            if compact(&base) == compact(&merged) {
                continue;
            }
            next.insert(id.to_string(), merged);
            changed = true;
        }

        if !changed {
            return Ok(BatchOutcome::Ok { skipped: true });
        }

        let next_value = Value::Object(next);
        self.write_data_file(NODE_POOL, &next_value).await?;

        match tokio::fs::metadata(self.inner.data_dir.join(NODE_POOL)).await {
            Ok(metadata) => {
                let mut cache = self.inner.pool.lock().await;
                cache.pool = Some(Arc::new(next_value));
                cache.mtime_ms = mtime_ms(&metadata);
            }
            Err(_) => self.invalidate_pool().await,
        }

        Ok(BatchOutcome::Ok { skipped: false })
    }

    // ── filesystem watcher / SSE ──────────────────────────────────────────

    fn start_watcher(&self) {
        let weak = Arc::downgrade(&self.inner);
        let handle = tokio::runtime::Handle::current();
        let data_dir = self.inner.data_dir.clone();

        let watcher =
            notify::recommended_watcher(move |result: Result<notify::Event, notify::Error>| {
                let Ok(event) = result else { return };
                for path in event.paths {
                    let Some(filename) = path
                        .file_name()
                        .and_then(|name| name.to_str())
                        .map(str::to_string)
                    else {
                        continue;
                    };
                    if !is_data_file(&filename) {
                        continue;
                    }
                    let weak = weak.clone();
                    let handle = handle.clone();
                    handle.spawn(async move {
                        // Editors emit several events per save; debounce, then
                        // compare mtimes before broadcasting.
                        tokio::time::sleep(std::time::Duration::from_millis(80)).await;
                        let Some(inner) = weak.upgrade() else { return };
                        let path = inner.data_dir.join(&filename);
                        let Ok(metadata) = tokio::fs::metadata(&path).await else {
                            return;
                        };
                        let mtime = mtime_ms(&metadata);
                        let self_written = inner
                            .self_written_mtimes
                            .lock()
                            .unwrap()
                            .get(&filename)
                            .copied();
                        if self_written.is_some_and(|written| (mtime - written).abs() < 5.0) {
                            return;
                        }
                        let mtime_value = if mtime.fract() == 0.0 {
                            Value::from(mtime as i64)
                        } else {
                            Value::from(mtime)
                        };
                        let payload = serde_json::json!({
                            "type": "changed",
                            "file": filename,
                            "mtimeMs": mtime_value,
                        })
                        .to_string();
                        let _ = inner.events_tx.send(payload);
                    });
                }
            });

        match watcher {
            Ok(mut watcher) => match watcher.watch(&data_dir, RecursiveMode::NonRecursive) {
                Ok(()) => {
                    *self.inner.watcher.lock().unwrap() = Some(watcher);
                    tracing::info!("[data-file-api] watching {}", data_dir.display());
                }
                Err(error) => {
                    tracing::warn!(
                        "[data-file-api] fs.watch unavailable for {}: {error}",
                        data_dir.display()
                    );
                }
            },
            Err(error) => {
                tracing::warn!("[data-file-api] cannot create file watcher: {error}");
            }
        }
    }

    pub async fn shutdown(&self) {
        if let Some(sidecar) = &self.inner.sidecar {
            sidecar.shutdown().await;
        }
    }
}

fn compact(value: &Value) -> String {
    serde_json::to_string(value).unwrap_or_default()
}

pub fn etag_of_bytes(bytes: &[u8]) -> String {
    let digest = Sha256::digest(bytes);
    format!("\"{}\"", hex::encode(digest))
}

fn etag_of_value(value: &Value) -> Result<String, StoreError> {
    let bytes = serde_json::to_vec(value)?;
    Ok(etag_of_bytes(&bytes))
}

/// Re-exported for handlers that need to validate `?file=`.
pub fn is_known_file(filename: &str) -> bool {
    is_data_file(filename)
}

/// Used by the data handlers to honor Node's "first value wins" query parsing.
pub fn file_param(raw_query: Option<&str>) -> Option<String> {
    query_param(raw_query, "file")
}

/// Helper for tests and handlers: parent directory of a data file.
#[allow(dead_code)]
pub fn data_path(data_dir: &Path, filename: &str) -> PathBuf {
    data_dir.join(filename)
}

/// Kept here so callers can build the same pretty on-disk form in tests.
#[allow(dead_code)]
pub fn pretty(value: &Value) -> String {
    let mut serialized = serde_json::to_string_pretty(value).unwrap_or_default();
    serialized.push('\n');
    serialized
}
