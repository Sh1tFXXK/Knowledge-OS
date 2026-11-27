//! End-to-end tests against a real HTTP listener and a temporary data dir.
//! Nothing here touches the repository's `data/` files.

use std::path::PathBuf;
use std::time::{Duration, SystemTime};

use axum::Router;
use knowledge_os_server::{AppState, Config, build_app};
use serde_json::{Value, json};
use tempfile::TempDir;
use tokio::task::JoinHandle;

struct Server {
    base: String,
    _data_dir: TempDir,
    _dist_dir: TempDir,
    handle: JoinHandle<()>,
}

impl Drop for Server {
    fn drop(&mut self) {
        self.handle.abort();
    }
}

impl Server {
    async fn start() -> Self {
        let data_dir = TempDir::new().unwrap();
        let dist_dir = TempDir::new().unwrap();
        let config = Config {
            data_dir: data_dir.path().to_path_buf(),
            dist_dir: dist_dir.path().to_path_buf(),
            project_root: data_dir.path().to_path_buf(),
            import_sidecar: false,
        };
        let state = AppState::new(config).await.unwrap();
        let app: Router = build_app(state);
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = listener.local_addr().unwrap();
        let handle = tokio::spawn(async move {
            let _ = axum::serve(listener, app).await;
        });
        Self {
            base: format!("http://{address}"),
            _data_dir: data_dir,
            _dist_dir: dist_dir,
            handle,
        }
    }

    fn data_path(&self, filename: &str) -> PathBuf {
        self._data_dir.path().join(filename)
    }

    async fn write_data(&self, filename: &str, value: &Value) {
        let mut pretty = serde_json::to_string_pretty(value).unwrap();
        pretty.push('\n');
        tokio::fs::write(self.data_path(filename), pretty)
            .await
            .unwrap();
    }

    fn url(&self, path: &str) -> String {
        format!("{}{}", self.base, path)
    }
}

async fn body_json(response: reqwest::Response) -> Value {
    response.json().await.unwrap()
}

#[tokio::test]
async fn data_get_honors_whitelist_and_missing_files() {
    let server = Server::start().await;
    server
        .write_data("tree-data.json", &json!({"id": "root", "name": "smoke"}))
        .await;

    let response = reqwest::get(server.url("/api/data?file=tree-data.json"))
        .await
        .unwrap();
    assert_eq!(response.status(), 200);
    assert_eq!(
        response.headers().get("content-type").unwrap(),
        "application/json; charset=utf-8"
    );
    assert_eq!(response.headers().get("vary").unwrap(), "Accept-Encoding");
    assert_eq!(body_json(response).await["id"], "root");

    let forbidden = reqwest::get(server.url("/api/data?file=missing.json"))
        .await
        .unwrap();
    assert_eq!(forbidden.status(), 403);
    assert_eq!(body_json(forbidden).await["error"], "Access denied.");

    let missing = reqwest::get(server.url("/api/data?file=node-pool.json"))
        .await
        .unwrap();
    assert_eq!(missing.status(), 404);
    assert_eq!(
        body_json(missing).await["error"],
        "File node-pool.json not found."
    );

    let no_param = reqwest::get(server.url("/api/data")).await.unwrap();
    assert_eq!(no_param.status(), 400);
    assert_eq!(
        body_json(no_param).await["error"],
        "Missing file parameter."
    );

    let head = reqwest::Client::new()
        .head(server.url("/api/data?file=tree-data.json"))
        .send()
        .await
        .unwrap();
    assert_eq!(head.status(), 405);

    let options = reqwest::Client::new()
        .request(
            reqwest::Method::OPTIONS,
            server.url("/api/data?file=tree-data.json"),
        )
        .send()
        .await
        .unwrap();
    assert_eq!(options.status(), 204);
    assert_eq!(options.headers().get("allow").unwrap(), "GET, PUT, OPTIONS");
}

#[tokio::test]
async fn data_put_validates_shape_writes_atomically_and_detects_external_changes() {
    let server = Server::start().await;

    let traversal = reqwest::Client::new()
        .put(server.url("/api/data?file=../package.json"))
        .body("{}")
        .send()
        .await
        .unwrap();
    assert_eq!(traversal.status(), 403);

    let invalid = reqwest::Client::new()
        .put(server.url("/api/data?file=evolution-events.json"))
        .json(&json!({"not": "an-array"}))
        .send()
        .await
        .unwrap();
    assert_eq!(invalid.status(), 400);
    assert_eq!(
        body_json(invalid).await["error"],
        "Invalid payload for evolution-events.json."
    );

    let empty_body = reqwest::Client::new()
        .put(server.url("/api/data?file=questions.json"))
        .body("")
        .send()
        .await
        .unwrap();
    assert_eq!(empty_body.status(), 400);
    assert_eq!(
        body_json(empty_body).await["error"],
        "Invalid payload for questions.json."
    );

    let ok = reqwest::Client::new()
        .put(server.url("/api/data?file=questions.json"))
        .json(&json!([{"id": "q1", "text": "smoke"}]))
        .send()
        .await
        .unwrap();
    assert_eq!(ok.status(), 200);
    assert_eq!(body_json(ok).await["file"], "questions.json");

    let on_disk = std::fs::read_to_string(server.data_path("questions.json")).unwrap();
    assert!(on_disk.ends_with("]\n"));
    assert!(on_disk.contains("\"id\": \"q1\""));

    // The first PUT was not preceded by a GET, so arm the mtime guard now.
    let _ = reqwest::get(server.url("/api/data?file=questions.json"))
        .await
        .unwrap();

    let future = SystemTime::now() + Duration::from_secs(10);
    let file = std::fs::OpenOptions::new()
        .write(true)
        .open(server.data_path("questions.json"))
        .unwrap();
    file.set_times(std::fs::FileTimes::new().set_modified(future))
        .unwrap();

    let conflict = reqwest::Client::new()
        .put(server.url("/api/data?file=questions.json"))
        .json(&json!([{"id": "q2"}]))
        .send()
        .await
        .unwrap();
    assert_eq!(conflict.status(), 409);
    let conflict_body = body_json(conflict).await;
    assert_eq!(conflict_body["code"], "EXTERNAL_MODIFICATION");

    let invalid_json = reqwest::Client::new()
        .put(server.url("/api/data?file=questions.json"))
        .body("{not json")
        .send()
        .await
        .unwrap();
    assert_eq!(
        invalid_json.status(),
        409,
        "stale mtime wins before parsing"
    );
}

#[tokio::test]
async fn node_get_put_uses_node_level_etags() {
    let server = Server::start().await;
    server
        .write_data(
            "node-pool.json",
            &json!({
                "a": {"id": "a", "label": "A", "card": {"title": "A"}},
                "b": {"id": "b", "label": "B", "card": {"title": "B"}}
            }),
        )
        .await;

    let response = reqwest::get(server.url("/api/node?id=a")).await.unwrap();
    assert_eq!(response.status(), 200);
    let etag_a = response
        .headers()
        .get("etag")
        .unwrap()
        .to_str()
        .unwrap()
        .to_string();
    assert_eq!(response.headers().get("cache-control").unwrap(), "no-cache");
    let node = body_json(response).await;
    assert_eq!(node["label"], "A");

    let response_b = reqwest::get(server.url("/api/node?id=b")).await.unwrap();
    let etag_b = response_b
        .headers()
        .get("etag")
        .unwrap()
        .to_str()
        .unwrap()
        .to_string();
    assert_ne!(etag_a, etag_b);

    let updated = reqwest::Client::new()
        .put(server.url("/api/node?id=a"))
        .header("if-match", &etag_a)
        .json(&json!({"label": "A2"}))
        .send()
        .await
        .unwrap();
    assert_eq!(updated.status(), 200);
    let updated_body = body_json(updated).await;
    assert_eq!(updated_body["id"], "a");
    assert_ne!(updated_body["etag"], Value::String(etag_a.clone()));

    let on_disk: Value =
        serde_json::from_str(&std::fs::read_to_string(server.data_path("node-pool.json")).unwrap())
            .unwrap();
    assert_eq!(on_disk["a"]["label"], "A2");
    assert_eq!(
        on_disk["a"]["card"]["title"], "A",
        "merge keeps untouched fields"
    );
    assert_eq!(on_disk["b"]["label"], "B");

    let stale = reqwest::Client::new()
        .put(server.url("/api/node?id=a"))
        .header("if-match", &etag_a)
        .json(&json!({"label": "A3"}))
        .send()
        .await
        .unwrap();
    assert_eq!(stale.status(), 409);
    let stale_body = body_json(stale).await;
    assert_eq!(stale_body["code"], "NODE_CONFLICT");
    assert_eq!(stale_body["server"]["label"], "A2");

    // Editing B with B's own ETag still works: ETags are node-scoped.
    let edit_b = reqwest::Client::new()
        .put(server.url("/api/node?id=b"))
        .header("if-match", &etag_b)
        .json(&json!({"label": "B2"}))
        .send()
        .await
        .unwrap();
    assert_eq!(edit_b.status(), 200);

    let missing = reqwest::get(server.url("/api/node?id=missing"))
        .await
        .unwrap();
    assert_eq!(missing.status(), 404);

    let bad_body = reqwest::Client::new()
        .put(server.url("/api/node?id=a"))
        .json(&json!([1, 2, 3]))
        .send()
        .await
        .unwrap();
    assert_eq!(bad_body.status(), 400);

    let empty_body = reqwest::Client::new()
        .put(server.url("/api/node?id=a"))
        .body("")
        .send()
        .await
        .unwrap();
    assert_eq!(empty_body.status(), 400);
    assert_eq!(
        body_json(empty_body).await["error"],
        "Body must be a JSON object of node fields."
    );
}

#[tokio::test]
async fn pool_batch_merges_strips_derived_fields_and_skips_noops() {
    let server = Server::start().await;
    server
        .write_data(
            "node-pool.json",
            &json!({"a": {"id": "a", "label": "A", "card": {"title": "A"}}}),
        )
        .await;

    let empty = reqwest::Client::new()
        .post(server.url("/api/pool-batch"))
        .json(&json!({}))
        .send()
        .await
        .unwrap();
    assert_eq!(empty.status(), 200);
    assert_eq!(body_json(empty).await["skipped"], true);

    // The Node middleware resolves an empty body to JSON null -> a no-op batch.
    let empty_body = reqwest::Client::new()
        .post(server.url("/api/pool-batch"))
        .body("")
        .send()
        .await
        .unwrap();
    assert_eq!(empty_body.status(), 200);
    assert_eq!(body_json(empty_body).await["skipped"], true);

    let create = json!({
        "creates": [{
            "id": "c",
            "label": "C",
            "card": {"title": "C"},
            "tabCount": 3,
            "hasRoot": true
        }]
    });
    let created = reqwest::Client::new()
        .post(server.url("/api/pool-batch"))
        .json(&create)
        .send()
        .await
        .unwrap();
    assert_eq!(created.status(), 200);
    assert_eq!(body_json(created).await["skipped"], false);

    let on_disk: Value =
        serde_json::from_str(&std::fs::read_to_string(server.data_path("node-pool.json")).unwrap())
            .unwrap();
    assert_eq!(on_disk["c"]["card"]["title"], "C");
    assert!(on_disk["c"].get("tabCount").is_none());
    assert!(on_disk["c"].get("hasRoot").is_none());

    // Replaying an identical create is a no-op.
    let replayed = reqwest::Client::new()
        .post(server.url("/api/pool-batch"))
        .json(&json!({
            "creates": [{"id": "c", "label": "C", "card": {"title": "C"}}]
        }))
        .send()
        .await
        .unwrap();
    assert_eq!(body_json(replayed).await["skipped"], true);

    let patched = reqwest::Client::new()
        .post(server.url("/api/pool-batch"))
        .json(&json!({
            "patches": [{
                "id": "a",
                "patch": {"label": "A2", "tabCount": 9, "card": null}
            }]
        }))
        .send()
        .await
        .unwrap();
    assert_eq!(patched.status(), 200);
    assert_eq!(body_json(patched).await["skipped"], false);

    let on_disk: Value =
        serde_json::from_str(&std::fs::read_to_string(server.data_path("node-pool.json")).unwrap())
            .unwrap();
    assert_eq!(on_disk["a"]["label"], "A2");
    assert_eq!(on_disk["a"]["card"]["title"], "A", "null card is ignored");
    assert!(on_disk["a"].get("tabCount").is_none());

    let not_found = reqwest::Client::new()
        .post(server.url("/api/pool-batch"))
        .json(&json!({"patches": [{"id": "nope", "patch": {"label": "x"}}]}))
        .send()
        .await
        .unwrap();
    assert_eq!(not_found.status(), 400);
    let not_found_body = body_json(not_found).await;
    assert_eq!(not_found_body["error"], "not_found");
    assert_eq!(not_found_body["id"], "nope");

    let invalid_create = reqwest::Client::new()
        .post(server.url("/api/pool-batch"))
        .json(&json!({"creates": [{"id": "d"}]}))
        .send()
        .await
        .unwrap();
    assert_eq!(invalid_create.status(), 400);
    let invalid_body = body_json(invalid_create).await;
    assert_eq!(invalid_body["error"], "invalid_create");
    assert_eq!(invalid_body["id"], "d");

    let deleted = reqwest::Client::new()
        .post(server.url("/api/pool-batch"))
        .json(&json!({"deletes": ["a", "missing"]}))
        .send()
        .await
        .unwrap();
    assert_eq!(deleted.status(), 200);
    assert_eq!(body_json(deleted).await["skipped"], false);

    let on_disk: Value =
        serde_json::from_str(&std::fs::read_to_string(server.data_path("node-pool.json")).unwrap())
            .unwrap();
    assert!(on_disk.get("a").is_none());
    assert!(on_disk.get("c").is_some());
}

#[tokio::test]
async fn data_get_serves_cached_gzip_without_touching_disk() {
    let server = Server::start().await;
    let questions: Vec<Value> = (0..500)
        .map(|index| json!({"id": format!("q{index}"), "text": "repeat repeat repeat"}))
        .collect();
    server
        .write_data("questions.json", &Value::Array(questions))
        .await;

    let before = std::fs::read(server.data_path("questions.json")).unwrap();
    let client = reqwest::Client::new();

    // First request is intentionally uncompressed while the cache warms.
    let first = client
        .get(server.url("/api/data?file=questions.json"))
        .header("accept-encoding", "gzip")
        .send()
        .await
        .unwrap();
    assert_eq!(first.status(), 200);

    let mut encoded = None;
    for _ in 0..50 {
        let response = client
            .get(server.url("/api/data?file=questions.json"))
            .header("accept-encoding", "gzip")
            .send()
            .await
            .unwrap();
        if response.headers().get("content-encoding").is_some() {
            encoded = Some(response);
            break;
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }

    let encoded = encoded.expect("compression cache should warm in the background");
    assert_eq!(encoded.headers().get("content-encoding").unwrap(), "gzip");
    let compressed = encoded.bytes().await.unwrap();
    let mut decoder = flate2::read::GzDecoder::new(&compressed[..]);
    let mut decoded = Vec::new();
    use std::io::Read;
    decoder.read_to_end(&mut decoded).unwrap();
    assert_eq!(decoded, before, "response bytes decode to the on-disk JSON");

    let after = std::fs::read(server.data_path("questions.json")).unwrap();
    assert_eq!(after, before, "compression never rewrites the file");
}

#[tokio::test]
async fn sse_broadcasts_external_file_changes_but_not_our_own_writes() {
    let server = Server::start().await;
    server
        .write_data("tree-data.json", &json!({"id": "root"}))
        .await;

    let client = reqwest::Client::new();
    let mut response = client
        .get(server.url("/api/data-events"))
        .send()
        .await
        .unwrap();
    assert_eq!(response.status(), 200);
    assert_eq!(
        response.headers().get("content-type").unwrap(),
        "text/event-stream; charset=utf-8"
    );

    let first = tokio::time::timeout(Duration::from_secs(2), response.chunk())
        .await
        .expect("initial retry frame")
        .unwrap()
        .unwrap();
    assert!(String::from_utf8_lossy(&first).contains("retry: 2000"));

    // A write through the API must not echo back to this browser...
    let _ = client
        .put(server.url("/api/data?file=tree-data.json"))
        .json(&json!({"id": "root", "name": "api-write"}))
        .send()
        .await
        .unwrap();
    let quiet = tokio::time::timeout(Duration::from_millis(400), response.chunk()).await;
    assert!(quiet.is_err(), "self write should be suppressed");

    // ...but an external edit must.
    std::fs::write(
        server.data_path("tree-data.json"),
        "{\"id\":\"root\",\"name\":\"external\"}\n",
    )
    .unwrap();

    let mut received = String::new();
    for _ in 0..40 {
        let chunk = tokio::time::timeout(Duration::from_millis(500), response.chunk())
            .await
            .expect("external change event")
            .unwrap()
            .unwrap();
        received.push_str(&String::from_utf8_lossy(&chunk));
        if received.contains("\"type\":\"changed\"") {
            break;
        }
    }
    assert!(received.contains("\"file\":\"tree-data.json\""));
    assert!(received.contains("\"type\":\"changed\""));
}

#[tokio::test]
async fn static_files_are_served_with_spa_fallback() {
    let data_dir = TempDir::new().unwrap();
    let dist_dir = TempDir::new().unwrap();
    tokio::fs::write(dist_dir.path().join("index.html"), "<h1>Knowledge OS</h1>")
        .await
        .unwrap();
    tokio::fs::create_dir_all(dist_dir.path().join("assets"))
        .await
        .unwrap();
    tokio::fs::write(dist_dir.path().join("assets/app.js"), "console.log('ok')")
        .await
        .unwrap();

    let config = Config {
        data_dir: data_dir.path().to_path_buf(),
        dist_dir: dist_dir.path().to_path_buf(),
        project_root: data_dir.path().to_path_buf(),
        import_sidecar: false,
    };
    let state = AppState::new(config).await.unwrap();
    let app = build_app(state);
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = listener.local_addr().unwrap();
    let handle = tokio::spawn(async move {
        let _ = axum::serve(listener, app).await;
    });

    let base = format!("http://{address}");
    let root = reqwest::get(format!("{base}/")).await.unwrap();
    assert_eq!(root.status(), 200);
    assert!(root.text().await.unwrap().contains("Knowledge OS"));

    let asset = reqwest::get(format!("{base}/assets/app.js")).await.unwrap();
    assert_eq!(asset.status(), 200);
    assert_eq!(asset.text().await.unwrap(), "console.log('ok')");

    let deep_link = reqwest::get(format!("{base}/some/deep/route"))
        .await
        .unwrap();
    assert_eq!(deep_link.status(), 200);
    assert!(deep_link.text().await.unwrap().contains("Knowledge OS"));

    let unknown_api = reqwest::get(format!("{base}/api/unknown")).await.unwrap();
    assert_eq!(unknown_api.status(), 404);
    assert_eq!(body_json(unknown_api).await["error"], "Not found.");

    let health = reqwest::get(format!("{base}/healthz")).await.unwrap();
    assert_eq!(health.status(), 200);

    handle.abort();
}
