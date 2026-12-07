import type {
  NodeIndexEntry, KnowledgeEdge, KnowledgeNode, TreeNode } from '../types';

export const SystemConnectionDirection = {
  Incoming: 'incoming',
  Outgoing: 'outgoing',
  Bidirectional: 'bidirectional',
} as const;

export type SystemConnectionDirection =
  typeof SystemConnectionDirection[keyof typeof SystemConnectionDirection];

export interface ConnectedSystem {
  id: string;
  label: string;
  direction: SystemConnectionDirection;
  edgeIds: readonly string[];
  relationTypes: readonly string[];
}

export interface SystemConnectionGraph {
  currentSystem: {
    id: string;
    label: string;
    anchorId: string;
    anchorLabel: string;
  };
  connectedSystems: readonly ConnectedSystem[];
  totalSystemCount: number;
  totalEdgeCount: number;
}

interface MutableConnection {
  node: NodeIndexEntry;
  incoming: boolean;
  outgoing: boolean;
  edgeIds: Set<string>;
  relationTypes: Set<string>;
}

interface BuildSystemConnectionGraphOptions {
  maxSystems?: number;
}

const DEFAULT_MAX_SYSTEMS = 7;

/** 目录树最小形状：只要 id / nodeRef / children。 */
export interface SystemConnectionTreeNode {
  id: string;
  nodeRef?: string;
  children?: SystemConnectionTreeNode[];
}

/**
 * 选中节点在目录树里的宿主章节：沿祖先链收集带 nodeRef 的目录节点（如
 * 关键字 / 异常体系 / 内存管理章节）。目录隶属是真实的结构关系 —— 选中
 * 关键字章节下的 try 时，「关键字」应当出现在系统连接里，即使知识边真源
 * 没有为每个目录位置记一条 belongs-to。
 *
 * ACM 分类骨架（role: 'subsystem'，如 计算机科学 / 编程语言 / 知识宇宙）
 * 只是导航结构，不算系统连接。
 */
/**
 * 选中节点在目录树里的直接宿主章节：每个挂载点的直接父节点（如 关键字 /
 * 异常体系 / 内存管理章节）。目录隶属是真实的结构关系 —— 选中关键字章节
 * 下的 try 时，「关键字」应当出现在系统连接里，即使知识边真源没有为每个
 * 目录位置记一条 belongs-to。
 *
 * 只取直接父级：更上层的语言命名空间 / ACM 分类骨架是导航结构，不算系统
 * 连接（一个节点挂多处时每个挂载点的父级各算一次，去重后合并）。
 */
export function collectTreeHostSystems(
  tree: SystemConnectionTreeNode,
  anchorId: string,
  isSkeleton?: (nodeRef: string) => boolean,
): TreeNodeHostHit[] {
  const hits: TreeNodeHostHit[] = [];
  const walk = (node: SystemConnectionTreeNode, parent: SystemConnectionTreeNode | null) => {
    if (node.nodeRef === anchorId && parent?.nodeRef) {
      if (parent.nodeRef !== anchorId
        && !isSkeleton?.(parent.nodeRef)
        && !hits.some((hit) => hit.nodeRef === parent.nodeRef)) {
        hits.push({ treeNodeId: parent.id, nodeRef: parent.nodeRef });
      }
    }
    for (const child of node.children ?? []) walk(child, node);
  };
  walk(tree, null);
  return hits;
}

export interface TreeNodeHostHit {
  treeNodeId: string;
  nodeRef: string;
}

function connectionDirection(connection: MutableConnection): SystemConnectionDirection {
  if (connection.incoming && connection.outgoing) {
    return SystemConnectionDirection.Bidirectional;
  }
  return connection.outgoing
    ? SystemConnectionDirection.Outgoing
    : SystemConnectionDirection.Incoming;
}

/**
 * Projects knowledge edges onto a system-level neighborhood. A relation-index
 * root is an alias of the selected owner, so it never becomes duplicate state.
 *
 * @param tree 目录树（可省略）：传入时选中节点各挂载点的直接父章节
 *        （关键字 / 异常体系 / 内存管理…）也算系统连接 —— 目录隶属是真实的
 *        结构关系，标记为 incoming（宿主章节 contains 选中节点）。
 */
export function buildSystemConnectionGraph(
  currentSystemId: string | null,
  nodePool: Record<string, NodeIndexEntry>,
  knowledgeEdges: readonly KnowledgeEdge[],
  options: BuildSystemConnectionGraphOptions = {},
  tree?: SystemConnectionTreeNode,
): SystemConnectionGraph | null {
  if (!currentSystemId) return null;
  const currentSystem = nodePool[currentSystemId];
  if (!currentSystem) return null;

  const configuredAnchorId = currentSystem.relationIndex?.rootNodeId;
  const anchorId = configuredAnchorId && nodePool[configuredAnchorId]
    ? configuredAnchorId
    : currentSystem.id;
  const anchorIds = new Set([currentSystem.id, anchorId]);
  const bySystemId = new Map<string, MutableConnection>();

  for (const edge of knowledgeEdges) {
    const sourceIsAnchor = anchorIds.has(edge.source);
    const targetIsAnchor = anchorIds.has(edge.target);
    if (sourceIsAnchor === targetIsAnchor) continue;

    const externalId = sourceIsAnchor ? edge.target : edge.source;
    const externalNode = nodePool[externalId];
    if (!externalNode) continue;

    const connection = bySystemId.get(externalId) ?? {
      node: externalNode,
      incoming: false,
      outgoing: false,
      edgeIds: new Set<string>(),
      relationTypes: new Set<string>(),
    };
    connection.outgoing ||= sourceIsAnchor;
    connection.incoming ||= targetIsAnchor;
    connection.edgeIds.add(edge.id);
    if (edge.type) connection.relationTypes.add(edge.type);
    bySystemId.set(externalId, connection);
  }

  // 目录宿主章节：目录隶属不落在知识边真源里，这里从树补齐（incoming = 宿主 contains 选中节点）。
  // ACM 分类骨架（subsystem）只是导航结构，不算系统。
  if (tree) {
    const isSkeleton = (nodeRef: string) => nodePool[nodeRef]?.role === 'subsystem';
    for (const host of collectTreeHostSystems(tree, currentSystem.id, isSkeleton)) {
      const hostNode = nodePool[host.nodeRef];
      if (!hostNode) continue;
      const connection = bySystemId.get(host.nodeRef) ?? {
        node: hostNode,
        incoming: false,
        outgoing: false,
        edgeIds: new Set<string>(),
        relationTypes: new Set<string>(),
      };
      connection.incoming = true;
      connection.edgeIds.add(`treehost:${host.treeNodeId}`);
      connection.relationTypes.add('belongs-to');
      bySystemId.set(host.nodeRef, connection);
    }
  }

  // 同名系统合并：同一领域可能在树与知识边里各有一个条目（如 with 的
  // 「内存管理」= 操作系统章节的宿主 + python a06 的 enables 对端），
  // 合并方向后呈现为一个双向系统，而不是两个同名卡片。
  const byLabel = new Map<string, MutableConnection>();
  for (const connection of bySystemId.values()) {
    const existing = byLabel.get(connection.node.label);
    if (!existing) {
      byLabel.set(connection.node.label, connection);
      continue;
    }
    existing.incoming ||= connection.incoming;
    existing.outgoing ||= connection.outgoing;
    for (const id of connection.edgeIds) existing.edgeIds.add(id);
    for (const type of connection.relationTypes) existing.relationTypes.add(type);
  }

  const allConnections = [...byLabel.values()]
    .sort((left, right) =>
      right.edgeIds.size - left.edgeIds.size ||
      left.node.label.localeCompare(right.node.label, 'zh-CN') ||
      left.node.id.localeCompare(right.node.id),
    );
  const maxSystems = Math.max(0, options.maxSystems ?? DEFAULT_MAX_SYSTEMS);
  const visibleConnections = allConnections.slice(0, maxSystems);

  return {
    currentSystem: {
      id: currentSystem.id,
      label: currentSystem.label,
      anchorId,
      anchorLabel: nodePool[anchorId]?.label ?? currentSystem.label,
    },
    connectedSystems: visibleConnections.map((connection) => ({
      id: connection.node.id,
      label: connection.node.label,
      direction: connectionDirection(connection),
      edgeIds: [...connection.edgeIds].sort(),
      relationTypes: [...connection.relationTypes].sort(),
    })),
    totalSystemCount: allConnections.length,
    totalEdgeCount: allConnections.reduce(
      (count, connection) => count + connection.edgeIds.size,
      0,
    ),
  };
}
