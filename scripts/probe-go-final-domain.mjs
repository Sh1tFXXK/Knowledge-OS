/**
 * Go 域「最终节点清单」重建 · 无头浏览器实测（验收脚本，入库）
 *
 * 用法：node scripts/probe-go-final-domain.mjs http://127.0.0.1:4192/
 *
 * 断言面（每条 = 一个可观察验收点）：
 *   ① 渲染 id 集合 === tree-data.json（零增零减）
 *   ② Go 子树 = 125 树节点（114 条目 + 10 分组 + go 根 + 回归的 泛型/版本策略）
 *   ②b/c/d 泛型挂在 类型参数 下、版本策略挂在 模块 下，复用既有 id 且无同内容双节点
 *   ③ 13 个顶层分组全部渲染（声明/类型/表达式/语句/函数/内建/错误/包/垃圾回收/逃逸分析/内存模型/标准库/工具链）
 *   ④ 8 个机制节点在树上，挂载位置与清单一致
 *   ⑤ 点选机制节点 → 右栏出现机制视图，且**不是**「当前知识不构成机制」
 *   ⑥ 负断言：25 个关键字**不在树**上（「关键字」分支已消失）
 *   ⑦ 关键字仍是搜索入口：走 /api/node 能按 id 取到空壳卡
 *   ⑧ 零 console / pageerror
 *   ⑨ 刷新后复测 ①③④⑤
 *
 * ⚠️ 量具铁律（沿用 probe-go-domain-split-fusion 的教训）：目标节点一律由
 *    「API 树内 Go 子树的 name→treeId 映射」定位，禁止全页按 .tree-node-label
 *    文本匹配 —— 全库存在跨域同名节点（Go「数组」↔ Java「数组」等）。
 */
const BASE = process.argv[2] ?? 'http://127.0.0.1:4192/';
const CDP_PORT = Number(process.env.CDP_PORT ?? 9373);
const CHROME = (process.env.LOCALAPPDATA ?? 'C:/Users/Administrator/AppData/Local') +
  '/ms-playwright/chromium-1187/chrome-win/chrome.exe';

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const GO_ROOT = 'tree_1786618025853_3qn55e';

/** 清单里的 13 个顶层分组 */
const TOP_GROUPS = ['声明', '类型', '表达式', '语句', '函数', '内建', '错误', '包',
  '垃圾回收', '逃逸分析', '内存模型', '标准库', '工具链'];
/** 清单里的 8 个机制节点 → 期望父节点 */
const MECHANISMS = {
  '切片扩容': '切片', 'channel 收发': 'channel', 'defer 执行': 'defer',
  'GMP 调度': 'go', 'Mutex 加锁': 'sync', '垃圾回收': 'go', '逃逸分析': 'go', '内存模型': 'go',
};
const KEYWORD_IDS = ['chan', 'go', 'select', 'defer', 'func', 'struct', 'interface', 'map', 'var',
  'const', 'type', 'range', 'return', 'if', 'for', 'switch', 'case', 'default', 'else', 'break',
  'continue', 'fallthrough', 'goto', 'import', 'package'].map((k) => 'k_go_keyword_' + k);

const R = [];
const a = (ok, desc, detail = '') => { R.push({ ok, desc, detail }); console.log('  ' + (ok ? '✅' : '⛔') + ' ' + desc + (ok || !detail ? '' : ' ← ' + detail)); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let chrome, ws, msgId = 0;
const pending = new Map();
const consoleErrors = [];
function send(method, params = {}) {
  const id = ++msgId;
  ws.send(JSON.stringify({ id, method, params }));
  return new Promise((res, rej) => { pending.set(id, { res, rej }); setTimeout(() => { if (pending.has(id)) { pending.delete(id); rej(new Error('CDP timeout: ' + method)); } }, 60000); });
}
async function evaluate(expr) {
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error('eval: ' + JSON.stringify(r.exceptionDetails).slice(0, 300));
  return r.result?.value;
}

async function main() {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'ko-gofd-prof-'));
  chrome = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-gpu',
    `--remote-debugging-port=${CDP_PORT}`, `--user-data-dir=${profile}`,
    '--window-size=1600,1000', 'about:blank'], { stdio: 'ignore' });
  let target = null;
  for (let i = 0; i < 60 && !target; i++) { await sleep(400); try { target = (await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`)).json()).find((t) => t.type === 'page'); } catch {} }
  if (!target) throw new Error('未找到 page target');
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result); }
    if (m.method === 'Runtime.consoleAPICalled' && m.params?.type === 'error') {
      consoleErrors.push(m.params.args?.map((x) => x.value ?? x.description ?? '').join(' ').slice(0, 200));
    }
    if (m.method === 'Runtime.exceptionThrown') {
      consoleErrors.push('exception: ' + (m.params?.exceptionDetails?.exception?.description ?? '').slice(0, 200));
    }
  };
  await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable');
  await send('Network.setBlockedURLs', { urls: ['*fonts.googleapis.com*', '*fonts.gstatic.com*'] });
  await send('Page.navigate', { url: BASE }); await sleep(4500);

  const apiTree = await evaluate(`fetch('/api/data?file=tree-data.json').then(r=>r.json())`);
  const expectIds = [];
  (function walk(n) { expectIds.push(n.id); (n.children ?? []).forEach(walk); })(apiTree);

  const findById = (n, id) => {
    if (n.id === id) return n;
    for (const c of n.children ?? []) { const r = findById(c, id); if (r) return r; }
    return null;
  };
  const goRoot = findById(apiTree, GO_ROOT);
  if (!goRoot) throw new Error('API 树里找不到 Go 子树 ' + GO_ROOT);
  // 量具铁律：由「API 树内 Go 子树」建立 name→treeId 映射，不做全页文本匹配
  const goNodes = [];
  (function x(y, parentName) {
    goNodes.push({ id: y.id, name: y.name, nodeRef: y.nodeRef, parent: parentName });
    (y.children ?? []).forEach((c) => x(c, y.name));
  })(goRoot, null);
  const goNameToId = new Map(goNodes.map((n) => [n.name, n.id]));
  // 量具：name→treeId 映射必须在**后代**里无歧义。
  // Go 根节点本身就叫 "go"，而 语句 下也有一个 "go" 语句节点 —— 这是语言的自然结果，
  // 不是缺陷，所以重名检查只看根的后代。
  const dupInDescendants = [...goNameToId.keys()].filter(
    (k) => goNodes.filter((n) => n.name === k && n.parent !== null).length > 1);

  const goIdSet = new Set(goNodes.map((n) => n.id));
  const NEUTRAL_ID = expectIds.find((id) => !goIdSet.has(id));

  const expandAll = async () => { for (let k = 0; k < 40; k++) { const n = await evaluate(`(()=>{const els=[...document.querySelectorAll('.tree-node-icon[aria-expanded="false"]')];els.forEach(e=>e.dispatchEvent(new MouseEvent('click',{bubbles:true})));return els.length})()`); await sleep(n > 0 ? 350 : 0); if (n === 0) break; } };
  const rowState = () => evaluate(`(()=>{const rows=[...document.querySelectorAll('[data-tree-node-id]')];return {n:rows.length, ids:rows.map(r=>r.getAttribute('data-tree-node-id'))}})()`);
  const selectRow = async (treeId, neutral) => {
    const pre = await evaluate(`(()=>{const row=[...document.querySelectorAll('[data-tree-node-id]')].find(r=>r.getAttribute('data-tree-node-id')===${JSON.stringify(treeId)});return row?row.classList.contains('active'):null})()`);
    if (pre === null) return { clicked: false, active: false, cardText: '' };
    if (pre && neutral) {
      await evaluate(`(()=>{const n=[...document.querySelectorAll('[data-tree-node-id]')].find(r=>r.getAttribute('data-tree-node-id')===${JSON.stringify(neutral)});if(n)n.dispatchEvent(new MouseEvent('click',{bubbles:true}))})()`);
      await sleep(800);
    }
    await evaluate(`(()=>{const r=[...document.querySelectorAll('[data-tree-node-id]')].find(r=>r.getAttribute('data-tree-node-id')===${JSON.stringify(treeId)});if(r)r.dispatchEvent(new MouseEvent('click',{bubbles:true}))})()`);
    // ⚠️ 不能只 sleep 固定时长后读一次：机制视图首次渲染要现算投影（冷缓存），
    //    固定 1400ms 会偶发读到空卡 len=0 —— 那是量具的时序抖动，不是数据缺陷。
    //    改成轮询「右栏出现非空文本」，上限 6s。
    let cardText = '';
    for (let i = 0; i < 20; i += 1) {
      await sleep(300);
      cardText = await evaluate(`(()=>{const c=document.querySelector('.explanation-card');return c?c.innerText:''})()`);
      if (cardText.length > 0) break;
    }
    // ⚠️ 必须读 .explanation-card，不能用 body.innerText.slice()
    const active = await evaluate(`(()=>{const r=[...document.querySelectorAll('[data-tree-node-id]')].find(r=>r.getAttribute('data-tree-node-id')===${JSON.stringify(treeId)});return r?r.classList.contains('active'):false})()`);
    return { clicked: true, active, cardText };
  };

  const runAssertions = async (tag) => {
    for (let i = 0; i < 40; i++) { const s = await rowState(); if (s.n > 0) break; await sleep(500); }
    await expandAll();
    const st = await rowState();
    const domSet = new Set(st.ids), expSet = new Set(expectIds);
    const missing = expectIds.filter((id) => !domSet.has(id)).length;
    const extra = st.ids.filter((id) => !expSet.has(id)).length;
    a(missing === 0 && extra === 0,
      `${tag}① 渲染 id 集合 === tree-data.json（${expectIds.length} 项，零增零减）`,
      `missing=${missing} extra=${extra}`);
    // 125 = 清单 114 条目 + 10 分组 + go 根 = 124，再加回归上树的 泛型 / 版本策略
    a(goNodes.length === 125, `${tag}② Go 子树 = 125 树节点`, String(goNodes.length));
    // 回归节点必须挂在指定位置（且复用既有 id，不得产生同内容双节点）
    const generic = goNodes.find((n) => n.name === '泛型');
    const versioning = goNodes.find((n) => n.name === '版本策略');
    a(generic?.parent === '类型参数' && generic.nodeRef === 'k_go_generic',
      `${tag}②b 泛型挂在 类型参数 下且复用既有 id`, `${generic?.parent ?? '未挂树'}/${generic?.nodeRef ?? '-'}`);
    a(versioning?.parent === '模块' && versioning.nodeRef === 'k_go_versioning',
      `${tag}②c 版本策略挂在 模块 下且复用既有 id`, `${versioning?.parent ?? '未挂树'}/${versioning?.nodeRef ?? '-'}`);
    const dupGenerics = await evaluate(`fetch('/api/data?file=node-pool.json').then(r=>r.json()).then(p=>({a:!!p['k_go_泛型'],b:!!p['k_go_版本策略']}))`);
    a(!dupGenerics.a && !dupGenerics.b, `${tag}②d 无「同内容双节点」副本`, JSON.stringify(dupGenerics));

    const missingGroups = TOP_GROUPS.filter((g) => !goNameToId.has(g));
    a(missingGroups.length === 0, `${tag}③ 13 个顶层分组齐全`, missingGroups.join(','));
    const mechMissing = Object.keys(MECHANISMS).filter((m) => !goNameToId.has(m));
    a(mechMissing.length === 0, `${tag}④ 8 个机制节点在树上`, mechMissing.join(','));
    const mountBad = Object.entries(MECHANISMS).filter(([m, parent]) => goNodes.find((n) => n.name === m)?.parent !== parent);
    a(mountBad.length === 0, `${tag}④b 机制挂载位置与清单一致`, mountBad.map(([m, p]) => `${m}≠${p}`).join(','));
    let mechOk = 0; const mechBad = [];
    for (const m of Object.keys(MECHANISMS)) {
      const s = await selectRow(goNameToId.get(m), NEUTRAL_ID);
      const emptyState = s.cardText.includes('当前知识不构成机制') || s.cardText.includes('无内容');
      if (s.active && s.cardText.length > 20 && !emptyState) mechOk++;
      else mechBad.push(`${m}(len=${s.cardText.length}${emptyState ? ',空态' : ''})`);
    }
    a(mechOk === 8, `${tag}⑤ 8 个机制点选后有机制视图（非空态）`, `${mechOk}/8 ` + mechBad.join(' '));
    const kwBranch = goNodes.find((n) => n.name === '关键字');
    a(!kwBranch, `${tag}⑥ 负断言：「关键字」分支已不在树上`, kwBranch ? kwBranch.id : '');
  };

  console.log('\n── 首次加载 ──');
  await runAssertions('');
  a(consoleErrors.length === 0, '⑧ 零 console / pageerror', consoleErrors.slice(0, 3).join(' | '));

  // ⑦ 关键字仍是搜索入口：按 id 取回，且必须是空壳
  const kwRes = await evaluate(`Promise.all(${JSON.stringify(KEYWORD_IDS)}.map(id=>fetch('/api/node?id='+encodeURIComponent(id)).then(r=>r.ok?r.json():null).catch(()=>null)))`);
  const kwOk = kwRes.filter((n) => n && typeof n === 'object').length;
  const kwNonEmpty = kwRes.filter((n) => n && (((n.card?.rootContent ?? '').trim().length > 0) || ((n.card?.tabs ?? []).length > 0)));
  a(kwOk === 25, '⑦ 25 个关键字可按 id 取回（搜索入口）', `${kwOk}/25`);
  a(kwNonEmpty.length === 0, '⑦b 关键字全部为空壳（rootContent 空、tabs 空）', kwNonEmpty.map((n) => n.id).join(','));

  console.log('\n── 刷新后复测 ──');
  consoleErrors.length = 0;
  await send('Page.navigate', { url: BASE }); await sleep(4500);
  await runAssertions('⑨');
  a(consoleErrors.length === 0, '⑨b 刷新后仍零 console / pageerror', consoleErrors.slice(0, 3).join(' | '));

  const failed = R.filter((x) => !x.ok);
  console.log(`\n${R.length - failed.length}/${R.length} 通过`);
  if (failed.length) { console.log('失败项：'); failed.forEach((f) => console.log('  ⛔ ' + f.desc + (f.detail ? ' ← ' + f.detail : ''))); }
  a(dupInDescendants.length === 0, '量具：Go 子树后代内 name 无重名（映射无歧义）', dupInDescendants.join(','));
  chrome.kill();
  // 用 exitCode 而不是 process.exit()：后者在输出被重定向（管道/文件）时会截断
  // 尚未 flush 的 stdout，导致"跑完了却一行日志都没有"。
  process.exitCode = failed.length ? 1 : 0;
}

main().catch((e) => { console.error('probe 异常：', e); try { chrome?.kill(); } catch {} process.exitCode = 2; });

