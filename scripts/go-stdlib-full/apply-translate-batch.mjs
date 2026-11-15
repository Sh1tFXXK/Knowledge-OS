#!/usr/bin/env node
/**
 * GO-STDLIB-TRANSLATE — 验收译文批次 + 全量落盘
 *
 * 两步：
 *   --check   <批名>   校验某个 *.translated.json 是否完整合格（只读，不改真源）
 *   --apply            把 outputs/go-stdlib-translate/ 下**全部**已齐的译文一次性写入 data/node-pool.json
 *
 * ⛔ --apply 是破坏性写真源的操作：写前确认 5173 无 dev server、备份 data/、原子写。
 * ⛔ 落位判据用**描述段的位置**（rootContent / tabs.<id>），逐段原位替换，
 *    不重排卡片结构、不动中文骨架（`**签名**` / `**归属**` 等）。
 *
 * 用法：
 *   node scripts/go-stdlib-full/apply-translate-batch.mjs --check simd-01
 *   node scripts/go-stdlib-full/apply-translate-batch.mjs --status
 *   node scripts/go-stdlib-full/apply-translate-batch.mjs --apply        # 需 --yes 二次确认
 */
import fs from 'node:fs';
import { CJK, proseMap } from './lib/prose.mjs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const ROOT = process.cwd();
const OUT_DIR = path.join(ROOT, 'outputs', 'go-stdlib-translate');
const POOL = path.join(ROOT, 'data', 'node-pool.json');

const SKELETON_HEAD = /^\*\*(签名|声明|归属|来源|结构|本包的 API 面)\*\*/;
const hasCJK = (s) => /[\u4e00-\u9fa5]/.test(s);

function splitSkeleton(content) {
  const out = [];
  for (const raw of String(content || '').split(/\n\n/)) {
    const t = raw.trim();
    if (!t) continue;
    if (SKELETON_HEAD.test(t)) continue;
    out.push(t);
  }
  return out;
}

/**
 * 把译文文件的 `translated[]` 摊平成 `(id, field, idx) → 译文` 映射。
 *
 * ⚠️ **两种形状都要认**（freebuff-translate.py 改版前后的格式）：
 *   新：`segs: { field: [ {idx, text} ] }` —— 带段坐标，可稀疏回填
 *   旧：`segs: { field: ["译文段", …] }` —— 稠密数组，按下标对位
 */
function indexTranslations(tr) {
  const map = new Map();          // `${id}\u0000${field}\u0000${idx}` → 译文
  const ids = new Set();
  for (const x of tr.translated || []) {
    if (!x || typeof x.id !== 'string') continue;
    ids.add(x.id);
    for (const [field, val] of Object.entries(x.segs || {})) {
      if (Array.isArray(val)) {
        val.forEach((item, i) => {
          const text = typeof item === 'string' ? item : item?.text;
          if (typeof text !== 'string' || !text.trim()) return;
          // ⚠️ **必须用 `item.idx`（段坐标），不能用数组下标 i**。
          //   新格式的数组是**稀疏**的：只含被译的散文段，
          //   数组位置 ≠ 段序号（骨架段/代码段不占位）⇒ 用 i 会整片错位。
          const at = typeof item === 'object' && Number.isInteger(item.idx) ? item.idx : i;
          map.set(`${x.id}\u0000${field}\u0000${at}`, text);
        });
      } else if (typeof val === 'string' && val.trim()) {
        map.set(`${x.id}\u0000${field}\u00000`, val);
      }
    }
  }
  return { map, ids };
}

/** 段落级校验：每条待译散文段都有译文、无空段、无「未译仍无中文」 */
export function checkBatch(srcFile, translatedFile) {
  const src = JSON.parse(fs.readFileSync(srcFile, 'utf8'));
  const problems = [];
  let tr;
  try {
    tr = JSON.parse(fs.readFileSync(translatedFile, 'utf8'));
  } catch (e) {
    return { ok: false, problems: [`译文文件不是合法 JSON：${e.message}`], stats: {} };
  }
  const { map, ids } = indexTranslations(tr);
  const srcIds = new Set(src.items.map((x) => x.id));
  let checkedSegs = 0;
  let expectedSegs = 0;

  for (const item of src.items) {
    for (const chunk of item.pending) {
      // ★ 两遍扫描：跨段围栏内的 Go 声明不算散文（只认行首的旧判据会误报「缺译文」）
      const isProse = proseMap(chunk.segs);
      chunk.segs.forEach((seg, idx) => {
        if (!isProse(seg, idx)) return;             // 代码/已中文段本就不该有译文
        expectedSegs += 1;
        const t = map.get(`${item.id}\u0000${chunk.field}\u0000${idx}`);
        if (t === undefined) {
          problems.push(`缺译文：${item.id} → ${chunk.field}[${idx}]`);
          return;
        }
        checkedSegs += 1;
        if (!String(t).trim()) problems.push(`空段：${item.id} → ${chunk.field}[${idx}]`);
        else if (!hasCJK(t)) problems.push(`疑似未译（无中文）：${item.id} → ${chunk.field}[${idx}]`);
        // ★ 译文里带 `\n\n` 会把「一段」撑成「两段」⇒ 落位时尾部骨架（`**成员**：…`）被顶掉
        else if (/\n\s*\n/.test(t)) {
          problems.push(`译文含空行（会撑破段数）：${item.id} → ${chunk.field}[${idx}]`);
        }
      });
    }
  }
  for (const id of [...ids]) if (!srcIds.has(id)) problems.push(`译文含原文没有的 id：${id}`);

  // ★ 坐标口径自检（防静默错位）。
  //   清单 `pending.segs` 是**剔除中文骨架后**的段序；真源 `rootContent` 里骨架段仍占位。
  //   两者差一位，所以「清单 idx = i」只在**都跳骨架**的 rebuild 里成立。
  //   这里反查：译文命中的那一段，清单原文必须真的是散文（不是代码块）。
  //   错位时会出现「译文落在了代码段上」⇒ 立刻报出来。
  const segOf = new Map();                    // `${id}\0${field}\0${idx}` → 清单原文
  // 逐 field 建立跨段围栏状态（与 --check 同口径，⛔ 不能各判各的）
  const proseOf = new Map();     // `${id}\0${field}` → (seg, idx) => bool
  for (const item of src.items) {
    for (const chunk of item.pending) {
      chunk.segs.forEach((seg, idx) => segOf.set(`${item.id}\u0000${chunk.field}\u0000${idx}`, seg));
      proseOf.set(`${item.id}\u0000${chunk.field}`, proseMap(chunk.segs));
    }
  }
  for (const [key] of map) {
    const seg = segOf.get(key);
    if (seg === undefined) { problems.push(`译文含清单里不存在的坐标：${key.replaceAll('\u0000', ' → ')}`); continue; }
    const [id, field, idxRaw] = key.split('\u0000');
    const judge = proseOf.get(`${id}\u0000${field}`);
    const idx = Number(idxRaw);
    // ★ 用共享判据判「这段是不是代码」——旧的 /^\s*```/ 只认行首，
    //   会把「收尾 ``` 落在段内」的代码段误当散文 ⇒ 检查形同虚设。
    if (judge && judge(seg, idx)) continue;
    // 到这里说明该段被判为代码（含围栏错位的形态兜底命中）。
    // ★ 这类段的**合法译文形态**是「代码标识符原样 + 注释译成中文」
    //   （术语表驱动的有意行为，freebuff 早期产物就是这样）。
    //   所以判据不能是「原文是否整体出现在译文里」—— 注释一旦译成中文就必然不匹配，
    //   实测 `tar.Header` rootContent[1]~[7] 全被误报「坐标错位」。
    //   正解：**只比对代码骨架**（剥掉注释后的标识符序列），注释部分不比。
    const orig = String(seg).trim();
    const tr = String(map.get(key) ?? '');
    // 剥掉 // 与 /* */ 注释，只留代码标识符与结构
    const skeleton = (s) => s
      .replace(/\/\*[\s\S]*?\*\//g, ' ')
      .replace(/\/\/[^\n]*/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    const origCode = skeleton(orig.replace(/```[\s\S]*?```/g, ' '));
    if (!origCode) continue;                       // 纯注释段 ⇒ 无法比对，放行
    if (skeleton(tr).includes(origCode) || skeleton(orig).includes(skeleton(tr))) continue;
    // 兜底：原文里含换行（多行字段声明）时，只要译文保留了原字段名序列即视为合法
    const names = (orig.match(/\b[A-Z][A-Za-z0-9_]*\b/g) ?? []);
    if (names.length && names.every((w) => tr.includes(w))) continue;
    problems.push(`★ 疑似坐标错位（代码段被整体替换）：${key.replaceAll('\u0000', ' → ')}`);
  }

  return {
    ok: problems.length === 0,
    problems,
    stats: { 条数: src.items.length, 段数: checkedSegs, 应译段: expectedSegs },
  };
}

/**
 * 把译文按段坐标原位写回 rootContent / tabs.<id>。
 *
 * ⛔ **只替换坐标命中的段**，没命中的原样保留 —— 新格式是稀疏的
 *   （只有真散文段有译文，代码围栏/符号清单照抄），不能按数组整体覆盖。
 */
export function applyToPool(pool, src, translated) {
  const { map } = indexTranslations(translated);
  let changedSegs = 0;
  let touchedNodes = 0;

  /**
   * 重建一段多段文本：按段序数下标，逐段看有没有译文。
   *
   * ⛔ **段数必须守恒**，且必须**严格 1:1**（不做贪心连吃）。
   *   清单里一段原文内部可能有软换行（`Foo does a thing.\nIt is useful.` 是**一段**），
   *   模型按句返回时若整体替换会让篇段数增加、尾部骨架（`**成员**：…`）被顶掉。
   *   ⇒ 命中即整段替换（译文里已含模型给的换行）；不命中则原文保留。
   *   段数不变是硬约束，`--check` 负责在落盘前把「段数不符」报出来。
   */
  const rebuild = (nodeId, field, content) => {
    const parts = String(content || '').split(/\n\n/);
    let segIdx = 0;
    let hitInNode = 0;
    const out = parts.map((raw) => {
      const t = raw.trim();
      if (!t) return raw;
      if (SKELETON_HEAD.test(t)) return raw;       // 中文骨架段不编号
      const tr = map.get(`${nodeId}\u0000${field}\u0000${segIdx++}`);
      if (tr === undefined) return raw;             // 没译文 ⇒ 原文保留
      hitInNode += 1;
      return tr;
    });
    changedSegs += hitInNode;
    // ⛔ 段数变化说明译文里带了 `\n\n`（多段合一）⇒ 中止，交给 --check 报错
    if (out.length !== parts.length) return content;
    return hitInNode > 0 ? out.join('\n\n') : content;
  };

  for (const item of src.items) {
    const node = pool[item.id];
    if (!node?.card) continue;
    const before = changedSegs;

    if (item.pending.some((c) => c.field === 'rootContent')) {
      node.card.rootContent = rebuild(item.id, 'rootContent', node.card.rootContent);
    }
    for (const tab of node.card.tabs || []) {
      const field = `tabs.${tab.id || tab.label}`;
      if (!item.pending.some((c) => c.field === field)) continue;
      tab.content = rebuild(item.id, field, tab.content);
    }
    if (changedSegs > before) touchedNodes += 1;
  }
  return { changedNodes: touchedNodes, changedSegs };   // ⚠️ 变量名是 touchedNodes，别写成 changedNodes
}

function listBatches() {
  if (!fs.existsSync(OUT_DIR)) return [];
  return fs.readdirSync(OUT_DIR)
    // ⚠️ 必须排除**所有**衍生产物，只留真批次清单 `<batch>.json`。
    //   旧判据只排除了 `.translated.`，于是 `.answer.`（我的译文输入）与
    //   `.work.`（导出待译内容）也被当成批次 ⇒ --status 报「批次 69 / 未交 51」，
    //   数字严重虚高（实测真实值只有 53 批）。
    .filter((f) => /^(batch|simd)-\d+\.json$/.test(f))
    .map((f) => f.replace(/\.json$/, ''))
    .sort();
}

function status() {
  const batches = listBatches();
  const done = [], missing = [];
  for (const b of batches) {
    const tr = path.join(OUT_DIR, `${b}.translated.json`);
    if (fs.existsSync(tr)) done.push(b); else missing.push(b);
  }
  console.log(`批次总数 ${batches.length} | 已交卷 ${done.length} | 未交 ${missing.length}`);
  if (done.length) console.log(`  已交：${done.join(', ')}`);
  if (missing.length) console.log(`  未交：${missing.slice(0, 12).join(', ')}${missing.length > 12 ? ' …' : ''}`);
  return { batches, done, missing };
}

function main() {
  const argv = process.argv.slice(2);
  const has = (f) => argv.includes(f);
  const val = (f) => { const i = argv.indexOf(f); return i >= 0 ? argv[i + 1] : null; };

  if (has('--status') || (!has('--check') && !has('--apply'))) return status();

  if (has('--check')) {
    const b = val('--check');
    const src = path.join(OUT_DIR, `${b}.json`);
    const tr = path.join(OUT_DIR, `${b}.translated.json`);
    if (!fs.existsSync(src)) { console.error(`未找到批次清单：${src}`); process.exit(1); }
    if (!fs.existsSync(tr)) { console.error(`未找到译文：${tr}`); process.exit(1); }
    const r = checkBatch(src, tr);
    console.log(`${r.ok ? '✓' : '✗'} ${b} — 条 ${r.stats['条数'] ?? 0} · 段 ${r.stats['段数'] ?? 0}`);
    if (!r.ok) { console.log(`问题 ${r.problems.length} 条：`); r.problems.slice(0, 20).forEach((p) => console.log('  · ' + p)); }
    process.exit(r.ok ? 0 : 1);
  }

  if (has('--apply')) {
    if (!has('--yes')) {
      console.error('⛔ 落真源是破坏性操作。加 --yes 二次确认。');
      process.exit(1);
    }
    const st = status();
    if (!st.done.length) { console.error('没有可用的译文批次。'); process.exit(1); }
    // 铁律：写 data/*.json 前确认 5173 无 dev server
    // ⚠️ 判据用 /:(5173)\b/ —— 写 /5173/ 会命中 51735 之类的假警报
    try {
      const net = execFileSync('netstat', ['-ano'], { encoding: 'utf8' });
      const busy = net.split('\n').filter((l) => l.includes('LISTENING') && /:(5173)\b/.test(l));
      if (busy.length) {
        console.error('⛔ 5173 有 dev server 在监听，先杀掉再落盘：');
        busy.forEach((l) => console.error('   ' + l.trim()));
        process.exit(1);
      }
    } catch { /* netstat 不可用就靠人工确认 */ }

    // 备份 → 逐批校验 → 原子写
    const stamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15);
    const backupDir = path.join(ROOT, 'data', 'backups', `go-stdlib-translate-${stamp}`);
    fs.mkdirSync(backupDir, { recursive: true });
    const raw = fs.readFileSync(POOL, 'utf8');
    fs.writeFileSync(path.join(backupDir, 'node-pool.json'), raw, 'utf8');
    const pool = JSON.parse(raw);

    let nodes = 0;
    let segs = 0;
    const skipped = [];
    for (const b of st.done) {
      const src = path.join(OUT_DIR, `${b}.json`);
      const tr = path.join(OUT_DIR, `${b}.translated.json`);
      if (!fs.existsSync(src) || !fs.existsSync(tr)) continue;
      const r = checkBatch(src, tr);
      if (!r.ok) { skipped.push(b); continue; }
      const srcJson = JSON.parse(fs.readFileSync(src, 'utf8'));
      const trJson = JSON.parse(fs.readFileSync(tr, 'utf8'));
      const res = applyToPool(pool, srcJson, trJson);
      nodes += res.changedNodes;
      segs += res.changedSegs;
    }
    console.log(`备份 → ${backupDir}`);
    console.log(`落盘：${nodes} 个节点 / ${segs} 段${skipped.length ? `；跳过未齐批次 ${skipped.length}（${skipped.join(', ')}）` : ''}`);

    // 原子写：先写临时文件再 rename（Windows rename 可能 EPERM ⇒ try/catch 退化原地写）
    const tmp = POOL + '.tmp';
    const text = JSON.stringify(pool, null, 2);
    fs.writeFileSync(tmp, text, 'utf8');
    try {
      fs.renameSync(tmp, POOL);
    } catch (e) {
      console.warn(`rename 失败（${e.code ?? e.message}）⇒ 退化原地写`);
      fs.writeFileSync(POOL, text, 'utf8');
      try { fs.unlinkSync(tmp); } catch { /* ignore */ }
    }
    console.log(`✓ 已写入 ${POOL}（${(text.length / 1024 / 1024).toFixed(1)} MB）`);
    console.log('下一步：重建索引 → node scripts/rebuild-node-index.mjs');
  }
}

if (process.argv[1] && path.resolve(process.argv[1]).endsWith('apply-translate-batch.mjs')) {
  main();
}
