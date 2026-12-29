/**
 * /api/data 传输层压缩的纯逻辑（阶段 1）。
 *
 * 背景：六个切片是纯文本 JSON，合计 ~15.9 MB，而 dev/preview 中间件原先直接
 * res.end(原文)，实测 encodedBodySize 与磁盘字节 1:1 —— 本地每次冷启动都在裸传
 * 15.9 MB。Vercel 静态托管侧由 CDN 压缩，本地没有。
 *
 * 纪律：压缩的只是**响应字节**，磁盘上的 data/*.json 一字不改 ⇒ 治理脚本的
 * 逐字节判据、mtime 冲突检测、SSE 推送语义都不受影响。
 *
 * 单独成模块而不是塞在 vite.config.js 里：协商与 Vary 拼接是纯函数，必须能被
 * 单测覆盖（与 scripts/deploy/read-only-flag.mjs 同一模式）。
 */
import zlib from 'node:zlib';

/** brotli 用 q=5：q=11 在 11.5 MB 上要几百毫秒到秒级，而 dev server 每次文件变动后都会重压。 */
const BROTLI_QUALITY = 5;
const GZIP_LEVEL = 6;

/**
 * 解析 Accept-Encoding。
 *
 * 按 RFC 9110 的列表语法逐项拆（逗号分隔 + `;q=` 参数），**不用正则扫**：
 * 正则会把 `brotlish` 之类的形似 token 误判成 `br`，而压缩协商判错的后果是
 * 给客户端喂它解不开的响应体。
 *
 * `*` 通配不参与判定（客户端只发 `*` 的情况不存在，按不支持处理更安全）。
 * 不支持 / q=0 / 缺头 → null，调用方必须原样返回未压缩体。
 * @param {string | undefined | null} header
 * @returns {'br' | 'gzip' | null}
 */
export function negotiateContentEncoding(header) {
  if (!header) return null;
  /** @type {Map<string, number>} */
  const accepted = new Map();
  for (const entry of String(header).split(',')) {
    const [rawName, ...params] = entry.split(';');
    const name = rawName.trim().toLowerCase();
    if (!name) continue;
    let quality = 1;
    for (const param of params) {
      const [key, value] = param.split('=');
      if (key.trim().toLowerCase() !== 'q') continue;
      const parsed = Number(String(value ?? '').trim());
      quality = Number.isFinite(parsed) ? parsed : 0;
    }
    if (quality > 0) accepted.set(name, Math.max(accepted.get(name) ?? 0, quality));
  }
  const br = accepted.get('br') ?? null;
  const gzip = accepted.get('gzip') ?? null;
  if (br !== null && (gzip === null || br >= gzip)) return 'br';
  if (gzip !== null) return 'gzip';
  return null;
}

/**
 * 追加而不是覆盖 Vary：Vite 的 CORS 层已经设了 `Vary: Origin`，覆盖掉会让
 * 跨域缓存语义变差。
 * @param {string | number | string[] | undefined} existing
 * @param {string} field
 */
export function appendVary(existing, field) {
  const current = Array.isArray(existing) ? existing.join(',') : existing;
  if (!current) return field;
  const parts = String(current).split(',').map((part) => part.trim()).filter(Boolean);
  if (parts.some((part) => part.toLowerCase() === field.toLowerCase())) return parts.join(', ');
  return `${parts.join(', ')}, ${field}`;
}

/**
 * @param {Buffer} buffer
 * @param {'br' | 'gzip'} encoding
 * @returns {Promise<Buffer>}
 */
export function compressBuffer(buffer, encoding) {
  return new Promise((resolve, reject) => {
    const done = (error, result) => (error ? reject(error) : resolve(result));
    // 注意 zlib 的参数顺序是 (data, options, callback)：
    // 写成 (options, callback) 会被当成「把 options 压缩一下」而直接抛
    // ERR_INVALID_ARG_TYPE（单测 compressBuffer 可压缩回原文 就是防这个）。
    if (encoding === 'br') {
      zlib.brotliCompress(buffer, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: BROTLI_QUALITY } }, done);
      return;
    }
    zlib.gzip(buffer, { level: GZIP_LEVEL }, done);
  });
}

/**
 * 按 mtime 缓存的压缩体仓库 —— **绝不阻塞响应**。
 *
 * 实测（阶段 1）：11.5 MB 的 node-pool 压 brotli q5 要 1,412 ms、gzip 6 要 557 ms。
 * 也就是说在 localhost 上，「等压缩」比「多传 10 MB」更慢（传输几乎不要钱，CPU 才要钱）。
 * 所以这里的设计是：
 *   - 压缩体没就绪 ⇒ 立刻**原样返回**未压缩体，压缩在后台继续（`peek` + `warm`）；
 *   - 压缩体就绪 ⇒ 后续请求直接用，不再付压缩成本；
 *   - 文件一变（mtime 变）⇒ 缓存失效，先原样返回一次，同时后台重压。
 * 净效果：任何一次请求都不会因为压缩而变慢，代价只是「每个文件的前一次加载是未压缩的」。
 * @returns {{
 *   peek: (filename: string, mtimeMs: number) => ({mtimeMs:number, gzip:Buffer, br:Buffer} | null),
 *   warm: (filename: string, mtimeMs: number, buffer: Buffer) => void,
 *   clear: () => void,
 *   size: () => number,
 * }}
 */
export function createCompressionCache() {
  /** @type {Map<string, {mtimeMs: number, gzip: Buffer, br: Buffer}>} */
  const cache = new Map();
  /** 正在后台压缩中的 (filename@mtime)，避免同一文件被并发重复压 */
  /** @type {Set<string>} */
  const inFlight = new Set();
  return {
    /** 取已就绪的压缩体；没有就返回 null（调用方据此原样返回，绝不等待） */
    peek(filename, mtimeMs) {
      const cached = cache.get(filename);
      return cached && cached.mtimeMs === mtimeMs ? cached : null;
    },
    /** 后台预热：立刻返回，压缩在 microtask 之外进行，失败只留日志不冒泡 */
    warm(filename, mtimeMs, buffer) {
      const key = `${filename}@${mtimeMs}`;
      if (inFlight.has(key)) return;
      inFlight.add(key);
      // 顺序压：gzip 先落地（体积大 30% 但 CPU 便宜 2.5 倍），br 后补。
      compressBuffer(buffer, 'gzip')
        .then((gzip) => compressBuffer(buffer, 'br').then((br) => ({ gzip, br })))
        .then(({ gzip, br }) => {
          // 压缩期间文件又变了：这份结果是旧的，丢弃（下一轮会按新 mtime 重压）
          const current = cache.get(filename);
          if (current && current.mtimeMs > mtimeMs) return;
          cache.set(filename, { mtimeMs, gzip, br });
        })
        .catch((error) => {
          console.warn(`[data-file-api] 压缩 ${filename} 失败，回退未压缩响应：`, error?.message ?? error);
        })
        .finally(() => {
          inFlight.delete(key);
        });
    },
    clear() {
      cache.clear();
    },
    size() {
      return cache.size;
    },
  };
}
