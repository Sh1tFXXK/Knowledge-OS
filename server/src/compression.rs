//! Transport-level compression for `/api/data` (and inline node responses).
//!
//! Ported from `scripts/deploy/content-encoding.mjs`. The rules are deliberately
//! identical:
//!   * only response bytes are compressed; files on disk are never touched;
//!   * `Accept-Encoding` is parsed as an RFC 9110 list (no regex scanning);
//!   * a missing/unsupported header means "send the raw body";
//!   * compression never blocks a response: a cold cache is warmed in the
//!     background and that first request gets the raw bytes.

use std::collections::{HashMap, HashSet};
use std::io::Write;
use std::sync::{Arc, Mutex};

use bytes::Bytes;
use flate2::Compression;
use flate2::write::GzEncoder;

/// brotli q=5: q=11 takes seconds on the 11.5 MB pool, and the dev server
/// recompresses after every file change. Same choice as the Node server.
const BROTLI_QUALITY: u32 = 5;
const BROTLI_WINDOW: u32 = 22;
const GZIP_LEVEL: u32 = 6;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Encoding {
    Br,
    Gzip,
}

impl Encoding {
    pub fn as_str(self) -> &'static str {
        match self {
            Encoding::Br => "br",
            Encoding::Gzip => "gzip",
        }
    }
}

/// Parse `Accept-Encoding` exactly like `negotiateContentEncoding`.
///
/// `*` is intentionally not treated as a wildcard: the only realistic client
/// that sends bare `*` is one we should answer uncompressed for.
pub fn negotiate(header: Option<&str>) -> Option<Encoding> {
    let header = header?;
    let mut accepted: HashMap<String, f64> = HashMap::new();
    for entry in header.split(',') {
        let mut parts = entry.split(';');
        let name = parts.next().unwrap_or("").trim().to_ascii_lowercase();
        if name.is_empty() {
            continue;
        }
        let mut quality = 1.0_f64;
        for param in parts {
            let mut pair = param.split('=');
            let key = pair.next().unwrap_or("").trim().to_ascii_lowercase();
            if key != "q" {
                continue;
            }
            let value = pair.next().unwrap_or("").trim();
            quality = match value.parse::<f64>() {
                Ok(parsed) if parsed.is_finite() => parsed,
                _ => 0.0,
            };
        }
        if quality > 0.0 {
            let slot = accepted.entry(name).or_insert(0.0);
            *slot = slot.max(quality);
        }
    }

    let br = accepted.get("br").copied();
    let gzip = accepted.get("gzip").copied();
    match (br, gzip) {
        (Some(br), Some(gzip)) if br >= gzip => Some(Encoding::Br),
        (Some(_), None) => Some(Encoding::Br),
        (_, Some(_)) => Some(Encoding::Gzip),
        _ => None,
    }
}

/// Append a field to an existing `Vary` value instead of overwriting it.
pub fn append_vary(existing: Option<&str>, field: &str) -> String {
    match existing {
        None => field.to_string(),
        Some(current) if current.trim().is_empty() => field.to_string(),
        Some(current) => {
            let mut parts: Vec<&str> = current
                .split(',')
                .map(str::trim)
                .filter(|part| !part.is_empty())
                .collect();
            if parts.iter().any(|part| part.eq_ignore_ascii_case(field)) {
                return parts.join(", ");
            }
            parts.push(field);
            parts.join(", ")
        }
    }
}

pub fn compress(data: &[u8], encoding: Encoding) -> std::io::Result<Vec<u8>> {
    match encoding {
        Encoding::Gzip => {
            let mut encoder = GzEncoder::new(Vec::new(), Compression::new(GZIP_LEVEL));
            encoder.write_all(data)?;
            encoder.finish()
        }
        Encoding::Br => {
            let mut out = Vec::new();
            {
                let mut writer =
                    brotli::CompressorWriter::new(&mut out, 4096, BROTLI_QUALITY, BROTLI_WINDOW);
                writer.write_all(data)?;
            }
            Ok(out)
        }
    }
}

#[derive(Clone)]
pub struct Variant {
    pub mtime_ms: f64,
    pub gzip: Bytes,
    pub br: Bytes,
}

impl Variant {
    pub fn body(&self, encoding: Encoding) -> Bytes {
        match encoding {
            Encoding::Br => self.br.clone(),
            Encoding::Gzip => self.gzip.clone(),
        }
    }
}

#[derive(Default)]
struct CacheInner {
    variants: HashMap<String, Variant>,
    in_flight: HashSet<String>,
}

/// mtime-keyed cache of compressed bodies. Same contract as the Node version:
/// `peek` never waits, `warm` compresses in the background.
#[derive(Clone, Default)]
pub struct CompressionCache {
    inner: Arc<Mutex<CacheInner>>,
}

impl CompressionCache {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn peek(&self, filename: &str, mtime_ms: f64) -> Option<Variant> {
        let guard = self.inner.lock().unwrap();
        guard
            .variants
            .get(filename)
            .filter(|variant| variant.mtime_ms == mtime_ms)
            .cloned()
    }

    /// Kick off background compression for `(filename, mtime_ms)`.
    pub fn warm(&self, filename: &str, mtime_ms: f64, data: Bytes) {
        let key = format!("{filename}@{mtime_ms}");
        {
            let mut guard = self.inner.lock().unwrap();
            if !guard.in_flight.insert(key.clone()) {
                return;
            }
        }

        let inner = Arc::clone(&self.inner);
        let filename = filename.to_string();
        tokio::spawn(async move {
            let gzip_data = data.clone();
            let gzip = tokio::task::spawn_blocking(move || compress(&gzip_data, Encoding::Gzip))
                .await
                .ok()
                .and_then(Result::ok);
            let br_data = data.clone();
            let br = tokio::task::spawn_blocking(move || compress(&br_data, Encoding::Br))
                .await
                .ok()
                .and_then(Result::ok);

            let mut guard = inner.lock().unwrap();
            guard.in_flight.remove(&key);
            if let (Some(gzip), Some(br)) = (gzip, br) {
                let stale = guard
                    .variants
                    .get(&filename)
                    .is_some_and(|current| current.mtime_ms > mtime_ms);
                if !stale {
                    guard.variants.insert(
                        filename,
                        Variant {
                            mtime_ms,
                            gzip: Bytes::from(gzip),
                            br: Bytes::from(br),
                        },
                    );
                }
            }
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn negotiate_prefers_brotli_on_equal_quality() {
        assert_eq!(negotiate(Some("gzip, br")), Some(Encoding::Br));
        assert_eq!(
            negotiate(Some("gzip;q=1.0, br;q=0.8")),
            Some(Encoding::Gzip)
        );
        assert_eq!(negotiate(Some("br;q=0, gzip")), Some(Encoding::Gzip));
        assert_eq!(negotiate(Some("*")), None);
        assert_eq!(negotiate(None), None);
    }

    #[test]
    fn negotiate_does_not_match_lookalike_tokens() {
        assert_eq!(negotiate(Some("brotlish, gzipper")), None);
    }

    #[test]
    fn roundtrip_gzip_and_brotli() {
        let payload = b"hello world, hello world, hello world";
        for encoding in [Encoding::Gzip, Encoding::Br] {
            let compressed = compress(payload, encoding).unwrap();
            let mut decoder: Box<dyn std::io::Read> = match encoding {
                Encoding::Gzip => Box::new(flate2::read::GzDecoder::new(&compressed[..])),
                Encoding::Br => Box::new(brotli::Decompressor::new(&compressed[..], 4096)),
            };
            let mut out = Vec::new();
            std::io::Read::read_to_end(&mut decoder, &mut out).unwrap();
            assert_eq!(out, payload);
        }
    }

    #[test]
    fn append_vary_keeps_existing_fields() {
        assert_eq!(
            append_vary(Some("Origin"), "Accept-Encoding"),
            "Origin, Accept-Encoding"
        );
        assert_eq!(
            append_vary(Some("origin, accept-encoding"), "Accept-Encoding"),
            "origin, accept-encoding"
        );
        assert_eq!(append_vary(None, "Accept-Encoding"), "Accept-Encoding");
    }
}
