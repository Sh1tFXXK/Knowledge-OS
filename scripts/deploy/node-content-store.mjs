/**
 * `/api/node?id=<nodeId>` 的正文仓库：按需取单节点，而不是让首屏拉整池。
 *
 * 为什么要 mtime 缓存的「解析后对象」：每张卡平均只有 ~2.2 KB，但从一个 11.2 MB 的
 * JSON 里取它，若每次都重新 readFile + JSON.parse，一次开卡就是 ~800 ms —— 比首屏
 * 拉整池还慢。缓存解析结果（按 mtime 失效，外部脚本改文件后自动重读）后，
 * 开卡成本 = Map 查找 + 单节点 JSON.stringify，约 ms 级。
 *
 * 内存代价：整池解析后常驻（与浏览器今天在客户端持有的量级相同），dev server 可接受。
 *
 * 纪律：只读。写路径（PUT /api/node + If-Match + 字段合并）不在本阶段范围内。
 */
import fs from 'node:fs/promises';
import crypto from 'node:crypto';
import path from 'node:path';

/**
 * @param {{ poolFile: string }} options
 */
export function createNodeContentStore({ poolFile, writePool = createAtomicPoolWriter(poolFile) }) {
  /** @type {Map<string, any> | null} */
  let pool = null;
  let poolMtimeMs = -1;
  let parsing = null;
  let statCount = 0;
  let parseCount = 0;

  async function ensurePool() {
    const stat = await fs.stat(poolFile);
    statCount += 1;
    if (pool && poolMtimeMs === stat.mtimeMs) return pool;
    // 并发请求共用同一次解析：11.2 MB 的 JSON.parse 不能并着跑
    if (parsing) return parsing;
    parsing = (async () => {
      try {
        const raw = await fs.readFile(poolFile, 'utf8');
        const parsed = JSON.parse(raw);
        pool = parsed;
        poolMtimeMs = stat.mtimeMs;
        parseCount += 1;
        return parsed;
      } finally {
        parsing = null;
      }
    })();
    return parsing;
  }

  return {
    /**
     * 取单节点正文 + 该节点自身的 ETag（内容 sha256）。
     * ETag 是**节点级**的：将来做写路径时，同分片/同文件里改别的节点不该算冲突。
     * @param {string} nodeId
     * @returns {Promise<{ node: any, etag: string } | null>}
     */
    async get(nodeId) {
      if (!nodeId || typeof nodeId !== 'string') return null;
      const current = await ensurePool();
      const node = current[nodeId];
      if (node === undefined) return null;
      const etag = `"${etagOf(node)}"`;
      return { node, etag };
    },

    /**
     * 预热：提前完成 readFile + JSON.parse（11.6 MB）。
     *
     * 不做预热时，这笔成本落在「用户点开第一张卡」的那一刻：实测首次 GET /api/node
     * 要 0.8~2.6 s（磁盘冷缓存时更久），之后 10~20 ms —— 观感就是「第一张卡特别慢」。
     * 服务启动后延迟调用本方法，把它挪到后台，用户点卡时缓存已就绪。
     */
    async warmup() {
      try {
        await ensurePool();
        return true;
      } catch {
        // 预热失败不影响正常路径：真正请求时会再试一次并把错误抛给调用方
        return false;
      }
    },

    /**
     * 单节点字段级合并写入（PUT /api/node）。
     *
     * - **只覆盖 body 里出现的顶层字段**，没传的字段保留服务端值 —— 这是"不会误伤"
     *   的关键：客户端只传它改过的字段，PUT 一次卡不会把另一张卡的标签/正文抹掉。
     * - `If-Match` 是**节点级** ETag：改 A 卡不影响 B 卡的 ETag，所以"两个人同时改两张
     *   不同的卡"天然不冲突；只有同一张卡基于同一 ETag 改同一字段才会 409。
     * - 写盘后立即失效解析缓存（按 mtime 会因为 Windows 的 mtime 粒度漏判，这里显式重读）。
     *
     * @param {string} nodeId
     * @param {Record<string, unknown>} patch 只包含要覆盖的顶层字段
     * @param {string | undefined} ifMatch 客户端基于的 ETag（带引号）
     * @returns {Promise<{ ok: true, etag: string, node: any }
     *   | { ok: false, reason: 'not_found' }
     *   | { ok: false, reason: 'conflict', etag: string, server: any }>}
     */
    async put(nodeId, patch, ifMatch) {
      if (!nodeId || typeof nodeId !== 'string') return { ok: false, reason: 'not_found' };
      const current = await ensurePool();
      const existing = current[nodeId];
      if (existing === undefined) return { ok: false, reason: 'not_found' };
      const currentEtag = `"${etagOf(existing)}"`;
      if (ifMatch && ifMatch !== currentEtag) {
        return { ok: false, reason: 'conflict', etag: currentEtag, server: existing };
      }
      // 落盘前再取一次：并发写同一文件时以最后一次读到的内容为基底，避免踩掉别人的改动
      const latest = await ensurePool();
      const base = latest[nodeId] ?? existing;
      const nextNode = { ...base };
      for (const [field, value] of Object.entries(patch ?? {})) nextNode[field] = value;
      await writePool({ ...latest, [nodeId]: nextNode });
      pool = null;
      poolMtimeMs = -1;
      const fresh = await ensurePool();
      const saved = fresh[nodeId];
      return { ok: true, etag: `"${etagOf(saved)}"`, node: saved };
    },

    /**
     * 把一批节点变更合成一次写盘。
     *
     * 客户端首屏只有索引。普通编辑若先把整池拉进浏览器再 PUT node-pool.json，
     * 两万张卡会常驻在页面里。这里由已经预热的服务端池就地合并，浏览器只上传
     * 变动的节点。空批次、以及重试时内容已经一致的批次，不重写文件。
     *
     * @param {{ creates?: any[], deletes?: string[], patches?: { id: string, patch: Record<string, unknown> }[] }} ops
     */
    async applyBatch(ops) {
      const creates = Array.isArray(ops?.creates) ? ops.creates : [];
      const deletes = Array.isArray(ops?.deletes) ? ops.deletes : [];
      const patches = Array.isArray(ops?.patches) ? ops.patches : [];
      if (creates.length === 0 && deletes.length === 0 && patches.length === 0) {
        return { ok: true, skipped: true };
      }
      for (const node of creates) {
        if (!node || typeof node.id !== 'string' || node.card == null) {
          return { ok: false, reason: 'invalid_create', id: node?.id };
        }
      }
      const current = await ensurePool();
      const next = { ...current };
      let changed = false;
      for (const id of deletes) {
        if (typeof id !== 'string' || next[id] === undefined) continue;
        delete next[id];
        changed = true;
      }
      for (const node of creates) {
        const { tabCount: _tabCount, hasRoot: _hasRoot, ...rest } = node;
        const prev = next[node.id];
        if (prev && JSON.stringify(prev) === JSON.stringify(rest)) continue;
        next[node.id] = rest;
        changed = true;
      }
      for (const item of patches) {
        if (!item || typeof item.id !== 'string') {
          return { ok: false, reason: 'invalid_patch', id: item?.id };
        }
        const base = next[item.id];
        if (!base) return { ok: false, reason: 'not_found', id: item.id };
        const patch = { ...(item.patch ?? {}) };
        delete patch.tabCount;
        delete patch.hasRoot;
        if (Object.prototype.hasOwnProperty.call(patch, 'card') && patch.card == null) {
          delete patch.card;
        }
        const merged = { ...base, ...patch };
        if (JSON.stringify(base) === JSON.stringify(merged)) continue;
        next[item.id] = merged;
        changed = true;
      }
      if (!changed) return { ok: true, skipped: true };
      await writePool(next);
      // 写完直接沿用这份对象，避免每次保存都把整池再 JSON.parse 一遍。
      try {
        const stat = await fs.stat(poolFile);
        pool = next;
        poolMtimeMs = stat.mtimeMs;
      } catch {
        pool = null;
        poolMtimeMs = -1;
      }
      return { ok: true, skipped: false };
    },

    /** 丢弃缓存（测试用；生产靠 mtime 自动失效 + put 后显式失效） */
    invalidate() {
      pool = null;
      poolMtimeMs = -1;
    },
    stats() {
      return { loaded: pool !== null, statCount, parseCount };
    },
  };
}

/** 节点 ETag = 该节点自身 JSON 的 sha256（节点级，与文件级无关） */
export function etagOf(node) {
  return crypto.createHash('sha256').update(JSON.stringify(node), 'utf8').digest('hex');
}

/**
 * 默认写盘实现：临时文件 + rename（与 vite.config.js 的 writeJsonFile 同约定）。
 * 抽成可注入的 writePool，单测就能把 store 指向临时文件而不碰真源。
 * @param {string} poolFile
 * @returns {(nextPool: Record<string, any>) => Promise<void>}
 */
export function createAtomicPoolWriter(poolFile) {
  return async (nextPool) => {
    const dir = path.dirname(poolFile);
    await fs.mkdir(dir, { recursive: true });
    const temp = `${poolFile}.tmp-${process.pid}-${Date.now()}`;
    await fs.writeFile(temp, `${JSON.stringify(nextPool, null, 2)}\n`, 'utf8');
    await fs.rename(temp, poolFile);
  };
}