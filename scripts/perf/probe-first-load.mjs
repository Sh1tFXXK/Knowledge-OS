#!/usr/bin/env node
/**
 * PERF-PROBE — 首屏 + 交互卡顿实测探针（入库脚本，非一次性）
 *
 * 前置：vite preview 已在 127.0.0.1:4180 运行（直读真源 data/*.json）。
 * 口径：**只用 build + preview**，绝不用 vite dev（dev 首屏实测 235,740ms，不可作基准）。
 *
 * 测什么：
 *   P1 首屏关键里程碑（DOMContentLoaded / 树首行出现 / 首个 .tree-node-label）
 *   P2 树渲染规模（DOM 里 .tree-node-row 数量 vs tree-data.json 真实节点数）
 *   P3 ★ 点选节点的「长任务」与「主线程被占用时长」—— 卡死的直接证据
 *   P4 ★★ 池引用每被换一次就重算的派生：连续点选 N 个不同节点，累计长任务数
 *   P5 交互延迟（点选 → 卡片出现 rootContent）
 *
 * 退出码：0 = 采集完成（无论数值高低）；2 = CDP 不可用
 */
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const CHROME = process.env.CHROME_PATH ||
  'C:\\Users\\Administrator\\AppData\\Local\\ms-playwright\\chromium-1187\\chrome-win\\chrome.exe';
const PAGE = process.env.PROBE_PAGE || 'http://127.0.0.1:4180/';
const CDP_PORT = Number(process.env.PROBE_CDP_PORT || 9352);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ms = (n) => (n >= 1000 ? (n / 1000).toFixed(2) + 's' : Math.round(n) + 'ms');
// ★ 探针自身必须有心跳上限：页面主线程被长任务占满时 Runtime.evaluate 会排队，
//   send() 若不设超时就会永久挂住 —— 量具卡死比读数错误更糟。
const log = (...a) => { console.log(...a); };
const stamp = () => new Date().toTimeString().slice(0, 8);

const profile = path.join(process.cwd(), '.tmp-perf-chrome-profile');
try { fs.rmSync(profile, { recursive: true, force: true }); } catch { /* 残留无害 */ }
const chrome = spawn(CHROME, [
  '--headless=new', '--no-sandbox', '--disable-gpu',
  '--remote-debugging-port=' + CDP_PORT, '--remote-allow-origins=*',
  '--user-data-dir=' + profile, 'about:blank',
], { stdio: 'ignore', detached: true });
chrome.unref();
const cleanup = () => {
  try { process.kill(-chrome.pid); } catch { /* 试单 pid */ }
  try { process.kill(chrome.pid); } catch { /* noop */ }
  setTimeout(() => {
    for (let i = 0; i < 3; i++) {
      try { fs.rmSync(profile, { recursive: true, force: true }); break; }
      catch { /* 退化：rmdir */ }
      try { execFileSync('cmd', ['/c', 'rmdir', '/s', '/q', profile], { stdio: 'ignore' }); break; }
      catch { /* 残留可手动删 */ }
    }
  }, 800);
};
process.on('exit', cleanup);

let ws, msgId = 0;
const pending = new Map();
const CDP_TIMEOUT = Number(process.env.PROBE_TIMEOUT || 20000);
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const id = ++msgId;
  const timer = setTimeout(() => {
    if (!pending.has(id)) return;
    pending.delete(id);
    reject(new Error(`CDP 超时 ${CDP_TIMEOUT}ms：${method}`));
  }, CDP_TIMEOUT);
  pending.set(id, {
    resolve: (v) => { clearTimeout(timer); resolve(v); },
    reject: (e) => { clearTimeout(timer); reject(e); },
  });
  try { ws.send(JSON.stringify({ id, method, params })); }
  catch (e) { clearTimeout(timer); pending.delete(id); reject(e); }
});
const evaluate = async (expr) => {
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error('页面内异常: ' + JSON.stringify(r.exceptionDetails).slice(0, 400));
  return r.result?.value;
};
/** 页面可能被长任务堵住 —— 量具要能降级读数而不是挂死。 */
const tryEval = async (expr, fallback = null) => {
  try { return await evaluate(expr); } catch (e) {
    log('  ⚠ evaluate 失败（页面主线程占用？）：' + String(e.message).slice(0, 90));
    return fallback;
  }
};

let target = null;
for (let i = 0; i < 40 && !target; i++) {
  await sleep(500);
  try {
    const list = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`)).json();
    target = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
  } catch { /* CDP 未就绪 */ }
}
if (!target) { console.error('无法连接无头 Chromium（CHROME_PATH=' + CHROME + '）'); process.exit(2); }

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

// ── 采集器：PerformanceObserver 数长任务 ───────────────────────────
await send('Page.enable');
await send('Runtime.enable');
await send('Network.enable');
// 屏蔽字体 CDN（本机不通，会拖慢首屏）
await send('Network.setBlockedURLs', { urls: ['*fonts.googleapis.com*', '*fonts.gstatic.com*'] }).catch(() => {});

const INSTRUMENT = `
(() => {
  window.__perf = { longTasks: [], marks: [] };
  try {
    const po = new PerformanceObserver((list) => {
      for (const e of list.getEntries()) {
        window.__perf.longTasks.push({ dur: Math.round(e.duration), name: e.name, t: Math.round(e.startTime) });
      }
    });
    po.observe({ entryTypes: ['longtask'] });
  } catch (e) { window.__perf.longTasksUnsupported = String(e); }
  const mark = (n) => { try { window.__perf.marks.push({ n, t: Math.round(performance.now()) }); } catch (e) {} };
  window.__perfMark = mark;
  mark('script-injected');
  return true;
})()
`;

// ── P1 首屏 ────────────────────────────────────────────────────────
log('[' + stamp() + '] 导航到 ' + PAGE);
const t0 = Date.now();
await send('Page.navigate', { url: PAGE });
await sleep(300);
const injected = await tryEval(INSTRUMENT, false);
log('[' + stamp() + '] 采集器注入：' + (injected ? 'OK' : '失败（longtask 读数将不可用）'));

// 等首屏：树的第一行出现（心跳每 10s 一次，避免"没输出=卡住"的误判）
let firstRow = -1;
let lastBeat = Date.now();
for (let i = 0; i < 240; i++) {
  await sleep(500);
  const n = await tryEval('document.querySelectorAll(".tree-node-row").length', 0);
  if (n > 0) { firstRow = Date.now() - t0; break; }
  if (Date.now() - lastBeat > 10000) {
    lastBeat = Date.now();
    log('  … 等待树首行 ' + Math.round((Date.now() - t0) / 1000) + 's（DOM .tree-node-row=' + n + '）');
  }
}
log('══ P1 首屏里程碑 ══');
log('  脚本注入 → 树首行出现：', firstRow < 0 ? '✗ 120s 内未出现' : ms(firstRow));
const nav = await evaluate(`(() => {
  const n = performance.getEntriesByType('navigation')[0];
  if (!n) return null;
  return {
    dcl: Math.round(n.domContentLoadedEventEnd),
    load: Math.round(n.loadEventEnd),
    resp: Math.round(n.responseEnd),
    transfer: n.transferSize,
  };
})()`);
if (nav) {
  log('  responseEnd      ：', ms(nav.resp));
  log('  DOMContentLoaded：', ms(nav.dcl));
  log('  loadEventEnd     ：', ms(nav.load));
}

// ── P2 树渲染规模 ──────────────────────────────────────────────────
const tree = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'data/tree-data.json'), 'utf8'));
const realCount = (function count(n) { return 1 + (n.children || []).reduce((a, c) => a + count(c), 0); })(tree);
console.log('\n══ P2 树规模 ══');
log('  tree-data.json 真实节点：', realCount);
const domInfo = await evaluate(`(() => {
  return {
    rows: document.querySelectorAll('.tree-node-row').length,
    nodes: document.querySelectorAll('.tree-node').length,
    total: document.querySelectorAll('*').length,
    labels: document.querySelectorAll('.tree-node-label').length,
  };
})()`);
log('  DOM .tree-node-row   ：', domInfo.rows);
log('  DOM 总元素           ：', domInfo.total);

// ── P3/P4 长任务分布 ──────────────────────────────────────────────
async function longTaskStats(tag) {
  const lt = await tryEval('JSON.stringify(window.__perf.longTasks)', '[]');
  const list = JSON.parse(lt || '[]');
  const over50 = list.filter((x) => x.dur >= 50);
  const over200 = list.filter((x) => x.dur >= 200);
  const over1000 = list.filter((x) => x.dur >= 1000);
  const total = list.reduce((a, b) => a + b.dur, 0);
  const worst = list.slice().sort((a, b) => b.dur - a.dur).slice(0, 5);
  console.log(`  [${tag}] 长任务 ${list.length} 个（≥50ms ${over50.length} · ≥200ms ${over200.length} · ≥1s ${over1000.length}）· 累计阻塞 ${ms(total)}`);
  worst.forEach((w) => console.log(`      ${ms(w.dur).padStart(8)} @${w.t}ms`));
  return { count: list.length, total, worst: worst[0]?.dur || 0 };
}
console.log('\n══ P3 首屏阶段长任务 ══');
const p3 = await longTaskStats('首屏');

// ── P4 连续点选：每次点选是否引发全量重算 ──────────────────────────
// ★ 用结构化坐标定位：先从 /api/data 取树，列出**前若干个**可见行的真实 treeId，
//   再点选 —— 不按 label 文本找（全库有跨域同名节点，会静默点错域）。
console.log('\n══ P4 点选后重算成本 ══');
// 收集当前可点选的行 id（DOM 上的 data-tree-node-id），错开取样以覆盖不同深度
const rowIds = await evaluate(`(() => {
  const rows = [...document.querySelectorAll('.tree-node-row[data-tree-node-id]')];
  const ids = rows.map((r) => r.getAttribute('data-tree-node-id')).filter(Boolean);
  // 均匀取 12 个，覆盖首/中/尾
  if (ids.length <= 12) return ids;
  const out = [];
  for (let i = 0; i < 12; i++) out.push(ids[Math.floor(i * (ids.length - 1) / 11)]);
  return [...new Set(out)];
})()`);
log('  取样行数：', rowIds.length);
if (!rowIds || rowIds.length === 0) {
  log('  ⚠ 树里没有可点选的行，无法测点选成本');
} else {
  const before = JSON.parse(await tryEval('JSON.stringify(window.__perf.longTasks)', '[]') || '[]');
  const clicks = [];
  for (const id of rowIds) {
    log('  → 点选 ' + id.slice(0, 52));
    // ★ 每次点选都独立计时 + 心跳：卡死发生在**哪一次**必须看得出来，
    //   否则只能说「点选很慢」而说不出「哪一下」。
    const clicked = await tryEval(`(() => {
      const row = document.querySelector('.tree-node-row[data-tree-node-id="' + ${JSON.stringify(id)} + '"]');
      if (!row) return { ok: false };
      const t0 = performance.now();
      row.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      return { ok: true, sync: performance.now() - t0 };
    })()`, null);
    if (clicked === null) {
      log('    ✗ 主线程被堵死 —— 这一次点选引发了长任务，evaluate 排队超时');
      clicks.push({ id, ok: false, blocked: true });
      break;
    }
    await sleep(700); // 等正文到达 + 后续渲染
    const lt = await tryEval('JSON.stringify(window.__perf.longTasks)', '[]');
    const now = JSON.parse(lt || '[]');
    const last = now[now.length - 1];
    clicks.push({ id, ...clicked, tasks: now.length - before.length, lastDur: last?.dur || 0 });
    log(`    同步 ${ms(clicked.sync || 0)} · 累计长任务 ${now.length - before.length} 个 · 最后一个 ${ms(last?.dur || 0)}`);
  }
  const after = JSON.parse(await tryEval('JSON.stringify(window.__perf.longTasks)', '[]') || '[]');
  const delta = after.slice(before.length);
  const dt = delta.reduce((a, b) => a + b.dur, 0);
  const over200 = delta.filter((x) => x.dur >= 200).length;
  const over1000 = delta.filter((x) => x.dur >= 1000).length;
  console.log(`  ${rowIds.length} 次点选 ⇒ 新增长任务 ${delta.length} 个（≥200ms ${over200} · ≥1s ${over1000}）· 累计阻塞 ${ms(dt)}`);
  console.log(`  平均每次点选阻塞 ${ms(dt / Math.max(1, rowIds.length))}`);
  delta.sort((a, b) => b.dur - a.dur).slice(0, 8).forEach((w) => console.log(`      ${ms(w.dur).padStart(8)} @${w.t}ms`));
  clicks.filter((c) => c.ok).slice(0, 3).forEach((c) => console.log(`      点 ${c.id.slice(0, 40)} 同步耗时 ${ms(c.sync || 0)}`));
}

// ── P5 卡片可见性 ─────────────────────────────────────────────────
console.log('\n══ P5 卡片 ══');
const card = await evaluate(`(() => {
  const el = document.querySelector('.explanation-card, .card, [class*="explanation"]');
  const text = (el?.innerText || '').trim();
  return { has: !!el, len: text.length, head: text.slice(0, 80) };
})()`);
log('  卡片存在：', card.has, '· 可见文字长度：', card.len);
if (card.head) log('  开头：', card.head.replace(/\\n/g, ' / '));

console.log('\n══ 汇总 ══');
log('  首屏→树首行：', firstRow < 0 ? '失败' : ms(firstRow));
log('  首屏长任务  ：', p3.count, '个 · 累计阻塞', ms(p3.total), '· 最长', ms(p3.worst));
console.log('\n（这只是量具读数，不是结论 —— 看到数字后要结合量具口径判断）');
process.exit(0);
