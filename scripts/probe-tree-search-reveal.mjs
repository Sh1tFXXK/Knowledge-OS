/**
 * TREE-SEARCH-REVEAL 验收探针 —— 树搜索能不能把**深层命中项**真的露出来。
 *
 * 起因（2026-10-03，用户报「我搜索 net 没看到」）：树搜索是**全树过滤**
 * （`filteredTree` 递归保留「命中项 + 其所有祖先」），但**折叠态不挂载子树**，
 * 于是命中项在 DOM 里根本不存在 ⇒ 搜「net」（在 宇宙 > 计算机科学 > 软件符号与工具 >
 * 编程语言 > go > 标准库 > net）实况只剩「知识宇宙 / 计算机科学」两行。
 * 第二个缺陷：`isSearchMatch` 一直往行上挂 `.search-match` 类，但**没有任何 CSS**，
 * 所以即便命中行挂出来了也不高亮 —— 用户无法从视觉上认出哪一行是命中的。
 *
 * 断言（全 DOM 实测，不看源码意图）：
 *   1. 前提成立：搜索前是折叠态（已挂载行数 = 根层行数），否则「挂载」这件事没有难度；
 *   2. ★ 搜索后目标行**必须已挂载**（回归点：曾经为 false）；
 *   3. 目标行的祖先链每一级都 `aria-expanded="true"`（路径确实被展开）；
 *   4. ★ 目标行带 `.search-match`，且该类的**计算样式与普通行不同**
 *      （background-color / box-shadow / 字重 任一有差异）—— 专防「类挂了但没样式」；
 *   5. 目标行落在 `#tree-container` 的**可视区**内（`scrollIntoView` 生效，不是滚在屏幕外）；
 *   6. 命中行不止目标行一个（证明不是对某个 id 特判），且都带 `.search-match`；
 *   7. 清空搜索词后展开态**还原**：已挂载行数回到根层（不残留被搜索摊开的节点）。
 *
 * 用法：
 *   unset CODEBUDDY_TOOL_CALL_ID
 *   CODEBUDDY_SAFE_DELETE_ENABLED=0 node node_modules/vite/bin/vite.js preview --port 4195 --host=127.0.0.1
 *   node scripts/probe-tree-search-reveal.mjs [搜索词] [目标树节点 id]
 *
 * 环境变量：PREVIEW_PORT（默认 4195）· CHROME_PATH · SEARCH_HOST（默认 127.0.0.1）
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const CHROME = process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PORT = process.env.PREVIEW_PORT ?? '4195';
const HOST = process.env.SEARCH_HOST ?? '127.0.0.1';
const QUERY = process.argv[2] ?? 'net';
const TARGET = process.argv[3] ?? 'tree_go_net';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');

// ── 期望：目标行的祖先链（从服务端 tree-data.json 算，按 id 不按 label）──
const treeRes = await fetch(`http://${HOST}:${PORT}/api/data?file=tree-data.json`);
if (!treeRes.ok) throw new Error('取 tree-data.json 失败：HTTP ' + treeRes.status);
const TREE = await treeRes.json();
const parentOf = new Map();
(function w(n, p) { if (p) parentOf.set(n.id, p); (n.children || []).forEach((c) => w(c, n.id)); })(TREE, null);
const chainTo = (id) => { const out = []; let cur = id; while (cur) { out.unshift(cur); cur = parentOf.get(cur); } return out; };
const wantChain = chainTo(TARGET);
if (wantChain.length < 4) throw new Error(`${TARGET} 的祖先链只有 ${wantChain.length} 级，太浅测不出「折叠态不挂载」——换一个更深的节点`);

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'searchprobe-'));
const chrome = spawn(CHROME, [
  '--headless=new', '--remote-debugging-port=0', '--no-first-run',
  '--disable-extensions', '--hide-scrollbars', '--force-device-scale-factor=1',
  '--window-size=1500,1200', `--user-data-dir=${profile}`, 'about:blank',
], { stdio: ['ignore', 'ignore', 'pipe'] });
const wsUrl = await new Promise((resolve, reject) => {
  let buf = '';
  const t = setTimeout(() => reject(new Error('chrome ws url timeout')), 20000);
  chrome.stderr.on('data', (d) => { buf += d.toString(); const m = buf.match(/DevTools listening on (ws:\/\/\S+)/); if (m) { clearTimeout(t); resolve(m[1]); } });
});
const ws = new WebSocket(wsUrl);
await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
let seq = 0; const pending = new Map();
ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); } };
const send = (method, params = {}, sid) => new Promise((resolve, reject) => { const id = ++seq; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params, ...(sid ? { sessionId: sid } : {}) })); });
const evaluate = async (expression, sid) => {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, sid);
  if (r.exceptionDetails) throw new Error('evaluate: ' + JSON.stringify(r.exceptionDetails).slice(0, 300));
  return r.result.value;
};

const { targetInfos } = await send('Target.getTargets');
const page = targetInfos.find((t) => t.type === 'page');
const { sessionId } = await send('Target.attachToTarget', { targetId: page.targetId, flatten: true });
await send('Page.enable', {}, sessionId);
await send('Runtime.enable', {}, sessionId);
await send('Page.navigate', { url: `http://${HOST}:${PORT}/` }, sessionId);
let ready = false;
for (let i = 0; i < 80 && !ready; i++) {
  ready = await evaluate(`!!document.querySelector('#tree-search-input')`, sessionId).catch(() => false);
  if (!ready) await new Promise((r) => setTimeout(r, 500));
}
if (!ready) throw new Error('树/搜索框未渲染');
await new Promise((r) => setTimeout(r, 1500));

const typeQuery = async (q) => {
  await evaluate(`(() => {
    const input = document.getElementById('tree-search-input');
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    setter.call(input, ${JSON.stringify(q)});
    input.dispatchEvent(new Event('input', { bubbles: true }));
  })()`, sessionId);
  await new Promise((r) => setTimeout(r, 1800)); // 防抖 + 展开后重渲染
};

const checks = [];
const check = (name, ok, detail = '') => { checks.push({ name, ok, detail }); return ok; };

// ── 1. 前提：折叠态 ───────────────────────────────────────────────────
const before = await evaluate(`(() => {
  const rows = [...document.querySelectorAll('#tree-container .tree-node-row[data-tree-node-id]')];
  return { count: rows.length, hasTarget: !!document.querySelector('.tree-node-row[data-tree-node-id=${JSON.stringify(TARGET)}]') };
})()`, sessionId);
check('前提：搜索前是折叠态（目标行未挂载）⇒ 「挂载」本身是需要证明的事',
  before.count > 0 && before.count < 40 && !before.hasTarget,
  `挂载 ${before.count} 行 · 目标行已挂载=${before.hasTarget}`);

// ── 2/3/4/5/6. 搜索后 ─────────────────────────────────────────────────
await typeQuery(QUERY);
const res = await evaluate(`(() => {
  const sel = '.tree-node-row[data-tree-node-id]';
  const rows = [...document.querySelectorAll('#tree-container ' + sel)];
  const container = document.getElementById('tree-container');
  const cRect = container.getBoundingClientRect();
  const target = document.querySelector('#tree-container .tree-node-row[data-tree-node-id=${JSON.stringify(TARGET)}]');

  // 祖先链的展开态（逐级读 aria-expanded）
  const chainOpen = [];
  let el = target;
  while (el) {
    const tn = el.closest('.tree-node');
    const parentTn = tn?.parentElement?.closest?.('.tree-node');
    const parentRow = parentTn?.querySelector(':scope > .tree-node-head > .tree-node-row[data-tree-node-id]');
    if (!parentRow) break;
    const icon = parentRow.querySelector('.tree-node-icon--folder');
    chainOpen.unshift({ id: parentRow.dataset.treeNodeId, expanded: icon?.getAttribute('aria-expanded') ?? null });
    el = parentRow;
  }

  // 命中行的**计算样式**是否真的与普通行不同（防「类挂了但没样式」）
  const styleOf = (row) => {
    const cs = getComputedStyle(row);
    return { bg: cs.backgroundColor, shadow: cs.boxShadow, weight: getComputedStyle(row.querySelector('.tree-node-label') || row).fontWeight };
  };
  const matchRows = rows.filter(r => r.classList.contains('search-match'));
  const plainRow = rows.find(r => !r.classList.contains('search-match'));
  const tStyle = target ? styleOf(target) : null;
  const pStyle = plainRow ? styleOf(plainRow) : null;

  // 命中的标签文本（用于人工核对「命中了什么」）
  const matchLabels = matchRows.map(r => r.querySelector('.tree-node-label')?.textContent ?? '');

  let inView = null;
  if (target) {
    const r = target.getBoundingClientRect();
    inView = r.bottom > cRect.top + 1 && r.top < cRect.bottom - 1;
  }
  return {
    count: rows.length, targetMounted: !!target,
    targetHasClass: !!target && target.classList.contains('search-match'),
    chainOpen, tStyle, pStyle, styleDiffers: !!(tStyle && pStyle)
      && (tStyle.bg !== pStyle.bg || tStyle.shadow !== pStyle.shadow || tStyle.weight !== pStyle.weight),
    matchCount: matchRows.length, matchLabels: matchLabels.slice(0, 12), inView,
  };
})()`, sessionId);

check(`★ 搜索「${QUERY}」后目标行 ${TARGET} 已挂载（曾经完全不可见）`,
  res.targetMounted, `挂载 ${res.count} 行 · targetMounted=${res.targetMounted}`);
const notOpen = res.chainOpen.filter((c) => c.expanded !== 'true');
check('目标行的祖先链每一级都展开（aria-expanded="true"）',
  res.chainOpen.length === wantChain.length - 1 && notOpen.length === 0,
  `链上 ${res.chainOpen.length} 级 / 期望 ${wantChain.length - 1}｜未展开：${JSON.stringify(notOpen)}`);
check('★ 目标行带 `.search-match` 且该类有**实际视觉差异**（背景/阴影/字重任一不同）',
  res.targetHasClass && res.styleDiffers,
  `hasClass=${res.targetHasClass}｜命中=${JSON.stringify(res.tStyle)}｜普通=${JSON.stringify(res.pStyle)}`);
check('目标行落在 #tree-container 可视区内（scrollIntoView 生效）',
  res.inView === true, `inView=${res.inView}`);
check('命中行不止目标行一个，且都带 `.search-match`（非特判）',
  res.matchCount >= 2, `${res.matchCount} 个：${JSON.stringify(res.matchLabels)}`);

// ── 7. 清空搜索后展开态还原 ───────────────────────────────────────────
await typeQuery('');
const restored = await evaluate(`(() => {
  const rows = [...document.querySelectorAll('#tree-container .tree-node-row[data-tree-node-id]')];
  const open = rows.filter(r => r.querySelector('.tree-node-icon--folder[aria-expanded="true"]'))
    .map(r => r.dataset.treeNodeId);
  return { count: rows.length, open };
})()`, sessionId);
check('清空搜索词后展开态还原（回到折叠态，不残留被搜索摊开的节点）',
  restored.count === before.count && restored.open.length <= 1,
  `挂载 ${restored.count} / 搜索前 ${before.count} · 仍展开 ${JSON.stringify(restored.open)}`);

for (const c of checks) console.log(`${c.ok ? 'PASS' : 'FAIL'}  ${c.name}${c.detail ? '  [' + c.detail + ']' : ''}`);
const failed = checks.filter((c) => !c.ok).length;
console.log(failed === 0 ? `\n全部通过（${checks.length} 项）` : `\n失败 ${failed} / ${checks.length}`);

chrome.kill('SIGKILL');
try { fs.rmSync(profile, { recursive: true, force: true }); } catch { /* noop */ }
setTimeout(() => process.exit(failed === 0 ? 0 : 1), 250);
