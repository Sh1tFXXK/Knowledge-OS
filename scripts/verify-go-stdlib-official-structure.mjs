#!/usr/bin/env node
/**
 * 独立验证 go-stdlib-official-structure（v1）批次（不 import apply 脚本，从批前备份快照 + manifest 反推）。
 *
 * v1 盘面：标准库子树按 pkg.go.dev/std@go1.27.1 官方目录重建（29 → 195 条目）；
 *          池 +166（8 分组卡 + 158 包卡，27 张既有包卡按官方全路径复用）；零删除实体；
 *          边/questions/evo/version-chains 逐字节不变。
 *
 *   node scripts/verify-go-stdlib-official-structure.mjs <backupDir>
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const backupDir = path.resolve(process.argv[2] ?? '');
if (!backupDir || !fs.existsSync(path.join(backupDir, 'node-pool.json'))) {
  console.error('用法: node scripts/verify-go-stdlib-official-structure.mjs <backupDir>');
  process.exit(1);
}
const read = (f) => fs.readFileSync(f);
const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const M = readJson('batch-manifests/go-stdlib-official-structure.json');

let pass = 0;
let fail = 0;
const ok = (cond, msg) => {
  if (cond) { pass++; console.log(`  ✅ ${msg}`); }
  else { fail++; console.log(`  ❌ ${msg}`); }
};
const walk = (n, fn) => { fn(n); for (const c of n.children ?? []) walk(c, fn); };

/* ---- V1 · 范围门：仅 node-pool + tree-data 变化，其余四文件逐字节不变 ---- */
console.log('【V1 · 写集范围】');
for (const f of ['knowledge-edges.json', 'questions.json', 'evolution-events.json', 'version-chains.json']) {
  ok(read(path.join(backupDir, f)).equals(read(path.join(root, 'data', f))), `${f} 逐字节不变（零改动承诺）`);
}
ok(!read(path.join(backupDir, 'node-pool.json')).equals(read(path.join(root, 'data', 'node-pool.json'))), 'node-pool.json 已变化');
ok(!read(path.join(backupDir, 'tree-data.json')).equals(read(path.join(root, 'data', 'tree-data.json'))), 'tree-data.json 已变化');

/* ---- V2 · node-pool：+166 新增、零删除、既有卡零改写（除容器卡补 rootContent） ---- */
console.log('【V2 · node-pool】');
const before = readJson(path.join(backupDir, 'node-pool.json'));
const after = readJson(path.join(root, 'data', 'node-pool.json'));
ok(Object.keys(before).length === 4149, `批前池基数 4149（实际 ${Object.keys(before).length}）`);
ok(Object.keys(after).length === 4315, `批后池基数 4315 = 4149 + 166（实际 ${Object.keys(after).length}）`);
const removed = Object.keys(before).filter((k) => !after[k]);
const added = Object.keys(after).filter((k) => !before[k]);
ok(removed.length === 0, `零删除实体（removed=${removed.length}）`);
ok(added.length === 166, `新增恰 166（实际 ${added.length}）`);
const wantNew = [...M.newGroupCardIds, ...M.newPackageCardIds];
ok(wantNew.length === 166 && wantNew.every((id) => added.includes(id)), '新增 id 集合 ≡ manifest writeSet（8 分组 + 158 包）');
ok(added.every((id) => id.startsWith('k_go_std_')), '全部新增 id 落在 k_go_std_ 段');
// 新卡内容完整 + 抽样官方 synopsis 在文
const empty = added.filter((id) => (after[id]?.card?.rootContent ?? '').length <= 15);
ok(empty.length === 0, `166 张新卡 rootContent 全部非空（缺 ${empty.length}）`);
const needles = [
  ['k_go_std_builtin', ['predeclared identifiers']],
  ['k_go_std_encoding/json/v2', ['semantic processing of JSON as specified in RFC 8259']],
  ['k_go_std_encoding/json/jsontext', ['syntactic processing of JSON']],
  ['k_go_std_simd', ['SIMD']],
  ['k_go_std_uuid', ['UUIDs']],
  ['k_go_std_net/http/pprof', ['pprof']],
];
for (const [id, ns] of needles) {
  const c = after[id]?.card?.rootContent ?? '';
  ok(ns.every((n) => c.includes(n)), `${id} rootContent 含官方 synopsis 关键句（${ns.join(' / ')}）`);
}
// 分组卡不是包：内容声明导航属性
ok(['k_go_std_archive', 'k_go_std_text'].every((id) => /官方目录.*分组|分组.*官方目录/.test(after[id].card.rootContent)), '分组卡声明「分组非包」属性');
// 27 张既有包卡逐字节原样（v3 methods tabs 在内）
const reused = Object.entries(M.reusedPathToNodeId);
ok(reused.length === 27, `manifest 复用映射恰 27 条（实际 ${reused.length}）`);
const reusedChanged = reused.filter(([, id]) => JSON.stringify(before[id]) !== JSON.stringify(after[id]));
ok(reusedChanged.length === 0, `27 张既有包卡逐字节原样（changed=${reusedChanged.length}）`);
for (const [, id] of reused.slice(0, 3)) {
  const m = after[id].card.tabs.find((t) => t.id === 'methods');
  ok(!!m && (m.content ?? '').length > 200, `${id} 的 v3 methods tab 在位（${(m?.content ?? '').length} 字）`);
}
// 除 27 复用卡 + 166 新增外，仅容器卡允许变化且只动了 rootContent
const others = Object.keys(before).filter((k) => k !== 'k_go_标准库' && !reused.some(([, id]) => id === k));
const othersChanged = others.filter((k) => JSON.stringify(before[k]) !== JSON.stringify(after[k]));
ok(othersChanged.length === 0, `其余 ${others.length} 张既有实体零改写（changed=${othersChanged.length}）`);
{
  const b = JSON.parse(JSON.stringify(before['k_go_标准库']));
  const a = JSON.parse(JSON.stringify(after['k_go_标准库']));
  b.card.rootContent = '';
  a.card.rootContent = '';
  ok(JSON.stringify(b) === JSON.stringify(a) && (after['k_go_标准库'].card.rootContent ?? '').includes('pkg.go.dev/std'), '容器卡 k_go_标准库 仅补 rootContent（其余字段原样）');
}

/* ---- V3 · tree-data：官方目录结构 ---- */
console.log('【V3 · tree-data】');
const treeBefore = readJson(path.join(backupDir, 'tree-data.json'));
const treeAfter = readJson(path.join(root, 'data', 'tree-data.json'));
let nB = 0; walk(treeBefore, () => nB++);
let nA = 0; walk(treeAfter, () => nA++);
ok(nB === 3327, `批前全树 3327 条目（实际 ${nB}）`);
ok(nA === 3493, `批后全树 3493 = 3327 - 29 + 195（实际 ${nA}）`);
const findStd = (t) => { let r = null; walk(t, (n) => { if (n.id === 'tree_go_标准库') r = n; }); return r; };
const stdB = findStd(treeBefore);
const stdA = findStd(treeAfter);
let cB = 0; walk(stdB, () => cB++);
let cA = 0; walk(stdA, () => cA++);
ok(cB === 29, `批前标准库子树 29 条目（容器 + 27 扁平 + 1 Mutex 机制，实际 ${cB}）`);
ok(cA === 195, `批后标准库子树 195 条目 = 1 容器 + 8 分组 + 185 包 + 1 Mutex 机制（实际 ${cA}）`);
ok(stdA.children.length === 51, `顶级 51 条目 = 8 分组 + 43 顶级包（实际 ${stdA.children.length}）`);
ok(stdA.children.map((c) => c.name).join(',') === M.topLevelOrder.join(','), '顶级条目名序 = manifest 官方序');
const groupNames = stdA.children.map((c) => c.name).filter((n) => M.pureGroups.includes(n));
ok(groupNames.length === 8 && M.pureGroups.every((g) => groupNames.includes(g)), '8 张纯分组条目在顶级（archive/compress/container/database/debug/go/index/text）');
// 官方路径 → 树条目一一对应
const idToEntry = {};
walk(stdA, (n) => { idToEntry[n.id] = n; });
const treeIdOf = (p) => M.reusedPathToTreeId[p] ?? `tree_go_std_${p}`;
const missingTree = M.officialPaths.filter((p) => !idToEntry[treeIdOf(p)]);
ok(M.officialPaths.length === 185 && missingTree.length === 0, `官方 185 包路径全部有对应树条目（缺 ${missingTree.length}）`);
// 官方目录父子关系抽查
ok((idToEntry[treeIdOf('archive')]?.children ?? []).map((c) => c.name).join(',') === 'tar,zip', 'archive 分组下 = tar,zip');
ok((idToEntry[treeIdOf('encoding/json')]?.children ?? []).map((c) => c.name).join(',') === 'jsontext,v2', 'encoding/json 下 = jsontext,v2（官方子目录）');
ok((idToEntry[treeIdOf('net/http')]?.children ?? []).map((c) => c.name).join(',') === 'cgi,cookiejar,fcgi,httptest,httptrace,httputil,pprof', 'net/http 下 7 个公共子包');
ok((idToEntry[treeIdOf('sync')]?.children ?? []).map((c) => c.name).join(',') === 'atomic,Mutex 加锁', 'sync 下 = atomic + Mutex 加锁（机制条目带过来）');
ok((idToEntry[treeIdOf('crypto')]?.children ?? []).length >= 20, `crypto 子包齐全（${(idToEntry[treeIdOf('crypto')]?.children ?? []).length}）`);
// 子树之外的树零改写：两侧都把标准库容器换成空壳后逐字节比较
const hollow = (t) => {
  const c = JSON.parse(JSON.stringify(t));
  walk(c, (n) => { if (n.id === 'tree_go_标准库') { n.children = []; } });
  return JSON.stringify(c);
};
ok(hollow(treeBefore) === hollow(treeAfter), '标准库子树之外的全树零改写（字节级）');

/* ---- V4 · 引用完整性 ---- */
console.log('【V4 · 引用完整性】');
const refs = [];
walk(treeAfter, (n) => { if (n.nodeRef) refs.push([n.id, n.nodeRef]); });
const dangling = refs.filter(([, r]) => !after[r]);
const oldDebt = dangling.filter(([id]) => id === 'key_constraint');
ok(dangling.length === oldDebt.length, `悬空 treebind = 批前旧债 ${oldDebt.length} 条，零新增（共 ${dangling.length} 条）`);
if (oldDebt.length > 0) console.log(`  ℹ️ 批前既有悬空（旧债，非本批引入）：${oldDebt.map(([id, r]) => `${id}→${r}`).join('、 ')}`);
const stdRefs = [];
walk(stdA, (n) => stdRefs.push(n.nodeRef));
ok(stdRefs.length === 195 && stdRefs.every((r) => !!after[r]), '标准库子树 195 条 nodeRef 全部在池');
ok(new Set(stdRefs).size === stdRefs.length, '子树内 nodeRef 无重复');
ok(stdRefs.includes('k_go_mutex_加锁'), 'Mutex 机制卡仍被子树引用');

console.log(`\n══ 独立验证 ${pass + fail} 项：${fail === 0 ? '全部通过 ✅' : `失败 ${fail} 项 ⛔`} ══`);
process.exit(fail === 0 ? 0 : 1);
