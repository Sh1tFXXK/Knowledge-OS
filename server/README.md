# Knowledge-OS Rust backend

`server/` is an [axum](https://github.com/tokio-rs/axum) + tokio replacement for the
backend that used to live inside `vite.config.js` (the `dataFileApi` plugin) and
`scripts/import/` at request time.

The React frontend is unchanged: it still calls the same relative `/api/*` routes,
so the Rust server can serve both the built SPA and the API from one origin.

## Status

| Area | Implementation |
| --- | --- |
| `GET/PUT /api/data` (7 whitelisted files) | Native Rust |
| `GET /api/node`, `PUT /api/node` (node-level ETags, field merge) | Native Rust |
| `POST /api/pool-batch` (server-side pool merge) | Native Rust |
| `GET /api/data-events` (SSE + file watcher) | Native Rust |
| Static `dist/` + SPA fallback | Native Rust |
| Gzip/Brotli response negotiation + mtime cache | Native Rust |
| `/api/import-link`, `/api/import-document`, `/api/import-java-source` | Proxied to a loopback Node sidecar |

The importers are still the mature Node modules (readability, turndown, PDF, DOCX,
MinerU OCR, JDK introspection, LLM translation). A full port is a separate phase;
the sidecar keeps those flows working without touching their code. It is started
automatically on `127.0.0.1` with a random port, and the Rust server is the only
public listener.

Set `KNOWLEDGE_OS_IMPORT_SIDECAR=off` (or pass `--no-import-sidecar`) to run
Node-free. Import endpoints then return `503` with an explanatory JSON error while
everything else keeps working.

## Run it

```bash
npm run build                 # produce dist/
npm run rust:build            # cargo build --release
npm run rust:start            # serves dist/ + /api on http://127.0.0.1:8787
```

Then open <http://127.0.0.1:8787>.

Development with Vite HMR and the Rust backend:

```bash
npm run rust:start            # terminal 1, on :8787
KNOWLEDGE_OS_BACKEND=http://127.0.0.1:8787 npm run dev   # terminal 2, on :5173
```

When `KNOWLEDGE_OS_BACKEND` is set, Vite proxies `/api` to the Rust server and does
not mount the legacy Node data/import middleware, so there is exactly one backend.

### Configuration

| Variable / flag | Default | Meaning |
| --- | --- | --- |
| `KNOWLEDGE_OS_PORT` / `--port` | `8787` | HTTP port |
| `KNOWLEDGE_OS_HOST` / `--host` | `127.0.0.1` | Bind address |
| `KNOWLEDGE_OS_DATA_DIR` / `--data-dir` | `<cwd>/data` | Data file directory |
| `KNOWLEDGE_OS_DIST_DIR` / `--dist-dir` | `<cwd>/dist` | Built frontend |
| `KNOWLEDGE_OS_PROJECT_ROOT` / `--project-root` | cwd | Root for the import sidecar |
| `KNOWLEDGE_OS_IMPORT_SIDECAR` / `--no-import-sidecar` | `on` | Enable/disable the Node import sidecar |
| `KNOWLEDGE_OS_NODE_BIN` | `node` | Node executable used for the sidecar |
| `RUST_LOG` | `knowledge_os_server=info` | `tracing` filter |

## Parity notes

The port intentionally preserves the existing wire contract:

- **Whitelist:** only the seven `data/*.json` files are addressable; anything else
  is `403 Access denied.` (this also blocks traversal).
- **Atomic writes:** temp file + rename, two-space pretty JSON with a trailing
  newline, exponential retry on `EBUSY`/`EPERM`/`EACCES`, serialized per file.
- **External-modification guard:** a `PUT` is rejected with `409` +
  `code: EXTERNAL_MODIFICATION` when the file's mtime moved past the last mtime
  served to this process by more than 1 ms.
- **Node ETags:** node-level SHA-256 of the node's compact JSON. `If-Match` is
  compared per node, so editing node A never conflicts with node B. `PUT` merges
  only the fields present in the body.
- **Pool batch:** `tabCount`/`hasRoot` are stripped on creates and patches, a
  `card: null` patch is ignored, no-op batches return `{"ok":true,"skipped":true}`,
  and the whole pool is written at most once per request.
- **SSE:** `retry: 2000` greeting, `:hb` heartbeat every 20 s, 80 ms debounce,
  and self-written mtimes are suppressed so a browser's own save is not echoed
  back as an external change.
- **Compression:** `br` wins ties, `gzip` otherwise, `*` is not treated as a
  wildcard. A cold cache always answers with raw bytes while warming in the
  background, so compression never delays a response. Disk bytes are untouched.
- **Static hosting:** unknown non-API paths fall back to `index.html` with status
  `200` for client-side routing; unknown `/api/*` paths return `404` JSON.

Known differences:

- JSON number formatting can differ from JavaScript for exotic values (for
  example `1.0`). Node ETags are computed from Rust's compact serialization and
  are self-consistent; they are not intended to equal ETags produced by the old
  Node server.
- Request bodies are capped at 256 MiB (import uploads at 128 MiB). The old Node
  middleware had no explicit cap.
- `format!`-rendered mtimes in the `409` message may carry more decimal places
  than `fs.Stats.mtimeMs` prints.

## Tests

```bash
npm run rust:test       # unit + HTTP integration tests (temp dirs only)
npm run rust:check      # cargo fmt --check + clippy -D warnings
```

The integration suite covers the whitelist, atomic writes, mtime conflicts,
node-level ETags, batch merge semantics, compression cache, SSE external-change
broadcasts, and SPA fallback. It never touches the repository's `data/` files.
