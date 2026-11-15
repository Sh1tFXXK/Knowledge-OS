/**
 * 派生索引 node-index.json 的生成器（阶段「索引首屏 + 正文按需」）。
 *
 * 为什么需要：node-pool.json 里 `card`（正文 rootContent + tabs）占 8,777 KB，
 * 是全池 94% 的体积；而首屏真正需要的只是 label/kind/tags/tabCount 这类元数据。
 * 把它们拆开，首屏就只拉 ~900KB 的索引，正文按需取。
 *
 * node-index.json 是**派生文件**，不是真源：任何时候都能从 node-pool.json 重建。
 * 真源字节不变（阶段 1 起的铁律：治理脚本的逐字节判据依赖它）。
 *
 * 运行：node scripts/rebuild-node-index.mjs [--check] [--out <file>]
 *   --check  只校验现有索引与真源一致（不一致则退出码 1），不写文件
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = process.env.KNOWLEDGE_OS_DATA_DIR
  ? path.resolve(process.env.KNOWLEDGE_OS_DATA_DIR)
  : path.join(root, 'data');

const args = process.argv.slice(2);
const checkOnly = args.includes('--check');
const outIndex = args.includes('--out')
  ? path.resolve(args[args.indexOf('--out') + 1])
  : path.join(dataDir, 'node-index.json');

/**
 * 索引保留的字段：除 `card` 外的**全部**字段（白名单式枚举在这里是危险品）。
 *
 * 为什么不能维护白名单：真源里有些字段只出现在少数节点上（status 109 个、
 * redirectTo/canonicalNodeId 45 个、parentId 22 个、projection 10 个、layoutHint 3 个），
 * 白名单漏掉任何一个，整池回写时它就会被静默抹掉 —— 首屏只装了索引，内存里没有这些
 * 字段，回写就是"用索引覆盖真源"。这类丢字段不报错、事后极难归因。
 *
 * 为什么不把 viewDimensions / mechanismSpec 留到正文里：
 * 实测两者合计仅 65 KB（viewDimensions 56 KB / 559 节点、mechanismSpec 9 KB / 16 节点），
 * 放进索引几乎不要钱，却能省掉「打开维度画布 / 机制卡」时的额外正文请求。
 *
 * 体积仍然可观地小：card 独占真源 94%，其余字段全带上也只是 ~1.2 MB。
 */
const INDEX_DERIVED_FIELDS = ['tabCount', 'hasRoot'];

/** 写索引时跳过的字段：正文本身 + 索引自己派生出来的两个字段。 */
function isSkippedForIndex(field) {
  return field === 'card' || INDEX_DERIVED_FIELDS.includes(field);
}

/**
 * @param {Record<string, any>} pool
 * @returns {Record<string, any>}
 */
export function buildNodeIndex(pool) {
  /** @type {Record<string, any>} */
  const index = {};
  for (const [id, node] of Object.entries(pool)) {
    if (!node || typeof node !== 'object') continue;
    /** @type {Record<string, any>} */
    const entry = { id: node.id ?? id };
    // 全字段带出（card 与两个派生字段除外）：宁可索引大一点，也不能让整池回写丢字段。
    for (const [field, value] of Object.entries(node)) {
      if (isSkippedForIndex(field)) continue;
      entry[field] = value;
    }
    // 这两个是「有没有正文」的判据，UI 靠它们决定要不要触发 ensureNodeContent
    entry.tabCount = Array.isArray(node.card?.tabs) ? node.card.tabs.length : 0;
    entry.hasRoot = typeof node.card?.rootContent === 'string' && node.card.rootContent.length > 0;
    index[id] = entry;
  }
  return index;
}

/** 索引与真源的等价性校验：id 集合 + 逐条关键字段 + tabCount/hasRoot 反推。 */
export function verifyNodeIndex(pool, index) {
  const problems = [];
  const poolIds = Object.keys(pool).sort();
  const indexIds = Object.keys(index).sort();
  if (poolIds.length !== indexIds.length) {
    problems.push(`id 数量不一致：池 ${poolIds.length} vs 索引 ${indexIds.length}`);
  }
  const missing = poolIds.filter((id) => !(id in index));
  const extra = indexIds.filter((id) => !(id in pool));
  if (missing.length) problems.push(`索引缺 ${missing.length} 个 id（示例 ${missing.slice(0, 3).join(', ')}）`);
  if (extra.length) problems.push(`索引多 ${extra.length} 个 id（示例 ${extra.slice(0, 3).join(', ')}）`);

  let compared = 0;
  for (const id of poolIds) {
    const node = pool[id];
    const entry = index[id];
    if (!entry) continue;
    // 逐字段比"真源有而索引没有"：这条判据是整池回写不丢字段的保证。
    // 曾经用白名单枚举字段，漏掉的 status / projection / parentId 等就在这里被放过，
    // 直到整池回写把真源覆盖、字段静默消失才被发现。
    for (const field of Object.keys(node)) {
      if (isSkippedForIndex(field)) continue;
      if (JSON.stringify(node[field]) !== JSON.stringify(entry[field])) {
        problems.push(`${id}.${field} 不一致`);
        break;
      }
    }
    const tabCount = Array.isArray(node.card?.tabs) ? node.card.tabs.length : 0;
    const hasRoot = typeof node.card?.rootContent === 'string' && node.card.rootContent.length > 0;
    if (entry.tabCount !== tabCount) problems.push(`${id}.tabCount ${entry.tabCount} ≠ ${tabCount}`);
    if (entry.hasRoot !== hasRoot) problems.push(`${id}.hasRoot 不一致`);
    compared += 1;
  }
  return { problems, compared };
}

function main() {
  const poolPath = path.join(dataDir, 'node-pool.json');
  const pool = JSON.parse(fs.readFileSync(poolPath, 'utf8'));
  const index = buildNodeIndex(pool);

  const verification = verifyNodeIndex(pool, index);
  if (verification.problems.length) {
    console.error('✖ 索引自检失败：');
    for (const problem of verification.problems.slice(0, 20)) console.error(`   ${problem}`);
    process.exit(1);
  }

  const serialized = `${JSON.stringify(index, null, 2)}\n`;
  const digest = crypto.createHash('sha256').update(serialized).digest('hex');

  if (checkOnly) {
    if (!fs.existsSync(outIndex)) {
      console.error(`✖ 索引不存在：${path.relative(root, outIndex)}（先跑一次不带 --check）`);
      process.exit(1);
    }
    const existing = fs.readFileSync(outIndex, 'utf8');
    if (existing !== serialized) {
      console.error('✖ 现有索引与真源不一致（跑一次不带 --check 重建）');
      process.exit(1);
    }
    console.log(`✔ 索引与真源一致：${Object.keys(index).length} 个节点，sha256 ${digest.slice(0, 12)}…`);
    return;
  }

  fs.writeFileSync(outIndex, serialized, 'utf8');
  const kb = Math.round(Buffer.byteLength(serialized) / 1024);
  const poolMb = (fs.statSync(poolPath).size / 1048576).toFixed(2);
  console.log(`✔ node-index.json：${Object.keys(index).length} 个节点 · ${kb} KB（真源 ${poolMb} MB）· sha256 ${digest.slice(0, 12)}…`);
  console.log(`  逐条校验：${verification.compared} 个节点字段全等 · 路径 ${path.relative(root, outIndex)}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
