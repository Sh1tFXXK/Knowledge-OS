// 抽检已产出译文的真实质量：随机抽样 + 机械门禁。
//
// ⛔ 别只看「解析成功」—— 译文可能是原文照抄、漏句、段数错位。
//    本脚本对每条译文做四项机械检查 + 人工抽样打印原文/译文对照。
//
// 用法：node scripts/go-stdlib-full/inspect-translated.mjs [批名...] [--n 5]
import fs from 'node:fs';
import path from 'node:path';

const OUT = path.resolve(import.meta.dirname, '..', '..', 'outputs', 'go-stdlib-translate');
const argv = process.argv.slice(2);
const nIdx = argv.indexOf('--n');
const SAMPLE = nIdx >= 0 ? Number(argv[nIdx + 1]) : 5;
const named = argv.filter((a, i) => !a.startsWith('--') && i !== nIdx + 1);

const CJK = /[\u4e00-\u9fa5]/;
const norm = (s) => String(s).replace(/\s+/g, '');
const listBatches = () => fs.readdirSync(OUT)
  .filter((f) => /^(batch|simd)-\d+\.json$/.test(f) && !f.includes('.translated.'))
  .map((f) => f.replace(/\.json$/, ''))
  .sort();

const batches = named.length ? named : listBatches();
const problems = [];
let checked = 0;
let cjkOk = 0;

for (const b of batches) {
  const srcFile = path.join(OUT, `${b}.json`);
  const trFile = path.join(OUT, `${b}.translated.json`);
  if (!fs.existsSync(srcFile) || !fs.existsSync(trFile)) continue;
  const src = JSON.parse(fs.readFileSync(srcFile, 'utf8'));
  const tr = JSON.parse(fs.readFileSync(trFile, 'utf8'));

  // 原文坐标索引
  const orig = new Map();
  for (const it of src.items ?? []) {
    for (const c of it.pending ?? []) {
      c.segs.forEach((s, i) => orig.set(`${it.id}\u0000${c.field}\u0000${i}`, s));
    }
  }
  // 译文坐标索引
  const got = new Map();
  const dupIds = [];
  const seen = new Set();
  for (const e of tr.translated ?? []) {
    if (seen.has(e.id)) dupIds.push(e.id);
    seen.add(e.id);
    for (const [field, val] of Object.entries(e.segs || {})) {
      if (!Array.isArray(val)) continue;
      for (const it of val) {
        if (typeof it === 'object' && Number.isInteger(it.idx)) {
          got.set(`${e.id}\u0000${field}\u0000${it.idx}`, it.text);
        }
      }
    }
  }
  for (const id of dupIds) problems.push(`${b}: 重复 id ${id}`);

  for (const [key, text] of got) {
    checked += 1;
    const o = orig.get(key);
    if (o === undefined) { problems.push(`${b}: 译文坐标不存在 ${key.replaceAll('\u0000', '→')}`); continue; }
    if (!text || !String(text).trim()) { problems.push(`${b}: 空段 ${key.replaceAll('\u0000', '→')}`); continue; }

    // ⚠️ 代码示例段（原文是围栏代码 / import / func）**本来就该保持原文**。
    //    早先漏了这个豁免，3 处「无中文照抄」全是误报（示例代码本就不该译）
    //    —— 误报会掩盖真问题，检查器必须准。
    const origStr = String(o);
    const isCodeSample = /^\s*```/.test(origStr)
      || /^\s*(import|package)\s*[({\w]/.test(origStr)
      || /^\s*func\s+\w+\s*\(/.test(origStr)
      || /^\s*(var|const|type)\s+\w+\s*=/.test(origStr);
    if (isCodeSample) {
      if (norm(text) !== norm(origStr)) {
        problems.push(`${b}: 代码段被改动（应原样保留）${key.replaceAll('\u0000', '→')}`);
      }
      continue;
    }

    if (!CJK.test(text)) {
      problems.push(`${b}: 无中文（疑似照抄原文）${key.replaceAll('\u0000', '→')}`);
      continue;
    }
    cjkOk += 1;
    // 段落数守恒：译文不得含空行（会把一段撑成两段、顶掉尾部骨架）
    if (/\n\s*\n/.test(text)) problems.push(`${b}: 译文含空行 ${key.replaceAll('\u0000', '→')}`);
    // 「整段照抄」
    if (norm(text) === norm(origStr)) problems.push(`${b}: 译文与原文完全相同 ${key.replaceAll('\u0000', '→')}`);
  }
}

console.log(`批次 ${batches.length} 个 · 译文段 ${checked} · 含中文 ${cjkOk}（${((cjkOk / (checked || 1)) * 100).toFixed(1)}%）`);
console.log(`机械问题 ${problems.length} 条`);
for (const p of problems.slice(0, 15)) console.log('  · ' + p);
if (problems.length > 15) console.log(`  … 还有 ${problems.length - 15} 条`);

// ── 人工抽样：打印原文/译文对照
console.log('\n════ 抽样对照 ════');
let shown = 0;
for (const b of batches) {
  if (shown >= SAMPLE) break;
  const srcFile = path.join(OUT, `${b}.json`);
  const trFile = path.join(OUT, `${b}.translated.json`);
  if (!fs.existsSync(srcFile) || !fs.existsSync(trFile)) continue;
  const src = JSON.parse(fs.readFileSync(srcFile, 'utf8'));
  const tr = JSON.parse(fs.readFileSync(trFile, 'utf8'));
  const orig = new Map();
  for (const it of src.items ?? []) {
    for (const c of it.pending ?? []) c.segs.forEach((s, i) => orig.set(`${it.id}\u0000${c.field}\u0000${i}`, s));
  }
  for (const e of tr.translated ?? []) {
    for (const [field, val] of Object.entries(e.segs || {})) {
      if (!Array.isArray(val)) continue;
      for (const it of val) {
        if (shown >= SAMPLE) break;
        if (typeof it !== 'object') continue;
        const o = orig.get(`${e.id}\u0000${field}\u0000${it.idx}`);
        if (o === undefined || !o || String(o).length < 60) continue;   // 跳过太短的样本
        console.log(`\n── [${b}] ${e.id} → ${field}[${it.idx}] ──`);
        console.log('【原】' + String(o).slice(0, 400));
        console.log('【译】' + String(it.text ?? '').slice(0, 400));
        shown += 1;
      }
    }
  }
}
process.exit(problems.length ? 1 : 0);
