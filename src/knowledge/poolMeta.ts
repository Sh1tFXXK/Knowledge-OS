import type { NodeIndexEntry } from '../types';

/**
 * 池的「轻量签名」工具：给那些**只依赖元数据**（id / label / tags）、不依赖正文的
 * 全池派生做短路缓存。
 *
 * 背景：按需取正文会把整池换成新对象（`{ ...pool, [id]: { ... } }`），React 里所有
 * 以 `nodePool` 为依赖的 useMemo 都会失效重算 —— 哪怕该派生只用到 id 与 label，
 * 而正文到达与它们毫无关系。于是：先算一个签名，签名没变就返回**上一次的
 * 同一个引用**，下游 memo 与渲染一并免于失效。
 *
 * 签名是双 32 位哈希加节点数，不拼接整池字符串。池现在有约两万个节点，
 * 每次开卡都拼一条覆盖全部 id/label 的大字符串会制造无用的短命分配。
 * 同一池引用在一次渲染里会被问好几次，用一格引用缓存把后续调用变成比较。
 *
 * ⚠️ 使用前先确认目标派生**确实只读**签名覆盖到的字段；读了别的字段（例如正文）的派生
 * 不能套用，否则会返回过期结果。
 */

const SEP_ITEM = '\u0003';

function mix(hash: number, text: string): number {
  let h = hash;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  // 字段分隔，避免 "ab"+"c" 与 "a"+"bc" 撞在同一个哈希上。
  h ^= 0xff;
  return Math.imul(h, 16777619);
}

function signatureOf(
  nodePool: Record<string, NodeIndexEntry>,
  pick: (entry: NodeIndexEntry) => string,
): string {
  let h1 = 2166136261;
  let h2 = 2166136261 ^ 0x9e3779b9;
  let count = 0;
  for (const id in nodePool) {
    const entry = nodePool[id];
    if (!entry) continue;
    count += 1;
    const picked = pick(entry);
    h1 = mix(h1, id);
    h1 = mix(h1, picked);
    h2 = mix(h2, picked);
    h2 = mix(h2, id);
  }
  return `${count}:${h1 >>> 0}:${h2 >>> 0}`;
}

function cachedSignature(
  slot: { pool: Record<string, NodeIndexEntry>; value: string } | null,
  nodePool: Record<string, NodeIndexEntry>,
  pick: (entry: NodeIndexEntry) => string,
): { slot: { pool: Record<string, NodeIndexEntry>; value: string }; value: string } {
  if (slot && slot.pool === nodePool) return { slot, value: slot.value };
  const value = signatureOf(nodePool, pick);
  const next = { pool: nodePool, value };
  return { slot: next, value };
}

let metaSignatureCache: { pool: Record<string, NodeIndexEntry>; value: string } | null = null;
let tagsSignatureCache: { pool: Record<string, NodeIndexEntry>; value: string } | null = null;

/** id + label 签名。适用于只按 label 出词条 / 出列表的派生。 */
export function nodeMetaSignature(nodePool: Record<string, NodeIndexEntry>): string {
  const cached = cachedSignature(metaSignatureCache, nodePool, (entry) => entry.label ?? '');
  metaSignatureCache = cached.slot;
  return cached.value;
}

/** id + tags 签名。适用于按标签筛选的派生（如 `resolveSectionAtoms` 的 tagQuery 展开）。 */
export function nodeTagsSignature(nodePool: Record<string, NodeIndexEntry>): string {
  const cached = cachedSignature(
    tagsSignatureCache,
    nodePool,
    (entry) => (entry.tags ? [...entry.tags].sort().join(SEP_ITEM) : ''),
  );
  tagsSignatureCache = cached.slot;
  return cached.value;
}

let sortedByLabelCache: { signature: string; value: NodeIndexEntry[] } | null = null;

/** 全池按 label（zh-CN）排序的稳定视图；池引用变化但 id / label 不变时返回同一数组。 */
export function nodePoolSortedByLabel(nodePool: Record<string, NodeIndexEntry>): NodeIndexEntry[] {
  const signature = nodeMetaSignature(nodePool);
  if (sortedByLabelCache && sortedByLabelCache.signature === signature) {
    return sortedByLabelCache.value;
  }
  const value = Object.values(nodePool).sort(
    (left, right) => left.label.localeCompare(right.label, 'zh-CN') || left.id.localeCompare(right.id),
  );
  sortedByLabelCache = { signature, value };
  return value;
}
