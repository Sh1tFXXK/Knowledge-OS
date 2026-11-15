/**
 * TZDATA-CARD 验收探针 —— 「按官方写满」之后，卡在**渲染层**是否真的成型。
 *
 * 断言（DOM 实测，不看文案数量）：
 *   1. 卡身份：右栏 supertag 含 `time/tzdata`（读态无标题元素，只能用 supertag 认卡）。
 *   2. 内容到位：正文含官方 Overview 四段的关键短语与「本包没有导出任何符号」的结论。
 *   3. ★ 两张管道表格**真的被解析成 <table>** —— 行数 [3, 5]（`rows.length` 含表头 `<tr>`：
 *      第一张 = 1 表头 + 2 数据，第二张 = 1 表头 + 4 数据）；
 *      对照组：正文里不得残留裸的 `| --- |` 分隔行（那说明管道表格被当成普通段落）。
 *   4. ★ 至少有一个【…】callout 渲染成 h4（标题含「典型场景」），证明 callout 分支生效。
 *   5. ★ 反向对照：正文里**不得**出现 `<ol>` —— 本项目 MarkdownView 把 `1. ` 也渲染成
 *      <ul> 圆点，若出现 <ol> 说明渲染器变了、本卡的表格替代方案可重新评估。
 *
 * 用法：
 *   CODEBUDDY_SAFE_DELETE_ENABLED=0 node node_modules/vite/bin/vite.js preview --port 4196 --host=127.0.0.1
 *   node scripts/probe-tzdata-card.mjs
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const CHROME = process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PORT = process.env.PREVIEW_PORT ?? '4196';
const OUT = process.env.SHOT_DIR ?? path.join(ROOT, 'outputs');

const MUSTS = ['嵌入式副本', '450 KB', 'main 包', 'timetzdata', '本包没有导出任何符号',
  'ZONEINFO', '$GOROOT/lib/time/zoneinfo.zip', '典型场景'];

const OPEN_CHAIN = [
  'demo_cs',
  'tree_1783260209337_u6gsoz',
  'tree_acm2012_software_notations_tools_programming_languages',
  'tree_1786618025853_3qn55e',
  'tree_go_标准库',
  'tree_go_time',
];

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'tzdatacard-'));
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
  await new Promise((r) => setTimeout(r, 240));
}

await evaluate(`(() => {
  const row = document.querySelector('.tree-node-row[data-tree-node-id="tree_go_std_time/tzdata"]');
  if (row) { row.scrollIntoView({ block: 'center' }); row.click(); }
  return true;
})()`, sessionId);
await new Promise((r) => setTimeout(r, 1500));

const panel = await evaluate(`(() => {
  const p = document.querySelector('.explanation-panel') || document.querySelector('.right-panel-body');
  const tagBox = document.querySelector('.explanation-card-supertag-inline');
  const md = document.querySelector('.markdown-view');
  const tables = [...(md?.querySelectorAll('table') || [])].map((t) => t.rows.length);
  const h4 = [...(md?.querySelectorAll('h4') || [])].map((h) => h.textContent.replace(/\\s+/g, ' ').trim());
  return {
    tags: (tagBox?.innerText || '').replace(/\\s+/g, ' ').trim(),
    text: (p?.innerText || '').replace(/\\s+/g, ' '),
    html: (md?.innerHTML || ''),
    tables,
    h4,
    olCount: md ? md.querySelectorAll('ol').length : -1,
    mdFound: !!md,
  };
})()`, sessionId);

const checks = [];
const check = (name, ok, detail = '') => checks.push({ name, ok, detail });

check('右栏是该卡的读态（.markdown-view 存在）', panel.mdFound);
check('卡身份：supertag 含 time/tzdata', panel.tags.includes('time/tzdata'), panel.tags);
const miss = MUSTS.filter((m) => !panel.text.includes(m));
check(`正文含官方四段 + 结论 + 查找顺序 ${MUSTS.length} 个关键短语`, miss.length === 0,
  miss.length ? '未命中 ' + miss.join(' ｜ ') : '');
check('两张管道表格解析成 <table>，行数 [3, 5]（含表头）',
  JSON.stringify(panel.tables) === JSON.stringify([3, 5]), JSON.stringify(panel.tables));
check('对照：正文不残留裸的 `| --- |` 分隔行', !panel.text.includes('| --- |'));
check('callout 渲染成 h4 且标题为「典型场景」',
  panel.h4.some((h) => h.includes('典型场景')), JSON.stringify(panel.h4));
check('对照：正文不含 <ol>（本项目 1. 也走 <ul> 圆点）', panel.olCount === 0, 'ol=' + panel.olCount);

for (const c of checks) console.log(`${c.ok ? 'PASS' : 'FAIL'}  ${c.name}  ${c.detail ? '[' + c.detail + ']' : ''}`);

try {
  await evaluate(`(() => {
    const s = document.createElement('style');
    s.textContent = '.explanation-panel{flex:1 1 auto!important;min-height:760px!important}';
    document.head.appendChild(s);
    return true;
  })()`, sessionId);
  await new Promise((r) => setTimeout(r, 600));
  const box = await evaluate(`(() => {
    const el = document.querySelector('.explanation-panel') || document.querySelector('.right-panel-body');
    const b = el.getBoundingClientRect();
    return { x: Math.round(Math.max(0, b.x)), y: Math.round(Math.max(0, b.y)), width: Math.round(b.width), height: Math.min(Math.round(b.height), 820) };
  })()`, sessionId);
  fs.mkdirSync(OUT, { recursive: true });
  const shot = await send('Page.captureScreenshot', { clip: { ...box, scale: 1 } }, sessionId);
  const p = path.join(OUT, 'tzdata-card.png');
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
