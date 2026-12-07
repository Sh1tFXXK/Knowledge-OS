/**
 * 视图联动的纯映射层。
 *
 * 目录树、节点池、星系块各有自己的 id：
 * - 目录行用 `treeNodeId`，通过 `nodeRef` 指向知识节点；
 * - 节点池用 `nodeId`，是概念正文的唯一真源；
 * - 星系块用 `blockId`，只有展示语义。
 *
 * 跨视图定位一律用 `nodeId` 做 join key。这里只做「块 ↔ 节点」的纯映射，
 * 不落盘、不改任何真源；目录树侧由 store 的 `collectTreeReferencesByNodeRef` 解析。
 */
import type { BlockItem } from './conceptBlocks';
import { CURATED_BLOCK_NODE_ALIASES } from './pythonLibraryProjection';

export interface BlockNodeIndex {
  /** nodeId → 首个挂载它的星系块 id（块顺序即优先级） */
  blockIdByNodeId: Map<string, string>;
  /** blockId → nodeId（含手工块别名） */
  nodeIdByBlockId: Map<string, string>;
}

/** 解析星系块指向的知识节点：显式 nodeId 优先，其次查手工块别名。 */
export function resolveBlockNodeId(block: Pick<BlockItem, 'id' | 'nodeId'>): string | null {
  return block.nodeId ?? CURATED_BLOCK_NODE_ALIASES[block.id] ?? null;
}

export function buildBlockNodeIndex(blocks: readonly BlockItem[]): BlockNodeIndex {
  const blockIdByNodeId = new Map<string, string>();
  const nodeIdByBlockId = new Map<string, string>();
  for (const block of blocks) {
    const nodeId = resolveBlockNodeId(block);
    if (!nodeId) continue;
    nodeIdByBlockId.set(block.id, nodeId);
    if (!blockIdByNodeId.has(nodeId)) blockIdByNodeId.set(nodeId, block.id);
  }
  return { blockIdByNodeId, nodeIdByBlockId };
}
