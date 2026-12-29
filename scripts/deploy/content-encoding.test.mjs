import assert from 'node:assert/strict';
import test from 'node:test';
import zlib from 'node:zlib';
import {
  negotiateContentEncoding,
  appendVary,
  compressBuffer,
  createCompressionCache,
} from './content-encoding.mjs';

// 协商：支持的编码按 q 值取胜，不支持的必须回 null（调用方据此原样返回未压缩体）
test('Accept-Encoding 只支持时返回对应编码', () => {
  assert.equal(negotiateContentEncoding('gzip'), 'gzip');
  assert.equal(negotiateContentEncoding('br'), 'br');
});

test('同时支持 br 与 gzip 时优先 br', () => {
  assert.equal(negotiateContentEncoding('gzip, deflate, br'), 'br');
  assert.equal(negotiateContentEncoding('br;q=0.9, gzip;q=0.8'), 'br');
});

test('q 值更高者胜出', () => {
  assert.equal(negotiateContentEncoding('br;q=0.4, gzip;q=0.8'), 'gzip');
  assert.equal(negotiateContentEncoding('gzip;q=1.0, identity;q=0.5, *;q=0'), 'gzip');
});

test('q=0 表示明确不支持，必须回 null 而不是回该编码', () => {
  assert.equal(negotiateContentEncoding('br;q=0, gzip;q=0.5'), 'gzip');
  assert.equal(negotiateContentEncoding('br;q=0, gzip;q=0'), null);
});

test('不支持 / 缺头 / 空串一律 null（此时必须原样返回）', () => {
  assert.equal(negotiateContentEncoding('deflate'), null);
  assert.equal(negotiateContentEncoding('identity'), null);
  assert.equal(negotiateContentEncoding(''), null);
  assert.equal(negotiateContentEncoding(undefined), null);
  assert.equal(negotiateContentEncoding(null), null);
});

test('大写与多余空白不影响判定', () => {
  assert.equal(negotiateContentEncoding('GZIP, DEFLATE, BR'), 'br');
  assert.equal(negotiateContentEncoding('  br  '), 'br');
});

test('形似但不是编码的 token 不得误命中（xz / brotlish 之类）', () => {
  assert.equal(negotiateContentEncoding('xz'), null);
  assert.equal(negotiateContentEncoding('brotlish'), null);
  assert.equal(negotiateContentEncoding('gzipped'), null);
});

// Vary：只能追加，不能覆盖 Vite CORS 已写好的 Origin
test('Vary 追加而不是覆盖', () => {
  assert.equal(appendVary('Origin', 'Accept-Encoding'), 'Origin, Accept-Encoding');
  assert.equal(appendVary(undefined, 'Accept-Encoding'), 'Accept-Encoding');
  assert.equal(appendVary('', 'Accept-Encoding'), 'Accept-Encoding');
});

test('Vary 已有该字段时不重复追加', () => {
  assert.equal(appendVary('Origin, Accept-Encoding', 'Accept-Encoding'), 'Origin, Accept-Encoding');
  assert.equal(appendVary('accept-encoding', 'Accept-Encoding'), 'accept-encoding');
  assert.equal(appendVary(['Origin'], 'Accept-Encoding'), 'Origin, Accept-Encoding');
});

test('压缩体可解压回原文（gzip 与 br 都验）', async () => {
  const source = Buffer.from(JSON.stringify({ hello: '世界'.repeat(500) }), 'utf8');
  const gz = await compressBuffer(source, 'gzip');
  const br = await compressBuffer(source, 'br');
  assert.deepEqual(zlib.gunzipSync(gz), source);
  assert.deepEqual(zlib.brotliDecompressSync(br), source);
  assert.ok(gz.length < source.length, 'gzip 应当显著小于原文');
  assert.ok(br.length < gz.length, 'brotli 应优于 gzip');
});

test('peek 在没压好时返回 null，调用方据此原样返回（不阻塞）', () => {
  const cache = createCompressionCache();
  assert.equal(cache.peek('a.json', 111), null, '未预热时不得有可用的压缩体');
  cache.warm('a.json', 111, Buffer.from('x'.repeat(1000), 'utf8'));
  assert.equal(cache.size(), 0, 'warm 是后台的，不能同步塞进缓存');
});

test('warm 完成后 peek 拿到可解压的压缩体', async () => {
  const cache = createCompressionCache();
  const source = Buffer.from('hello '.repeat(2000), 'utf8');
  cache.warm('a.json', 111, source);
  // 等后台任务落地（无 promise 可 await，只能轮询）
  let entry = null;
  for (let i = 0; i < 200 && !entry; i += 1) {
    entry = cache.peek('a.json', 111);
    if (!entry) await new Promise((r) => setTimeout(r, 10));
  }
  assert.ok(entry, '后台压缩应当在有限时间内完成');
  assert.deepEqual(zlib.brotliDecompressSync(entry.br), source);
  assert.deepEqual(zlib.gunzipSync(entry.gzip), source);
  assert.equal(cache.size(), 1);
});

test('mtime 变化即失效：旧 mtime 的 peek 拿不到，必须重新预热', async () => {
  const cache = createCompressionCache();
  cache.warm('a.json', 111, Buffer.from('old', 'utf8'));
  for (let i = 0; i < 200 && !cache.peek('a.json', 111); i += 1) await new Promise((r) => setTimeout(r, 10));
  assert.ok(cache.peek('a.json', 111), '同一 mtime 应命中');
  assert.equal(cache.peek('a.json', 222), null, '文件变了（mtime 变）就不得命中旧压缩体');
});

test('同文件同 mtime 并发 warm 只压一次（不重复烧 CPU）', async () => {
  const cache = createCompressionCache();
  const buffer = Buffer.from('y'.repeat(200000), 'utf8');
  for (let i = 0; i < 5; i += 1) cache.warm('b.json', 7, buffer);
  for (let i = 0; i < 300 && !cache.peek('b.json', 7); i += 1) await new Promise((r) => setTimeout(r, 10));
  assert.ok(cache.peek('b.json', 7));
  assert.equal(cache.size(), 1, '同一文件只应保留一份');
});
