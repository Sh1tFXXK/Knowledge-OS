#!/usr/bin/env node
/**
 * 独立验证 go-stdlib-rootcontent-zh 批次（不 import 任何 apply 脚本——本批翻译是用户在飞完成的，
 * 本脚本只做「结算前核验」）。
 *
 * 盘面：data/node-pool.json 中 158 张标准库卡片的 card.rootContent 由英文替换为中文，
 * 其余一切（键集、tabs、其他字段、其余五个 data 文件）逐字节不变。
 *
 *   node scripts/verify-go-stdlib-rootcontent-zh.mjs <backupDir>
 *
 * 断言来源：备份目录（= HEAD 六文件快照，批前）↔ 当前工作树。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const backupDir = path.resolve(process.argv[2] ?? '');
if (!backupDir || !fs.existsSync(path.join(backupDir, 'node-pool.json'))) {
  console.error('用法: node scripts/verify-go-stdlib-rootcontent-zh.mjs <backupDir>');
  process.exit(1);
}

const read = (f) => fs.readFileSync(f);
const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const hasCJK = (s) => /[\u4e00-\u9fff]/.test(s);

let pass = 0;
let fail = 0;
const ok = (cond, msg) => {
  if (cond) { pass++; console.log(`  ✅ ${msg}`); }
  else { fail++; console.log(`  ❌ ${msg}`); }
};

/* ---- V1 · 范围门：其余五文件逐字节不变，node-pool 已变化 ---- */
console.log('【V1 · 写集范围】');
for (const f of ['tree-data.json', 'knowledge-edges.json', 'questions.json', 'evolution-events.json', 'version-chains.json']) {
  const a = read(path.join(backupDir, f));
  const b = read(path.join(root, 'data', f));
  ok(a.equals(b), `${f} 逐字节不变（${b.length} B）`);
}
ok(!read(path.join(backupDir, 'node-pool.json')).equals(read(path.join(root, 'data', 'node-pool.json'))), 'node-pool.json 已变化');

/* ---- V2 · 池内容断言 ---- */
console.log('【V2 · node-pool 差集】');
const before = readJson(path.join(backupDir, 'node-pool.json'));
const after = readJson(path.join(root, 'data', 'node-pool.json'));

const beforeKeys = Object.keys(before);
const afterKeys = Object.keys(after);
ok(beforeKeys.length === afterKeys.length, `键集规模不变（${beforeKeys.length} → ${afterKeys.length}）`);
const removed = beforeKeys.filter((k) => !after[k]);
const added = afterKeys.filter((k) => !before[k]);
ok(removed.length === 0 && added.length === 0, `零删除、零新增（removed=${removed.length}, added=${added.length}）`);

// 逐键比对：除 card.rootContent 外必须深度相等
const strip = (n) => {
  const c = JSON.parse(JSON.stringify(n));
  if (c.card) delete c.card.rootContent;
  return JSON.stringify(c);
};
const modified = beforeKeys.filter((k) => JSON.stringify(before[k]) !== JSON.stringify(after[k]));
const structural = modified.filter((k) => strip(before[k]) !== strip(after[k]));
ok(structural.length === 0, `除 rootContent 外零结构改动（结构性差异键：${structural.length}${structural.length ? ' → ' + structural.slice(0, 5).join('、') : ''}）`);
ok(modified.length === 158, `改动卡恰 158 张（实际 ${modified.length}）`);

// 每张被改卡：旧值无中文（英文 go doc 首句），新值含中文且不是空壳
let allGo = true;
let dirOk = 0;
for (const k of modified) {
  const b = before[k].card?.rootContent ?? '';
  const a = after[k].card?.rootContent ?? '';
  if (!/^k_go_/.test(k)) allGo = false;
  if (!hasCJK(b) && hasCJK(a) && a.length >= 8 && /。$/.test(a)) dirOk++;
}
ok(allGo, `158 张改动卡全部属 Go 域（k_go_*）`);
ok(dirOk === 158, `158 条全部满足「旧英文 → 新中文、非空、句号收尾」（实际 ${dirOk}）`);

// tabs 未被波及
const tabsTouched = modified.filter((k) => JSON.stringify(before[k].card?.tabs ?? []) !== JSON.stringify(after[k].card?.tabs ?? []));
ok(tabsTouched.length === 0, `tabs 零改动（实际 ${tabsTouched.length}）`);

// 完成后标准库子树零英文 rootContent
const tree = readJson(path.join(root, 'data/tree-data.json'));
let std = null;
(function w(n) { if (n.id === 'tree_go_标准库') { std = n; return; } for (const c of n.children || []) w(c); })(tree);
const refs = [];
(function collect(n) { if (n.nodeRef) refs.push(n.nodeRef); for (const c of n.children || []) collect(c); })(std);
const stillEn = refs.filter((r) => after[r] && /^Package /.test(after[r].card?.rootContent ?? '') && !hasCJK(after[r].card.rootContent));
ok(stillEn.length === 0, `标准库子树 ${refs.length} 张卡零英文 rootContent 残留（实际 ${stillEn.length}）`);

console.log(`\n${fail === 0 ? '✅' : '❌'} verify 完成：${pass} 过 / ${fail} 挂`);
process.exit(fail === 0 ? 0 : 1);
