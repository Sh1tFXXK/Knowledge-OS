/**
 * TIME-TYPE-MEMBERS 验收探针 —— 类型的成员（方法 / 构造函数 / 枚举常量）是否真的进了目录树。
 *
 * 期望值**独立来源** = outputs/go-time-doc.zh.json（pkg.go.dev 抽取件），
 * 不读 apply 脚本的任何产物，避免「自己验自己」。
 *
 * 断言（DOM 实测，不看文案）：
 *   1. 八个类型节点各展开后，渲染出的行 id 序列 === 官方抽取件按
 *      「常量 → 构造函数 → 方法」重算出来的 id 序列（零漏零多零错序）。
 *   2. 同名消歧：`Time` 下 `Date`（构造函数）与 `Time.Date`（方法）是**两个不同 id**，
 *      且都真的渲染出来了（短名方案会撞成同名兄弟，这里专门盯住）。
 *   3. 点成员叶子 → 右栏是该成员**自己的卡**，正文含官方签名/声明原文：
 *      · `Time.Add`   → `func (t Time) Add(d Duration) Time`
 *      · `Date`（构造）→ `func Date(year int, month Month, day, hour, min, sec, nsec int, loc *Location) Time`
 *      · `January`    → `January Month = 1 + iota` 与值 `1`
 *      · `Time.String` → 4 空格缩进块已转围栏（正文里出现独立的日期布局串行）
 *      · `LoadLocation` → 硬折行列表续行已合并（`ZONEINFO environment variable` 同行）
 *   4. 对照：`Time` 类型卡不再逐条罗列方法名，改为总览（含「构造函数 **7 个** · 方法 **47 个**」）。
 *
 * 用法：
 *   CODEBUDDY_SAFE_DELETE_ENABLED=0 node node_modules/vite/bin/vite.js preview --port 4195 --host=127.0.0.1
 *   node scripts/probe-time-type-members.mjs
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const CHROME = process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PORT = process.env.PREVIEW_PORT ?? '4195';
const OUT = process.env.SHOT_DIR ?? path.join(ROOT, 'outputs');

const TYPES = ['Duration', 'Location', 'Month', 'ParseError', 'Ticker', 'Time', 'Timer', 'Weekday'];
const DOC = JSON.parse(fs.readFileSync(path.join(ROOT, 'outputs/go-time-doc.zh.json'), 'utf8'));
const shortName = (q) => String(q).split('.').pop();

/** 官方抽取件 ⇒ 期望的树 id 序列（命名规则与落盘脚本一致，但**独立重算**） */
function expectedIds(tName) {
  const t = DOC.types.find((x) => x.name === tName);
  const tl = tName.toLowerCase();
  const ids = [];
  for (const g of t.consts || []) for (const n of g.names || []) ids.push(`tree_go_std_time/enum/${tl}-${n.toLowerCase()}`);
  for (const r of t.related || []) ids.push(`tree_go_std_time/ctor/${r.name.toLowerCase()}`);
  for (const m of t.methods || []) ids.push(`tree_go_std_time/method/${tl}-${shortName(m.name).toLowerCase()}`);
  return ids;
}
const TOTAL = TYPES.reduce((s, t) => s + expectedIds(t).length, 0);

const OPEN_CHAIN = [
  'demo_cs',
  'tree_1783260209337_u6gsoz',
  'tree_acm2012_software_notations_tools_programming_languages',
  'tree_1786618025853_3qn55e',
  'tree_go_标准库',
  'tree_go_time',
  'tree_go_std_time/constants',
  'tree_go_std_time/variables',
  'tree_go_std_time/functions',
  'tree_go_std_time/types',
  ...TYPES.map((t) => `tree_go_std_time/types/${t.toLowerCase()}`),
];

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'timemembers-'));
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

for (const id of OPEN_CHAIN) {
  for (let i = 0; i < 12; i++) {
    const status = await evaluate(`(() => {
      const row = document.querySelector('.tree-node-row[data-tree-node-id=${JSON.stringify(id)}]');
      if (!row) return 'missing';
      const icon = row.querySelector('.tree-node-icon--folder');
      if (icon && icon.getAttribute('aria-expanded') !== 'true') { icon.click(); return 'clicked'; }
      return 'ok';
    })()`, sessionId);
    if (status !== 'missing') break;
    await new Promise((r) => setTimeout(r, 400));
  }
  await new Promise((r) => setTimeout(r, 220));
}

const checks = [];
const check = (name, ok, detail = '') => checks.push({ name, ok, detail });

// ── 1. 八个类型下的渲染 id 序列（官方抽取件独立重算）─────────────────
//    ⚠️ 成员的树 id 挂在 method/ ctor/ enum/ 三个分支下，**不是** types/<类型>/ 前缀，
//    所以只能取「类型节点自己的子容器里直接渲染出的行」，不能按前缀过滤。
for (const tName of TYPES) {
  const tid = `tree_go_std_time/types/${tName.toLowerCase()}`;
  const rendered = await evaluate(`(() => {
    const box = document.querySelector('[data-tree-node-id=${JSON.stringify(tid)}]')
      ?.closest('.tree-node')?.querySelector('.tree-node-children');
    if (!box) return null;
    return [...box.querySelectorAll('.tree-node-row[data-tree-node-id]')].map((r) => r.dataset.treeNodeId);
  })()`, sessionId);
  const expected = expectedIds(tName);
  check(`${tName}：渲染 ${expected.length} 个成员且顺序 = 常量→构造函数→方法`,
    Array.isArray(rendered) && JSON.stringify(rendered) === JSON.stringify(expected),
    rendered === null ? '子容器未渲染' : `渲染 ${rendered.length} 个`);
}

// ── 2. 同名消歧：Date（构造）与 Time.Date（方法）并存 ─────────────────
const pair = await evaluate(`(() => {
  const a = document.querySelector('.tree-node-row[data-tree-node-id="tree_go_std_time/ctor/date"]');
  const b = document.querySelector('.tree-node-row[data-tree-node-id="tree_go_std_time/method/time-date"]');
  const name = (el) => el?.querySelector('.tree-node-label')?.textContent?.trim() ?? null;
  return { ctor: !!a, method: !!b, ctorName: name(a), methodName: name(b) };
})()`, sessionId);
check('同名消歧：构造函数 `Date` 与方法 `Time.Date` 同时存在且标签可区分',
  pair.ctor && pair.method && pair.ctorName === 'Date' && pair.methodName === 'Time.Date',
  `构造函数=${pair.ctorName} · 方法=${pair.methodName}`);

// ── 3. 点成员叶子 → 右栏是该成员自己的卡 ────────────────────────────
const OPEN_NODE = async (treeNodeId) => evaluate(`(() => {
  const row = document.querySelector('.tree-node-row[data-tree-node-id=${JSON.stringify(treeNodeId)}]');
  if (!row) return 'missing';
  row.scrollIntoView({ block: 'center' });
  row.click();
  return 'clicked';
})()`, sessionId);

const readPanel = () => evaluate(`(() => {
  const panel = document.querySelector('.explanation-panel') || document.querySelector('.right-panel-body');
  // 读态右栏**没有标题元素**（ExplanationCard 只有 supertag 芯片 + 编辑按钮 + 正文），
  // 卡身份改用该卡的 supertag 芯片来认：池 tags 里的 "time/<slug>" 渲染在正文最前面。
  const tagBox = document.querySelector('.explanation-card-supertag-inline');
  return {
    tags: (tagBox?.innerText || '').replace(/\\s+/g, ' ').trim(),
    text: (panel?.innerText || '').replace(/\\s+/g, ' ').slice(0, 6000),
  };
})()`, sessionId);

const CARD_CASES = [
  ['tree_go_std_time/method/time-add', 'time/time-add', ['func (t Time) Add(d Duration) Time', 'Add 返回时间 t+d'], 'Time.Add 方法'],
  ['tree_go_std_time/ctor/date', 'time/date', ['func Date(year int, month Month, day, hour, min, sec, nsec int, loc *Location) Time', 'Date 返回对应于'], 'Date 构造函数'],
  ['tree_go_std_time/enum/month-january', 'time/month-january', ['January Month = 1 + iota', '一月'], 'January 月份常量'],
  ['tree_go_std_time/method/time-string', 'time/time-string', ['func (t Time) String() string', '2006-01-02 15:04:05.999999999 -0700 MST'], 'Time.String 方法（缩进块转围栏）'],
  ['tree_go_std_time/ctor/loadlocation', 'time/loadlocation', ['func LoadLocation(name string) (*Location, error)', 'ZONEINFO environment variable'], 'LoadLocation 构造函数（硬折行合并）'],
  ['tree_go_std_time/method/timer-reset', 'time/timer-reset', ['func (t *Timer) Reset(d Duration) bool', 'Reset 把计时器改为在时长 d 之后到期'], 'Timer.Reset 方法'],
  ['tree_go_std_time/method/weekday-string', 'time/weekday-string', ['func (d Weekday) String() string', '英文名称'], 'Weekday.String 方法'],
];
for (const [treeNodeId, tag, musts, label] of CARD_CASES) {
  await OPEN_NODE(treeNodeId);
  await new Promise((r) => setTimeout(r, 1200));
  const panel = await readPanel();
  const miss = musts.filter((m) => !panel.text.includes(m));
  const idOk = panel.tags.includes(tag);
  check(`点「${label}」→ 右栏是该成员自己的卡（supertag = ${tag} 且含官方原文）`,
    miss.length === 0 && idOk,
    (miss.length ? `未命中 ${miss.join(' ｜ ')} ` : '') + (idOk ? '' : `supertag 未命中，实得 [${panel.tags}]`));
}

// ── 4. 对照：Time 类型卡已退为总览 ───────────────────────────────────
await OPEN_NODE('tree_go_std_time/types/time');
await new Promise((r) => setTimeout(r, 1400));
const timeCard = await readPanel();
check('「Time」卡正文含成员计数（构造函数 7 个 · 方法 47 个）与子条目指引',
  /构造函数\s*\*{0,2}\s*7\s*个/.test(timeCard.text) && /方法\s*\*{0,2}\s*47\s*个/.test(timeCard.text)
  && /子条目/.test(timeCard.text), timeCard.text.slice(0, 90));
check('「Time」卡正文不再逐条罗列方法名（旧清单里的分组行已删）',
  !/按用途分组/.test(timeCard.text) && !/\*\*序列化\*\*：`GobEncode`/.test(timeCard.text)
  && !/`GobDecode`\s+`MarshalBinary`/.test(timeCard.text), timeCard.text.slice(0, 90));
check('「Time」卡保留了跨成员的内容（== 陷阱 · 序列化丢 DST）',
  /== 不等于相等/.test(timeCard.text) && /丢失夏令时/.test(timeCard.text));

// ── 截图 ─────────────────────────────────────────────────────────────
const shot = async (name, clip) => {
  const r = await send('Page.captureScreenshot', { clip: { ...clip, scale: 1 } }, sessionId);
  const p = path.join(OUT, name);
  fs.writeFileSync(p, Buffer.from(r.data, 'base64'));
  console.log(`截图: ${path.relative(ROOT, p)}`);
};
try {
  // 把目标类型节点顶端对齐树容器顶，再截左栏（树很长，靠滚动对齐，不用 captureBeyondViewport）
  const treeShot = async (targetId, name) => {
    await evaluate(`(() => {
      const row = document.querySelector('.tree-node-row[data-tree-node-id=${JSON.stringify(targetId)}]');
      const box = document.querySelector('.tree-container');
      if (row && box) box.scrollTop += row.getBoundingClientRect().top - box.getBoundingClientRect().top - 40;
      window.scrollTo(0, 0);
      return true;
    })()`, sessionId);
    await new Promise((r) => setTimeout(r, 500));
    const left = await evaluate(`(() => {
      const r = document.querySelector('.tree-container').getBoundingClientRect();
      return { x: Math.round(Math.max(0, r.x)), y: Math.round(Math.max(0, r.y)), w: Math.round(r.width), h: Math.min(Math.round(r.height), 1120) };
    })()`, sessionId);
    await shot(name, { x: left.x, y: left.y, width: left.w, height: left.h });
  };
  await treeShot('tree_go_std_time/types/time', 'time-type-members-tree.png');
  await treeShot('tree_go_std_time/types/month', 'time-type-members-tree-month.png');

  // 撑高右栏，截两张卡
  await evaluate(`(() => {
    const s = document.createElement('style');
    s.textContent = '.explanation-panel{flex:1 1 auto!important;min-height:680px!important}';
    document.head.appendChild(s);
    return true;
  })()`, sessionId);
  const cardShot = async (treeNodeId, name) => {
    await OPEN_NODE(treeNodeId);
    await new Promise((r) => setTimeout(r, 1300));
    const r = await evaluate(`(() => {
      const el = document.querySelector('.explanation-panel') || document.querySelector('.right-panel-body');
      const b = el.getBoundingClientRect();
      return { x: Math.round(Math.max(0, b.x)), y: Math.round(Math.max(0, b.y)), w: Math.round(b.width), h: Math.min(Math.round(b.height), 900) };
    })()`, sessionId);
    await shot(name, { x: r.x, y: r.y, width: r.w, height: r.h });
  };
  await cardShot('tree_go_std_time/method/time-add', 'time-type-members-card-add.png');
  await cardShot('tree_go_std_time/types/time', 'time-type-members-card-time.png');
} catch (error) {
  console.log('截图失败（不影响断言结论）:', error.message);
}

for (const c of checks) console.log(`${c.ok ? 'PASS' : 'FAIL'}  ${c.name}  ${c.detail ? '[' + c.detail + ']' : ''}`);

chrome.kill('SIGKILL');
try { fs.rmSync(profile, { recursive: true, force: true }); } catch {}
const failed = checks.filter((c) => !c.ok);
console.log(`\n成员条目总数（官方重算） = ${TOTAL}`);
console.log(failed.length === 0 ? `全部通过（${checks.length} 项）` : `失败 ${failed.length} / ${checks.length}`);
setTimeout(() => process.exit(failed.length === 0 ? 0 : 1), 300);
