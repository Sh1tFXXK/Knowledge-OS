//! Data file registry, mtime helpers and the atomic write path.
//!
//! This mirrors the contract of the `dataFileApi` Vite middleware:
//!   * only seven whitelisted files are addressable;
//!   * writes are temp-file + rename with exponential retry;
//!   * the on-disk encoding is `JSON.stringify(value, null, 2) + "\n"`;
//!   * every write update is recorded so the file watcher can ignore our own
//!     writes instead of re-broadcasting them to the browser.

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde_json::Value;
use tokio::fs;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum PayloadKind {
    Object,
    Array,
}

pub const TREE_DATA: &str = "tree-data.json";
pub const NODE_POOL: &str = "node-pool.json";
pub const NODE_INDEX: &str = "node-index.json";
pub const KNOWLEDGE_EDGES: &str = "knowledge-edges.json";
pub const QUESTIONS: &str = "questions.json";
pub const EVOLUTION_EVENTS: &str = "evolution-events.json";
pub const VERSION_CHAINS: &str = "version-chains.json";
pub const CONCEPT_BLOCKS: &str = "concept-blocks.json";
pub const MASTERY: &str = "mastery.json";

pub const DATA_FILES: [&str; 9] = [
    TREE_DATA,
    NODE_POOL,
    NODE_INDEX,
    KNOWLEDGE_EDGES,
    QUESTIONS,
    EVOLUTION_EVENTS,
    VERSION_CHAINS,
    CONCEPT_BLOCKS,
    MASTERY,
];

pub fn payload_kind(filename: &str) -> Option<PayloadKind> {
    match filename {
        TREE_DATA | NODE_POOL | NODE_INDEX | CONCEPT_BLOCKS | MASTERY => Some(PayloadKind::Object),
        KNOWLEDGE_EDGES | QUESTIONS | EVOLUTION_EVENTS | VERSION_CHAINS => Some(PayloadKind::Array),
        _ => None,
    }
}

pub fn is_data_file(filename: &str) -> bool {
    payload_kind(filename).is_some()
}

/// Match `readJsonBody` from the Node middleware: an empty body resolves to
/// JSON `null`, while malformed JSON is still an error.
pub fn parse_json_body(body: &[u8]) -> Result<Value, serde_json::Error> {
    if body.is_empty() {
        return Ok(Value::Null);
    }
    serde_json::from_slice(body)
}

pub fn payload_matches(filename: &str, value: &Value) -> bool {
    match payload_kind(filename) {
        Some(PayloadKind::Object) => value.is_object(),
        Some(PayloadKind::Array) => value.is_array(),
        None => false,
    }
}

/// Milliseconds since the Unix epoch, matching `fs.Stats.mtimeMs` closely
/// enough for the `> served + 1` external-modification comparison.
pub fn mtime_ms(metadata: &std::fs::Metadata) -> f64 {
    metadata
        .modified()
        .ok()
        .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
        .map(|duration| duration.as_secs_f64() * 1000.0)
        .unwrap_or(0.0)
}

/// First value of `key` in a raw query string. Node's `URLSearchParams.get`
/// returns the first occurrence, so duplicates must behave the same way.
pub fn query_param(raw_query: Option<&str>, key: &str) -> Option<String> {
    let raw = raw_query?;
    url::form_urlencoded::parse(raw.as_bytes())
        .find(|(candidate, _)| candidate == key)
        .map(|(_, value)| value.into_owned())
}

fn is_retryable(error: &std::io::Error) -> bool {
    match error.raw_os_error() {
        // Unix: EBUSY / EPERM / EACCES.
        Some(16 | 1 | 13) => true,
        // Windows: ERROR_ACCESS_DENIED / ERROR_SHARING_VIOLATION / ERROR_LOCK_VIOLATION.
        Some(5 | 32 | 33) => true,
        _ => false,
    }
}

async fn retry_io<T, F, Fut>(label: &str, mut action: F) -> std::io::Result<(T, u32)>
where
    F: FnMut() -> Fut,
    Fut: std::future::Future<Output = std::io::Result<T>>,
{
    const MAX_ATTEMPTS: u32 = 6;
    let mut retried = 0_u32;
    for attempt in 0..MAX_ATTEMPTS {
        match action().await {
            Ok(value) => return Ok((value, retried)),
            Err(error) => {
                if attempt + 1 == MAX_ATTEMPTS || !is_retryable(&error) {
                    return Err(error);
                }
                retried += 1;
                tracing::warn!(
                    "[data-file-api] fs {} on {}, retry #{}",
                    error,
                    label,
                    retried
                );
                tokio::time::sleep(Duration::from_millis(250 * (1 << attempt))).await;
            }
        }
    }
    unreachable!("the loop always returns")
}

static TEMP_COUNTER: AtomicU64 = AtomicU64::new(0);

fn temp_path(path: &Path) -> PathBuf {
    let basename = path
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or("data.json");
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_nanos())
        .unwrap_or(0);
    let sequence = TEMP_COUNTER.fetch_add(1, Ordering::Relaxed);
    let temp_name = format!(".{basename}.{}.{nanos}.{sequence}.tmp", std::process::id());
    path.with_file_name(temp_name)
}

/// Serialize with `serde_json` (2-space pretty form, like `JSON.stringify(v, null, 2)`)
/// and write atomically. Key order is preserved through the `preserve_order` feature.
pub async fn write_json_atomic(path: &Path, value: &Value) -> std::io::Result<u32> {
    let directory = path.parent().unwrap_or_else(|| Path::new("."));
    retry_io(&format!("{}:mkdir", file_name(path)), || {
        fs::create_dir_all(directory)
    })
    .await?;

    let mut serialized = serde_json::to_string_pretty(value)
        .map_err(|error| std::io::Error::new(std::io::ErrorKind::InvalidData, error))?;
    serialized.push('\n');

    let temp = temp_path(path);
    let mut retried = 0;

    let outcome = async {
        let (_, write_retries) = retry_io(&format!("{}:write-temp", file_name(path)), || {
            fs::write(&temp, serialized.as_bytes())
        })
        .await?;
        retried += write_retries;
        let (_, rename_retries) = retry_io(&format!("{}:rename", file_name(path)), || {
            fs::rename(&temp, path)
        })
        .await?;
        retried += rename_retries;
        Ok::<(), std::io::Error>(())
    }
    .await;

    if let Err(error) = outcome {
        let _ = fs::remove_file(&temp).await;
        return Err(error);
    }
    Ok(retried)
}

pub async fn read_bytes(path: &Path) -> std::io::Result<Vec<u8>> {
    let (bytes, _) = retry_io(&format!("{}:read", file_name(path)), || fs::read(path)).await?;
    Ok(bytes)
}

pub async fn stat(path: &Path) -> std::io::Result<std::fs::Metadata> {
    let (metadata, _) =
        retry_io(&format!("{}:stat", file_name(path)), || fs::metadata(path)).await?;
    Ok(metadata)
}

fn file_name(path: &Path) -> String {
    path.file_name()
        .and_then(|name| name.to_str())
        .unwrap_or("data")
        .to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn registry_matches_the_whitelisted_files() {
        assert_eq!(DATA_FILES.len(), 9);
        assert!(is_data_file(NODE_POOL));
        assert!(is_data_file(CONCEPT_BLOCKS));
        assert!(is_data_file(MASTERY));
        assert!(!is_data_file("../package.json"));
        assert!(!is_data_file("node-pool.json.bak"));
    }

    #[test]
    fn query_param_reads_the_first_occurrence() {
        assert_eq!(
            query_param(Some("file=a.json&file=b.json"), "file"),
            Some("a.json".to_string())
        );
        assert_eq!(query_param(Some("x=1"), "file"), None);
        assert_eq!(query_param(None, "file"), None);
    }
}
