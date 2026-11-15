#!/usr/bin/env node
/**
 * 导出「待译散文」给 WorkBuddy 本人阅读的紧凑输入文件。
 *
 * 为什么需要它：batch-*.json 里的 `pending[].segs` 混着代码/签名/骨架，
 * 直接读会浪费上下文（1.21 亿字符里真正要译的只占散文面）。
 * 这里只吐**真散文段**（与 is_prose 同口径），并带上定位坐标，
 * 让我译完能零误差回填。
 *
 * 用法：
 *   node scripts/go-stdlib-full/export-prose.mjs --batch batch-01 --limit 50
 *   node scripts/go-stdlib-full/export-prose.mjs --batch batch-01 --limit 50 --out outputs/.../batch-01.work.json
 */
import { CJK, legalCoords, proseMap } from './lib/prose.mjs';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..', '..');
const OUT = path.join(ROOT, 'outputs', 'go-stdlib-translate');

const argv = process.argv.slice(2);
const val = (f, d) => {
  const i = argv.indexOf(`--${f}`);
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : d;
};
const batch = val('batch', 'batch-01');
const limit = Number(val('limit', '50'));      // 限**段**数，不是条数
const outFile = val('out', path.join(OUT, `${batch}.work.json`));

// ★ 与 apply-translate-batch.mjs / freebuff-translate.py 同口径
const FENCE = /^\s*```/;

// ★★★ 围栏是**跨段**的：一个长 ```go 代码块会被 \n\n 切成十几段，
//   只有第 0 段以 ``` 开头、末段以 ``` 结尾，中间各段**看不出自己在代码块里**。
//   单段判据会把这些 Go 字段声明（`// Comment is ...` / `Comment string`）
//   误判成散文 ⇒ 让模型去「翻译」代码。
//   实测 batch-01 的 zip.FileHeader：15 段里 14 段被误判。
//
// ⛔⛔ **必须两遍扫描，不能单遍流式**（实测漏了两种形态）：
//   ① 围栏**开在已被判为非散文的段里**（如 `**描述**` 骨架段里带 ```go）。
//      单遍流式在那段就 return false、**根本没开 inFence**，
//      ⇒ 后面 `import (...)` / `func main() {` 全被当成散文导出。
//      实测 zip.Reader 导出 <3><4><5> 三段代码。
//   ② 围栏**没闭合**（数据尾部被截断）⇒ 必须按「到文件尾都算围栏内」处理。
//   正确做法：第一遍**只**算围栏区间（对每段都更新状态，不管它是否散文），
//   第二遍才用「是否落在围栏区间内 + 是否散文」过滤。


const manifest = JSON.parse(fs.readFileSync(path.join(OUT, `${batch}.json`), 'utf8'));
const trPath = path.join(OUT, `${batch}.translated.json`);
const done = new Set();
if (fs.existsSync(trPath)) {
  try {
    for (const e of JSON.parse(fs.readFileSync(trPath, 'utf8')).translated ?? []) done.add(e.id);
  } catch { /* 空壳 */ }
}

/** 只吐出「整条都还没译」的条目；已译过的跳过（不重复劳动） */
const rows = [];
let segsOut = 0;
let unclosed = 0;          // 围栏未闭合的 field 数（真正自增，见下）
let hitLimit = false;      // 是否因为到 limit 而提前收手
for (const it of manifest.items ?? []) {
  if (done.has(it.id)) continue;
  const fields = [];
  for (const p of it.pending ?? []) {
    const isProse = proseMap(p.segs ?? []);   // ★ 两遍扫描，同一 field 内共享状态
    const segs = p.segs ?? [];
    // 围栏收尾检查：**只有末段被判为代码**（inCode）才说明围栏没闭合。
    // ⛔ 不能用「末段非散文」当判据 —— 散文后面紧跟下一个围栏开头是**合法**的
    //   （batch-13 已译完却误报 13 个「未闭合」就是踩了这个）。
    if (segs.length && !isProse(segs[segs.length - 1], segs.length - 1)
        && /```/.test(String(segs[segs.length - 1]))) unclosed += 1;
    const keep = [];
    segs.forEach((s, idx) => { if (isProse(s, idx)) keep.push({ idx, s }); });
    if (keep.length) fields.push({ field: p.field, segs: keep });
  }
  if (!fields.length) continue;      // 这条没有真散文（全是代码/签名）⇒ 跳过
  rows.push({ id: it.id, label: it.label, fields });
  segsOut += fields.reduce((a, f) => a + f.segs.length, 0);
  if (segsOut >= limit) { hitLimit = true; break; }
}

// ⚠️ 提前收手时要**明说**，否则调用方会把「正好 limit」当成「导出完整」。
//   实测 batch-10 首导「111 条 / 200 段」看着像整批，实际尾部还压着 35 条；
//   batch-18 首导「126 条 / 200 段」漏了 10 条。**打印的段数正好等于 limit
//   绝不代表条目齐全** —— 它是在条目粒度上 break 的。
let remaining = 0;
for (const it of manifest.items ?? []) {
  if (done.has(it.id) || rows.some((r) => r.id === it.id)) continue;
  for (const p of it.pending ?? []) {
    const isProse = proseMap(p.segs ?? []);
    // ⛔ 早退的写法要留神：break 在 forEach 里是 SyntaxError（Illegal break statement）
    if ((p.segs ?? []).some((s, idx) => isProse(s, idx))) remaining += 1;
  }
}

const work = { batch, generatedAt: new Date().toISOString(), totalSegs: segsOut, items: rows };
fs.writeFileSync(outFile, JSON.stringify(work, null, 1), 'utf8');
const chars = JSON.stringify(rows).length;
console.log(`${batch}：导出 ${rows.length} 条 / ${segsOut} 段 → ${path.relative(ROOT, outFile)}（约 ${chars.toLocaleString()} 字符）`);
if (unclosed) console.log(`⚠ 围栏未闭合 ${unclosed} 个 field ⇒ 判据可能有漏，先查再译`);
if (hitLimit) {
  console.log(`⚠⚠ 本次触到 --limit ${limit} 提前收手，**本批还有约 ${remaining} 段没导出**。`);
  console.log(`   回填后请再跑一次同样的 export（会跳过已译的 id）直到打印「导出 0 条」。`);
  console.log(`   ⛔ 打印的段数「正好 ${limit}」不代表条目齐全 —— 它是在条目粒度上 break 的。`);
}
