import type { NodeIndexEntry } from '../types';

/**
 * 池的「轻量签名」工具：给那些**只依赖元数据**（id / label / tags）、不依赖正文的
 * 全池派生做短路缓存。
 *
 * 背景：按需取正文会把整池换成新对象（`{ ...pool, [id]: { ... } }`），React 里所有
 * 以 `nodePool` 为依赖的 useMemo 都会失效重算 —— 哪怕该派生只用到 id 与 label，
 * 而正文到达与它们毫无关系。于是：先算一个纯字符串签名，签名没变就返回**上一次的
 * 同一个引用**，下游 memo 与渲染一并免于失效。
 *
 * 签名成本是 O(节点数) 的字符串拼接（约 4300 节点 / 1~3 ms），比它挡下来的
 * 全池 locale 排序或词条构造便宜两个数量级。
 *
 * ⚠️ 使用前先确认目标派生**确实只读**签名覆盖到的字段；读了别的字段（例如正文）的派生
 * 不能套用，否则会返回过期结果。
 */

const SEP_FIELD = '\u0001';
const SEP_NODE = '\u0002';
const SEP_ITEM = '\u0003';

function signatureOf(
  nodePool: Record<string, NodeIndexEntry>,
  pick: (entry: NodeIndexEntry) => string,
): string {
  let signature = '';
  for (const id in nodePool) {
    const entry = nodePool[id];
    if (!entry) continue;
    signature += id + SEP_FIELD + pick(entry) + SEP_NODE;
  }
  return signature;
}

/** id + label 签名。适用于只按 label 出词条 / 出列表的派生。 */
export function nodeMetaSignature(nodePool: Record<string, NodeIndexEntry>): string {
  return signatureOf(nodePool, (entry) => entry.label ?? '');
}

/** id + tags 签名。适用于按标签筛选的派生（如 `resolveSectionAtoms` 的 tagQuery 展开）。 */
export function nodeTagsSignature(nodePool: Record<string, NodeIndexEntry>): string {
  return signatureOf(nodePool, (entry) => (entry.tags ? [...entry.tags].sort().join(SEP_ITEM) : ''));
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
