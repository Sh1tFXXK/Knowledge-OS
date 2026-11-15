#!/usr/bin/env node
/**
 * PERF-CPUPROFILE — 定位「点选某节点后主线程被堵死」的元凶（入库脚本，非一次性）
 *
 * 前置：vite preview 已在 127.0.0.1:4180 运行。
 * 手法：Profiler.start → 点选目标树节点 → Profiler.stop 拿 CPU profile，
 *   按 selfTime 排序输出热点函数。**必须在点选前启动采样**（点选后主线程被占满时
 *   evaluate 会排队超时，那时已经拿不到数据了）。
 *
 * 用法：node scripts/perf/cpuprofile-onclick.mjs <treeId> [端口]
 */
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const TARGET_TREE_ID = process.argv[2] || 'tree_demo_cs';
const CHROME = process.env.CHROME_PATH ||
  'C:\\Users\\Administrator\\AppData\\Local\\ms-playwright\\chromium-1187\\chrome-win\\chrome.exe';
const PAGE = process.env.PROBE_PAGE || 'http://127.0.0.1:4180/';
const CDP_PORT = Number(process.env.PROBE_CDP_PORT || Number(process.argv[3]) || 9354);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ms = (n) => (n >= 1000 ? (n / 1000).toFixed(2) + 's' : Math.round(n) + 'ms');
const stamp = () => new Date().toTimeString().slice(0, 8);
const log = (...a) => console.log(...a);

const profile = path.join(process.cwd(), '.tmp-cpu-chrome-profile');
try { fs.rmSync(profile, { recursive: true, force: true }); } catch { /* 残留无害 */ }
const chrome = spawn(CHROME, [
  '--headless=new', '--no-sandbox', '--disable-gpu',
  '--remote-debugging-port=' + CDP_PORT, '--remote-allow-origins=*',
  '--user-data-dir=' + profile, 'about:blank',
], { stdio: 'ignore', detached: true });
chrome.unref();
const cleanup = () => {
  try { process.kill(-chrome.pid); } catch { /* detached 组 */ }
  try { process.kill(chrome.pid); } catch { /* noop */ }
  setTimeout(() => {
    for (let i = 0; i < 3; i++) {
      try { fs.rmSync(profile, { recursive: true, force: true }); break; }
      catch { /* 退化 rmdir */ }
      try { execFileSync('cmd', ['/c', 'rmdir', '/s', '/q', profile], { stdio: 'ignore' }); break; }
      catch { /* 残留可手动删 */ }
    }
  }, 800);
};
process.on('exit', cleanup);

let ws, msgId = 0;
const pending = new Map();
const send = (method, params = {}, timeout = 20000) => new Promise((resolve, reject) => {
  const id = ++msgId;
  const timer = setTimeout(() => {
    if (!pending.has(id)) return;
    pending.delete(id);
    reject(new Error(`CDP 超时 ${timeout}ms：${method}`));
  }, timeout);
  pending.set(id, {
    resolve: (v) => { clearTimeout(timer); resolve(v); },
    reject: (e) => { clearTimeout(timer); reject(e); },
  });
  try { ws.send(JSON.stringify({ id, method, params })); }
  catch (e) { clearTimeout(timer); pending.delete(id); reject(e); }
});
const evaluate = async (expr, timeout) => {
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }, timeout);
  if (r.exceptionDetails) throw new Error('页面内异常: ' + JSON.stringify(r.exceptionDetails).slice(0, 300));
  return r.result?.value;
};

let target = null;
for (let i = 0; i < 40 && !target; i++) {
  await sleep(500);
  try {
    const list = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`)).json();
    target = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
  } catch { /* CDP 未就绪 */ }
}
if (!target) { log('无法连接无头 Chromium'); process.exit(2); }
{
  const { WebSocket } = await import('node:worker_threads').then(() => ({ WebSocket: globalThis.WebSocket }));
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result);
    }
  };
}

await send('Page.enable');
await send('Runtime.enable');
await send('Network.enable');
await send('Network.setBlockedURLs', { urls: ['*fonts.googleapis.com*', '*fonts.gstatic.com*'] }).catch(() => {});

log('[' + stamp() + '] 导航 ' + PAGE);
await send('Page.navigate', { url: PAGE });

// 等树首行
let ready = false;
for (let i = 0; i < 240; i++) {
  await sleep(500);
  const n = await evaluate('document.querySelectorAll(".tree-node-row").length').catch(() => 0);
  if (n > 0) { ready = true; break; }
  if (i % 20 === 19) log('  … 等待树 ' + Math.round((i + 1) / 2) + 's');
}
if (!ready) { log('✗ 树未渲染'); process.exit(1); }
log('[' + stamp() + '] 树已渲染');

// ── 定位目标行：★ 必须**轮询等它真的出现** ──────────────────────
// 树是渐进渲染的：首屏 1 行（universe），子层要 2~3s 才逐批补齐。
// 探针在「树出现」那一刻就查目标 → 只会看到 universe，把量具缺陷
// 伪装成「目标不存在」。
let found = { visible: false };
for (let i = 0; i < 60; i++) {
  found = await evaluate(`(() => {
    const row = document.querySelector('.tree-node-row[data-tree-node-id="' + ${JSON.stringify(TARGET_TREE_ID)} + '"]');
    return { visible: !!row, rows: document.querySelectorAll('.tree-node-row').length };
  })()`).catch(() => ({ visible: false, rows: -1 }));
  if (found.visible) { log('  目标 ' + TARGET_TREE_ID + ' 已出现（此时可见行 ' + found.rows + '）'); break; }
  if (i % 6 === 5) log('  … 轮询目标行 ' + Math.round((i + 1) * 0.4) + 's（可见行 ' + found.rows + '）');
  await sleep(400);
}
log('目标 ' + TARGET_TREE_ID + ' 当前可见：' + found.visible);
if (!found.visible) {
  log('⚠ 目标始终不在可见范围 —— 请传一个首屏可见的 treeId（当前可见行见 scripts/perf/tmp-list-rows.mjs 的输出）');
  process.exit(1);
}

// ── ★ 关键：先启动采样，再点选 ────────────────────────────────────
log('[' + stamp() + '] 启动 CPU 采样…');
await send('Profiler.enable');
await send('Profiler.setSamplingInterval', { interval: 200 }); // 0.2ms 精度，抓短函数
await send('Profiler.start');

log('[' + stamp() + '] 点选 ' + TARGET_TREE_ID);
const clicked = await evaluate(`(() => {
  const row = document.querySelector('.tree-node-row[data-tree-node-id="' + ${JSON.stringify(TARGET_TREE_ID)} + '"]');
  if (!row) return { ok: false };
  const t0 = performance.now();
  row.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  return { ok: true, sync: performance.now() - t0 };
})()`, 5000).catch((e) => ({ ok: false, err: String(e.message).slice(0, 80) }));
log('  点选返回：' + JSON.stringify(clicked));

// 等页面把长任务做完（不设上限太多，给 30s）
await sleep(30000);

log('[' + stamp() + '] 停止采样…');
const prof = await send('Profiler.stop', {}, 60000).catch((e) => { log('stop 失败: ' + e.message); return null; });
if (!prof || !prof.profile) { log('✗ 没拿到 profile'); process.exit(1); }

// ── 分析：self time 排序 ─────────────────────────────────────────
const p = prof.profile;
const byId = new Map(p.nodes.map((n) => [n.id, n]));
const selfByFn = new Map();
for (let i = 0; i < p.samples.length; i++) {
  const id = p.samples[i];
  const dt = p.timeDeltas[i] || 0;
  const n = byId.get(id);
  if (!n) continue;
  const f = n.callFrame;
  const url = (f.url || '').replace(/^https?:\/\/[^/]+/, '');
  const key = (f.functionName || '(匿名)') + '  @' + url + ':' + (f.lineNumber + 1);
  selfByFn.set(key, (selfByFn.get(key) || 0) + dt);
}
const total = [...selfByFn.values()].reduce((a, b) => a + b, 0);
const durS = ((p.endTime - p.startTime) / 1e6).toFixed(1);

log('\n══ CPU profile（采样跨度 ' + durS + 's，self time 合计 ' + ms(total) + '）══');
[...selfByFn.entries()].sort((a, b) => b[1] - a[1]).slice(0, 22).forEach(([k, v]) => {
  log('  ' + ms(v).padStart(9) + '  ' + (total ? ((v / total) * 100).toFixed(1) : '0').padStart(5) + '%  ' + k);
});

// 只看项目自己的代码
log('\n══ 只看项目代码（src/）══');
const own = [...selfByFn.entries()].filter(([k]) => k.includes('/src/') || k.includes('assets/index-'));
const ownTotal = own.reduce((a, b) => a + b[1], 0);
log('  项目代码 self time 合计 ' + ms(ownTotal) + '（占 ' + (total ? ((ownTotal / total) * 100).toFixed(1) : 0) + '%）');
own.sort((a, b) => b[1] - a[1]).slice(0, 18).forEach(([k, v]) => {
  log('  ' + ms(v).padStart(9) + '  ' + (ownTotal ? ((v / ownTotal) * 100).toFixed(1) : '0').padStart(5) + '%  ' + k);
});

// 保存原始 profile 供进一步分析
const out = path.join(process.cwd(), 'outputs', 'perf', 'cpuprofile-' + TARGET_TREE_ID + '.cpuprofile');
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify(prof.profile));
log('\n原始 profile：' + out);
process.exit(0);
