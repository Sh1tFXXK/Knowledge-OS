/**
 * 目录树「层层嵌套」改版验收探针 —— `子包` 从父行右侧的**横轴**搬回父行下方。
 *
 * 背景：`423da2c` 把 std 包的分类画成直角坐标系（原点=包行，横轴=子包，纵轴=其余分组）。
 * 实测缺陷：260px 默认左栏下，横轴把 `tzdata` 推到 `x≈243`、贴着容器右缘（宽 259px），
 * 基本看不见。2026-10-02 用户裁决「目录树改为层层嵌套，子包在父包下」⇒ 去掉横轴，
 * 所有分组一律沿父行下方排成分组块。
 *
 * 断言（DOM 实测）：
 *   1. 横轴**彻底消失**：`.tree-axis-h*` / `.tree-node-head--axes` 计数为 0。
 *   2. `time` 下方有 **2 个** `.tree-axis-v` 分组块，label 依次是「API 组成」「子包」。
 *   3. 成员归属与顺序：块1 = 常量/变量/函数/类型；块2 = tzdata（顺序 = tree-data.json）。
 *   4. ★ 核心回归：`tzdata` 行的 **x 与四个类别行相同**（同一缩进层），且 **远小于**
 *      旧的「父行右侧」位置 —— 旧位置 ≈ 父行 x + 243。
 *   5. `tzdata` 行不出界（右缘 ≤ 树容器右缘）。
 *
 * 用法：
 *   unset CODEBUDDY_TOOL_CALL_ID
 *   CODEBUDDY_SAFE_DELETE_ENABLED=0 node node_modules/vite/bin/vite.js preview --port 4197 --host=127.0.0.1
 *   node scripts/probe-tree-subpackage-nesting.mjs
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const CHROME = process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PORT = process.env.PREVIEW_PORT ?? '4197';
const OUT = process.env.SHOT_DIR ?? path.join(ROOT, 'outputs');

const TIME_ID = 'tree_go_time';
const OPEN_CHAIN = [
  'demo_cs',
  'tree_1783260209337_u6gsoz',
  'tree_acm2012_software_notations_tools_programming_languages',
  'tree_1786618025853_3qn55e',
  'tree_go_标准库',
  TIME_ID,
];

/** 期望：两个分组块，及其成员 id 序列（顺序与 tree-data.json 一致） */
const EXPECT_BLOCKS = [
  { label: 'API 组成', ids: ['tree_go_std_time/constants', 'tree_go_std_time/variables', 'tree_go_std_time/functions', 'tree_go_std_time/types'] },
  { label: '子包', ids: ['tree_go_std_time/tzdata'] },
];

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'nestprobe-'));
const chrome = spawn(CHROME, [
  '--headless=new', '--remote-debugging-port=0', '--no-first-run',
  '--disable-extensions', '--hide-scrollbars', '--force-device-scale-factor=1',
  '--window-size=1500,1300', `--user-data-dir=${profile}`, 'about:blank',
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
  for (let i = 0; i < 14; i++) {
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
await new Promise((r) => setTimeout(r, 800));

const probe = await evaluate(`(() => {
  const rowRect = (id) => {
    const row = document.querySelector('.tree-node-row[data-tree-node-id="' + id + '"]');
    if (!row) return null;
    const r = row.getBoundingClientRect();
    return { x: Math.round(r.x), right: Math.round(r.right), y: Math.round(r.y), w: Math.round(r.width) };
  };
  const timeNode = document.querySelector('.tree-node-row[data-tree-node-id="${TIME_ID}"]')?.closest('.tree-node');
  const kidsBox = timeNode?.querySelector(':scope > .tree-node-children');
  const blocks = [...(kidsBox?.querySelectorAll(':scope > .tree-axis-v') || [])].map((b) => ({
    label: (b.querySelector(':scope > .tree-axis-v-label')?.textContent || '').trim(),
    variant: (b.className.match(/tree-axis-v--(\\w+)/) || [])[1] || '',
    ids: [...b.querySelectorAll(':scope > .tree-node > .tree-node-head > .tree-node-row')].map((r) => r.getAttribute('data-tree-node-id')),
  }));
  const container = document.querySelector('#tree-container');
  return {
    axisHCount: document.querySelectorAll('.tree-axis-h').length,
    axisHItemsCount: document.querySelectorAll('.tree-axis-h-items').length,
    axisHTagCount: document.querySelectorAll('.tree-axis-h-label').length,
    headAxesCount: document.querySelectorAll('.tree-node-head--axes').length,
    blocks,
    rects: {
      time: rowRect('${TIME_ID}'),
      constants: rowRect('tree_go_std_time/constants'),
      variables: rowRect('tree_go_std_time/variables'),
      functions: rowRect('tree_go_std_time/functions'),
      types: rowRect('tree_go_std_time/types'),
      tzdata: rowRect('tree_go_std_time/tzdata'),
    },
    containerRight: container ? Math.round(container.getBoundingClientRect().right) : -1,
    containerWidth: container ? Math.round(container.getBoundingClientRect().width) : -1,
  };
})()`, sessionId);

const checks = [];
const check = (name, ok, detail = '') => checks.push({ name, ok, detail });

check('横轴 DOM 已彻底移除：`.tree-axis-h` 计数 0', probe.axisHCount === 0, 'axis-h=' + probe.axisHCount);
check('横轴样式钩子已移除：`.tree-node-head--axes` 计数 0', probe.headAxesCount === 0, 'head--axes=' + probe.headAxesCount);

const labels = probe.blocks.map((b) => b.label);
check(`time 下方是 2 个分组块，label = ${EXPECT_BLOCKS.map((b) => b.label).join(' / ')}`,
  JSON.stringify(labels) === JSON.stringify(EXPECT_BLOCKS.map((b) => b.label)),
  JSON.stringify(labels));

const gotIds = probe.blocks.map((b) => b.ids);
const wantIds = EXPECT_BLOCKS.map((b) => b.ids);
check('两个分组块的成员 id 与顺序都对（块1=四类别，块2=tzdata）',
  JSON.stringify(gotIds) === JSON.stringify(wantIds),
  JSON.stringify(gotIds));

const variants = probe.blocks.map((b) => b.variant);
check('分组块配色变体 = api / pkg（紫 / 灰）',
  JSON.stringify(variants) === JSON.stringify(['api', 'pkg']), JSON.stringify(variants));

const xs = ['constants', 'variables', 'functions', 'types', 'tzdata'].map((k) => probe.rects[k]?.x);
check('★ tzdata 与四个类别行处在同一缩进层（x 全等）',
  new Set(xs).size === 1 && xs.every((v) => typeof v === 'number'),
  'x = ' + JSON.stringify(xs));

const tz = probe.rects.tzdata;
// 旧横轴位置实测 x≈243 / 容器宽 259 ≈ 94%；嵌套后应为 ~45%。
// ⚠️ 不能拿 `time.x` 当基准：行的 `min-width:100%` 让父行 x 恒为 0，比不出东西。
const tzRatio = tz ? tz.x / probe.containerWidth : 1;
check('★ tzdata 不再被推到父行右侧（旧位置占容器宽 ≈94%，现在必须 < 60%）',
  !!tz && tzRatio < 0.6,
  `tzdata.x=${tz?.x} / 容器宽 ${probe.containerWidth} = ${(tzRatio * 100).toFixed(0)}%`);

check('tzdata 行不出界（右缘 ≤ 树容器右缘）',
  !!tz && tz.right <= probe.containerRight,
  `tzdata.right=${tz?.right}  container.right=${probe.containerRight}（容器宽 ${probe.containerWidth}）`);

for (const c of checks) console.log(`${c.ok ? 'PASS' : 'FAIL'}  ${c.name}  ${c.detail ? '[' + c.detail + ']' : ''}`);

try {
  await evaluate(`(() => {
    const row = document.querySelector('.tree-node-row[data-tree-node-id="tree_go_std_time/types"]');
    if (row) row.scrollIntoView({ block: 'center' });
    return true;
  })()`, sessionId);
  await new Promise((r) => setTimeout(r, 600));
  const box = await evaluate(`(() => {
    const el = document.querySelector('#tree-container');
    const b = el.getBoundingClientRect();
    return { x: Math.round(b.x), y: Math.round(b.y), width: Math.round(b.width), height: Math.min(Math.round(b.height), 900) };
  })()`, sessionId);
  fs.mkdirSync(OUT, { recursive: true });
  const shot = await send('Page.captureScreenshot', { clip: { ...box, scale: 1 } }, sessionId);
  const p = path.join(OUT, 'tree-time-nesting.png');
  fs.writeFileSync(p, Buffer.from(shot.data, 'base64'));
  console.log('截图: ' + path.relative(ROOT, p));
} catch (error) {
  console.log('截图失败（不影响断言结论）:', error.message);
}

chrome.kill('SIGKILL');
try { fs.rmSync(profile, { recursive: true, force: true }); } catch {}
const failed = checks.filter((c) => !c.ok);
console.log(failed.length === 0 ? `全部通过（${checks.length} 项）` : `失败 ${failed.length} / ${checks.length}`);
setTimeout(() => process.exit(failed.length === 0 ? 0 : 1), 300);
