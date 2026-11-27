/**
 * 节点池完整性门禁（首屏索引化后的红线）。
 *
 * 背景：首屏只拉派生的 node-index.json（~1.2 MB），正文按需从 /api/node 取。
 * 这意味着内存里的 nodePool 平时是「索引 + 少数已加载正文」。而写盘是**整池**
 * PUT（filePersistence.persistSlice('nodePool', ...)）—— 一旦在池不完整时落盘，
 * 其余几千张卡会被索引条目覆盖抹掉，且不报错（这是最坏的一类 bug：静默丢数据）。
 *
 * 所以纪律是：**整池 PUT 之前用 assertFullPool 把池证明完整**。它同时是类型收窄
 * （asserts pool is Record<string, KnowledgeNode>），让「不完整就不能序列化」
 * 这件事由编译器兜住，而不是靠人记得。
 *
 * 普通编辑不走整池 PUT。索引首屏时由 poolPersistPlan 算出变动节点，
 * 交给 POST /api/pool-batch 在服务端合并。不要为了保存一张卡去补齐整池。
 */
import type { KnowledgeNode, NodeExplanation, NodeIndexEntry } from '../types';

/**
 * 取正文，可能没有（首屏只加载索引时）。
 *
 * 用它替换所有「直接读 `.card`」的地方：`card` 在 `NodeIndexEntry` 上是可选的，
 * 直接读会被 tsc 点名（这正是我们想要的清单），而这里给出统一的降级读法。
 */
export function cardOf(node: NodeIndexEntry | null | undefined): NodeExplanation | undefined {
  return node?.card ?? undefined;
}

/**
 * 取正文，没有就给一张同 id 的空卡。
 *
 * 给「结构上必须有卡」的纯函数用（buildExplanationIndex / defaultExplanationSelection
 * 等）—— 它们要的是一棵完整的树结构，给空卡会渲染出空索引，而给 undefined 会崩。
 * 降级不是静默的：UI 侧靠 `hasRoot` / `tabCount` 决定是否先去 ensureNodeContent。
 */
export function cardOrEmpty(node: NodeIndexEntry | null | undefined): NodeExplanation {
  return node?.card ?? { nodeId: node?.id ?? '', title: node?.label ?? '', rootContent: '', tabs: [] };
}

/** 列出缺正文的节点 id（诊断用；assertFullPool 的错误信息也用它）。 */
export function nodesMissingCard(pool: Record<string, NodeIndexEntry>): string[] {
  return Object.entries(pool)
    .filter(([, node]) => !node || node.card === undefined || node.card === null)
    .map(([id]) => id);
}

/**
 * 断言池里每个节点都带正文，并把类型收窄回 KnowledgeNode 池。
 * @throws 池不完整时抛错，错误信息带缺失数量与示例 id
 */
export function assertFullPool(
  pool: Record<string, NodeIndexEntry>,
): asserts pool is Record<string, KnowledgeNode> {
  const missing = nodesMissingCard(pool);
  if (missing.length === 0) return;
  const sample = missing.slice(0, 3).join(', ');
  throw new Error(
    `Refusing to persist an incomplete node pool: ${missing.length}/${Object.keys(pool).length} nodes have no card. `
    + `Call ensureFullPool() before saving. Missing sample: ${sample}`,
  );
}
