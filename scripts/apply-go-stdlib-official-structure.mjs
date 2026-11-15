#!/usr/bin/env node
/**
 * go-stdlib-official-structure（v1）：标准库子树按 pkg.go.dev/std 官方目录重建。
 *
 * 盘面：
 *   - data/tree-data.json：tree_go_标准库 的 29 条既有条目（容器 + 27 扁平包 + sync 下的 Mutex 加锁机制随树保留）
 *     → 重建为官方目录层级：51 个顶级条目（8 纯分组 + 43 顶级包），共 195 条目（1 容器 + 8 分组 + 185 包 + 1 Mutex 机制）。
 *   - data/node-pool.json：
 *     · 27 张既有包卡复用原节点（k_go_fmt…k_go_testing，v3 的 methods tabs 原样保留，内容零改写）
 *     · k_go_标准库 容器卡补 rootContent（原为空串）
 *     · k_go_mutex_加锁 卡不动（树位置从 sync 下原样带过来）
 *     · 新增 8 张分组卡（k_go_std_archive…k_go_std_text）+ 158 张包卡（k_go_std_<path>，rootContent = 官方 synopsis；27 张既有包卡按官方全路径复用）
 *     · 零删除实体：4149 个既有实体全部保留
 *   - data/knowledge-edges.json / questions / evolution-events / version-chains：零改动（逐字节不变）
 *
 * 运行：
 *   node scripts/apply-go-stdlib-official-structure.mjs            # dry-run：只预检，不写盘
 *   node scripts/apply-go-stdlib-official-structure.mjs --apply    # 备份 → 原子写 → 回读校验
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const APPLY = process.argv.includes('--apply');
process.chdir(root);

const F = {
  pool: 'data/node-pool.json',
  tree: 'data/tree-data.json',
  edges: 'data/knowledge-edges.json',
  questions: 'data/questions.json',
  evo: 'data/evolution-events.json',
  vc: 'data/version-chains.json',
};

const log = (...a) => console.log(...a);
const ck = (ok, msg) => {
  if (!ok) { log(`  ❌ ${msg}`); throw new Error(`GATE FAIL: ${msg}`); }
  log(`  ✅ ${msg}`);
};
const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const headBytes = (rel) => execFileSync('git', ['-C', root, 'show', `HEAD:${rel}`], { maxBuffer: 1 << 28 });

/* ------- 官方目录真源：pkg.go.dev/std@go1.27.1 页面清单（outputs/tmp-page-std-list.txt） ------- */
/* 注：pkg.go.dev/std 为准 → 真源取官方页面而非本机 go list std（本机 Go 1.25.1 比
   官方页面少 12 个 1.26/1.27 新增/转正包，如 encoding/json/v2、simd、uuid、builtin）。 */

const pub = fs.readFileSync('outputs/tmp-page-std-list.txt', 'utf8').split(/\r?\n/).filter(Boolean).sort();
// 1.27 页面金丝雀：这两个包是 1.26/1.27 才进官方目录的，若缺失说明页面清单版本不对
ck(pub.includes('encoding/json/v2') && pub.includes('simd'), '官方清单含 1.26/1.27 新增包（encoding/json/v2、simd）');
ck(!pub.some((p) => p.split('/').includes('internal')), '官方清单无 internal 包');

/* synopsis（官方包概述）真源：outputs/tmp-page-synopsis.json（pkg.go.dev/std 页面逐行抽取） */
const synopsisMap = readJson('outputs/tmp-page-synopsis.json');

/** 官方 synopsis → 卡片 rootContent：合并软换行，按句边界截到 ~320 字符 */
const tidy = (pkg) => {
  const raw = synopsisMap[pkg] || '';
  let s = raw.replace(/\s+/g, ' ').trim();
  if (s.length > 320) {
    const cut = s.slice(0, 320);
    const i = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('.)'));
    s = i > 40 ? cut.slice(0, i + 1) : cut.slice(0, cut.lastIndexOf(' '));
  }
  return s;
};

/* ------------------------- 既有 27 包：官方全路径 → 既有节点/树条目 映射 ------------------------- */
/* 注：旧树里 http/json/xml/atomic/filepath 用短名，官方全路径分别为 net/http、encoding/json、
   encoding/xml、sync/atomic、path/filepath —— 这 5 张卡代表的正是完整包，按全路径复用。 */

const NODE_OF_PATH = {
  fmt: 'k_go_fmt', strings: 'k_go_strings', strconv: 'k_go_strconv', bytes: 'k_go_bytes',
  unicode: 'k_go_unicode', io: 'k_go_io', bufio: 'k_go_bufio', os: 'k_go_os',
  path: 'k_go_path', 'path/filepath': 'k_go_filepath', time: 'k_go_time', sort: 'k_go_sort',
  math: 'k_go_math', regexp: 'k_go_regexp', log: 'k_go_log', net: 'k_go_net',
  'net/http': 'k_go_http', encoding: 'k_go_encoding', 'encoding/json': 'k_go_json', 'encoding/xml': 'k_go_xml',
  sync: 'k_go_sync', 'sync/atomic': 'k_go_atomic', context: 'k_go_context', errors: 'k_go_errors',
  reflect: 'k_go_reflect', unsafe: 'k_go_unsafe', testing: 'k_go_testing',
};
const TREE_OF_PATH = {
  ...Object.fromEntries(Object.entries(NODE_OF_PATH).map(([p, n]) => [p, n.replace(/^k_/, 'tree_')])),
  'path/filepath': 'tree_go_filepath', 'net/http': 'tree_go_http',
  'encoding/json': 'tree_go_json', 'encoding/xml': 'tree_go_xml', 'sync/atomic': 'tree_go_atomic',
};
const KEEP_PATHS = new Set(Object.keys(NODE_OF_PATH)); // 27 个既有包的官方全路径
ck(Object.keys(NODE_OF_PATH).length === 27, '既有映射恰 27 条');
const segOf = (p) => p.split('/')[0];

/* --------------------------------- 前置门 --------------------------------- */

log(`══ go-stdlib-official-structure v1 · ${APPLY ? 'APPLY（写盘）' : 'DRY-RUN（只预检）'} ══\n`);

log('【前置门】基线');
for (const rel of [F.tree, F.edges, F.questions, F.evo, F.vc]) {
  const work = fs.readFileSync(rel);
  ck(work.equals(headBytes(rel)), `${rel} 工作树 ≡ HEAD（${work.length} B，无漂移）`);
}
// node-pool 工作树含未提交的 v3 methods tabs（即本批基线）：验证 v3 终态标记
const poolBefore = readJson(F.pool);
ck(Object.keys(poolBefore).length === 4149, `池基数 4149（实际 ${Object.keys(poolBefore).length}）`);
{
  const std27 = Object.values(NODE_OF_PATH);
  const withMethods = std27.filter((id) => poolBefore[id]?.card?.tabs?.some((t) => t.id === 'methods')).length;
  ck(withMethods === 27, `v3 终态：27 张标准库包卡均带 methods tab（实际 ${withMethods}）`);
}
ck(!Object.keys(poolBefore).some((id) => id.startsWith('k_go_std_')), '无 k_go_std_* 既有实体（id 段空闲）');

const treeBefore = readJson(F.tree);
let stdNode;
{
  const find = (n) => { if (n.id === 'tree_go_标准库') stdNode = n; for (const c of n.children || []) find(c); };
  find(treeBefore);
}
ck(!!stdNode, 'tree_go_标准库 在位');
ck(stdNode.children.length === 27, `标准库子树现有 27 条扁平条目（实际 ${stdNode.children.length}）`);
let oldStdCount = 0; { const wOld = (e) => { oldStdCount++; for (const c of e.children || []) wOld(c); }; wOld(stdNode); }
ck(oldStdCount === 29, `旧标准库子树 29 条目（容器 1 + 27 扁平 + 1 Mutex 机制，实际 ${oldStdCount}）`);
let mutexEntry;
{
  const syncEntry = stdNode.children.find((c) => c.id === 'tree_go_sync');
  ck(!!syncEntry && syncEntry.children?.length === 1 && syncEntry.children[0].id === 'tree_go_mutex_加锁', 'Mutex 加锁机制条目挂在 sync 下');
  mutexEntry = syncEntry.children[0];
}
const totalTreeBefore = (() => { let n = 0; const w = (x) => { n++; for (const c of x.children || []) w(c); }; w(treeBefore); return n; })();
ck(totalTreeBefore === 3327, `全树 3327 条目（实际 ${totalTreeBefore}）`);

/* --------------------------------- 构建官方目录树 + 新卡 --------------------------------- */

log('\n【变更】构建官方目录盘面（内存）');

// 1) 路径 → 节点 id / 树 id
const nodeOf = (p) => NODE_OF_PATH[p] || `k_go_std_${p}`;
const treeIdOf = (p) => TREE_OF_PATH[p] || `tree_go_std_${p}`;

// 2) 纯分组：路径是中间段但自身不是包（archive/compress/container/database/debug/go/index/text）
const pureGroups = new Set();
for (const p of pub) {
  const segs = p.split('/');
  for (let i = 1; i < segs.length; i++) {
    const parent = segs.slice(0, i).join('/');
    if (!pub.includes(parent)) pureGroups.add(parent);
  }
}
ck(pureGroups.size === 8, `纯分组恰 8（实际 ${pureGroups.size}）：${[...pureGroups].sort().join(',')}`);

// 3) 新增池实体（分组卡 + 未有卡包卡）
const newNodes = {}; // id → node
let reused = 0, groupCards = 0, pkgCards = 0;
for (const g of pureGroups) {
  const id = nodeOf(g);
  if (newNodes[id] || poolBefore[id]) throw new Error(`id 冲突：${id}`);
  const kids = pub.filter((x) => segOf(x) === g && x !== g).map((x) => x.split('/').pop());
  newNodes[id] = {
    id, label: g.split('/').pop(), kind: 'concept', tags: [g, 'go', '标准库'],
    card: {
      nodeId: id, title: g,
      rootContent: `「${g}」是 Go 标准库官方目录（pkg.go.dev/std）的分组，本身不是包；包含 ${kids.length} 个子包：${kids.join('、')}。`,
      tabs: [],
    },
  };
  groupCards++;
}
for (const p of pub) {
  if (KEEP_PATHS.has(p)) { reused++; continue; } // 27 张既有卡按官方全路径复用
  const id = nodeOf(p);
  if (newNodes[id] || poolBefore[id]) throw new Error(`id 冲突：${id}`);
  const synopsis = tidy(p);
  ck(synopsis.length > 15, `${p} synopsis 非空（${synopsis.length} 字符）`);
  newNodes[id] = {
    id, label: p.split('/').pop(), kind: 'concept', tags: [p, 'go', '标准库'],
    card: { nodeId: id, title: p, rootContent: synopsis, tabs: [] },
  };
  pkgCards++;
}
log(`  ✅ 新增实体 ${Object.keys(newNodes).length} = 分组 ${groupCards} + 包 ${pkgCards}；既有复用 ${reused}（27 包卡兼任自身路径分组卡）`);

// 3) 树重建：路径字典序（与 pkg.go.dev/std 一致），包挂最近公共祖先（包或纯分组），纯分组作中间层
const stdSubtree = { id: 'tree_go_标准库', name: '标准库', nodeRef: 'k_go_标准库', children: [] };
const groupRoots = new Map(); // 纯分组路径 → entry（如 archive、net 之上的中间层）
for (const p of pub) {
  const segs = p.split('/');
  for (let i = 1; i < segs.length; i++) {
    const g = segs.slice(0, i).join('/');
    if (!pub.includes(g) && !groupRoots.has(g)) {
      groupRoots.set(g, { id: treeIdOf(g), name: g.split('/').pop(), nodeRef: nodeOf(g), children: [] });
    }
  }
}
const byPath = new Map();
for (const p of pub) byPath.set(p, { id: treeIdOf(p), name: p.split('/').pop(), nodeRef: nodeOf(p), children: [] });
const parentOf = (p) => {
  // 最近公共祖先：路径前缀里最长的既有包，否则首段纯分组，否则容器
  const segs = p.split('/');
  for (let i = segs.length - 1; i >= 1; i--) {
    const anc = segs.slice(0, i).join('/');
    if (pub.includes(anc)) return byPath.get(anc);
  }
  return groupRoots.get(segs[0]) ?? stdSubtree;
};
for (const g of groupRoots.values()) stdSubtree.children.push(g);
for (const p of pub) {
  const parent = parentOf(p);
  if (!parent) throw new Error(`找不到父条目：${p}`);
  parent.children.push(byPath.get(p));
}
// Mutex 加锁机制条目原样挂回 sync 下（尾位）
byPath.get('sync').children.push(mutexEntry);
stdSubtree.children.sort((a, b) => (a.name < b.name ? -1 : 1));

let stdCount = 0;
const countAll = (e) => { stdCount++; for (const c of e.children) countAll(c); };
countAll(stdSubtree);
log(`  ✅ 标准库子树重建完成：${stdCount} 条目（容器 1 + 顶级 ${stdSubtree.children.length} = 8 分组 + ${stdSubtree.children.length - 8} 顶级包 + 其余嵌套）`);

// 4) 容器卡补 rootContent（原为空串）
const pool = { ...poolBefore, ...newNodes };
pool['k_go_标准库'].card.rootContent = `Go 标准库（standard library）。子树按 pkg.go.dev/std 官方目录组织：${stdSubtree.children.length} 个顶级条目、${pub.length} 个公共包；分组卡（archive/compress/container/database/debug/go/index/text）只是目录导航，本身不是包。internal/ 与 vendor/ 不属受支持 API 面，未收录。`;

/* --------------------------------- 一致性自检 --------------------------------- */

log('\n【目标盘面自检】');
ck(Object.keys(pool).length === 4149 + Object.keys(newNodes).length, `池基数 ${4149 + Object.keys(newNodes).length}（实际 ${Object.keys(pool).length}）`);
for (const [id, n] of Object.entries(newNodes)) ck(!!n.card && (n.card.rootContent ?? '').length > 15, `新卡内容完整：${id}`);
// 零删除实体
for (const id of Object.keys(poolBefore)) ck(!!pool[id], `既有实体保留：${id}`);
// v3 methods tabs 原样
let methodsOk = 0;
for (const id of Object.values(NODE_OF_PATH)) {
  const t = poolBefore[id]?.card?.tabs?.find((x) => x.id === 'methods');
  if (t && JSON.stringify(t) === JSON.stringify(pool[id].card.tabs.find((x) => x.id === 'methods'))) methodsOk++;
}
ck(methodsOk === 27, '27 张既有包卡 methods tab 逐字节保留');
// 树：节点引用全部在池
const refs = [];
const collect = (e) => { refs.push(e.nodeRef); for (const c of e.children) collect(c); };
collect(stdSubtree);
ck(refs.length === stdCount && refs.every((r) => !!pool[r]), `标准库子树 ${refs.length} 条 nodeRef 全部在池`);
ck(new Set(refs).size === refs.length, '子树内 nodeRef 无重复');
// 全树总量
let totalAfter = 0; const w2 = (x) => { totalAfter++; for (const c of x.children || []) w2(c); };
w2(treeBefore);
// 用重建后的子树替换原容器（深拷贝结构；其余全树零改写）
const replaceStd = (n) => {
  if (n.id === 'tree_go_标准库') { n.children = stdSubtree.children; return; }
  for (const c of n.children || []) replaceStd(c);
};
const treeAfter = treeBefore;
replaceStd(treeAfter);
totalAfter = 0; w2(treeAfter);
ck(totalAfter === totalTreeBefore - oldStdCount + stdCount, `全树 ${totalTreeBefore} → ${totalAfter}（-${oldStdCount} 旧条目 +${stdCount} 新条目）`);
// 官方结构抽查（对照 pkg.go.dev/std 页面）
ck(stdSubtree.children.map((c) => c.name).slice(0, 5).join(',') === 'archive,bufio,builtin,bytes,cmp', '顶级序 = 官方序（archive,bufio,builtin,bytes,cmp…）');
ck(groupRoots.get('archive').children.map((c) => c.name).join(',') === 'tar,zip', 'archive 分组下 = tar,zip');
ck(byPath.get('encoding/json').children.map((c) => c.id).join(',') === 'tree_go_std_encoding/json/jsontext,tree_go_std_encoding/json/v2', 'encoding/json 下 = jsontext,v2（官方子目录）');
ck(byPath.get('net/http').children.length === 7, 'net/http 下 7 个公共子包（cgi/cookiejar/fcgi/httptest/httptrace/httputil/pprof）');
ck(byPath.get('crypto').children.length >= 20, `crypto 子包齐全（${byPath.get('crypto').children.length}）`);
ck(groupRoots.get('text').children.map((c) => c.name).join(',') === 'scanner,tabwriter,template', 'text 分组下 = scanner,tabwriter,template');
ck(byPath.get('sync').children.map((c) => c.name).join(',') === 'atomic,Mutex 加锁', 'sync 下 = atomic + Mutex 加锁（机制条目带过来了）');

/* --------------------------------- 落盘 --------------------------------- */

if (!APPLY) {
  log('\nDRY-RUN 完成：全部门通过，目标盘面自洽。加 --apply 落盘。');
  process.exit(0);
}

const ts = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const backupDir = path.join(root, 'data/backups/go-stdlib-official-structure-v1-' + ts);
fs.mkdirSync(backupDir, { recursive: true });
for (const f of ['node-pool.json', 'tree-data.json', 'knowledge-edges.json', 'questions.json', 'evolution-events.json', 'version-chains.json']) {
  fs.copyFileSync(path.join(root, 'data', f), path.join(backupDir, f));
}
let headSha = 'unknown';
try { headSha = execFileSync('git', ['-C', root, 'rev-parse', '--short', 'HEAD']).toString().trim(); } catch { /* noop */ }
fs.writeFileSync(path.join(backupDir, 'journal.txt'), [
  'batch: go-stdlib-official-structure v1',
  `baseRef: ${headSha}（tree/edges/questions/evo/vc ≡ HEAD；node-pool = v3 终态 + 本批前状态）`,
  `takenAt: ${new Date().toISOString()}`,
  'mode: apply',
  '六文件 = 落盘前工作树（node-pool 含未提交 v3 methods tabs 基线），可作回滚点',
  '盘面：标准库子树按 pkg.go.dev/std@go1.27.1 官方目录重建；27 既有包卡复用；+8 分组卡 +158 包卡（共 +166 实体）；零删除实体；边等四文件逐字节不变',
].join('\n') + '\n');
log(`\n【备份】data/backups/go-stdlib-official-structure-v1-${ts}/（6 文件）`);

log('【落盘】原子写');
const detectIndent = (text) => { for (const line of text.split('\n')) { const m = line.match(/^(\s+)\S/); if (m) return m[1]; } return ' '; };
const writeJsonAtomic = (file, obj) => {
  const indent = detectIndent(fs.readFileSync(file, 'utf8'));
  const body = JSON.stringify(obj, null, indent);
  const tmp = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, body);
  try { fs.renameSync(tmp, file); } catch (e) {
    if (e.code === 'EPERM' || e.code === 'EEXIST') { fs.writeFileSync(file, body); try { fs.unlinkSync(tmp); } catch { /* noop */ } } else throw e;
  }
};
writeJsonAtomic(F.pool, pool);
writeJsonAtomic(F.tree, treeAfter);

const pool2 = readJson(F.pool);
ck(JSON.stringify(pool2) === JSON.stringify(pool), '回读 node-pool.json ≡ 目标盘面');
const tree2 = readJson(F.tree);
ck(JSON.stringify(tree2) === JSON.stringify(treeAfter), '回读 tree-data.json ≡ 目标盘面');
for (const rel of [F.edges, F.questions, F.evo, F.vc]) {
  ck(fs.readFileSync(rel).equals(headBytes(rel)), `${rel} 逐字节不变（零改动承诺）`);
}

log(`\n✅ APPLY 完成：池 ${Object.keys(pool).length} 实体（+${Object.keys(newNodes).length}）· 树 ${totalAfter} 条目 · 边等四文件零改动。跑独立 verify 确认。`);
