import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createNodeContentStore, createAtomicPoolWriter, etagOf } from './node-content-store.mjs';

/** 每个用例一份独立的临时池文件（绝不碰真源 data/node-pool.json） */
async function withStore(seed, run) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ko-nodeapi-'));
  const poolFile = path.join(dir, 'node-pool.json');
  await fs.writeFile(poolFile, `${JSON.stringify(seed, null, 2)}\n`, 'utf8');
  const store = createNodeContentStore({ poolFile, writePool: createAtomicPoolWriter(poolFile) });
  try {
    await run({ store, poolFile });
  } finally {
    await fs.rm(dir, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
  }
}

const SEED = {
  a: { id: 'a', label: 'A', tags: ['x'], card: { nodeId: 'a', title: 'A', rootContent: 'root-a', tabs: [] } },
  b: { id: 'b', label: 'B', tags: ['y'], card: { nodeId: 'b', title: 'B', rootContent: 'root-b', tabs: [] } },
};

test('GET 返回单节点正文 + 节点级 ETag', async () => {
  await withStore(SEED, async ({ store }) => {
    const found = await store.get('a');
    assert.ok(found);
    assert.equal(found.node.label, 'A');
    assert.equal(found.etag, `"${etagOf(SEED.a)}"`);
  });
});

test('GET 不存在的 id 返回 null（不抛）', async () => {
  await withStore(SEED, async ({ store }) => {
    assert.equal(await store.get('nope'), null);
  });
});

test('PUT 只覆盖传入的字段，其余字段保留（字段级合并）', async () => {
  await withStore(SEED, async ({ store, poolFile }) => {
    const result = await store.put('a', { label: 'A2' });
    assert.equal(result.ok, true);
    const onDisk = JSON.parse(await fs.readFile(poolFile, 'utf8'));
    assert.equal(onDisk.a.label, 'A2');
    assert.equal(onDisk.a.tags[0], 'x', '未传的 tags 必须保留');
    assert.deepEqual(onDisk.a.card, SEED.a.card, '未传的 card 必须保留');
  });
});

test('PUT 返回新的 ETag，且与内容哈希一致', async () => {
  await withStore(SEED, async ({ store, poolFile }) => {
    const result = await store.put('a', { card: { ...SEED.a.card, rootContent: 'edited' } });
    assert.equal(result.ok, true);
    const onDisk = JSON.parse(await fs.readFile(poolFile, 'utf8'));
    assert.equal(result.etag, `"${etagOf(onDisk.a)}"`);
    assert.notEqual(result.etag, `"${etagOf(SEED.a)}"`);
  });
});

test('不同节点并发更新互不冲突（改 A 不影响 B 的 ETag，也不报 409）', async () => {
  await withStore(SEED, async ({ store, poolFile }) => {
    const a0 = await store.get('a');
    const b0 = await store.get('b');
    // 两个客户端都基于同一个旧基线，各自改**不同**的节点
    const ra = await store.put('a', { label: 'A-from-user-1' }, a0.etag);
    const rb = await store.put('b', { label: 'B-from-user-2' }, b0.etag);
    assert.equal(ra.ok, true, '改 A 不应 409');
    assert.equal(rb.ok, true, '改 B 不应 409（节点级 ETag，B 没被 A 动过）');
    const onDisk = JSON.parse(await fs.readFile(poolFile, 'utf8'));
    assert.equal(onDisk.a.label, 'A-from-user-1');
    assert.equal(onDisk.b.label, 'B-from-user-2');
  });
});

test('同一节点的过期 ETag → 409，并带回服务端现状', async () => {
  await withStore(SEED, async ({ store }) => {
    const before = await store.get('a');
    assert.equal((await store.put('a', { label: 'first' }, before.etag)).ok, true);
    const stale = await store.put('a', { label: 'second' }, before.etag); // 旧 ETag
    assert.equal(stale.ok, false);
    assert.equal(stale.reason, 'conflict');
    assert.equal(stale.server.label, 'first', '409 必须带回服务端当前值供逐字段对比');
    assert.notEqual(stale.etag, before.etag);
  });
});

test('不带 If-Match 时按「最后写入者胜」处理（客户端显式覆盖）', async () => {
  await withStore(SEED, async ({ store }) => {
    assert.equal((await store.put('a', { label: 'x' })).ok, true);
    const again = await store.put('a', { label: 'y' });
    assert.equal(again.ok, true);
    assert.equal(again.node.label, 'y');
  });
});

test('PUT 不存在的节点 → not_found（不新建，避免拼错 id 造脏节点）', async () => {
  await withStore(SEED, async ({ store, poolFile }) => {
    const result = await store.put('ghost', { label: 'x' });
    assert.equal(result.ok, false);
    assert.equal(result.reason, 'not_found');
    const onDisk = JSON.parse(await fs.readFile(poolFile, 'utf8'));
    assert.deepEqual(Object.keys(onDisk).sort(), ['a', 'b']);
  });
});

test('PUT 写盘后内存缓存立即失效：下一次 GET 读到的是新值', async () => {
  await withStore(SEED, async ({ store }) => {
    await store.put('a', { label: 'fresh' });
    const again = await store.get('a');
    assert.equal(again.node.label, 'fresh');
  });
});

test('节点总数在多次 PUT 后不变（绝不因写路径丢卡）', async () => {
  await withStore(SEED, async ({ store, poolFile }) => {
    for (const label of ['v1', 'v2', 'v3']) await store.put('a', { label });
    const onDisk = JSON.parse(await fs.readFile(poolFile, 'utf8'));
    assert.equal(Object.keys(onDisk).length, 2);
  });
});

test('applyBatch 只改传入字段，另一张卡保持原样', async () => {
  await withStore(SEED, async ({ store, poolFile }) => {
    const result = await store.applyBatch({
      patches: [{ id: 'a', patch: { label: 'A2', tabCount: 9 } }],
    });
    assert.equal(result.ok, true);
    assert.equal(result.skipped, false);
    const onDisk = JSON.parse(await fs.readFile(poolFile, 'utf8'));
    assert.equal(onDisk.a.label, 'A2');
    assert.equal(onDisk.a.tabCount, undefined);
    assert.deepEqual(onDisk.a.card, SEED.a.card);
    assert.deepEqual(onDisk.b, SEED.b);
  });
});

test('applyBatch 拒绝没有正文的新建，并且不写盘', async () => {
  await withStore(SEED, async ({ store, poolFile }) => {
    const before = await fs.readFile(poolFile, 'utf8');
    const result = await store.applyBatch({ creates: [{ id: 'c', label: 'C' }] });
    assert.equal(result.ok, false);
    assert.equal(result.reason, 'invalid_create');
    assert.equal(await fs.readFile(poolFile, 'utf8'), before);
  });
});

test('applyBatch 删除、新建、补丁合成一次写盘', async () => {
  await withStore(SEED, async ({ store, poolFile }) => {
    const created = { id: 'c', label: 'C', card: { nodeId: 'c', title: 'C', rootContent: 'c', tabs: [] } };
    const result = await store.applyBatch({
      deletes: ['b'],
      creates: [created],
      patches: [{ id: 'a', patch: { label: 'A2' } }],
    });
    assert.equal(result.ok, true);
    const onDisk = JSON.parse(await fs.readFile(poolFile, 'utf8'));
    assert.deepEqual(Object.keys(onDisk).sort(), ['a', 'c']);
    assert.equal(onDisk.a.label, 'A2');
    assert.equal(onDisk.a.card.rootContent, 'root-a');
    assert.equal(onDisk.c.label, 'C');
    const again = await store.get('a');
    assert.equal(again.node.label, 'A2');
  });
});

test('applyBatch 内容没变时不重写文件', async () => {
  await withStore(SEED, async ({ store, poolFile }) => {
    const before = await fs.stat(poolFile);
    const result = await store.applyBatch({ patches: [{ id: 'a', patch: { label: 'A' } }] });
    assert.equal(result.ok, true);
    assert.equal(result.skipped, true);
    const after = await fs.stat(poolFile);
    assert.equal(after.mtimeMs, before.mtimeMs);
  });
});

test('applyBatch 补丁指向不存在的节点时不写盘', async () => {
  await withStore(SEED, async ({ store, poolFile }) => {
    const before = await fs.readFile(poolFile, 'utf8');
    const result = await store.applyBatch({ patches: [{ id: 'missing', patch: { label: 'x' } }] });
    assert.equal(result.ok, false);
    assert.equal(result.reason, 'not_found');
    assert.equal(await fs.readFile(poolFile, 'utf8'), before);
  });
});
