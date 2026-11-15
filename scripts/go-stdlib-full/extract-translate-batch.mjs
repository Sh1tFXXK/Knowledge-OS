#!/usr/bin/env node
/**
 * GO-STDLIB-TRANSLATE — 抽取 godoc 卡的中译待办清单（只读，不改真源）
 *
 * 用途：全量标准库导入后，14,490 张新卡的描述段是英文原文。本脚本把它们按批导出成
 *   JSON 清单，交给外部翻译工（freebuff）翻成中文，译文单独存文件，全部翻完再统一落盘。
 *
 * ⛔ **只读真源** —— 只产出 outputs/go-stdlib-translate/batch-*.json，不碰 data/*.json。
 *
 * 判据要点（都是踩过的坑）：
 *   ① 卡正文结构 = 「中文骨架段（`**签名**` / `**声明**` / `**归属**` / `**来源**`）
 *      + 外文描述段」。骨架是导入器生成的中文，**不需要翻**；只有描述段要翻。
 *   ② 判「是否已中文化」只看**描述段**，不能看整张卡 —— 整卡永远含中文（骨架），
 *      拿整卡判会得出「全部已翻译」的错误结论（第一版统计就栽在这）。
 *   ③ 描述段里也可能有中文（如 bufio 那批已翻的），逐条独立判。
 *
 * 用法：
 *   node scripts/go-stdlib-full/extract-translate-batch.mjs            # 列出所有批
 *   node scripts/go-stdlib-full/extract-translate-batch.mjs --list      # 同上
 *   node scripts/go-stdlib-full/extract-translate-batch.mjs --batch 1  # 输出 batch-01.json
 *   node scripts/go-stdlib-full/extract-translate-batch.mjs --pkg simd_archsimd
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const OUT_DIR = path.join(ROOT, 'outputs', 'go-stdlib-translate');
const BATCH_SIZE = 150;

// 导入器生成的中文骨架段 —— 这些不需要翻译
const SKELETON_HEAD = /^\*\*(签名|声明|归属|来源|结构|本包的 API 面)\*\*/;

const hasCJK = (s) => /[\u4e00-\u9fa5]/.test(s);

/** 剥掉中文骨架，只留下真正需要翻译的描述段 */
function splitSkeleton(content) {
  const out = [];
  for (const raw of String(content || '').split(/\n\n/)) {
    const para = raw.trim();
    if (!para) continue;
    if (SKELETON_HEAD.test(para)) continue;
    out.push(para);
  }
  return out;
}

/**
 * 取一张卡里「待翻译的描述段」。
 * 返回 null 表示已中文化或没有描述内容。
 */
function pendingOf(card) {
  if (!card) return null;
  const chunks = [];
  const rootSegs = splitSkeleton(card.rootContent);
  const rootPending = rootSegs.filter((s) => s && !hasCJK(s));
  if (rootPending.length) chunks.push({ field: 'rootContent', segs: rootPending });

  for (const tab of card.tabs || []) {
    const segs = splitSkeleton(tab.content).filter((s) => s && !hasCJK(s));
    if (segs.length) chunks.push({ field: `tabs.${tab.id || tab.label}`, segs });
  }
  return chunks.length ? chunks : null;
}

function loadPool() {
  const file = path.join(ROOT, 'data', 'node-pool.json');
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

/** 扫全池，返回待译条目（已剔除已中文化的） */
export function collectPending() {
  const pool = loadPool();
  const items = [];
  for (const id of Object.keys(pool)) {
    if (!id.startsWith('k_godoc_')) continue;
    const node = pool[id];
    const pending = pendingOf(node?.card);
    if (!pending) continue;
    items.push({
      id,
      label: node.label,
      pkgPath: id.replace(/^k_godoc_/, '').replace(/\/(?:constants|variables|functions|types|method)(\/|$).*/, ''),
      // 签名行带上：翻译工要靠它判断这是哪个 API 的说明（但明确标注不必翻译）
      signature: (String(node.card?.rootContent || '').match(/^\*\*[^*]+\*\*[：:][^\n]*/m) || [''])[0],
      pending,
      chars: pending.reduce((sum, c) => sum + c.segs.join('\n\n').length, 0),
    });
  }
  return items;
}

/**
 * simd_archsimd 单独成批（1,983 条、占 35%，描述高度重复 ⇒ 提示词好写、验收容易）。
 * ⛔ 批名必须**唯一** —— 早先写成「每条一批」会产生 1,983 个同名 `simd` 文件互相覆盖，
 *    列表直接膨胀到 2048 批。批名一律带序号。
 */
const SPECIAL_PKG = 'simd_archsimd';

export function planBatches(items, size = BATCH_SIZE) {
  const isSpecial = (it) => it.id.includes(`k_godoc_${SPECIAL_PKG}/`);
  const specials = items.filter(isSpecial);
  const rest = items.filter((it) => !isSpecial(it));

  const batches = [];
  if (specials.length) {
    for (let i = 0; i < specials.length; i += size) {
      batches.push({ name: `simd-${String(Math.floor(i / size) + 1).padStart(2, '0')}`, items: specials.slice(i, i + size) });
    }
  }
  for (let i = 0; i < rest.length; i += size) {
    batches.push({ name: `batch-${String(Math.floor(i / size) + 1).padStart(2, '0')}`, items: rest.slice(i, i + size) });
  }
  return batches;
}

function writeBatch(batch) {
  const file = path.join(OUT_DIR, `${batch.name}.json`);
  const payload = {
    batch: batch.name,
    total: batch.items.length,
    instruction: [
      '把每条 pending.segs 译为简体中文，产出同结构 JSON：',
      '顶层 { batch, translated: [{ id, segs: { "rootContent": ["译文段…"], "tabs.<id>": ["…"] } }] }。',
      '要求：',
      '1. 只译描述段；**签名/代码/类型名/Go 术语（goroutine、channel、interface 等）保留原文**。',
      '2. 段数必须与原文一一对应，不增不减、不合并。',
      '3. 保留 markdown 结构（行内代码 `x`、**粗体**、链接）原样。',
      '4. 输出纯 JSON，不要包裹解释文字。',
    ].join('\n'),
    items: batch.items.map((it) => ({
      id: it.id,
      label: it.label,
      signature: it.signature,
      pending: it.pending,
    })),
  };
  fs.writeFileSync(file, JSON.stringify(payload, null, 2), 'utf8');
  return { file, total: batch.items.length, chars: batch.items.reduce((s, i) => s + i.chars, 0) };
}

function main() {
  const argv = process.argv.slice(2);
  const items = collectPending();
  const batches = planBatches(items);

  const wantBatch = (() => {
    const i = argv.indexOf('--batch');
    return i >= 0 ? argv[i + 1] : null;
  })();
  const listOnly = argv.includes('--list') || !wantBatch;

  if (listOnly) {
    const totalChars = items.reduce((s, i) => s + i.chars, 0);
    console.log(`待译条目 ${items.length} · ${totalChars.toLocaleString()} 字符 · ${batches.length} 批`);
    console.log('');
    for (const b of batches) {
      const chars = b.items.reduce((s, i) => s + i.chars, 0);
      console.log(`${b.name.padEnd(12)} ${String(b.items.length).padStart(5)} 条  ${String(chars).padStart(7)} 字符`);
    }
    return;
  }

  fs.mkdirSync(OUT_DIR, { recursive: true });
  const target = batches.find((b) => b.name === wantBatch);
  if (!target) {
    console.error(`未找到批次 "${wantBatch}"。可用：${batches.map((b) => b.name).join(', ')}`);
    process.exit(1);
  }
  const r = writeBatch(target);
  console.log(`✔ ${r.file}`);
  console.log(`  ${r.total} 条 · ${r.chars} 字符`);
}

// 直接当脚本跑才执行（Windows 下 import.meta.url 与 argv[1] 的分隔符不一致，别用 URL 比对）
if (path.resolve(process.argv[1] || '') === path.resolve(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'))) {
  main();
} else if (process.argv[1] && path.resolve(process.argv[1]).endsWith('extract-translate-batch.mjs')) {
  main();
}
