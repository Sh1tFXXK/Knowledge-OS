// 统计待译段里「真散文」与「代码/签名」的占比。
//
// ⛔ 别把这段逻辑塞进 bash -c：反引号会被当命令替换吃掉。
//
// 判据（按顺序）：
//   1. 空段 → 不算
//   2. 围栏代码块（``` 开头）→ 代码，不算
//   3. 含中文 → 已中文化，不算
//   4. `- **`X`** —— `const X = …`` 这类符号清单行 → 签名清单，不算
//   5. 其余（无中文、非代码、非符号清单）→ **真待译散文**
import fs from 'node:fs';
import path from 'node:path';

const CJK = /[\u4e00-\u9fa5]/;
const FENCE = /^\s*```/;
// ⚠️ 符号清单行是 `- **`TypeReg`** —— `const …``，反引号前有 `**` ⇒ 正则必须容忍
const SYMBOL_LIST = /^[-*]\s+(?:\*\*)?\s*`/;

const isProse = (seg) => {
  const t = String(seg ?? '').trim();
  if (!t) return false;
  if (FENCE.test(t)) return false;
  if (CJK.test(t)) return false;
  if (SYMBOL_LIST.test(t)) return false;
  return true;
};

const OUT = path.resolve(process.argv[2]
  ?? path.join(import.meta.dirname, '..', '..', 'outputs', 'go-stdlib-translate'));

const files = [
  ...fs.readdirSync(OUT).filter((f) => /^batch-\d+\.json$/.test(f)).sort(),
  ...fs.readdirSync(OUT).filter((f) => /^simd-\d+\.json$/.test(f)).sort(),
].map((f) => path.join(OUT, f));

let tot = 0;
let prose = 0;
const rows = [];
for (const f of files) {
  const src = JSON.parse(fs.readFileSync(f, 'utf8'));
  let ft = 0;
  let fp = 0;
  for (const it of src.items ?? []) {
    for (const p of it.pending ?? []) {
      for (const s of p.segs ?? []) {
        ft += 1;
        if (isProse(s)) fp += 1;
      }
    }
  }
  rows.push([path.basename(f, '.json'), ft, fp]);
  tot += ft;
  prose += fp;
}

console.log('批次'.padEnd(14) + '总段'.padStart(7) + '待译散文'.padStart(10) + '占比'.padStart(8));
for (const [name, ft, fp] of rows) {
  const pct = ft ? `${((fp / ft) * 100).toFixed(0)}%` : '-';
  console.log(name.padEnd(14) + String(ft).padStart(7) + String(fp).padStart(10) + pct.padStart(8));
}
const pct = tot ? `${((prose / tot) * 100).toFixed(1)}%` : '-';
console.log(`\n合计 ${tot} 段，其中真待译散文 ${prose} 段（${pct}）`);
console.log('提示：围栏代码块 / `- **`x`**` 符号清单 / 已含中文的段，模型会原样回显；真正要翻的只有「待译散文」列。');
