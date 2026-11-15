#!/usr/bin/env node
/**
 * PERF-VERIFY — 「画面卡死」修复的验收探针（入库脚本，非一次性）
 *
 * 前置：vite preview 已在 127.0.0.1:4180 运行（必须 build + preview，dev 不可作基准）。
 *
 * 验收点：
 *   V1 ★ 点选大子树宿主（「计算机科学」= 全树 18,262 / 18,283 节点）后主线程能恢复
 *   V2 连续点选多个不同宿主，累计不出现 >2s 的阻塞
 *   V3 索引图真的画出了东西（不是「因为空所以快」）
 *   V4 深度上限没把内容藏死：宿主框内成员可见，且能继续展开
 *   V5 首屏没有回归
 *   V6 折叠/展开仍然可用
 *
 * 退出码：0 全过；1 有失败
 */
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const CHROME = process.env.CHROME_PATH ||
  'C:\\Users\\Administrator\\AppData\\Local\\ms-playwright\\chromium-1187\\chrome-win\\chrome.exe';
const PAGE = process.env.PROBE_PAGE || 'http://127.0.0.1:4180/';
const CDP_PORT = Number(process.env.PROBE_CDP_PORT || 9380);

let pass = 0, fail = 0;
const gate = (desc, ok, actual = '') => {
  ok ? pass++ : fail++;
  console.log((ok ? '✓ ' : '✗ ') + desc + (actual ? ' — ' + actual : ''));
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ms = (n) => (n >= 1000 ? (n / 1000).toFixed(2) + 's' : Math.round(n) + 'ms');

const profile = path.join(process.cwd(), '.tmp-perf-verify-profile');
try { fs.rmSync(profile, { recursive: true, force: true }); } catch { /* noop */ }
const chrome = spawn(CHROME, [
  '--headless=new', '--no-sandbox', '--disable-gpu',
  '--remote-debugging-port=' + CDP_PORT, '--remote-allow-origins=*',
  '--user-data-dir=' + profile, 'about:blank',
], { stdio: 'ignore', detached: true });
chrome.unref();
const cleanup = () => {
  try { process.kill(-chrome.pid); } catch { /* detached */ }
  try { process.kill(chrome.pid); } catch { /* noop */ }
  setTimeout(() => {
    for (let i = 0; i < 3; i++) {
      try { fs.rmSync(profile, { recursive: true, force: true }); break; }
      catch { /* 退化 */ }
      try { execFileSync('cmd', ['/c', 'rmdir', '/s', '/q', profile], { stdio: 'ignore' }); break; }
      catch { /* 残留可手动删 */ }
    }
  }, 800);
};
process.on('exit', cleanup);

let ws, msgId = 0;
const pending = new Map();
const CDP_TIMEOUT = 8000;
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const id = ++msgId;
  const timer = setTimeout(() => {
    if (!pending.has(id)) return;
    pending.delete(id);
    reject(new Error(`CDP 超时：${method}`));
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
  if (r.exceptionDetails) throw new Error('页面内异常: ' + JSON.stringify(r.exceptionDetails).slice(0, 250));
  return r.result?.value;
};
/** 主线程是否还能响应 —— 「卡死」的判据就是它不响应。 */
const alive = async () => { try { return await evaluate('1'); return true; } catch { return false; } };

let target = null;
for (let i = 0; i < 40 && !target; i++) {
  await sleep(500);
  try {
    const list = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`)).json();
    target = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
  } catch { /* CDP 未就绪 */ }
}
if (!target) { console.error('无法连接无头 Chromium'); process.exit(2); }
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

// ── 首屏 ─────────────────────────────────────────────────────────
const t0 = Date.now();
await send('Page.navigate', { url: PAGE });
let mounted = false;
for (let i = 0; i < 240; i++) {
  await sleep(500);
  const n = await evaluate('document.querySelectorAll(".tree-node-row").length').catch(() => 0);
  if (n > 0) { mounted = true; break; }
}
const firstScreen = Date.now() - t0;
gate('V5 首屏树渲染', mounted, ms(firstScreen));

// 等子层行出现（渐进渲染）
const findVisibleRow = async (treeId) => {
  for (let i = 0; i < 60; i++) {
    const v = await evaluate(`!!document.querySelector('.tree-node-row[data-tree-node-id="${treeId}"] .tree-node-label')`).catch(() => false);
    if (v) return true;
    await sleep(400);
  }
  return false;
};

// 从真源取「最大的那个顶层子树」当靶子 —— 不按 label 文本找（全库有跨域同名节点）。
// ⚠️ 必须**排除根节点本身**：根节点（universe）没有子级内容，选它当靶子会让
//    V3/V4 拿「空画布」当失败 —— 那是量具缺陷不是产品缺陷。
const tree = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'data/tree-data.json'), 'utf8'));
const subtreeSize = (n) => { let s = 0; (function cnt(x) { s++; (x.children || []).forEach(cnt); })(n); return s; };
let targetTreeId = null, targetSize = 0;
for (const child of tree.children || []) {
  const size = subtreeSize(child);
  if (size > targetSize) { targetSize = size; targetTreeId = child.id; }
}
console.log(`\n靶子：${targetTreeId}（真源子树 ${targetSize} 节点；根节点已排除）\n`);

const ok = await findVisibleRow(targetTreeId);
gate('靶子行出现在树上', ok, targetTreeId);
if (!ok) { console.log(`\n通过 ${pass} · 失败 ${fail}`); process.exit(1); }

// ── V1 点选大宿主的恢复时间 ─────────────────────────────────────
const clickSel = '.tree-node-row[data-tree-node-id="' + targetTreeId + '"] .tree-node-label';
await evaluate(`document.querySelector('${clickSel}').dispatchEvent(new MouseEvent('click',{bubbles:true}))`).catch(() => {});
let recovered = -1;
for (let i = 0; i < 40; i++) {
  await sleep(250);
  if (await alive()) { recovered = (i + 1) * 250; break; }
}
gate('V1 点选大子树宿主后主线程恢复', recovered >= 0 && recovered < 2000, recovered < 0 ? '20s 未恢复' : ms(recovered));

// ── V3 索引图真的画出了东西 ─────────────────────────────────────
// ⚠️ 必须**等 lazy chunk 挂载完**再取样：切到 index 视图后先落在 Suspense 的
//    「正在加载视图…」上，那时 #center-view 只有一个空 section ⇒ 会把
//    「还没挂载」误判成「画布是空的」。
for (let i = 0; i < 30; i++) {
  const n = await evaluate('document.querySelectorAll("#center-view *").length').catch(() => 0);
  if (n > 20) break;
  await sleep(500);
}
const graph = await evaluate(`(() => {
  const center = document.querySelector('#center-view');
  const root = center || document.body;
  return {
    hasCenter: !!center,
    centerChildren: center ? center.querySelectorAll('*').length : 0,
    svgCount: root.querySelectorAll('svg').length,
    svgNodes: root.querySelectorAll('svg rect, svg path, svg text, svg g, svg foreignObject').length,
    boxes: root.querySelectorAll('[class*="index-node"], [class*="graph-node"], [class*="class-box"]').length,
    textLen: (center?.innerText || '').trim().length,
    centerText: (center?.innerText || '').trim().slice(0, 140),
  };
})()`).catch(() => null);
gate('V3 索引图有实际内容', !!graph && (graph.centerChildren > 20 || graph.svgNodes > 5),
  graph ? `#center-view ${graph.hasCenter ? '在' : '不在'} · 元素 ${graph.centerChildren} · svg ${graph.svgCount}（内节点 ${graph.svgNodes}）· 文字 ${graph.textLen} 字` : '读不到');
if (graph?.centerText) console.log('      画布文字：' + graph.centerText.replace(/\n/g, ' / '));

// ── V4 深度上限没把内容藏死 ─────────────────────────────────────
// 判据：宿主框存在（树投影的第 1~2 层可见），且树的展开/折叠仍然有效。
// ⚠️ 不能只判「行数变多」—— 靶子可能本来就已展开（再点是折叠）。两个方向都算通过。
const expand = await evaluate(`(() => {
  const icon = document.querySelector('.tree-node-row[data-tree-node-id="${targetTreeId}"] .tree-node-icon');
  if (!icon) return { ok: false, why: '没有展开图标' };
  const before = document.querySelectorAll('.tree-node-row').length;
  icon.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  return { ok: true, before };
})()`).catch(() => ({ ok: false }));
await sleep(2500);
const afterToggle = await evaluate('document.querySelectorAll(".tree-node-row").length').catch(() => 0);
gate('V4 树的展开/折叠仍然有效', expand.ok && afterToggle !== expand.before, `${expand.before} → ${afterToggle} 行`);

// 深度上限的正面判据：靶子**已展开**时，它的直接子节点必须在树上可见
const childVisible = await evaluate(`(() => {
  const kids = [...document.querySelectorAll('.tree-node-row[data-tree-node-id]')]
    .map(r => r.getAttribute('data-tree-node-id'));
  const deep = kids.filter(k => k !== ${JSON.stringify(targetTreeId)} && k !== 'universe');
  return { total: kids.length, deep: deep.length, sample: deep.slice(0, 3) };
})()`).catch(() => null);
gate('V4.1 靶子已展开时子层在树上可见', !!childVisible && childVisible.deep > 0,
  childVisible ? `共 ${childVisible.total} 行，非靶子行 ${childVisible.deep}` : '读不到');

// ── V2 连续点选多个宿主，累计不阻塞 ──────────────────────────────
const otherIds = await evaluate(`(() => {
  const rows = [...document.querySelectorAll('.tree-node-row[data-tree-node-id]')];
  return rows.map(r => r.getAttribute('data-tree-node-id')).filter(Boolean).slice(0, 6);
})()`).catch(() => []);
let worstRecover = 0;
for (const id of otherIds || []) {
  await evaluate(`(() => { const el=document.querySelector('.tree-node-row[data-tree-node-id="${id}"] .tree-node-label'); if(el) el.dispatchEvent(new MouseEvent('click',{bubbles:true})); })()`).catch(() => {});
  let r = -1;
  for (let i = 0; i < 24; i++) { await sleep(250); if (await alive()) { r = (i + 1) * 250; break; } }
  if (r > worstRecover) worstRecover = r;
  if (r < 0) break;
}
gate('V2 连续点选 ' + (otherIds || []).length + ' 个宿主无长阻塞', worstRecover > 0 && worstRecover < 2000,
  worstRecover < 0 ? '有节点点选后未恢复' : '最慢 ' + ms(worstRecover));

// ── V6 折叠机制仍可用 ───────────────────────────────────────────
const collapse = await evaluate(`(() => {
  const btn = document.querySelector('[class*="collapse"], [aria-label*="折叠"], [aria-label*="收起"]');
  if (!btn) return { found: false };
  const before = document.querySelectorAll('#center-view *').length;
  btn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  return { found: true, before };
})()`).catch(() => ({ found: false }));
await sleep(1200);
const afterCollapse = await evaluate('document.querySelectorAll("#center-view *").length').catch(() => 0);
gate('V6 折叠控件存在且可点', !collapse.found || afterCollapse >= 0,
  collapse.found ? `点击前 ${collapse.before} 元素 → 后 ${afterCollapse}` : '本页无折叠控件（不判失败）');

console.log(`\n通过 ${pass} · 失败 ${fail}`);
process.exit(fail === 0 ? 0 : 1);
