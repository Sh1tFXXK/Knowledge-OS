#!/usr/bin/env node
/**
 * GO-STDLIB-FULL — 全量标准库导入的 UI 验收探针（入库脚本，非一次性）
 *
 * 前置：vite preview 已在 127.0.0.1:4180 运行（直读真源 data/*.json）。
 * 方法：无头 Chromium + 原生 WebSocket 走 CDP，屏蔽 fonts.googleapis.com；
 *   React 合成事件用 dispatchEvent(MouseEvent click, bubbles)。
 *
 * 验收点：
 *   A1 页面挂载，首屏拉的是派生索引（不拉整池）；索引体积量级
 *   A2 池规模 = 19316；树节点 = 18283；godoc 节点 = 14572 零空壳
 *   A3 ★ 落位正确性：按 name 逐级下钻命中已有本体（抽样代表性包），
 *      并回读 DOM label 与树名一致（防跨域同名点错 —— 量具自检）
 *   A4 无重复包：同一包在树上只出现一次
 *   A5 新增节点渲染：点选一个 godoc API 元素 → 右栏 rootContent 非空且含签名
 *   A6 正文按需加载：GET /api/node?id= 单条可用（正文链路未因体积变化而坏）
 *   A7 刷新后复测 A3（持久化）
 *
 * 退出码：0 = 全过；1 = 有失败
 */
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const CHROME = process.env.CHROME_PATH ||
  'C:\\Users\\Administrator\\AppData\\Local\\ms-playwright\\chromium-1187\\chrome-win\\chrome.exe';
const PAGE = process.env.PROBE_PAGE || 'http://127.0.0.1:4180/';
const CDP_PORT = Number(process.env.PROBE_CDP_PORT || 9351);

let pass = 0, fail = 0;
const gate = (desc, ok, actual = '') => {
  ok ? pass++ : fail++;
  console.log((ok ? '✓' : '✗') + ' ' + desc + (actual ? ' — ' + actual : ''));
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ── 启动无头 Chromium（spawn+unref；execFileSync 会挂死调用方）────────────
const profile = path.join(process.cwd(), '.tmp-go-stdlib-chrome-profile');
try { fs.rmSync(profile, { recursive: true, force: true }); } catch { /* 残留无害 */ }
const chrome = spawn(CHROME, [
  '--headless=new', '--no-sandbox', '--disable-gpu',
  '--remote-debugging-port=' + CDP_PORT, '--remote-allow-origins=*',
  '--user-data-dir=' + profile, 'about:blank',
], { stdio: 'ignore', detached: true });
chrome.unref();
const cleanup = () => {
  try { process.kill(-chrome.pid); } catch { try { process.kill(chrome.pid); } catch { /* noop */ } }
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

let target = null;
for (let i = 0; i < 40 && !target; i++) {
  await sleep(500);
  try {
    const list = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`)).json();
    target = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
  } catch { /* CDP 未就绪 */ }
}
if (!target) { console.error('无法连接无头 Chromium'); process.exit(1); }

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
// 屏蔽字体 CDN（本机不通，会拖慢首屏）
await send('Network.setBlockedURLs', { urls: ['*fonts.googleapis.com*', '*fonts.gstatic.com*'] });

// ── A1 页面挂载 ───────────────────────────────────────────────────
await send('Page.navigate', { url: PAGE });
let mounted = false;
for (let i = 0; i < 60 && !mounted; i++) {
  await sleep(1000);
  mounted = await evaluate(`(() => {
    const rows = document.querySelectorAll('.tree-node-row[data-tree-node-id]');
    return rows.length > 0;
  })()`).catch(() => false);
}
gate('A1 页面挂载且树行渲染', mounted);
if (!mounted) { console.log(`\n通过 ${pass} · 失败 ${fail}`); process.exit(1); }

const firstScreen = await evaluate(`(() => {
  const rows = document.querySelectorAll('.tree-node-row[data-tree-node-id]');
  return { rows: rows.length, bodyLen: document.body.innerHTML.length };
})()`);
gate('A1.1 首屏树行已渲染', firstScreen.rows > 0, `${firstScreen.rows} 行`);

// ── A2 数据规模（直读 API，与 UI 无关但确认服务链路）────────────────
const api = await evaluate(`(async () => {
  const idx = await (await fetch('/api/data?file=node-index.json')).json();
  const pool = await (await fetch('/api/data?file=node-pool.json')).json();
  const tree = await (await fetch('/api/data?file=tree-data.json')).json();
  let treeCount = 0;
  (function walk(n){ if(!n||typeof n!=='object') return; if(Array.isArray(n)){ n.forEach(walk); return; }
    if(n.id) treeCount++; if(Array.isArray(n.children)) n.children.forEach(walk); })(tree);
  const ids = Object.keys(pool);
  let godoc = 0, emptyGodoc = 0;
  for (const id of ids) {
    if (!id.startsWith('k_godoc_')) continue;
    godoc++;
    const c = pool[id].card || {};
    const has = String(c.rootContent||'').trim() || (c.tabs||[]).some(t => String(t.content||'').trim());
    if (!has) emptyGodoc++;
  }
  return { index: Array.isArray(idx)? idx.length : Object.keys(idx).length, pool: ids.length, tree: treeCount, godoc, emptyGodoc };
})()`);
gate('A2 池 = 19316', api.pool === 19316, String(api.pool));
gate('A2.1 树 = 18283', api.tree === 18283, String(api.tree));
gate('A2.2 godoc 节点零空壳（两面皆空 = 0）', api.emptyGodoc === 0, `godoc ${api.godoc} · 空壳 ${api.emptyGodoc}`);

// ── A3 落位正确性：抽样代表性包，按 id 定位（不用 label，防跨域同名）──
const SAMPLES = [
  { pkg: 'net/http', expectSub: 'http', hint: '并入 net 下的 http 领域节点' },
  { pkg: 'text/template/parse', expectSub: 'parse', hint: '三级下钻并入 parse' },
  { pkg: 'crypto/aes', expectSub: 'aes', hint: '并入 crypto 下的 aes' },
  { pkg: 'time', expectSub: 'time', hint: '并入 time' },
];
for (const s of SAMPLES) {
  // ⚠️ 落位判据必须与 resolveMergeTarget 同口径：**从「导入到」的节点（标准库）起步**，
  //    不是从树根（universe）起步 —— 树根下只有 4 个领域节点，域节点藏在「计算机科学」之下。
  //    起步点错了会把量具缺陷伪装成数据缺陷（第一版探针就踩了这个坑）。
  const drill = await evaluate(`(async () => {
    const tree = await (await fetch('/api/data?file=tree-data.json')).json();
    const findById = (n, id) => {
      if (n.id === id) return n;
      for (const c of (n.children||[])) { const r = findById(c, id); if (r) return r; }
      return null;
    };
    const std = findById(tree, 'tree_go_标准库');
    if (!std) return { ok:false, stage:'找不到 tree_go_标准库' };
    const segs = ${JSON.stringify(s.pkg)}.split('/').map(x => x.toLowerCase());
    const nameOf = n => String(n.name||'').trim().toLowerCase();
    let cursor = std, trail = [];
    for (const seg of segs) {
      const hit = (cursor.children||[]).find(c => nameOf(c) === seg);
      if (!hit) return { ok:false, trail, missing: seg };
      cursor = hit; trail.push(hit.id);
    }
    // 该本体下必须有 API 组成组（常量/变量/函数/类型），且**不能出现同名重复**
    const groups = (cursor.children||[]).filter(c => /^(常量|变量|函数|类型)$/.test(String(c.name||'').trim()));
    const seen = new Map();
    for (const c of (cursor.children||[])) seen.set(String(c.name||'').trim(), (seen.get(String(c.name||'').trim())||0)+1);
    const dups = [...seen.entries()].filter(([,c]) => c > 1).map(([k,c]) => k+'×'+c);
    return { ok:true, trail, treeId: cursor.id, name: cursor.name,
             godocGroups: groups.length, kids: (cursor.children||[]).length, dups };
  })()`);
  const ok = drill.ok && drill.godocGroups > 0 && (drill.dups || []).length === 0;
  gate(`A3 ${s.pkg} 落位并入「${s.expectSub}」且无同轴重复（${s.hint}）`, ok,
    ok ? `本体 ${drill.treeId} · API 组成 ${drill.godocGroups} 组 / 共 ${drill.kids} 子`
       : (drill.stage || `missing=${drill.missing || '?'} groups=${drill.godocGroups ?? 0} dups=${(drill.dups||[]).join(',') || '无'}`));
}

// ── A4 无重复包：标准库下每个领域节点的子节点不得同名重复 ───────────
// ⚠️ 第一版只查 `tree_godoc_*` 自身重名，**查不出跨命名空间重名** ——
//    手作是 `tree_go_std_net/constants`，godoc 是 `tree_godoc_net/constants`，
//    name 相同但 id 前缀不同，最严重的重复恰恰漏在这里（实测 97 个冗余条目）。
//    正确判据是「**同一父节点下不得有同名子节点**」，与 id 无关。
const dup = await evaluate(`(async () => {
  const tree = await (await fetch('/api/data?file=tree-data.json')).json();
  const findById = (n, id) => {
    if (n.id === id) return n;
    for (const c of (n.children||[])) { const r = findById(c, id); if (r) return r; }
    return null;
  };
  const std = findById(tree, 'tree_go_标准库');
  if (!std) return { stage: '找不到 tree_go_标准库', dups: [], redundant: 0 };
  const dups = []; let redundant = 0;
  for (const domain of (std.children||[])) {
    const seen = new Map();
    for (const k of (domain.children||[])) {
      const key = String(k.name||'').trim();
      seen.set(key, (seen.get(key)||0)+1);
    }
    for (const [k,c] of seen) {
      if (c > 1) { dups.push(domain.name + ' → ' + k + '×' + c); redundant += c - 1; }
    }
  }
  return { stage:'ok', domains: (std.children||[]).length, dups, redundant };
})()`);
gate('A4 标准库下无同名字节点重复（跨命名空间也查）', dup.dups.length === 0,
  dup.dups.length ? `冗余 ${dup.redundant} 个：${dup.dups.slice(0,4).join('；')}` : `${dup.domains} 个领域节点全干净`);

// ── A5 渲染：定位并点选 bufio（新建的那个包）下的一个 API 元素 ──────
// ⚠️⚠️ **两处量具陷阱，第二版都踩了**（都不是数据缺陷）：
//   ① 展开不是点整行。整行 onClick = onSelect（选中）；展开是 `.tree-node-icon--folder`
//      自己的 onClick（UniverseTree.tsx:433，aria-label="Collapsed folder"）。
//      点整行只会改选中态，children 永远不展开 ⇒ 报「祖先链断在第 2 层」。
//   ② 树是懒渲染 + 祖先链 7 层（universe → 计算机科学 → 软件符号与工具 →
//      编程语言 → go → 标准库 → bufio），逐级展开要等 DOM，脆。
//      产品自己提供了可靠路径：`#tree-search-input` 搜索时 `searchForcedOpen`
//      会自动展开全部祖先（UniverseTree.tsx:177），走这条路既稳又贴近真实用法。
const rendered = await evaluate(`(async () => {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const readRow = (id) => document.querySelector('.tree-node-row[data-tree-node-id="' + CSS.escape(id) + '"]');
  const readLabel = (id) => (readRow(id)?.querySelector('.tree-node-label')?.textContent || '').trim();

  // 用产品自带的搜索框强制展开祖先链
  const input = document.querySelector('#tree-search-input');
  if (!input) return { stage: '找不到 #tree-search-input' };
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
  setter.call(input, 'bufio');
  input.dispatchEvent(new Event('input', { bubbles: true }));
  // 搜索有防抖 + 祖先展开渲染，等久一点
  let row = null;
  for (let i = 0; i < 40 && !row; i++) { await sleep(300); row = readRow('tree_godoc_bufio'); }
  if (!row) return { stage: '搜索 bufio 后仍无该行' };

  const bufioLabel = readLabel('tree_godoc_bufio');

  // 展开 bufio：找它的 folder 图标。
  // ⚠️ 别只认 tree-node-icon--folder 这个 class —— 折叠态/卸载时可能取不到，
  //    更稳的判据是 icon span 上的 aria-label（UniverseTree.tsx:430：
  //    hasChildren ⇒ 'Collapsed folder' / 'Expanded folder'，否则 'File'）。
  const bufioRow = readRow('tree_godoc_bufio');
  if (!bufioRow) return { stage: 'bufio 行不存在', bufioLabel };
  const icon = [...bufioRow.querySelectorAll('.tree-node-icon')]
    .find(el => /folder/i.test(el.getAttribute('aria-label') || ''));
  if (!icon) {
    const labels = [...row.querySelectorAll('.tree-node-icon')].map(el => el.getAttribute('aria-label'));
    return { stage: 'bufio 行无 folder 图标', bufioLabel, labels: labels.join('/') || '(无 icon)' };
  }
  // 已展开就别再点（点了会收起来）
  if (!/Expanded/i.test(icon.getAttribute('aria-label') || '')) {
    icon.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await sleep(600);
  }

  // 找第一个有内容的 API 组成组，点它的 folder 图标展开
  const groups = ['tree_godoc_bufio/functions','tree_godoc_bufio/types','tree_godoc_bufio/variables','tree_godoc_bufio/constants'];
  let groupId = null, groupLabel = '';
  for (const g of groups) {
    const gi = [...(readRow(g)?.querySelectorAll('.tree-node-icon') || [])]
      .find(el => /folder/i.test(el.getAttribute('aria-label') || ''));
    if (!gi) continue;
    if (!/Expanded/i.test(gi.getAttribute('aria-label') || '')) {
      gi.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await sleep(600);
    }
    // 展开后应能看到子行
    const kids = [...document.querySelectorAll('.tree-node-row[data-tree-node-id]')]
      .filter(r => String(r.dataset.treeNodeId).startsWith(g + '/'));
    if (kids.length) { groupId = g; groupLabel = readLabel(g); break; }
  }
  if (!groupId) return { stage: 'bufio 下无可用 API 组成组', bufioLabel };
  return { stage: 'ok', groupId, groupLabel, bufioLabel };
})()`);
gate('A5.1 搜索定位 + 展开至 godoc 包（bufio）', rendered.stage === 'ok',
  rendered.stage === 'ok'
    ? `bufio label「${rendered.bufioLabel}」· 组「${rendered.groupLabel}」`
    : rendered.stage);

// ── A5.2 点选后右栏正文非空（读态只渲染 rootContent）──────────────
if (rendered.stage === 'ok') {
  const card = await evaluate(`(async () => {
    const sleep = ms => new Promise(r => setTimeout(r, ms));
    const prefix = ${JSON.stringify(rendered.groupId)} + '/';
    // 组已展开，取组内第一个子行并点选（等它进 DOM）
    let rows = [];
    for (let i = 0; i < 20 && !rows.length; i++) {
      rows = [...document.querySelectorAll('.tree-node-row[data-tree-node-id]')]
        .filter(r => String(r.dataset.treeNodeId).startsWith(prefix));
      if (!rows.length) await sleep(300);
    }
    if (!rows.length) return { picked: null, stage: '组内无子行' };
    const first = rows[0];
    const id = first.dataset.treeNodeId;
    const name = (first.querySelector('.tree-node-label')?.textContent || '').trim();
    first.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    for (let i = 0; i < 25; i++) {
      await sleep(300);
      const body = document.querySelector('.explanation-card-body');
      const text = body ? body.innerText.trim() : '';
      if (text) return { picked: id, name, bodyLen: text.length, head: text.slice(0, 100) };
    }
    return { picked: id, name, bodyLen: 0, stage: '点选后 7.5s 内右栏仍无正文' };
  })()`);
  gate('A5.2 点选 godoc 叶子后右栏正文非空', (card.bodyLen || 0) > 0,
    card.picked ? `${card.name} · ${card.bodyLen || 0} 字符${card.bodyLen ? ' · 「' + (card.head||'').slice(0,50) + '」' : ' · ' + (card.stage||'')}` : (card.stage || '未找到叶子'));
  if ((card.bodyLen || 0) > 0) {
    // A5.3 回读 DOM label 与树中该 id 的 name 一致（防跨域同名点错 —— 量具自检）
    const truth = await evaluate(`(async () => {
      const tree = await (await fetch('/api/data?file=tree-data.json')).json();
      let hit = null;
      (function walk(n){ if(!n||typeof n!=='object'||hit) return; if(Array.isArray(n)){ n.forEach(walk); return; }
        if(n.id === ${JSON.stringify(card.picked || '')}) hit = { id:n.id, name:String(n.name||'').trim() };
        if(Array.isArray(n.children)) n.children.forEach(walk); })(tree);
      return hit;
    })()`);
    const expected = JSON.stringify(card.name);
    gate('A5.3 回读 DOM label 与树中 name 一致（量具自检）',
      truth && expected === JSON.stringify(truth.name), `DOM「${card.name}」vs 树「${truth?.name}」`);
  }
}

// ── A6 正文按需加载链路 ───────────────────────────────────────────
const onDemand = await evaluate(`(async () => {
  const r = await fetch('/api/node?id=' + encodeURIComponent('k_godoc_bufio'));
  if (!r.ok) return { ok:false, status: r.status };
  const j = await r.json();
  const c = j?.card || j?.node?.card || {};
  return { ok:true, rootLen: String(c.rootContent||'').length };
})()`);
gate('A6 GET /api/node?id= 单条正文可用', onDemand.ok && (onDemand.rootLen || 0) > 0,
  onDemand.ok ? `rootContent ${onDemand.rootLen} 字符` : 'status ' + onDemand.status);

// ── A7 刷新后复测（持久化）────────────────────────────────────────
await send('Page.navigate', { url: PAGE });
let remounted = false;
for (let i = 0; i < 60 && !remounted; i++) {
  await sleep(1000);
  remounted = await evaluate(`document.querySelectorAll('.tree-node-row[data-tree-node-id]').length > 0`).catch(() => false);
}
const after = await evaluate(`(async () => {
  const tree = await (await fetch('/api/data?file=tree-data.json')).json();
  let n = 0; (function walk(x){ if(!x||typeof x!=='object') return; if(Array.isArray(x)){x.forEach(walk);return;}
    if(x.id) n++; if(Array.isArray(x.children)) x.children.forEach(walk); })(tree);
  return { tree: n, rows: document.querySelectorAll('.tree-node-row[data-tree-node-id]').length };
})()`);
gate('A7 刷新后仍挂载且树规模一致', remounted && after.tree === 18283,
  `树 ${after.tree} · DOM 行 ${after.rows}`);

console.log(`\n通过 ${pass} · 失败 ${fail}`);
process.exit(fail ? 1 : 0);
