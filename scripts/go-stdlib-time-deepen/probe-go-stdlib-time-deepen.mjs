#!/usr/bin/env node
/**
 * GO-STDLIB-TIME-DEEPEN — UI 验收探针（入库脚本，非一次性）
 *
 * 前置：vite preview 已在 127.0.0.1:4192 运行（KNOWLEDGE_OS_DATA_DIR 指临时副本）。
 * 方法：无头 Chromium + 原生 WebSocket 走 CDP（Page.navigate / Runtime.evaluate），
 *   屏蔽 fonts.googleapis.com；React 合成事件用 dispatchEvent(MouseEvent click, bubbles)。
 *
 * 验收点（对应批次 todolist）：
 *   A1 页面挂载，树行渲染存在，/api/data 树节点总数 = 3499（池 4321 另查）
 *   A2 沿祖先链展开至 tree_go_time：直接子行 id 序 = 六概念 + tzdata 最后
 *   A3 点选 Duration → 右栏 .explanation-card-body 含「290 年」「纳秒」
 *   A4 六张新卡逐一点选：rootContent 各含关键句（Time→纳秒精度 / Timer→NewTimer /
 *      Location→夏令时 / Format→1136239445 / 单调时钟→墙上时钟）
 *   A5 点选 time 父节点 → 卡含指向句 outputs/go-time-doc.zh.md
 *   A6 点选后回读 DOM label 与树名一致（防跨域同名点错——量具自检）
 *   A7 刷新后复测 A2 + Duration 卡（持久化）
 * 退出码：0 = 全过；1 = 有失败
 */
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const CHROME = process.env.CHROME_PATH ||
  'C:\\Users\\Administrator\\AppData\\Local\\ms-playwright\\chromium-1187\\chrome-win\\chrome.exe';
const PAGE = 'http://127.0.0.1:4192/';
const CDP_PORT = 9343;

const SLUGS = ['duration', 'time', 'timer', 'location', 'layout', 'monotonic'];
const treeId = (s) => 'tree_go_std_time/' + s;
const NAMES = { duration: 'Duration', time: 'Time', timer: 'Timer 与 Ticker', location: 'Location 时区', layout: 'Format 与 Parse', monotonic: '单调时钟' };
const PHRASES = {
  duration: ['290 年', '纳秒'],
  time: ['纳秒精度', 'IsZero'],
  timer: ['NewTimer', '滴答'],
  location: ['夏令时', '时区'],
  layout: ['1136239445', '参考时间'], // ⚠️ 读态只渲染 rootContent：RFC3339 在 tab 里，不能当读态判据
  monotonic: ['墙上时钟', '单调时钟'],
};

let pass = 0, fail = 0;
const gate = (desc, ok, actual = '') => {
  ok ? pass++ : fail++;
  console.log((ok ? '✓' : '✗') + ' ' + desc + (actual ? ' — ' + actual : ''));
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ── 启动无头 Chromium（spawn+unref；execFileSync 会挂死调用方）────────────
const profile = path.join(process.cwd(), '.tmp-time-deepen-chrome-profile');
fs.rmSync(profile, { recursive: true, force: true });
const chrome = spawn(CHROME, [
  '--headless=new', '--no-sandbox', '--disable-gpu',
  '--remote-debugging-port=' + CDP_PORT, '--remote-allow-origins=*',
  '--user-data-dir=' + profile, 'about:blank',
], { stdio: 'ignore', detached: true });
chrome.unref();
const cleanup = () => {
  try { process.kill(-chrome.pid); } catch { try { process.kill(chrome.pid); } catch { /* noop */ } }
  // ⚠️ profile 可能被 chrome 进程残留句柄锁住，且宿主的 safe-delete 垫片会把 rmSync
  //    路由到回收站（锁文件下 trash 会抛）。等一拍 + 重试 + 吞错（.tmp 目录残留无害）。
  setTimeout(() => {
    for (let i = 0; i < 3; i++) {
      try { fs.rmSync(profile, { recursive: true, force: true }); break; }
      catch { try { execFileSync('cmd', ['/c', 'rmdir', '/s', '/q', profile], { stdio: 'ignore' }); break; } catch { /* 残留可手动删 */ } }
    }
  }, 800);
};
process.on('exit', cleanup);

// ── CDP 最小客户端 ──────────────────────────────────────────────────
let ws, msgId = 0;
const pending = new Map();
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const id = ++msgId;
  pending.set(id, { resolve, reject });
  ws.send(JSON.stringify({ id, method, params }));
});
const evaluate = async (expr) => {
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error('页面内异常: ' + JSON.stringify(r.exceptionDetails).slice(0, 300));
  return r.result?.value;
};

// 等待 CDP 起来
let target = null;
for (let i = 0; i < 40 && !target; i++) {
  await sleep(500);
  try {
    const list = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`)).json();
    target = list.find((t) => t.type === 'page');
  } catch { /* 未就绪 */ }
}
if (!target) { console.error('⛔ CDP 起不来'); cleanup(); process.exit(1); }

ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
ws.onmessage = (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id).resolve(m.result); pending.delete(m.id); }
};
await send('Page.enable');
await send('Network.enable');
await send('Network.setBlockedURLs', { urls: ['*fonts.googleapis.com*', '*fonts.gstatic.com*'] });

// ── 数据面预期（从 preview 的 /api/data 取，路由口径 ?file=<含.json>）──────
const apiJson = async (file) => (await (await fetch('http://127.0.0.1:4192/api/data?file=' + encodeURIComponent(file))).json());
const treeData = await apiJson('tree-data.json');
const poolData = await apiJson('node-pool.json');
const walkAll = (n, out, parent) => { out.push({ n, parent }); (n.children || []).forEach((c) => walkAll(c, out, n)); return out; };
const allEntries = walkAll(treeData, [], null);
gate('A1a /api/data 树节点总数 = 3499', allEntries.length === 3499, String(allEntries.length));
gate('A1b /api/data 池实体总数 = 4321', Object.keys(poolData).length === 4321, String(Object.keys(poolData).length));

// 祖先链（从根到 tree_go_time，不含自身）
const timeEntry = allEntries.find((e) => e.n.id === 'tree_go_time');
const ancestors = [];
for (let p = timeEntry.parent; p; p = (allEntries.find((e) => e.n === p) || {}).parent) ancestors.unshift(p.id);
console.log('  祖先链: ' + ancestors.join(' → ') + ' → tree_go_time');

// ── 打开页面 ──────────────────────────────────────────────────────
await send('Page.navigate', { url: PAGE });
await sleep(4000);
await evaluate(`window.confirm = () => true; 'ok'`);
const rowCount = await evaluate(`document.querySelectorAll('[data-tree-node-id]').length`);
gate('A1c 页面挂载，树行已渲染', rowCount > 0, rowCount + ' 行（折叠态）');

// ── 工具：展开祖先链（点文件夹图标）+ 行定位 + 点选 ─────────────────────
const expandChain = async () => {
  for (const aid of [...ancestors, 'tree_go_time']) {
    const r = await evaluate(`(() => {
      const row = document.querySelector('[data-tree-node-id="' + ${JSON.stringify(aid)} + '"]');
      if (!row) return 'missing';
      const icon = row.querySelector('.tree-node-icon--folder');
      if (!icon) return 'no-folder';
      if (icon.getAttribute('aria-expanded') === 'true') return 'already';
      icon.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      return 'clicked';
    })()`);
    if (r === 'missing') return '祖先行未渲染: ' + aid;
    await sleep(600);
  }
  return 'ok';
};
const clickRow = (tid) => evaluate(`(() => {
  const row = document.querySelector('[data-tree-node-id="' + ${JSON.stringify(tid)} + '"]');
  if (!row) return 'missing';
  row.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  return row.querySelector('.tree-node-label')?.textContent ?? 'no-label';
})()`);
const cardText = () => evaluate(`document.querySelector('.explanation-card-body')?.textContent ?? ''`);
const childIdsOf = (pid) => evaluate(`(() => {
  const node = document.querySelector('[data-tree-node-id="' + ${JSON.stringify(pid)} + '"]')?.closest('.tree-node');
  const box = node?.querySelector(':scope > .tree-node-children');
  return box ? Array.from(box.querySelectorAll(':scope > .tree-node > .tree-node-row')).map((r) => r.getAttribute('data-tree-node-id')) : [];
})()`);

// ── A2 展开并断言子序 ──────────────────────────────────────────────
const exp = await expandChain();
gate('A2a 祖先链 + tree_go_time 展开', exp === 'ok', exp);
const got = await childIdsOf('tree_go_time');
const want = [...SLUGS.map(treeId), 'tree_go_std_time/tzdata'];
gate('A2b tree_go_time 直接子行 id 序 = 六概念 + tzdata 最后', JSON.stringify(got) === JSON.stringify(want), got.join(','));

// ── A3/A4 点选六卡断言正文 ─────────────────────────────────────────
for (const s of SLUGS) {
  const label = await clickRow(treeId(s));
  await sleep(700);
  gate('A6 ' + s + ' 点选回读 DOM label === 树名（防跨域同名点错）', label === NAMES[s], String(label));
  const txt = await cardText();
  gate((s === 'duration' ? 'A3' : 'A4') + ' ' + NAMES[s] + ' 卡正文含关键句',
    PHRASES[s].every((p) => txt.includes(p)), txt.length + ' 字');
}

// ── A5 父卡指向句 ─────────────────────────────────────────────────
const labelP = await clickRow('tree_go_time');
await sleep(700);
const txtP = await cardText();
gate('A5 time 父卡含指向句 outputs/go-time-doc.zh.md', txtP.includes('outputs/go-time-doc.zh.md') && labelP === 'time');

// ── A7 刷新复测（持久化）──────────────────────────────────────────
await send('Page.navigate', { url: PAGE });
await sleep(4000);
await evaluate(`window.confirm = () => true; 'ok'`);
const exp2 = await expandChain();
gate('A7a 刷新后重新展开', exp2 === 'ok', exp2);
const got2 = await childIdsOf('tree_go_time');
gate('A7b 刷新后子序一致', JSON.stringify(got2) === JSON.stringify(want));
const label2 = await clickRow(treeId('duration'));
await sleep(700);
const txt2 = await cardText();
gate('A7c 刷新后 Duration 卡正文仍在', PHRASES.duration.every((p) => txt2.includes(p)) && label2 === 'Duration');

console.log('\n════ ' + (fail === 0 ? '全部通过 ' + pass + '/' + pass : '通过 ' + pass + ' · 失败 ' + fail) + ' ════');
ws.close();
cleanup();
setTimeout(() => process.exit(fail === 0 ? 0 : 1), 1200);
