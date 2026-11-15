/**
 * TIME-API-ELEMENTS 验收探针 —— 「实际 API 元素进目录」是否真的落在目录树上。
 *
 * 断言（DOM 实测，不看文案）：
 *   1. 四个类别节点在 time 子树里各自展开，渲染出的行 id 集合 === 计划里的元素 id 集合
 *      （常量 25 / 变量 2 / 函数 3 / 类型 8），且**顺序**与官方目录顺序一致；
 *   2. 点选元素叶子（UTC / RFC3339 / Time）后，右栏读到的是**该元素自己的卡**：
 *      标题命中、正文含声明原文（如 `var UTC *Location = &utcLoc`）——
 *      证明内容在目录条目上，而不是仍留在父卡里；
 *   3. 反向对照：`常量` 卡正文里**不再**逐条罗列（不再含 "RFC3339Nano = " 这类赋值文本），
 *      只留总览与子条目指引。
 *
 * 用法：
 *   node node_modules/vite/bin/vite.js preview --port 4194 --host=127.0.0.1
 *   node scripts/probe-time-api-elements.mjs [截图路径]
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const CHROME = process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PORT = process.env.PREVIEW_PORT ?? '4194';
const SHOT_PATH = process.argv[2] ?? 'outputs/time-api-elements-tree.png';

const EXPECTED = {
  constants: ['layout', 'ansic', 'unixdate', 'rubydate', 'rfc822', 'rfc822z', 'rfc850', 'rfc1123', 'rfc1123z', 'rfc3339', 'rfc3339nano', 'kitchen', 'stamp', 'stampmilli', 'stampmicro', 'stampnano', 'datetime', 'dateonly', 'timeonly', 'nanosecond', 'microsecond', 'millisecond', 'second', 'minute', 'hour'],
  variables: ['local', 'utc'],
  functions: ['after', 'sleep', 'tick'],
  types: ['duration', 'location', 'month', 'parseerror', 'ticker', 'time', 'timer', 'weekday'],
};
const OPEN_CHAIN = [
  'demo_cs',
  'tree_1783260209337_u6gsoz',
  'tree_acm2012_software_notations_tools_programming_languages',
  'tree_1786618025853_3qn55e',
  'tree_go_标准库',
  'tree_go_time',
  ...Object.keys(EXPECTED).map((k) => 'tree_go_std_time/' + k),
];

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'timeapi-'));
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
  await new Promise((r) => setTimeout(r, 260));
}

const checks = [];
const check = (name, ok, detail = '') => checks.push({ name, ok, detail });

// ── 1. 四个类别下的渲染 id 集合与顺序 ────────────────────────────────
for (const [category, slugs] of Object.entries(EXPECTED)) {
  const rendered = await evaluate(`(() => {
    const box = document.querySelector('[data-tree-node-id=${JSON.stringify('tree_go_std_time/' + category)}]')
      ?.closest('.tree-node')?.querySelector('.tree-node-children');
    if (!box) return null;
    return [...box.querySelectorAll('.tree-node-row[data-tree-node-id]')]
      .map((r) => r.dataset.treeNodeId).filter((id) => id.startsWith(${JSON.stringify('tree_go_std_time/' + category + '/')}));
  })()`, sessionId);
  const expected = slugs.map((s) => 'tree_go_std_time/' + category + '/' + s);
  check(`${category}：渲染 ${expected.length} 个元素条目且顺序一致`,
    Array.isArray(rendered) && JSON.stringify(rendered) === JSON.stringify(expected),
    rendered === null ? '子容器未渲染' : `渲染 ${rendered.length} 个`);
}

// ── 2. 点元素叶子 → 右栏是该元素自己的卡 ─────────────────────────────
const OPEN_NODE = async (treeNodeId) => evaluate(`(() => {
  const row = document.querySelector('.tree-node-row[data-tree-node-id=${JSON.stringify(treeNodeId)}]');
  if (!row) return 'missing';
  row.scrollIntoView({ block: 'center' });
  row.click();
  return 'clicked';
})()`, sessionId);

const readPanel = () => evaluate(`(() => {
  const panel = document.querySelector('.explanation-panel') || document.querySelector('.right-panel-body');
  const title = document.querySelector('.explanation-panel .explanation-title, .explanation-title')?.textContent ?? '';
  return { title: title.trim().slice(0, 40), text: (panel?.innerText || '').replace(/\\s+/g, ' ').slice(0, 4000) };
})()`, sessionId);

for (const [treeNodeId, must, label] of [
  ['tree_go_std_time/variables/utc', 'var UTC *Location = &utcLoc', 'UTC'],
  ['tree_go_std_time/constants/rfc3339', '2006-01-02T15:04:05Z07:00', 'RFC3339'],
  ['tree_go_std_time/types/time', '47 个', 'Time'],
]) {
  await OPEN_NODE(treeNodeId);
  await new Promise((r) => setTimeout(r, 1400));
  const panel = await readPanel();
  check(`点「${label}」→ 右栏是该元素的卡且含声明原文`, panel.text.includes(must), panel.text.includes(must) ? panel.title : `未命中 ${must}｜${panel.title}`);
}

// ── 3. 对照：父卡不再逐条罗列 ───────────────────────────────────────
await OPEN_NODE('tree_go_std_time/constants');
await new Promise((r) => setTimeout(r, 1400));
const parent = await readPanel();
check('「常量」卡正文不再逐条赋值罗列（如 RFC3339Nano = "…"）',
  !/RFC3339Nano\s*=\s*"/.test(parent.text), parent.text.slice(0, 80));
check('「常量」卡正文改为总览 + 子条目指引',
  /25/.test(parent.text) && /子条目/.test(parent.text), parent.text.slice(0, 80));

for (const c of checks) console.log(`${c.ok ? 'PASS' : 'FAIL'}  ${c.name}  ${c.detail ? '[' + c.detail + ']' : ''}`);

// ── 截图：time 子树全展开 ────────────────────────────────────────────
try {
  const box = await evaluate(`(() => {
    const host = document.querySelector('[data-tree-node-id="tree_go_time"]')?.closest('.tree-node');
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
try { fs.rmSync(profile, { recursive: true, force: true }); } catch {}
const failed = checks.filter((c) => !c.ok);
console.log(failed.length === 0 ? `全部通过（${checks.length} 项）` : `失败 ${failed.length} / ${checks.length}`);
setTimeout(() => process.exit(failed.length === 0 ? 0 : 1), 300);
