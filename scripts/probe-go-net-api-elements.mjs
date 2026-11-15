/**
 * GO-NET-API-ELEMENTS 验收探针 —— net@go1.27.1 的四层目录是否真的落在目录树上。
 *
 * 断言（DOM 实测，不看落盘脚本的任何产物）：
 *   1. tree_go_net 的直接子节点分成**两个分组块**：先「API 组成」（常量/变量/函数/类型），
 *      后「子包」（7 个官方子包），两块各自的成员 id 序列与数据一致；
 *   2. 每个类别节点下渲染的元素 id 序列 === 从官方抽取件**独立重算**的 id 序列
 *      （常量 2 / 变量 13 / 函数 39 / 类型 36，零漏零多、顺序一致）；
 *   3. 36 个类型节点下各自渲染的成员 id 序列 === 抽取件重算（6 取值常量 + 6 构造函数
 *      + 182 方法，零漏零多、顺序一致）；
 *   4. 点选元素/成员叶子后，右栏读到的是**该条目自己的卡**：supertag 芯片含
 *      `net/<slug>`（右栏读态**没有标题元素**，故用芯片认卡），正文含该条目的
 *      官方声明原文 / 成员计数；
 *   5. 祖先链断言：`TCPConn.SetKeepAliveConfig` 在 DOM 里的祖先链 id 序列 === 数据里的链
 *      （net → types → TCPConn），证明不是"在某个碰巧同名的地方找到了这行"；
 *   6. 反向对照：`函数` 概览卡不再含 `Dial` 的正文、`类型` 概览卡不再含 `Conn` 的正文
 *      —— 证明内容真的下沉到了子条目。
 *
 * ★ 定位一律走 id：本库有跨域同名节点（Go「数组」↔ Java「数组」…），
 *   按 label 文本找节点会静默点到别的域，把量具缺陷伪装成数据缺陷。
 *
 * 用法：
 *   unset CODEBUDDY_TOOL_CALL_ID
 *   CODEBUDDY_SAFE_DELETE_ENABLED=0 KNOWLEDGE_OS_DATA_DIR=<data目录> \
 *     node node_modules/vite/bin/vite.js preview --port 4198 --host=127.0.0.1
 *   node scripts/probe-go-net-api-elements.mjs [树截图路径] [卡片截图路径]
 *
 * 环境变量：PREVIEW_PORT（默认 4198）· CHROME_PATH（默认 Chrome 标准安装路径）
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const CHROME = process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PORT = process.env.PREVIEW_PORT ?? '4198';
const SHOT_PATH = process.argv[2] ?? 'outputs/net-api-elements-tree.png';
const SHOT_CARD_PATH = process.argv[3] ?? 'outputs/net-api-elements-card.png';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');

// ══════════════════════════════════════════════════════════════════
// 期望值：从官方抽取件**独立重算**（不读落盘脚本、不读池/树产物）
// ══════════════════════════════════════════════════════════════════
const DOC = JSON.parse(fs.readFileSync(path.join(ROOT, 'outputs/go-net-doc.zh.json'), 'utf8'));
const slug = (s) => String(s).toLowerCase();
const shortName = (q) => String(q).split('.').pop();
const singleVar = (head) => (String(head).match(/^var ([A-Za-z_]\w*)/) || [])[1];
/** `var ( ... )` / `const ( ... )` 块 → 符号名（抽取件对块不给 names，必须自己拆） */
const blockNames = (head) => String(head).split('\n').slice(1)
  .map((l) => l.trim())
  .filter((l) => l && l !== ')' && !l.startsWith('//'))
  .map((l) => (l.match(/^([A-Za-z_]\w*)/) || [])[1])
  .filter(Boolean);

const CATS = ['constants', 'variables', 'functions', 'types'];
const P = 'tree_go_std_net/';
const EXP = {
  constants: DOC.constants.flatMap((c) => (c.names && c.names.length ? c.names : blockNames(c.head))).map((n) => P + 'constants/' + slug(n)),
  variables: DOC.variables.flatMap((v) => (v.names && v.names.length ? v.names : singleVar(v.head) ? [singleVar(v.head)] : blockNames(v.head))).map((n) => P + 'variables/' + slug(n)),
  functions: DOC.functions.map((f) => P + 'functions/' + slug(f.name)),
  types: DOC.types.map((t) => P + 'types/' + slug(t.name)),
};
/** 类型 → 成员 id 序列（枚举 → 构造函数 → 方法，pkg.go.dev 段落顺序） */
const EXP_MEMBERS = {};
for (const t of DOC.types) {
  const list = [];
  for (const g of t.consts || []) {
    for (const n of g.names || []) list.push(P + 'enum/' + slug(t.name) + '-' + slug(n));
  }
  for (const r of t.related || []) list.push(P + 'ctor/' + slug(r.name));
  for (const m of t.methods || []) list.push(P + 'method/' + slug(t.name) + '-' + slug(shortName(m.name)));
  EXP_MEMBERS[t.name] = list;
}
const EXPECT_TOTAL_ELEMENTS = CATS.reduce((s, c) => s + EXP[c].length, 0);
const EXPECT_TOTAL_MEMBERS = Object.values(EXP_MEMBERS).reduce((s, a) => s + a.length, 0);
const SUBPACKAGES = ['tree_go_http', 'tree_go_std_net/mail', 'tree_go_std_net/netip', 'tree_go_std_net/rpc', 'tree_go_std_net/smtp', 'tree_go_std_net/textproto', 'tree_go_std_net/url'];

// ── 自查：期望集自身唯一（防止"两处同名"把探针骗过去）────────────────
const selfCheck = [];
selfCheck.push(['元素 id 集无重复', new Set(CATS.flatMap((c) => EXP[c])).size === EXPECT_TOTAL_ELEMENTS]);
selfCheck.push(['成员 id 集无重复', new Set(Object.values(EXP_MEMBERS).flat()).size === EXPECT_TOTAL_MEMBERS]);
// 按 label（等号左边）在同父下也无重名
selfCheck.push(['同父下无同名（元素）', CATS.every((c) => {
  const g = c === 'constants' ? DOC.constants.flatMap((x) => (x.names && x.names.length ? x.names : blockNames(x.head)))
    : c === 'variables' ? DOC.variables.flatMap((v) => (v.names && v.names.length ? v.names : singleVar(v.head) ? [singleVar(v.head)] : blockNames(v.head)))
      : c === 'functions' ? DOC.functions.map((f) => f.name)
        : DOC.types.map((t) => t.name);
  return new Set(g).size === g.length;
})]);
const dupIds = Object.entries(EXP_MEMBERS).flatMap(([tn, ids]) => ids.map((i) => [tn, i]))
  .filter(([, i], idx, arr) => arr.findIndex(([, j]) => j === i) !== idx).map(([tn, i]) => tn + ':' + i);
selfCheck.push(['成员 id 全局无重复', dupIds.length === 0]);

// ══════════════════════════════════════════════════════════════════
// 从服务端取树数据算祖先链（按 id，不按 label）
// ══════════════════════════════════════════════════════════════════
const treeRes = await fetch(`http://127.0.0.1:${PORT}/api/data?file=tree-data.json`);
if (!treeRes.ok) throw new Error('取 tree-data.json 失败：HTTP ' + treeRes.status);
const TREE = await treeRes.json();
const parentOf = new Map();
const idSet = new Set();
(function w(n, p = null) {
  idSet.add(n.id); if (p) parentOf.set(n.id, p);
  // 根 `universe` 也要进链：DOM 里它就是 `.tree-node-row[data-tree-node-id="universe"]`，
  // 曾经把根排掉过 ⇒ 祖先链断言会永远差一层（量具缺陷伪装成数据缺陷）。
  (n.children || []).forEach((c) => w(c, n.id));
})(TREE, null);
const chainOf = (id) => {
  const out = [];
  let cur = id;
  while (parentOf.has(cur)) { cur = parentOf.get(cur); out.unshift(cur); }
  return out;
};
/** 目标行的完整祖先链（含自身）；顺序 = 从根到叶 */
const chainTo = (id) => [...chainOf(id), id];
selfCheck.push(['tree-data 里存在 tree_go_net', idSet.has('tree_go_net')]);
selfCheck.push(['tree-data 里 4 类别 + 7 子包齐全',
  CATS.every((c) => idSet.has(P + c)) && SUBPACKAGES.every((s) => idSet.has(s))]);
selfCheck.push(['tree-data 里元素/成员 id 与抽取件重算一致（数据面）',
  CATS.every((c) => EXP[c].every((i) => idSet.has(i)))
  && Object.values(EXP_MEMBERS).every((ids) => ids.every((i) => idSet.has(i)))]);
selfCheck.push(['★ 零跨域泄漏：net 子树内不含 tree_go_std_net/ 与 tree_go_net 以外的 Go 域 id', (() => {
  const sub = [];
  (function w(n) { if (n.id === 'tree_go_net') { (function c(x) { sub.push(x.id); (x.children || []).forEach(c); })(n); } (n.children || []).forEach(w); })(TREE);
  return sub.every((i) => i === 'tree_go_net' || i.startsWith('tree_go_std_net/') || i.startsWith('tree_go_http') || i === 'tree_go_http');
})()]);

const fails = selfCheck.filter(([, ok]) => !ok).map(([n]) => n);
if (fails.length) {
  console.error('❌ 探针自查未通过（先怀疑量具）：' + fails.join(' / '));
  process.exit(1);
}
console.log(`期望集自查通过：元素 ${EXPECT_TOTAL_ELEMENTS} 条（${CATS.map((c) => c + '=' + EXP[c].length).join(' ')}）`
  + ` · 成员 ${EXPECT_TOTAL_MEMBERS} 条 · 祖先链取自服务端 tree-data.json\n`);

// ══════════════════════════════════════════════════════════════════
// CDP 客户端
// ══════════════════════════════════════════════════════════════════
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'gonetapi-'));
const chrome = spawn(CHROME, [
  '--headless=new', '--remote-debugging-port=0', '--no-first-run',
  '--disable-extensions', '--hide-scrollbars', '--force-device-scale-factor=1',
  '--window-size=1500,1200', `--user-data-dir=${profile}`, 'about:blank',
], { stdio: ['ignore', 'ignore', 'pipe'] });

const wsUrl = await new Promise((resolve, reject) => {
  let buf = '';
  const timer = setTimeout(() => reject(new Error('chrome ws url timeout')), 20000);
  chrome.stderr.on('data', (d) => {
    buf += d.toString();
    const m = buf.match(/DevTools listening on (ws:\/\/\S+)/);
    if (m) { clearTimeout(timer); resolve(m[1]); }
  });
  chrome.on('exit', () => reject(new Error('chrome exited early')));
});

const ws = new WebSocket(wsUrl);
await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });

let seq = 0;
const pending = new Map();
ws.onmessage = (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) {
    const p = pending.get(m.id); pending.delete(m.id);
    if (m.error) p.reject(new Error(m.error.message)); else p.resolve(m.result);
  }
};
function send(method, params = {}, sessionId) {
  return new Promise((resolve, reject) => {
    const id = ++seq;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
  });
}
async function evaluate(expression, sessionId) {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, sessionId);
  if (r.exceptionDetails) throw new Error('evaluate: ' + JSON.stringify(r.exceptionDetails).slice(0, 400));
  return r.result.value;
}

const { targetInfos } = await send('Target.getTargets');
const page = targetInfos.find((t) => t.type === 'page');
const { sessionId } = await send('Target.attachToTarget', { targetId: page.targetId, flatten: true });
await send('Page.enable', {}, sessionId);
await send('Runtime.enable', {}, sessionId);
await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/` }, sessionId);

let ready = false;
for (let i = 0; i < 60 && !ready; i++) {
  ready = await evaluate(`!!document.querySelector('.tree-node-row')`, sessionId).catch(() => false);
  if (!ready) await new Promise((r) => setTimeout(r, 500));
}
if (!ready) throw new Error('树未渲染');

/** 展开单个节点（每级都带「找不到就重试」的循环） */
async function expand(id) {
  for (let i = 0; i < 14; i++) {
    const status = await evaluate(`(() => {
      const row = document.querySelector('.tree-node-row[data-tree-node-id=${JSON.stringify(id)}]');
      if (!row) return 'missing';
      const icon = row.querySelector('.tree-node-icon--folder');
      if (!icon) return 'nofolder';
      if (icon.getAttribute('aria-expanded') !== 'true') { icon.click(); return 'clicked'; }
      return 'ok';
    })()`, sessionId);
    if (status === 'ok') return true;
    if (status === 'nofolder') return null;
    await new Promise((r) => setTimeout(r, 380));
  }
  return false;
}
/** 沿祖先链逐级展开到目标节点（含自身） */
async function expandTo(id) {
  for (const step of chainTo(id)) {
    // 根 `universe` 的展开态写死为 true（`useState(isTreeRoot)`），且图标被 `isTreeRoot` 守卫
    // 挡住不可点 ⇒ 跳过，免得在链里凭空多出一个「点了没反应」的步骤。
    if (step === 'universe') continue;
    const r = await expand(step);
    if (r === false) throw new Error('展开失败，找不到行：' + step);
    await new Promise((r2) => setTimeout(r2, 130));
  }
}

await expandTo('tree_go_net');
await expand('tree_go_net');

// 展开 4 类别 + 全部类型 + 7 子包，使整棵 net 子树挂载
const toExpand = [...CATS.map((c) => P + c), ...DOC.types.map((t) => P + 'types/' + slug(t.name)), ...SUBPACKAGES];
for (const id of toExpand) await expand(id);
await new Promise((r) => setTimeout(r, 400));

const checks = [];
const check = (name, ok, detail = '') => { checks.push({ name, ok, detail }); return ok; };

// ── 1. tree_go_net 的两条分组块 ──────────────────────────────────────
// ★ 只取**直接子行**（`:scope > .tree-node > .tree-node-head > .tree-node-row`）：
//   用 `.querySelectorAll('.tree-node-row[…]')` 会把整棵已展开的后代（230 行）全捞进来，
//   断言口径就废了。旧探针 probe-tree-subpackage-nesting.mjs 已用过这条口径。
const DIRECT_ROWS = ':scope > .tree-node > .tree-node-head > .tree-node-row';
const groups = await evaluate(`(() => {
  const host = document.querySelector('[data-tree-node-id="tree_go_net"]')?.closest('.tree-node');
  const box = host?.querySelector(':scope > .tree-node-children');
  if (!box) return null;
  return [...box.querySelectorAll(':scope > .tree-axis-v')].map((b) => ({
    label: b.querySelector(':scope > .tree-axis-v-label')?.textContent?.trim() ?? '',
    ids: [...b.querySelectorAll('${DIRECT_ROWS}')].map((r) => r.dataset.treeNodeId),
  }));
})()`, sessionId);
check('tree_go_net 下恰有两个分组块', Array.isArray(groups) && groups.length === 2,
  groups === null ? '子容器未渲染' : JSON.stringify((groups || []).map((g) => g.label)));
check('分组块 1 = 「API 组成」，成员顺序 = 常量/变量/函数/类型',
  !!groups && groups[0].label === 'API 组成' && JSON.stringify(groups[0].ids) === JSON.stringify(CATS.map((c) => P + c)),
  groups ? groups[0].label + ' :: ' + (groups[0].ids || []).join(',') : '-');
check('分组块 2 = 「子包」，成员顺序 = 7 个官方子包',
  !!groups && groups[1].label === '子包' && JSON.stringify(groups[1].ids) === JSON.stringify(SUBPACKAGES),
  groups ? groups[1].label + ' :: ' + (groups[1].ids || []).join(',') : '-');
const stray = await evaluate(`(() => {
  const host = document.querySelector('[data-tree-node-id="tree_go_net"]')?.closest('.tree-node');
  const box = host?.querySelector(':scope > .tree-node-children');
  if (!box) return ['子容器未渲染'];
  const inV = new Set([...box.querySelectorAll('.tree-axis-v .tree-node-row[data-tree-node-id]')].map((r) => r.dataset.treeNodeId));
  return [...box.querySelectorAll(':scope > .tree-node-row[data-tree-node-id]')].map((r) => r.dataset.treeNodeId)
    .concat([...box.querySelectorAll(':scope > .tree-node > .tree-node-head > .tree-node-row[data-tree-node-id]')].map((r) => r.dataset.treeNodeId))
    .filter((id) => !inV.has(id));
})()`, sessionId);
check('tree_go_net 的子行全部落在分组块内（无游离行）', Array.isArray(stray) && stray.length === 0, JSON.stringify(stray));

// ── 2. 类别节点下的元素 id 序列（只数直接子行）─────────────────────────
for (const cat of CATS) {
  const rendered = await evaluate(`(() => {
    const host = document.querySelector('[data-tree-node-id=${JSON.stringify(P + cat)}]')?.closest('.tree-node');
    const box = host?.querySelector(':scope > .tree-node-children');
    if (!box) return null;
    return [...box.querySelectorAll('${DIRECT_ROWS}')].map((r) => r.dataset.treeNodeId);
  })()`, sessionId);
  const exp = EXP[cat];
  check(`「${cat}」渲染 ${exp.length} 个元素条目且 id 序列与抽取件重算一致`,
    Array.isArray(rendered) && JSON.stringify(rendered) === JSON.stringify(exp),
    rendered === null ? '子容器未渲染' : `渲染 ${rendered.length} / 期望 ${exp.length}`);
}

// ── 3. 36 个类型下的成员 id 序列（只数直接子行）──────────────────────
// ★ 两处口径必须显式写死，否则会误判：
//   ① 一行里只数**直接子行**（后代含更深层）；
//   ② **零成员的叶子类型不挂 `.tree-node-children`**（`hasChildren && isOpen` 才挂）
//      ⇒ `box === null` 对「期望 0 个成员」的类型是**正确**的，不能算 FAIL。
let memberOrderOk = 0;
for (const t of DOC.types) {
  const tid = P + 'types/' + slug(t.name);
  const rendered = await evaluate(`(() => {
    const host = document.querySelector('[data-tree-node-id=${JSON.stringify(tid)}]')?.closest('.tree-node');
    const box = host?.querySelector(':scope > .tree-node-children');
    if (!box) return null;
    return [...box.querySelectorAll('${DIRECT_ROWS}')].map((r) => r.dataset.treeNodeId);
  })()`, sessionId);
  const exp = EXP_MEMBERS[t.name];
  const ok = exp.length === 0
    ? (rendered === null || (Array.isArray(rendered) && rendered.length === 0))
    : (Array.isArray(rendered) && JSON.stringify(rendered) === JSON.stringify(exp));
  if (ok) memberOrderOk += 1;
  else check(`类型 ${t.name}：成员 id 序列不一致`, false,
    rendered === null ? `子容器未渲染（期望 ${exp.length} 个成员）` : `渲染 ${(rendered || []).length} / 期望 ${exp.length}｜${JSON.stringify((rendered || []).slice(0, 4))}`);
}
check(`36 个类型节点的成员 id 序列全部与抽取件重算一致（顺序 = 常量→构造函数→方法）`,
  memberOrderOk === DOC.types.length, `${memberOrderOk}/${DOC.types.length}`);
check(`成员总数 = ${EXPECT_TOTAL_MEMBERS}（6 取值常量 + 6 构造函数 + 182 方法）`,
  EXPECT_TOTAL_MEMBERS === 194, String(EXPECT_TOTAL_MEMBERS));

// ── 4. 点叶子 → 右栏是该条目自己的卡（用 supertag 芯片认卡）──────────
// ★ 必须幂等：本库「重复点已选中的行 = 取消选中 ⇒ 卡片无内容」，
//   而下面的链断言会对同一个 id 再调一次 openNode —— 非幂等就会把卡片点成空，
//   给出一张「有芯片、无正文」的假截图（2026-10-02 实测踩到）。
const openNode = async (treeNodeId) => {
  await expandTo(treeNodeId);
  const sel = `document.querySelector('.tree-node-row[data-tree-node-id=${JSON.stringify(treeNodeId)}]')`;
  const already = await evaluate(`(() => { const r = ${sel}; return !!r && r.classList.contains('active'); })()`, sessionId);
  if (!already) {
    await evaluate(`(() => {
      const row = ${sel};
      row.scrollIntoView({ block: 'center' });
      row.click();
    })()`, sessionId);
  }
  await new Promise((r) => setTimeout(r, 1300));
};
const readPanel = () => evaluate(`(() => ({
  chips: (document.querySelector('.explanation-card-supertag-inline')?.innerText ?? '').replace(/\\s+/g, ' ').trim(),
  body: (document.querySelector('#card-content-body')?.innerText ?? '').replace(/\\s+/g, ' ').trim(),
}))()`, sessionId);

const CARD_CASES = [
  ['tree_go_net', 'net', '本包的 API 面按官方分类物化为四个子节点'],
  [P + 'constants/ipv4len', 'net/ipv4len', 'const IPv4len = 4'],
  [P + 'variables/errclosed', 'net/errclosed', 'var ErrClosed error = errClosed'],
  [P + 'functions/dialtimeout', 'net/dialtimeout', 'func DialTimeout'],
  [P + 'types/conn', 'net/conn', 'type Conn interface {'],
  [P + 'ctor/parseip', 'net/parseip', 'func ParseIP(s string) IP'],
  [P + 'enum/flags-flagrunning', 'net/flags-flagrunning', '32'],
  [P + 'method/tcpconn-setkeepaliveconfig', 'net/tcpconn-setkeepaliveconfig', 'SetKeepAliveConfig(config KeepAliveConfig) error'],
];
for (const [id, chip, must] of CARD_CASES) {
  await openNode(id);
  const p = await readPanel();
  check(`点「${id}」→ 芯片为 ${chip} 且正文含「${must}」`,
    p.chips.includes(chip) && p.body.includes(must),
    `chips=[${p.chips.slice(0, 60)}]｜${p.body.includes(must) ? '正文命中' : '正文未命中：' + p.body.slice(0, 120)}`);
}

// ── 5. 祖先链断言（不打"节点存在"，打精确结构）────────────────────────
await openNode(P + 'method/tcpconn-setkeepaliveconfig');
const chain = await evaluate(`(() => {
  const row = document.querySelector('.tree-node-row[data-tree-node-id=${JSON.stringify(P + 'method/tcpconn-setkeepaliveconfig')}]');
  const out = [];
  let el = row;
  while (el) {
    if (el.matches?.('.tree-node-row[data-tree-node-id]')) out.unshift(el.dataset.treeNodeId);
    const tn = el.closest?.('.tree-node');
    el = tn ? tn.parentElement?.closest?.('.tree-node')?.querySelector(':scope > .tree-node-head > .tree-node-row[data-tree-node-id]') : null;
  }
  return out;
})()`, sessionId);
const wantChain = chainTo(P + 'method/tcpconn-setkeepaliveconfig');
check('祖先链精确：DOM 里该行的祖先链 id 序列 === tree-data 里的链（含根 universe）',
  Array.isArray(chain) && JSON.stringify(chain) === JSON.stringify(wantChain),
  `DOM=${JSON.stringify(chain)}｜期望=${JSON.stringify(wantChain)}`);

// ── 截图 A：右栏卡片（此时打开的是 SetKeepAliveConfig —— 证明「内容真的下沉到
//    子条目」：这行读到的就是它自己的签名，而不是父类型卡里的一大段）────────────
try {
  const box = await evaluate(`(() => {
    const panel = document.querySelector('.explanation-panel');
    for (let n = panel; n; n = n.parentElement) n.scrollTop = 0;
    const body = document.getElementById('card-content-body'); if (body) body.scrollTop = 0;
    const r = (panel || document.querySelector('.right-section')).getBoundingClientRect();
    return { x: Math.round(Math.max(0, r.x)), y: Math.round(Math.max(0, r.y)), w: Math.round(r.width), h: Math.min(Math.round(r.height), 1150) };
  })()`, sessionId);
  fs.mkdirSync(path.dirname(SHOT_CARD_PATH), { recursive: true });
  const shot = await send('Page.captureScreenshot', {
    clip: { x: box.x, y: box.y, width: box.w, height: box.h, scale: 1 },
  }, sessionId);
  fs.writeFileSync(SHOT_CARD_PATH, Buffer.from(shot.data, 'base64'));
  console.log(`卡片截图: ${SHOT_CARD_PATH}`);
} catch (error) {
  console.log('卡片截图失败（不影响断言结论）:', error.message);
}

// ── 6. 反向对照：概览卡不再含子条目正文 ──────────────────────────────
await openNode(P + 'functions');
const fnCard = await readPanel();
check('「函数」概览卡含 39 计数与「子条目」指引', fnCard.body.includes('39') && fnCard.body.includes('子条目'), fnCard.body.slice(0, 100));
check('「函数」概览卡**不再**含 Dial 的正文（内容已下沉）',
  !fnCard.body.includes('已知的网络有'), fnCard.body.includes('已知的网络有') ? '仍含 Dial 正文' : 'ok');
await openNode(P + 'types');
const tyCard = await readPanel();
check('「类型」概览卡含 36 与 194 计数', tyCard.body.includes('36') && tyCard.body.includes('194'), tyCard.body.slice(0, 100));
check('「类型」概览卡**不再**含 Conn 的正文（内容已下沉）',
  !tyCard.body.includes('是一种通用的、面向流的网络连接'), tyCard.body.includes('是一种通用的、面向流的网络连接') ? '仍含 Conn 正文' : 'ok');

// ── 输出 ─────────────────────────────────────────────────────────────
for (const c of checks) console.log(`${c.ok ? 'PASS' : 'FAIL'}  ${c.name}${c.detail ? '  [' + c.detail + ']' : ''}`);

// ── 截图：net 子树 ───────────────────────────────────────────────────
try {
  await evaluate(`(() => {
    const box = document.getElementById('tree-container');
    const host = document.querySelector('[data-tree-node-id="tree_go_net"]')?.closest('.tree-node');
    if (box && host) box.scrollTop = Math.max(0, host.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop - 8);
  })()`, sessionId);
  await new Promise((r) => setTimeout(r, 500));
  const box = await evaluate(`(() => {
    const host = document.querySelector('[data-tree-node-id="tree_go_net"]')?.closest('.tree-node');
    const r = (host || document.querySelector('.tree-container')).getBoundingClientRect();
    return { x: Math.round(Math.max(0, r.x)), y: Math.round(Math.max(0, r.y)), w: Math.round(r.width), h: Math.min(Math.round(r.height), 1150) };
  })()`, sessionId);
  fs.mkdirSync(path.dirname(SHOT_PATH), { recursive: true });
  const shot = await send('Page.captureScreenshot', {
    clip: { x: box.x, y: box.y, width: Math.min(box.w, 1400), height: box.h, scale: 1 },
  }, sessionId);
  fs.writeFileSync(SHOT_PATH, Buffer.from(shot.data, 'base64'));
  console.log(`截图: ${SHOT_PATH}`);
} catch (error) {
  console.log('截图失败（不影响断言结论）:', error.message);
}

chrome.kill('SIGKILL');
try { fs.rmSync(profile, { recursive: true, force: true }); } catch { /* noop */ }
const failed = checks.filter((c) => !c.ok);
console.log(failed.length === 0 ? `全部通过（${checks.length} 项）` : `失败 ${failed.length} / ${checks.length}`);
setTimeout(() => process.exit(failed.length === 0 ? 0 : 1), 300);
