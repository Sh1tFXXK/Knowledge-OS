#!/usr/bin/env node
/**
 * GO-STDLIB-TIME-DEEPEN — 独立核验（不 import apply；从备份 + 当前数据两侧反推）
 *
 * 用法: node scripts/go-stdlib-time-deepen/verify.mjs [--data-dir <dir>] --backup <dir>
 *   --backup  = apply 落盘前备份目录（data/backups/go-stdlib-time-deepen-<ISO>）
 *
 * 核验面：
 *   V1 边/questions/evolution-events/version-chains 四文件：当前 ↔ 备份 逐字节相等
 *   V2 池：键集 before+6、新增恰为六个 k_go_std_time/*、k_go_time 仅 rootContent 变化
 *      （= 旧文 + 指向句）、其余实体逐字节（序列化）零改动
 *   V3 树：节点数 +6、tree_go_time 恰 7 子（六概念序 + tzdata 最后）、六个新叶形态、
 *      tzdata 对象逐字节不变、其余树节点零改动
 *   V4 内容抽查：六卡 rootContent 非空且含各自关键句、tags 三元、kind=concept、
 *      tab id/label 集合、rootContent 无英文成段残留（抽查）
 * 退出码：0 = 全过；1 = 有失败
 */
import fs from 'node:fs';
import path from 'node:path';

const argAt = (flag) => {
  const i = process.argv.indexOf(flag);
  return i >= 0 ? process.argv[i + 1] : undefined;
};
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '../..');
const DATA = path.resolve(argAt('--data-dir') || path.join(ROOT, 'data'));
const BK = path.resolve(argAt('--backup') || '');
if (!BK || !fs.existsSync(path.join(BK, 'node-pool.json'))) {
  console.error('missing/invalid --backup <dir>'); process.exit(1);
}

const readCur = (f) => JSON.parse(fs.readFileSync(path.join(DATA, f), 'utf8'));
const readBk = (f) => JSON.parse(fs.readFileSync(path.join(BK, f), 'utf8'));
const bufCur = (f) => fs.readFileSync(path.join(DATA, f));
const bufBk = (f) => fs.readFileSync(path.join(BK, f));

let pass = 0, fail = 0;
const gate = (desc, ok, actual = '') => {
  ok ? pass++ : fail++;
  console.log((ok ? '✓' : '✗') + ' ' + desc + (actual ? ' — ' + actual : ''));
};

const SLUGS = ['duration', 'time', 'timer', 'location', 'layout', 'monotonic'];
const poolId = (s) => 'k_go_std_time/' + s;
const treeId = (s) => 'tree_go_std_time/' + s;
const NAMES = { duration: 'Duration', time: 'Time', timer: 'Timer 与 Ticker', location: 'Location 时区', layout: 'Format 与 Parse', monotonic: '单调时钟' };
const TITLES = { duration: 'time · Duration 时长', time: 'time · Time 时间点', timer: 'time · Timer 与 Ticker 计时器', location: 'time · Location 时区', layout: 'time · Format 与 Parse 布局', monotonic: 'time · 单调时钟' };
const TABS = { duration: ['format', 'rounding'], time: ['equality', 'serde'], timer: ['go123', 'reset'], location: ['platform'], layout: ['predef', 'elements'], monotonic: ['rules', 'caveats'] };
const PHRASES = {
  duration: ['290 年', '纳秒', '夏令时'],
  time: ['纳秒精度', 'IsZero', '单调时钟'],
  timer: ['NewTimer', '1.23', 'Stop'],
  location: ['夏令时', 'Windows', 'tzdata'],
  layout: ['1136239445', 'RFC3339', '参考时间'],
  monotonic: ['墙上时钟', 'Round(0)', '睡眠'],
};

// ── V1 四文件逐字节 ─────────────────────────────────────────────
for (const f of ['knowledge-edges.json', 'questions.json', 'evolution-events.json', 'version-chains.json']) {
  gate('V1 ' + f + ' 当前 ↔ 备份逐字节相等', bufCur(f).equals(bufBk(f)));
}

// ── V2 池 ────────────────────────────────────────────────────────
const bPool = readBk('node-pool.json');
const cPool = readCur('node-pool.json');
const bKeys = Object.keys(bPool), cKeys = Object.keys(cPool);
gate('V2a 池键集 before+6', cKeys.length === bKeys.length + 6, bKeys.length + '→' + cKeys.length);
const added = cKeys.filter((k) => !bPool[k]);
gate('V2b 新增恰为六个 k_go_std_time/*', JSON.stringify(added.sort()) === JSON.stringify(SLUGS.map(poolId).sort()), added.join(','));
const removed = bKeys.filter((k) => !cPool[k]);
gate('V2c 零删除', removed.length === 0, removed.join(','));
const modified = bKeys.filter((k) => cPool[k] && JSON.stringify(bPool[k]) !== JSON.stringify(cPool[k]));
gate('V2d 被改既有实体恰 1 张（k_go_time）', JSON.stringify(modified) === JSON.stringify(['k_go_time']), modified.join(','));
if (modified.length === 1) {
  const a = JSON.parse(JSON.stringify(bPool.k_go_time)), b = JSON.parse(JSON.stringify(cPool.k_go_time));
  const rcA = a.card.rootContent, rcB = b.card.rootContent;
  delete a.card.rootContent; delete b.card.rootContent;
  gate('V2e k_go_time 除 rootContent 外零改动', JSON.stringify(a) === JSON.stringify(b));
  gate('V2f k_go_time 新 rootContent = 旧文 + 指向句（旧文为前缀）', rcB.startsWith(rcA) && rcB.length > rcA.length &&
    rcB.includes('outputs/go-time-doc.zh.md'), '旧 ' + rcA.length + ' 字 → 新 ' + rcB.length + ' 字');
}
gate('V2g 新卡顶层键序与 kind/tags', SLUGS.every((s) => {
  const n = cPool[poolId(s)];
  return n && JSON.stringify(Object.keys(n)) === JSON.stringify(['id', 'label', 'kind', 'tags', 'card']) &&
    n.kind === 'concept' && JSON.stringify(n.tags) === JSON.stringify(['time/' + s, 'go', '标准库']) &&
    n.label === NAMES[s];
}));
gate('V2h 新卡 card 键序/自洽', SLUGS.every((s) => {
  const c = cPool[poolId(s)].card;
  return JSON.stringify(Object.keys(c)) === JSON.stringify(['nodeId', 'title', 'rootContent', 'tabs']) &&
    c.nodeId === poolId(s) && c.title === TITLES[s];
}));

// ── V3 树 ────────────────────────────────────────────────────────
const bTree = readBk('tree-data.json');
const cTree = readCur('tree-data.json');
const walkAll = (n, out) => { out.push(n); (n.children || []).forEach((c) => walkAll(c, out)); return out; };
const bAll = walkAll(bTree, []), cAll = walkAll(cTree, []);
gate('V3a 树节点 before+6', cAll.length === bAll.length + 6, bAll.length + '→' + cAll.length);
const cParent = cAll.find((n) => n.id === 'tree_go_time');
gate('V3b tree_go_time 恰 7 子：六概念序 + tzdata 最后',
  !!cParent && JSON.stringify((cParent.children || []).map((c) => c.id)) ===
  JSON.stringify([...SLUGS.map(treeId), 'tree_go_std_time/tzdata']));
gate('V3c 六个新叶形态 {id,name,nodeRef,children:[]} 且引用自洽', SLUGS.every((s) => {
  const t = cAll.find((n) => n.id === treeId(s));
  return t && JSON.stringify(Object.keys(t)) === JSON.stringify(['id', 'name', 'nodeRef', 'children']) &&
    t.name === NAMES[s] && t.nodeRef === poolId(s) && t.children.length === 0;
}));
gate('V3d 除 tree_go_time.children 外全树零改动（备份重构期望值整体比对）', (() => {
  // ⚠️ 逐节点 stringify 比对的陷阱：祖先节点级联包含被改的 tree_go_time 子树，必误报。
  // 诚实口径：把备份树的 tree_go_time.children 换成批后期望值，整树序列化须与当前完全相等。
  const expected = JSON.parse(JSON.stringify(bTree));
  const hit = [];
  walkAll(expected, hit);
  const parents = hit.filter((n) => n.id === 'tree_go_time');
  if (parents.length !== 1) return false;
  const p = parents[0];
  p.children = [
    ...SLUGS.map((s) => ({ id: treeId(s), name: NAMES[s], nodeRef: poolId(s), children: [] })),
    p.children.find((c) => c.id === 'tree_go_std_time/tzdata'),
  ];
  return JSON.stringify(expected) === JSON.stringify(cTree);
})());
gate('V3e 六个新树 id 在批前不存在', SLUGS.every((s) => !bAll.some((n) => n.id === treeId(s))));
gate('V3f 新卡各恰被 1 条树条目引用', SLUGS.every((s) => cAll.filter((n) => n.nodeRef === poolId(s)).length === 1));

// ── V4 内容抽查 ──────────────────────────────────────────────────
for (const s of SLUGS) {
  const c = cPool[poolId(s)]?.card;
  gate('V4 ' + s + ' rootContent 非空且含关键句', !!c && c.rootContent.length > 50 && PHRASES[s].every((p) =>
    c.rootContent.includes(p) || c.tabs.some((t) => t.content.includes(p))),
    c ? String(c.rootContent.length) + ' 字' : '缺失');
  gate('V4 ' + s + ' tabs id 集合', !!c && JSON.stringify(c.tabs.map((t) => t.id)) === JSON.stringify(TABS[s]) &&
    c.tabs.every((t) => t.label && t.content.length > 20));
}
gate('V4x 六卡 rootContent 均无成段英文残留（连续 60+  ASCII 字母词串 ≤ 1 处/卡，允许 API 名）', SLUGS.every((s) => {
  const rc = cPool[poolId(s)].card.rootContent;
  const hits = rc.match(/[A-Za-z][A-Za-z ]{60,}/g) || [];
  return hits.length <= 1;
}));

console.log('\n════ ' + (fail === 0 ? '全部通过 ' + pass + '/' + pass : '通过 ' + pass + ' · 失败 ' + fail) + ' ════');
process.exit(fail === 0 ? 0 : 1);
