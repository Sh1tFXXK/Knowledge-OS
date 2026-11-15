#!/usr/bin/env node
/**
 * TZDATA-CARD — 把 time 的子包 `time/tzdata` 的卡按官方写满。
 *
 * 背景（用户 2026-10-02 口述）：「不用了，目前按照官方来，现在子包 tzdata 也加满」。
 * 前一句 = 取消 A/B/C 重排，`函数` 节点与「构造函数」的现状保持 pkg.go.dev 口径。
 * 后一句 = 把 tzdata 这一支也填满。
 *
 * ⚠️ 前提事实（两个独立信源核过）：**官方 time/tzdata 没有任何导出符号**。
 *   · pkg.go.dev/time/tzdata 的 Index 里 **没有** Constants / Variables / Functions / Types 任何一节，
 *     整页只有 Overview 四段 + Source Files（tzdata.go）。
 *   · 本地 `go doc time/tzdata`（go1.25.1）同样只打印包概述，无导出标识符。
 *   ⇒ 在「按官方来」的口径下，这个节点下面 **没有符号可挂**。它「空」不是漏，
 *     是官方就是一个只靠副作用工作的包。本批因此做的是**把卡写满**，
 *     并把「本包无导出符号」这件事本身写成结论（这才是这个包最要紧的知识）。
 *
 * 变更面（精确）：
 *   1) 池：**只有 1 个实体变化** —— k_go_std_time/tzdata 的 card.rootContent
 *      （345 → ~820 字）。kind / tags / card.title / card.tabs 全部不动。
 *   2) 树：**逐字节零改动**（tzdata 仍是叶子，group 仍是「子包」）。
 *   3) 边 / questions / evolution-events / version-chains：零改动。
 *
 * 内容来源：pkg.go.dev/time/tzdata 的 Overview 四段（逐段覆盖）+ `time.LoadLocation`
 *   官方注释里的时区数据库查找顺序（timetzdata 构建标签、450 KB、main 包导入都是官方原话）。
 *
 * 默认 DRY-RUN；--apply 才写盘（写前备份 → data/backups/tzdata-card-<ISO>/，
 * 原子写 + Windows EPERM 退化，--apply 时若 5173 有 dev server 监听则拒绝）。
 * 用法: node scripts/apply-tzdata-card.mjs [--data-dir <dir>] [--apply]
 */
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import { execFileSync } from 'node:child_process';

const APPLY = process.argv.includes('--apply');
const argAt = (flag) => {
  const i = process.argv.indexOf(flag);
  return i >= 0 ? process.argv[i + 1] : undefined;
};
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const DATA = path.resolve(argAt('--data-dir') || path.join(ROOT, 'data'));
if (!fs.existsSync(path.join(DATA, 'node-pool.json'))) {
  console.error('missing/invalid --data-dir <dir>: ' + DATA); process.exit(1);
}

const DATA_FILES = ['node-pool.json', 'tree-data.json', 'knowledge-edges.json', 'questions.json', 'evolution-events.json', 'version-chains.json'];
const POOL_ID = 'k_go_std_time/tzdata';
const TREE_ID = 'tree_go_std_time/tzdata';
/** 前置指纹：本批动手前的卡正文长度（防在已被改过的盘面上重复叠加） */
const BEFORE_LEN = 345;

const L = (...lines) => lines.join('\n');
const CARD = L(
  '`time/tzdata` 提供时区数据库的**嵌入式副本**。如果程序中任何位置导入了这个包，那么当 `time` 包在系统上找不到 tzdata 文件时，就会改用这份内嵌的信息。',
  '',
  '**本包没有导出任何符号** —— 官方页面没有「常量 / 变量 / 函数 / 类型」四节中的任何一节，整页只有这段概述与一个源文件 `tzdata.go`。所以它下面没有子条目不是漏了，是这个包**只靠副作用工作**：没有可调用的 API。',
  '',
  '**体积代价**：导入这个包会让程序体积增加约 **450 KB**。',
  '',
  '**谁该导入它**：通常应当由程序的 **main 包**导入，而不是由库导入 —— 库一般不应该替程序决定要不要把时区数据库包含进程序里。',
  '',
  '**两种引入方式**',
  '',
  '| 写法 | 说明 |',
  '| --- | --- |',
  '| `import _ "time/tzdata"` | 显式空导入 —— 由代码决定，任何构建方式都生效 |',
  '| `go build -tags timetzdata` | 构建标签 —— 这个包会被**自动导入**，不必改代码 |',
  '',
  '**它排在查找链的最后一位**。`time.LoadLocation` 找不到时区数据库时，官方给出的查找顺序是：',
  '',
  '| 顺序 | 查找位置 |',
  '| --- | --- |',
  '| 1 | `ZONEINFO` 环境变量指向的目录或未压缩 zip |',
  '| 2 | Unix 系统上的标准安装位置 |',
  '| 3 | `$GOROOT/lib/time/zoneinfo.zip` |',
  '| 4 | 被导入过的 `time/tzdata` 包 —— **本包在此兜底** |',
  '',
  '完整说明见「类型 > Location > LoadLocation」子条目。',
  '',
  '【典型场景】容器 / 精简镜像里没有时区数据库，`time.LoadLocation("Asia/Shanghai")` 会失败 —— 在 main 包做一次空导入即可根治。',
);

const pool = JSON.parse(fs.readFileSync(path.join(DATA, 'node-pool.json'), 'utf8'));
const tree = JSON.parse(fs.readFileSync(path.join(DATA, 'tree-data.json'), 'utf8'));
const beforeBuf = {};
for (const f of DATA_FILES) beforeBuf[f] = fs.readFileSync(path.join(DATA, f));
/** ⚠️ 备份池只解析一次：放进循环里每实体 parse 一次 11MB 会跑成小时级 */
const beforePoolSnapshot = JSON.parse(beforeBuf['node-pool.json'].toString('utf8'));
const treeBeforeBuf = beforeBuf['tree-data.json'];

const allTreeNodes = [];
(function walk(node) { allTreeNodes.push(node); (node.children || []).forEach(walk); })(tree);
const findTree = (id) => allTreeNodes.find((n) => n.id === id) || null;

const failures = [];
const gate = (desc, ok, actual = '') => {
  if (!ok) failures.push(desc);
  console.log((ok ? '✓' : '✗') + ' ' + desc + (actual ? ' — ' + actual : ''));
};

// ── 前置断言 ──────────────────────────────────────────────────────
console.log('前置断言：');
const node = pool[POOL_ID];
gate('P1 池实体存在且为 concept：' + POOL_ID,
  !!node && node.kind === 'concept' && !!node.card,
  node ? node.kind : '缺失');
gate('P2 卡正文长度 = 本批动手前的指纹（' + BEFORE_LEN + ' 字）',
  !!node && node.card.rootContent.length === BEFORE_LEN,
  node ? String(node.card.rootContent.length) + ' 字' : '缺失');
const tnode = findTree(TREE_ID);
gate('P3 树节点存在、是叶子、group = 子包、nodeRef 指向本卡',
  !!tnode && tnode.nodeRef === POOL_ID && tnode.group === '子包'
  && Array.isArray(tnode.children) && tnode.children.length === 0,
  tnode ? JSON.stringify({ group: tnode.group, kids: tnode.children.length }) : '缺失');

/**
 * ★ P0 前提自检：用本地 Go 工具链再核一遍「tzdata 无导出符号」。
 *   本批的全部正当性都建立在这个事实上 —— 若官方其实有符号，本批就该改写而不是只写卡。
 *   `go` 不在 PATH 时降级为跳过（不阻塞），但会明说。
 */
let symbolCheck = 'skipped';
try {
  const out = execFileSync('go', ['doc', 'time/tzdata'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 60000 });
  const exported = out.split('\n').filter((l) => /^(func|type|const|var)\s/.test(l.trim()));
  symbolCheck = exported.length === 0 ? 'ok' : 'symbols:' + exported.join('|');
} catch { symbolCheck = 'skipped'; }
if (symbolCheck === 'skipped') {
  console.log('• P0 跳过（PATH 上没有 go）—— 官方无导出符号的结论来自 pkg.go.dev 渲染页');
} else {
  gate('P0 本地 go doc 复核：time/tzdata 无任何导出符号', symbolCheck === 'ok', symbolCheck);
}

gate('P4 新正文覆盖官方 Overview 四段锚点（嵌入式副本 / 450 KB / main 包 / timetzdata）',
  ['嵌入式副本', '450 KB', 'main 包', 'timetzdata'].every((k) => CARD.includes(k)));
gate('P5 新正文明写「本包没有导出任何符号」并否定列举四个节',
  CARD.includes('本包没有导出任何符号') && ['常量', '变量', '函数', '类型'].every((k) => CARD.includes(k)));
gate('P6 新正文含 LoadLocation 查找顺序（官方 4 项，含 ZONEINFO 与 zoneinfo.zip）',
  CARD.includes('ZONEINFO') && CARD.includes('$GOROOT/lib/time/zoneinfo.zip')
  && CARD.includes('标准安装位置') && /被导入过的 `time\/tzdata` 包/.test(CARD));
gate('P7 新正文更长且无 4 空格缩进行（MarkdownView 会吃掉缩进）',
  CARD.length > 500 && !/^ {4,}\S/m.test(CARD), CARD.length + ' 字');
gate('P8 新正文不用「1. 」有序列表（渲染器会当成 <ul> 圆点，数字根本不显示）',
  !/^\d+\.\s/m.test(CARD));

console.log('\n计划变更：');
console.log('  ~ ' + POOL_ID + ' 的 card.rootContent：' + BEFORE_LEN + ' → ' + CARD.length + ' 字');
console.log('  ~ 其余一切（kind / tags / card.title / card.tabs / 树 / 边）零改动');
console.log('  池 ' + Object.keys(pool).length + '（不变）| 树 ' + allTreeNodes.length + '（不变）');

if (failures.length) { console.log('\n前置断言失败 ' + failures.length + ' 项，不写盘'); process.exit(1); }
if (!APPLY) {
  console.log('\n新卡正文：\n' + CARD);
  console.log('\nDRY-RUN OK — 未写盘。加 --apply 落盘。');
  process.exit(0);
}

// ── 铁律 #1：写 data 前 5173 不得有 dev server ─────────────────────
const portBusy = await new Promise((resolve) => {
  const s = net.connect(5173, '127.0.0.1');
  s.once('connect', () => { s.destroy(); resolve(true); });
  s.once('error', () => resolve(false));
  setTimeout(() => { s.destroy(); resolve(false); }, 1500);
});
if (portBusy) { console.error('\n⛔ 127.0.0.1:5173 有 dev server 在监听 —— 先杀掉再 --apply（铁律 #1）'); process.exit(1); }

// ── 写前备份 ──────────────────────────────────────────────────────
const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..+/, '');
const BK = path.join(DATA, 'backups', 'tzdata-card-' + stamp);
fs.mkdirSync(BK, { recursive: true });
for (const f of DATA_FILES) fs.writeFileSync(path.join(BK, f), beforeBuf[f]);
fs.writeFileSync(path.join(BK, 'journal.txt'),
  'tzdata-card 落盘前备份\n时间：' + new Date().toISOString() + '\n文件：' + DATA_FILES.join(', ') +
  '\n变更：仅 ' + POOL_ID + ' 的 card.rootContent（' + BEFORE_LEN + ' → ' + CARD.length +
  ' 字，按 pkg.go.dev/time/tzdata 的 Overview 写满并写明「本包无导出符号」）· 树/边/questions/evo/vc 零改动\n');
console.log('\n备份 → ' + path.relative(ROOT, BK));

// ── 变更：只改这一张卡的 rootContent ───────────────────────────────
const poolCountBefore = Object.keys(pool).length;
const treeCountBefore = allTreeNodes.length;
pool[POOL_ID].card.rootContent = CARD;

// ── 写后断言 ──────────────────────────────────────────────────────
const post = [];
const pgate = (desc, ok, actual = '') => {
  if (!ok) failures.push('POST:' + desc);
  post.push((ok ? '✓' : '✗') + ' ' + desc + (actual ? ' — ' + actual : ''));
};
const allAfter = [];
(function walkAfter(n) { allAfter.push(n); (n.children || []).forEach(walkAfter); })(tree);

pgate('P9 池实体数不变', Object.keys(pool).length === poolCountBefore, poolCountBefore + '→' + Object.keys(pool).length);
pgate('P10 树节点数不变', allAfter.length === treeCountBefore, treeCountBefore + '→' + allAfter.length);
pgate('P11 树逐字节零改动', JSON.stringify(tree) === JSON.stringify(JSON.parse(treeBeforeBuf.toString('utf8'))));
pgate('P12 只有 tzdata 一张卡变化（其余实体逐条全等）', Object.entries(pool).every(([id, n]) => {
  if (id === POOL_ID) return true;
  return JSON.stringify(n) === JSON.stringify(beforePoolSnapshot[id]);
}));
pgate('P13 tzdata 卡除 rootContent 外零改动（kind/tags/card.title/card.tabs 全等）', (() => {
  const keep = (n) => {
    const c = JSON.parse(JSON.stringify(n));
    delete c.card.rootContent;
    return JSON.stringify(c);
  };
  return keep(beforePoolSnapshot[POOL_ID]) === keep(pool[POOL_ID]);
})());
pgate('P14 新正文已落盘', pool[POOL_ID].card.rootContent === CARD);

if (failures.length) {
  console.log(post.join('\n'));
  console.log('\n写后断言失败 ' + failures.length + ' 项，不写盘（备份在 ' + BK + '）');
  process.exit(1);
}

// ── 原子写盘（Windows rename EPERM → 退化原地写）
//    ⚠️ 行尾/末尾换行按各文件现状：node-pool.json 无末尾换行，tree-data.json 有。
const writeAtomic = (file, content) => {
  const fp = path.join(DATA, file);
  const tmp = fp + '.tmp-tzdata-card';
  fs.writeFileSync(tmp, content, 'utf8');
  try { fs.renameSync(tmp, fp); }
  catch { fs.writeFileSync(fp, content, 'utf8'); try { fs.unlinkSync(tmp); } catch { /* noop */ } }
};
writeAtomic('node-pool.json', JSON.stringify(pool, null, 2));
// 树本批零改动 —— 仍走同一条原子写通道，内容与备份逐字节相同
writeAtomic('tree-data.json', JSON.stringify(tree, null, 2) + '\n');

for (const f of ['knowledge-edges.json', 'questions.json', 'evolution-events.json', 'version-chains.json']) {
  if (!fs.readFileSync(path.join(DATA, f)).equals(beforeBuf[f])) {
    console.error('⛔ 落盘后 ' + f + ' 与备份不一致！'); process.exit(1);
  }
}
// 回读校验
const reread = JSON.parse(fs.readFileSync(path.join(DATA, 'node-pool.json'), 'utf8'));
pgate('P15 回读：池 ' + Object.keys(reread).length + ' 实体，tzdata 卡正文 = 计划',
  Object.keys(reread).length === Object.keys(pool).length && reread[POOL_ID].card.rootContent === CARD);

console.log(post.join('\n'));
console.log('\nAPPLY OK — ' + path.relative(ROOT, DATA));
console.log('  池=' + Object.keys(pool).length + ' | 树=' + allAfter.length + ' | 备份=' + path.relative(ROOT, BK));
