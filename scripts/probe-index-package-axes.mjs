/**
 * 索引视图「包节点双轴形态」验收探针。
 *
 * 断言（全部按 geometry，不看文案）：
 *   1. 容器框带 is-axis-origin，且框内出现 horizontal / vertical 两条引导线；
 *   2. 横轴引导线落在原点框的水平中线上（同一条水平线），起点 = 原点右边缘；
 *   3. 横轴成员（子包）与原点 中心 y 相同 ⇒ 真正与原点同轴，而不是"排到下面去了"；
 *   4. 纵轴引导线起点 = 原点下边缘，x 落在原点左缘附近；
 *   5. 纵轴成员中心 y 全部 > 纵轴起点 ⇒ 确实在纵轴下方；
 *   6. 反向对照：宿主子树里没有分组标签时（默认 tree_go_标准库），一个轴节点都不该出现
 *      —— 防"改一处漏一处"把普通容器也画成坐标轴。
 *
 * 用法：
 *   node node_modules/vite/bin/vite.js preview --port 4194 --host=127.0.0.1
 *   node scripts/probe-index-package-axes.mjs [treeNodeId] [截图路径]
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const CHROME = process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PORT = process.env.PREVIEW_PORT ?? '4194';
const URL_TO_OPEN = `http://127.0.0.1:${PORT}/`;
const TARGET_ID = process.argv[2] ?? 'tree_go_time';
const SHOT_PATH = process.argv[3] ?? 'outputs/index-view-axes.png';
/** 目标节点的祖先链（折叠态不挂载子树，必须自上而下逐级展开） */
const OPEN_CHAIN = [
  'demo_cs',
  'tree_1783260209337_u6gsoz',
  'tree_acm2012_software_notations_tools_programming_languages',
  'tree_1786618025853_3qn55e',
  'tree_go_标准库',
];

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'idxaxes-'));
const chrome = spawn(CHROME, [
  '--headless=new', '--remote-debugging-port=0', '--no-first-run',
  '--disable-extensions', '--hide-scrollbars', '--force-device-scale-factor=1',
  '--window-size=1800,1100', `--user-data-dir=${profile}`, 'about:blank',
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
await send('Page.navigate', { url: URL_TO_OPEN }, sessionId);

let ready = false;
for (let i = 0; i < 60 && !ready; i++) {
  ready = await evaluate(`!!document.querySelector('.tree-node-row')`, sessionId).catch(() => false);
  if (!ready) await new Promise((r) => setTimeout(r, 500));
}
if (!ready) throw new Error('树未渲染');

for (const id of [...OPEN_CHAIN, TARGET_ID]) {
  for (let i = 0; i < 10; i++) {
    const status = await evaluate(`(() => {
      const row = document.querySelector('.tree-node-row[data-tree-node-id=${JSON.stringify(id)}]');
      if (!row) return 'missing';
      const icon = row.querySelector('.tree-node-icon--folder');
      if (icon && icon.getAttribute('aria-expanded') !== 'true') { icon.click(); return 'clicked'; }
      return 'ok';
    })()`, sessionId);
    if (status !== 'missing') break;
    await new Promise((r) => setTimeout(r, 380));
  }
  await new Promise((r) => setTimeout(r, 400));
}

await evaluate(
  `document.querySelector('.tree-node-row[data-tree-node-id=${JSON.stringify(TARGET_ID)}]').click()`,
  sessionId,
);
await new Promise((r) => setTimeout(r, 1200));
await evaluate(`(() => {
  const el = [...document.querySelectorAll('.header-nav-item')].find((x) => x.textContent.includes('时态索引'));
  if (el) el.click();
})()`, sessionId);
await new Promise((r) => setTimeout(r, 2600));

const snapshot = await evaluate(`(() => {
  const box = (el) => {
    const r = el.getBoundingClientRect();
    return {
      cx: Math.round(r.x + r.width / 2), cy: Math.round(r.y + r.height / 2),
      w: Math.round(r.width), h: Math.round(r.height),
      left: Math.round(r.x), top: Math.round(r.y),
    };
  };
  return {
    nodes: [...document.querySelectorAll('.explanation-index-class-node')].map((n) => ({
      ...box(n),
      band: [...n.classList].find((c) => c.startsWith('is-axis-')) ?? null,
      title: (n.querySelector('.explanation-index-class-header')?.textContent || '').trim().slice(0, 20),
    })),
    guides: [...document.querySelectorAll('.explanation-index-axis-guide')].map((g) => ({
      ...box(g),
      orientation: g.dataset.axisGuide,
      label: g.querySelector('.explanation-index-axis-guide-label')?.textContent?.trim(),
    })),
  };
})()`, sessionId);

const origin = snapshot.nodes.find((n) => n.band === 'is-axis-origin');
const hGuide = snapshot.guides.find((g) => g.orientation === 'horizontal');
const vGuide = snapshot.guides.find((g) => g.orientation === 'vertical');
const hMembers = snapshot.nodes.filter((n) => n.band === 'is-axis-horizontal');
const vMembers = snapshot.nodes.filter((n) => n.band === 'is-axis-vertical');

const checks = [];
const check = (name, ok, detail) => checks.push({ name, ok, detail });
const near = (a, b, tol = 2) => Math.abs(a - b) <= tol;

const EXPECT_AXES = process.env.EXPECT_NO_AXES !== '1' && TARGET_ID === 'tree_go_time';
if (EXPECT_AXES) {
  check('原点框存在', !!origin, origin ? origin.title : 'missing');
  check('两条引导线齐全', !!hGuide && !!vGuide, `${snapshot.guides.length} 条`);
  if (origin && hGuide && vGuide) {
    check('横轴引导线落在原点水平中线上', near(hGuide.cy, origin.cy), `${hGuide.cy} vs ${origin.cy}`);
    check('横轴引导线起点 = 原点右边缘', near(hGuide.left, origin.left + origin.w), `${hGuide.left} vs ${origin.left + origin.w}`);
    check('纵轴引导线起点 = 原点下边缘', near(vGuide.top, origin.top + origin.h), `${vGuide.top} vs ${origin.top + origin.h}`);
    check('纵轴引导线位于原点左缘附近', near(vGuide.left, origin.left, 16), `${vGuide.left} vs ${origin.left}`);
    check('存在横轴成员', hMembers.length > 0, hMembers.map((n) => n.title).join(','));
    check('每个横轴成员与原点同一条水平线', hMembers.every((n) => near(n.cy, origin.cy)), hMembers.map((n) => `${n.title}:${n.cy}`).join(','));
    check('每个纵轴成员都在纵轴起点下方', vMembers.length > 0 && vMembers.every((n) => n.cy > vGuide.top), vMembers.map((n) => `${n.title}:${n.cy}`).join(','));
  }
} else {
  check('无分组的容器不应出现任何轴节点', snapshot.nodes.every((n) => !n.band) && snapshot.guides.length === 0,
    `轴节点 ${snapshot.nodes.filter((n) => n.band).length} / 引导线 ${snapshot.guides.length}`);
}

const failed = checks.filter((c) => !c.ok);
for (const c of checks) console.log(`${c.ok ? 'PASS' : 'FAIL'}  ${c.name}  [${c.detail}]`);

try {
  const canvasRect = await evaluate(`(() => {
    const c = document.querySelector('.index-canvas') || document.querySelector('[class*=index-canvas]');
    const r = c.getBoundingClientRect();
    return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) };
  })()`, sessionId);
  fs.mkdirSync(path.dirname(SHOT_PATH), { recursive: true });
  const shot = await send('Page.captureScreenshot', {
    clip: {
      x: canvasRect.x,
      y: canvasRect.y,
      width: Math.min(canvasRect.w, 1180),
      height: Math.min(canvasRect.h + 40, 940),
      scale: 1,
    },
  }, sessionId);
  fs.writeFileSync(SHOT_PATH, Buffer.from(shot.data, 'base64'));
  console.log(`截图: ${SHOT_PATH}`);
} catch (error) {
  console.log('截图失败（不影响断言结论）:', error.message);
}

chrome.kill('SIGKILL');
try { fs.rmSync(profile, { recursive: true, force: true }); } catch {}
console.log(failed.length === 0 ? `全部通过（${checks.length} 项）` : `失败 ${failed.length} / ${checks.length}`);
setTimeout(() => process.exit(failed.length === 0 ? 0 : 1), 300);
