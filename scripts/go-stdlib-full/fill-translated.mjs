#!/usr/bin/env node
/**
 * 把「WorkBuddy 手工/会话译出的散文」回填进 `<batch>.translated.json`。
 *
 * 为什么需要它：freebuff 那条腿的额度按小时计、产能 78 条/小时；
 * 改用 WorkBuddy 本人当翻译引擎，产出就是本文件 —— 格式必须与
 * freebuff-translate.py 完全一致（`{id, segs:{field:[{idx,text}]}}`），
 * 否则 apply-translate-batch.mjs 认不出来。
 *
 * ⛔ 三条与 freebuff 侧同口径的硬门禁（任一不过 ⇒ **拒绝写文件**）：
 *  1. **段数守恒**：译文段数必须等于原文段数（多了会撑破骨架）
 *  2. **不得含空行**（`\n\n` 会把一段撑成两段、顶掉尾部 `**成员**：…`）
 *  3. **不得改段坐标**：idx 必须落在原文存在的散文段上（不新建、不重排）
 *     —— 用与 export-prose.mjs 同款**跨段围栏**判据。
 *
 * 用法：
 *   node scripts/go-stdlib-full/fill-translated.mjs --batch batch-01 --in outputs/.../batch-01.answer.json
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
const inFile = val('in', path.join(OUT, `${batch}.answer.json`));
const has = (f) => argv.includes(`--${f}`);

// ★ 与 export-prose.mjs / apply-translate-batch.mjs 同口径。
// ⛔ 必须**两遍扫描**：围栏可能开在「本来就不是散文」的段里（骨架段带 ```go），
//   单遍流式会在那段直接 return、**不开围栏状态** ⇒ 后面 import(...) / func main()
//   全被当成散文放行（实测 zip.Reader、zip.Writer 各漏 3~5 段代码）。



const manifest = JSON.parse(fs.readFileSync(path.join(OUT, `${batch}.json`), 'utf8'));
const byId = new Map((manifest.items ?? []).map((it) => [it.id, it]));

/** 原文里「真正该译」的段坐标集合 —— 译文只允许落在这里面 */
const legal = new Map();     // id → Set(`${field}#${idx}`)
for (const it of manifest.items ?? []) legal.set(it.id, legalCoords(it));

const answer = JSON.parse(fs.readFileSync(inFile, 'utf8'));
const entries = Array.isArray(answer) ? answer : (answer.translated ?? answer.items ?? []);

// ★★★ 门禁 0：**输入必须覆盖 work 文件里的全部条目**。
//   本脚本只校验「给了译文的条目」，对「完全没给译文的条目」原本是沉默的
//   ⇒ 漏译会伪装成成功（实测：27 条里只译 14 条，脚本照样报 ✓）。
//   语义：允许「少译」，但必须**显式声明**，否则视为输入不完整、拒绝写文件。
const workPath = path.join(OUT, `${batch}.work.json`);
const workIds = fs.existsSync(workPath)
  ? new Set((JSON.parse(fs.readFileSync(workPath, 'utf8')).items ?? []).map((i) => i.id))
  : null;

const problems = [];
const answered = new Set(entries.map((e) => e.id));
if (workIds) {
  const missing = [...workIds].filter((id) => !answered.has(id));
  if (missing.length && !has('--allow-partial')) {
    problems.push(`输入不完整：work 文件 ${workIds.size} 条里有 ${missing.length} 条没给译文`
      + `（漏译会伪装成成功）。缺：${missing.slice(0, 6).join(', ')}${missing.length > 6 ? ' …' : ''}`
      + `\n   确实要分次交卷就加 --allow-partial（本次只落已给的 ${answered.size} 条）`);
  }
}

const merged = new Map();      // id → { id, segs:{field:[{idx,text}]} }
let kept = 0;
let droppedBlank = 0;

for (const e of entries) {
  const { id } = e;
  if (!byId.has(id)) { problems.push(`未知 id：${id}`); continue; }
  const allow = legal.get(id);
  const out = {};
  for (const [field, segs] of Object.entries(e.segs ?? {})) {
    const list = Array.isArray(segs) ? segs : [];
    const keptList = [];
    for (const item of list) {
      const idx = typeof item === 'object' ? item.idx : list.indexOf(item);
      const text = typeof item === 'object' ? item.text : item;
      if (!allow.has(`${field}#${idx}`)) {
        problems.push(`${id} ${field}#${idx}：原文该段不是散文（代码/已中文化）⇒ 丢弃`);
        continue;
      }
      if (typeof text !== 'string' || !text.trim()) { problems.push(`${id} ${field}#${idx}：空译文`); continue; }
      // ⛔ 门禁 2：译文不得含空行
      if (/\n\s*\n/.test(text)) {
        problems.push(`${id} ${field}#${idx}：译文含空行（会撑破段数、顶掉骨架）⇒ 丢弃`);
        droppedBlank += 1;
        continue;
      }
      // 门禁 3：译文须含中文（挡住照抄原文）
      if (!CJK.test(text)) { problems.push(`${id} ${field}#${idx}：译文无中文 ⇒ 丢弃`); continue; }
      // ★★ 门禁 3.5：**U+FFFD 替换字符**（生成 JSON 时的字符损坏）。
      //   它落在 CJK 正则范围内 ⇒ 能通过上面「含中文」这道门禁 ⇒ 静默落盘。
      //   实测两批各出现 1 处（`文件系统��指定文件`、`字节偏移��`），
      //   肉眼难辨、`--check` 也全绿 ⇒ 只能靠这条显式拦截。
      if (/[\uFFFD]/.test(text)) { problems.push(`${id} ${field}#${idx}：译文含乱码 U+FFFD ⇒ 丢弃`); continue; }
      keptList.push({ idx, text });
    }
    if (keptList.length) out[field] = keptList;
  }
  if (Object.keys(out).length) { merged.set(id, { id, segs: out }); kept += keptListCount(out); }
}
function keptListCount(o) { return Object.values(o).reduce((a, l) => a + l.length, 0); }

// 门禁 1：段数守恒 —— 译文段数必须 == 原文散文段数
for (const [id, entry] of merged) {
  const allow = legal.get(id);
  for (const [field, list] of Object.entries(entry.segs)) {
    const origin = (byId.get(id).pending ?? []).find((p) => p.field === field);
    const expect = origin ? (origin.segs ?? []).filter((_, i) => allow.has(`${field}#${i}`)).length : 0;
    if (list.length !== expect) {
      problems.push(`${id} ${field}：段数不守恒（译文 ${list.length} / 原文散文 ${expect}）⇒ 整条丢弃`);
      merged.delete(id);
      break;
    }
  }
}

if (problems.length) {
  console.error(`⛔ ${problems.length} 处问题，未写文件：`);
  for (const p of problems.slice(0, 20)) console.error('   ' + p);
  if (problems.length > 20) console.error(`   …另有 ${problems.length - 20} 处`);
  process.exit(1);
}

// 合并进已有译文文件（同 id 覆盖，不同 id 追加）
const trPath = path.join(OUT, `${batch}.translated.json`);
let tr = { batch, translated: [] };
if (fs.existsSync(trPath)) {
  try { tr = JSON.parse(fs.readFileSync(trPath, 'utf8')); } catch { /* 空壳重建 */ }
}
const byIdOut = new Map((tr.translated ?? []).map((e) => [e.id, e]));
for (const [id, entry] of merged) byIdOut.set(id, entry);
tr.batch = batch;
tr.translated = [...byIdOut.values()];

fs.writeFileSync(trPath, JSON.stringify(tr, null, 1), 'utf8');
console.log(`✓ ${batch}：新增 ${merged.size} 条 / ${kept} 段，文件现有 ${tr.translated.length} 条`
  + (droppedBlank ? `（丢弃 ${droppedBlank} 段含空行）` : ''));
