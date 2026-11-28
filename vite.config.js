import { defineConfig, loadEnv } from 'vite';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import { linkImportApi } from './scripts/import/link-import-api.mjs';
import { resolveReadOnlyDeployment } from './scripts/deploy/read-only-flag.mjs';
import { negotiateContentEncoding, appendVary, compressBuffer, createCompressionCache } from './scripts/deploy/content-encoding.mjs';
import { createNodeContentStore } from './scripts/deploy/node-content-store.mjs';

const DATA_DIR = path.resolve(
  process.env.KNOWLEDGE_OS_DATA_DIR
    ? path.resolve(process.env.KNOWLEDGE_OS_DATA_DIR)
    : path.resolve(process.cwd(), 'data'),
);
const DATA_FILES = Object.freeze({
  treeData: 'tree-data.json',
  nodePool: 'node-pool.json',
  /** 派生索引（由 scripts/rebuild-node-index.mjs 从 node-pool 生成，可随时重建） */
  nodeIndex: 'node-index.json',
  knowledgeEdges: 'knowledge-edges.json',
  questions: 'questions.json',
  evolutionEvents: 'evolution-events.json',
  versionChains: 'version-chains.json',
  /** 积木视图画布（ConceptBlocksWorkspace 的存档，浏览器经 /api/data 读写） */
  conceptBlocks: 'concept-blocks.json',
  /** 掌握账本（地形迷雾的唯一新真源：节点验证记录） */
  mastery: 'mastery.json',
});
const DATA_FILE_NAMES = new Set(Object.values(DATA_FILES));
const RETRYABLE_FS_ERROR_CODES = new Set(['EBUSY', 'EPERM', 'EACCES', 'UNKNOWN']);
const writeQueues = new Map();

function isRecordPayload(value) {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

const DATA_PAYLOAD_VALIDATORS = new Map([
  [DATA_FILES.treeData, isRecordPayload],
  [DATA_FILES.nodePool, isRecordPayload],
  [DATA_FILES.nodeIndex, isRecordPayload],
  [DATA_FILES.knowledgeEdges, Array.isArray],
  [DATA_FILES.questions, Array.isArray],
  [DATA_FILES.evolutionEvents, Array.isArray],
  [DATA_FILES.versionChains, Array.isArray],
  [DATA_FILES.conceptBlocks, isRecordPayload],
  [DATA_FILES.mastery, isRecordPayload],
]);

function isDataPayload(filename, body) {
  const validate = DATA_PAYLOAD_VALIDATORS.get(filename);
  return validate ? validate(body) : false;
}

function resolveDataFile(filename) {
  if (!DATA_FILE_NAMES.has(filename)) return null;
  const filePath = path.resolve(DATA_DIR, filename);
  const relativePath = path.relative(DATA_DIR, filePath);
  if (relativePath.startsWith('..') || path.isAbsolute(relativePath)) {
    return null;
  }
  return filePath;
}

function delay(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

// ── 传输层压缩（仅 GET 响应体，磁盘文件与写盘路径完全不动）────────────────
//
// 背景（阶段 1 实测）：/api/data 的六个切片是纯文本 JSON，合计 ~15.9 MB，
// 而 dev/preview 的中间件原先直接 res.end(原文)，实测 encodedBodySize 与磁盘
// 字节 1:1（apiWireKb 15878）—— 本地每次冷启动都在裸传 15.9 MB。Vercel 静态
// 托管侧由 CDN 压缩，本地没有，这就是「本地加载慢」里最容易拿掉的一块。
//
// 协商 / 压缩 / Vary 拼接的实现在 scripts/deploy/content-encoding.mjs（有单测），
// 这里只保留「哪些响应体可压」与缓存实例。
//
// 三条纪律：
//   1. 压缩的是**响应字节**，磁盘上的 data/*.json 一字不改 ⇒ 治理脚本的
//      逐字节判据、mtime 冲突检测、SSE 推送语义全部不受影响。
//   2. 不加 ETag / Cache-Control。当前接口刻意不声明缓存（外部脚本改文件后
//      客户端必须重新装载），凭空加 ETag 会把「无缓存声明」变成「有缓存声明
//      + 条件请求」，反而可能喂出陈旧内容。压缩后 body 变了而 ETag 没变才是真风险，
//      所以这里干脆不引入 ETag。
//   3. Vary 必须**追加**而不是覆盖：Vite 的 CORS 层已经设了 `Vary: Origin`。
/** 响应体可压缩的切片：就是那六个白名单文件（resolveDataFile 已挡住其它路径） */
const COMPRESSIBLE_TYPES = new Set(DATA_FILE_NAMES);
const compressionCache = createCompressionCache();

function isRetryableFsError(error) {
  return error && RETRYABLE_FS_ERROR_CODES.has(error.code);
}

// 终端日志时间戳：分辨「刚刚发生」和「滚动缓冲区里的旧行」，EPERM 出现时能与操作时间对账
function ts() {
  const d = new Date();
  return `${d.toLocaleTimeString('zh-CN', { hour12: false })}.${String(d.getMilliseconds()).padStart(3, '0')}`;
}

// Windows 上 rename 目标被杀毒/索引器短暂占用时抛 EPERM/EBUSY。
// 实测占用可长达数秒：指数退避把总重试窗口从 ~250ms 拉到 ~7.75s（1+2+4+8+16），
// 仍失败才把错误抛给调用方（前端还有一层 15s 自动重试兜底）。
async function withFsRetry(action, label = 'unknown', onRetry) {
  const maxAttempts = 6;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    try {
      return await action();
    } catch (error) {
      if (!isRetryableFsError(error) || attempt === maxAttempts - 1) {
        throw error;
      }
      // 重试本身就是诊断信号：持续出现说明有进程在长占用（杀毒/同步盘/索引器），
      // label 标明是哪个文件哪一步，便于溯源
      if (onRetry) onRetry();
      console.warn(`[data-file-api][${ts()}] fs ${error.code} on ${label}, retry #${attempt + 1}`);
      await delay(250 * 2 ** attempt);
    }
  }
}

function createTempPath(filePath) {
  const tempName = [
    `.${path.basename(filePath)}`,
    process.pid,
    Date.now(),
    Math.random().toString(36).slice(2),
    'tmp',
  ].join('.');
  return path.join(path.dirname(filePath), tempName);
}

async function writeJsonFile(filePath, body) {
  await withFsRetry(() => fs.mkdir(path.dirname(filePath), { recursive: true }), `${path.basename(filePath)}:mkdir`);
  const tempPath = createTempPath(filePath);
  const serialized = `${JSON.stringify(body, null, 2)}\n`;

  // 被退避吸收的 EPERM/EBUSY 次数：>0 说明杀毒/索引器在和写入赛跑，上报给 PUT 处理器打健康提示
  let retried = 0;
  const bumpRetried = () => { retried += 1; };

  try {
    await withFsRetry(() => fs.writeFile(tempPath, serialized, 'utf8'), `${path.basename(filePath)}:write-temp`, bumpRetried);
    await withFsRetry(() => fs.rename(tempPath, filePath), `${path.basename(filePath)}:rename`, bumpRetried);
  } catch (error) {
    await fs.rm(tempPath, { force: true }).catch(() => {});
    throw error;
  }
  return retried;
}

function enqueueFileWrite(filePath, body) {
  const previousWrite = writeQueues.get(filePath) ?? Promise.resolve();
  const nextWrite = previousWrite
    .catch(() => undefined)
    .then(() => writeJsonFile(filePath, body));

  writeQueues.set(filePath, nextWrite);
  void nextWrite
    .finally(() => {
      if (writeQueues.get(filePath) === nextWrite) {
        writeQueues.delete(filePath);
      }
    })
    .catch(() => {});

  return nextWrite;
}

function sendJson(res, statusCode, body) {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(body));
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];

    req.on('data', chunk => {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    });
    req.on('error', reject);
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(raw ? JSON.parse(raw) : null);
      } catch (error) {
        reject(error);
      }
    });
  });
}

function dataFileApi() {
  // 追踪每个数据文件最后一次被 GET 服务的 mtime。
  // PUT 时对比：如果 mtime 已变（被外部脚本/编辑器修改），拒绝覆盖并返回 409，
  // 防止前端旧内存态静默覆盖外部改动。用户刷新浏览器即可加载最新文件。
  const servedMtimes = new Map();
  // 自己写盘记录的 mtime：fs.watch 看到相同 mtime 时不推送，避免「自己写的盘当成外部修改」
  const selfWrittenMtimes = new Map();
  // SSE 客户端：外部修改 data/*.json 时实时推给浏览器，UI 自动装载，不必刷新/重启
  const sseClients = new Set();

  const broadcast = payload => {
    const frame = `data: ${JSON.stringify(payload)}\n\n`;
    for (const client of sseClients) {
      try {
        client.write(frame);
      } catch {
        sseClients.delete(client);
      }
    }
  };

  const startDataWatcher = () => {
    let watcher = null;
    try {
      watcher = fsSync.watch(DATA_DIR, { persistent: false }, (_eventType, rawName) => {
        const filename = typeof rawName === 'string' ? rawName : null;
        if (!filename || !DATA_FILE_NAMES.has(filename)) return;
        // 编辑器一次保存常触发多次事件：防抖后核对 mtime 再推送
        setTimeout(() => {
          const filePath = resolveDataFile(filename);
          if (!filePath) return;
          fs.stat(filePath).then(stat => {
            const selfWritten = selfWrittenMtimes.get(filename);
            if (selfWritten !== undefined && Math.abs(stat.mtimeMs - selfWritten) < 5) {
              // 自己写的盘不算外部修改。注意不删除记录：Windows 上一次 rename 会连发
              // 多个 watch 事件，删了会让后续事件被误判为外部修改（实测出现过）。
              // 记录只在下一次 PUT 时被新 mtime 覆盖，不会误伤真正的外部修改。
              return;
            }
            broadcast({ type: 'changed', file: filename, mtimeMs: stat.mtimeMs });
          }).catch(() => {}); // 文件刚好被删：忽略
        }, 80);
      });
      watcher.on('error', error => {
        console.warn(`[data-file-api][${ts()}] fs.watch error:`, error.message);
        try { watcher.close(); } catch {}
        watcher = null;
      });
    } catch (error) {
      // 数据目录不存在等场景：只降级为「无推送」，不影响读写 API
      console.warn(`[data-file-api][${ts()}] fs.watch unavailable:`, error.message);
    }
    return watcher;
  };

  const attach = server => {
    // ── GET /api/node?id=<nodeId>：单节点正文（阶段「索引首屏 + 正文按需」）────────
    //
    // 首屏只拉 node-index.json（~1.2 MB 派生索引），正文按需从这里取。
    // 只读：写路径（PUT + If-Match + 字段合并）不在本阶段范围。
    // ETag 是**节点级**内容哈希，将来上写路径时「同文件改别的节点」不该算冲突。
    const poolFile = path.join(DATA_DIR, DATA_FILES.nodePool);
    const nodeStore = createNodeContentStore({
      poolFile,
      // 与 /api/data 的 PUT 共用写队列，并登记为自写盘。
      // 否则 fs.watch 会把这次保存当成外部修改，浏览器接着把整份 node-pool.json 拉回来。
      writePool: async (nextPool) => {
        await enqueueFileWrite(poolFile, nextPool);
        try {
          const stat = await fs.stat(poolFile);
          servedMtimes.set(DATA_FILES.nodePool, stat.mtimeMs);
          selfWrittenMtimes.set(DATA_FILES.nodePool, stat.mtimeMs);
        } catch {
          /* 写完立刻被挪走时，下一次请求会重新读盘 */
        }
      },
    });
    // 索引首屏下的节点写入：浏览器只上传变动节点，由已预热的池就地合并。
    // 必须单独挂在 /api/pool-batch，不能挂在 /api/node 下面——connect 按前缀匹配，
    // /api/node-batch 会被 /api/node 吞掉。
    server.middlewares.use('/api/pool-batch', async (req, res) => {
      const method = req.method?.toUpperCase();
      if (method === 'OPTIONS') {
        res.statusCode = 204;
        res.setHeader('Allow', 'POST, OPTIONS');
        res.end();
        return;
      }
      if (method !== 'POST') {
        res.setHeader('Allow', 'POST, OPTIONS');
        sendJson(res, 405, { error: 'Method not allowed.' });
        return;
      }
      try {
        const body = await readJsonBody(req);
        const result = await nodeStore.applyBatch(body);
        if (!result.ok) {
          sendJson(res, 400, { error: result.reason, id: result.id });
          return;
        }
        sendJson(res, 200, { ok: true, skipped: result.skipped === true });
      } catch (error) {
        console.error(`[data-file-api][${ts()}] /api/pool-batch failed`, error);
        sendJson(res, 500, { error: 'Node batch failed.' });
      }
    });
    // 预热正文池：首次 GET /api/node 要 readFile + JSON.parse 11.6 MB（实测 0.8~2.6 s），
    // 不预热的话这笔成本正好落在「用户点开第一张卡」的瞬间。延迟 2 s 起跑，
    // 避开首屏 /api/data 请求：JSON.parse 是同步的，与首屏抢同一个事件循环会拖慢首屏。
    setTimeout(() => { void nodeStore.warmup(); }, 2000);
    server.middlewares.use('/api/node', async (req, res) => {
      const method = req.method?.toUpperCase();
      if (method !== 'GET' && method !== 'HEAD' && method !== 'PUT') {
        res.setHeader('Allow', 'GET, HEAD, PUT, OPTIONS');
        sendJson(res, 405, { error: 'Method not allowed.' });
        return;
      }
      if (method === 'OPTIONS') {
        res.statusCode = 204;
        res.setHeader('Allow', 'GET, HEAD, PUT, OPTIONS');
        res.end();
        return;
      }
      const nodeId = new URL(req.url, `http://${req.headers.host}`).searchParams.get('id');
      if (!nodeId) {
        sendJson(res, 400, { error: 'Missing id parameter.' });
        return;
      }
      try {
        // ── PUT：单节点字段级合并写入（节点级 If-Match 乐观并发）──
        if (method === 'PUT') {
          const body = await readJsonBody(req);
          if (!body || typeof body !== 'object' || Array.isArray(body)) {
            sendJson(res, 400, { error: 'Body must be a JSON object of node fields.' });
            return;
          }
          const result = await nodeStore.put(nodeId, body, req.headers['if-match']);
          if (result.ok === false && result.reason === 'not_found') {
            sendJson(res, 404, { error: `Node ${nodeId} not found.` });
            return;
          }
          if (result.ok === false) {
            // 同一张卡的 ETag 过期：把服务端现状一起带回去，让调用方能逐字段对比
            sendJson(res, 409, {
              error: `Node ${nodeId} changed on the server.`,
              code: 'NODE_CONFLICT',
              etag: result.etag,
              server: result.server,
            });
            return;
          }
          res.statusCode = 200;
          res.setHeader('ETag', result.etag);
          sendJson(res, 200, { ok: true, id: nodeId, etag: result.etag });
          return;
        }

        const found = await nodeStore.get(nodeId);
        if (!found) {
          sendJson(res, 404, { error: `Node ${nodeId} not found.` });
          return;
        }
        const payload = Buffer.from(JSON.stringify(found.node), 'utf8');
        res.statusCode = 200;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('ETag', found.etag);
        res.setHeader('Cache-Control', 'no-cache');
        res.setHeader('Vary', appendVary(res.getHeader('Vary'), 'Accept-Encoding'));
        // 单节点正文平均 ~2.2 KB，压缩耗时在微秒级 —— 直接内联压缩，不进压缩缓存
        // （文件级缓存是为 11.5 MB 那种量级设计的，用在这里只会徒增 key 复杂度）。
        const encoding = negotiateContentEncoding(req.headers['accept-encoding']);
        if (encoding && method !== 'HEAD') {
          res.setHeader('Content-Encoding', encoding);
          res.end(await compressBuffer(payload, encoding));
          return;
        }
        res.end(method === 'HEAD' ? undefined : payload);
      } catch (error) {
        if (error && error.code === 'ENOENT') {
          sendJson(res, 404, { error: `${DATA_FILES.nodePool} not found.` });
          return;
        }
        console.error(`[data-file-api][${ts()}] /api/node failed (id=${nodeId})`, error);
        sendJson(res, 500, { error: 'Node content request failed.' });
      }
    });

    // 注意：必须先于 /api/data 注册——connect 是前缀匹配，/api/data-events 也以 /api/data 开头
    server.middlewares.use('/api/data-events', (req, res) => {
      res.statusCode = 200;
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Connection', 'keep-alive');
      res.write('retry: 2000\n\n');
      sseClients.add(res);
      const heartbeat = setInterval(() => {
        try {
          res.write(':hb\n\n');
        } catch {
          /* 断开时由 close 清理 */
        }
      }, 20000);
      req.on('close', () => {
        clearInterval(heartbeat);
        sseClients.delete(res);
      });
    });

    const watcher = startDataWatcher();
    // vite 检测到 config 变更会热重启（旧 httpServer close → 新实例）。若不主动清理，
    // fs.watch 句柄与 SSE 长连接会悬挂：连接不断、close 事件不触发，反复热重启后
    // 事件循环被拖死（实测：请求永久挂起、端口 LISTENING 但不再响应）。必须显式收割。
    server.httpServer?.once('close', () => {
      try { watcher?.close(); } catch {}
      for (const client of sseClients) {
        try { client.end(); } catch {}
      }
      sseClients.clear();
    });

    server.middlewares.use('/api/data', async (req, res, next) => {
      const method = req.method?.toUpperCase();
      const url = new URL(req.url, `http://${req.headers.host}`);
      const filename = url.searchParams.get('file');

      if (!filename) {
        sendJson(res, 400, { error: 'Missing file parameter.' });
        return;
      }

      const filePath = resolveDataFile(filename);
      if (!filePath) {
        sendJson(res, 403, { error: 'Access denied.' });
        return;
      }

      try {
        if (method === 'GET') {
          try {
            // 读路径同样可能撞上杀毒/索引器的短暂锁：不加固的话 GET 500 会打 Request failed 报错
            // 用 Buffer 读（不是 utf8 字符串）：压缩要的是原始字节，顺带避免任何
            // 编码往返风险；返回的字节与磁盘逐字节一致，未压缩路径的行为也不变。
            const buffer = await withFsRetry(() => fs.readFile(filePath), `${filename}:read`);
            const stat = await withFsRetry(() => fs.stat(filePath), `${filename}:stat`);
            servedMtimes.set(filename, stat.mtimeMs);
            res.statusCode = 200;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');

            // 传输层压缩：**绝不阻塞响应**。压缩体没就绪就原样返回（同时后台预热），
            // 就绪则直接用（阶段 1 实测：11.5 MB 的 brotli 要 1.4 s CPU，等它比重传更慢）。
            // Vary 两条路径都发：这个响应确实随 Accept-Encoding 变化，只在压缩时
            // 声明会让「未压缩」那份在共享缓存里没有编码维度。
            res.setHeader('Vary', appendVary(res.getHeader('Vary'), 'Accept-Encoding'));
            const encoding = COMPRESSIBLE_TYPES.has(filename)
              ? negotiateContentEncoding(req.headers['accept-encoding'])
              : null;
            const variants = encoding ? compressionCache.peek(filename, stat.mtimeMs) : null;
            if (variants) {
              res.setHeader('Content-Encoding', encoding);
              res.end(variants[encoding]);
              return;
            }
            if (encoding) compressionCache.warm(filename, stat.mtimeMs, buffer);
            res.end(buffer);
          } catch (error) {
            if (error && error.code === 'ENOENT') {
              sendJson(res, 404, { error: `File ${filename} not found.` });
              return;
            }
            throw error;
          }
          return;
        }

        if (method === 'PUT') {
          // 冲突检测：文件被外部修改后，拒绝旧内存态的覆盖
          try {
            const stat = await fs.stat(filePath);
            const servedMtime = servedMtimes.get(filename);
            if (servedMtime !== undefined && stat.mtimeMs > servedMtime + 1) {
              sendJson(res, 409, {
                error: `File ${filename} was modified externally (mtime ${stat.mtimeMs} > served ${servedMtime}). Refresh the browser to load the latest data, then retry.`,
                code: 'EXTERNAL_MODIFICATION',
              });
              return;
            }
          } catch {
            // 文件不存在（首次创建），允许写入
          }

          const body = await readJsonBody(req);
          if (!isDataPayload(filename, body)) {
            sendJson(res, 400, { error: `Invalid payload for ${filename}.` });
            return;
          }

          const fsRetries = await enqueueFileWrite(filePath, body);
          if (fsRetries > 0) {
            console.warn(`[data-file-api][${ts()}] PUT ${filename} succeeded after ${fsRetries} fs-retries (file was briefly locked)`);
          }
          // 写入后更新追踪的 mtime（同时登记为自写盘，供 fs.watch 抑制误报）
          try {
            const stat = await fs.stat(filePath);
            servedMtimes.set(filename, stat.mtimeMs);
            selfWrittenMtimes.set(filename, stat.mtimeMs);
          } catch {}
          sendJson(res, 200, { ok: true, file: filename });
          return;
        }

        if (method === 'OPTIONS') {
          res.statusCode = 204;
          res.setHeader('Allow', 'GET, PUT, OPTIONS');
          res.end();
          return;
        }

        sendJson(res, 405, { error: 'Method not allowed.' });
      } catch (error) {
        console.error(`[data-file-api][${ts()}] Request failed (file=${filename})`, error);
        sendJson(res, 500, { error: 'Data file API request failed.' });
      }
    });
  };

  return {
    name: 'data-file-api',
    configureServer: attach,
    configurePreviewServer: attach,
  };
}

export default defineConfig(({ mode, command }) => {
  const importEnv = {
    ...process.env,
    ...loadEnv(mode, process.cwd(), 'KNOWLEDGE_OS_'),
  };
  // 只读部署标记：判定规则见 scripts/deploy/read-only-flag.mjs，
  // 消费点见 src/knowledge/deploymentMode.ts。构建期注入字面量，不做运行时探测。
  const readOnlyDeployment = resolveReadOnlyDeployment(importEnv);
  // 可选：把 /api 代理到 Rust 后端（server/）。设置后不再挂载 Node 版数据/导入中间件，
  // 这样 `npm run dev` 保留 Vite HMR，而读写、SSE 与导入全部走 Rust 服务器。
  const rustBackend = importEnv.KNOWLEDGE_OS_BACKEND?.trim() || '';
  const apiPlugins = rustBackend
    ? []
    : [dataFileApi(), linkImportApi(process.cwd(), importEnv)];
  if (rustBackend) {
    console.log(`[config] /api proxied to Rust backend at ${rustBackend}`);
  }
  if (command === 'build') {
    console.log(`[config] 只读部署标记 __KNOWLEDGE_OS_READ_ONLY__ = ${readOnlyDeployment}`);
  }
  return {
    define: {
      __KNOWLEDGE_OS_READ_ONLY__: JSON.stringify(readOnlyDeployment),
    },
    plugins: apiPlugins,
    server: {
      watch: {
        ignored: ['**/data/**'],
      },
      ...(rustBackend
        ? {
            proxy: {
              '/api': {
                target: rustBackend,
                changeOrigin: false,
              },
            },
          }
        : {}),
    },
    optimizeDeps: {
      // mermaid 为动态 import，预先打包避免首次渲染图表时触发依赖发现导致整页刷新
      include: ['mermaid'],
    },
    build: {
      rollupOptions: {
        output: {
          // rolldown 要求函数形式：把 React 运行时拆成稳定命名的供应商块
          manualChunks(id) {
            const normalized = id.replace(/\\/g, '/');
            if (
              normalized.includes('/node_modules/react-dom/')
              || normalized.includes('/node_modules/react/')
              || normalized.includes('/node_modules/scheduler/')
              || normalized.includes('/node_modules/zustand/')
            ) {
              return 'vendor-react';
            }
            return undefined;
          },
        },
      },
    },
  };
});

