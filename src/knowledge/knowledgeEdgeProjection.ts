/**
 * 知识边 → 星系「系统连接」投影层（纯函数）。
 *
 * 右栏「系统连接」面板展示的是节点池 nodeId 级的语义关系（knowledge-edges.json：
 * 支撑 / 需要 / 导致 / 依赖 / 对比 …）。这里把同一份知识边投影到星系上，
 * 每一端都解析出它相关的全部星系锚点（概念块或领域），多命中就多画线：
 * - 两端都命中概念块：概念 ↔ 概念连线；
 * - 一端命中概念块、另一端解析出若干领域：概念 ↔ 领域核心（每域一条）；
 * - 两端各自解析出领域：领域 ↔ 领域核心连线（笛卡尔积去重）。
 *
 * 端点解析顺序（从最具体到最泛化）：
 * 1. 星系概念块：端点 nodeId 挂在某个积木上（nodeId 或别名表）；
 * 2. 领域核心：端点 nodeId 就是某领域的章节节点（facet.nodeId）；
 * 3. 领域标签：端点节点标签恰等于领域标签（如 with → 内存管理）；
 * 4. 目录子树：端点在目录树里位于某领域章节的子树中（含祖先链），命中全部嵌套领域。
 *
 * 规则：
 * - belongs-to / contains 是目录树隶属结构，星系已用领域壳表达，不投影；
 * - 管辖端（cat_ / domain_）不是概念，概念对去重时跳过；
 * - 与手工积木连线按「节点对」去重，手工关系文案优先；
 * - 派生线带 `kind: 'knowledge'` 标记，绝不写回积木真源。
 */
import type { BlockConnection } from './conceptBlocks';
import type { KnowledgeEdge } from '../types';
import { resolveBlockNodeId } from './viewIndex';

export const KNOWLEDGE_CONNECTION_COLOR = '#c084fc';

/** 隶属型边：目录树的结构骨架，星系里由领域壳表达，不算概念关系。 */
const TAXONOMY_EDGE_TYPES: ReadonlySet<string> = new Set(['belongs-to', 'contains']);

/** 领域匹配时使用的目标 id：直接指向领域 facet id（3D 场景的领域核心可作连线端点）。 */
export interface KnowledgeDomainAnchor {
  /** 星系 facet id（cat_ / domain_ 管辖块 id） */
  facetId: string;
  /** 领域标签（与节点池节点标签精确匹配） */
  label: string;
  /** 领域章节节点的 nodeId（领域子树归属解析用；可省略） */
  nodeId?: string;
  /** 领域子树内的全部 nodeId（collectDomainMembers 填充；可省略） */
  memberNodeIds?: string[];
}

/** 目录树最小形状：只要 id / nodeRef / children，避免引入整棵树的类型。 */
export interface KnowledgeTreeNode {
  id: string;
  nodeRef?: string;
  children?: KnowledgeTreeNode[];
}

export interface KnowledgeEdgeProjection {
  connections: BlockConnection[];
  /** 投影成功（两端命中）但与手工连线重复被跳过的线数 */
  dedupedCount: number;
}

function pairKey(a: string, b: string): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

export function isTaxonomyEdge(edge: Pick<KnowledgeEdge, 'type'>): boolean {
  return TAXONOMY_EDGE_TYPES.has(edge.type);
}

function normalizeLabel(label: string): string {
  return label.split(' / ')[0].trim().toLowerCase();
}

/**
 * 建立端点解析用的领域索引：标签 / 章节 nodeId / 子树成员 nodeId → facetId 集合。
 * 一个 nodeId 可能属于多个领域（嵌套章节 / 多面），所以值是集合。
 */
function buildDomainIndex(domainAnchors: readonly KnowledgeDomainAnchor[]) {
  const byLabel = new Map<string, string>();
  const byNodeId = new Map<string, Set<string>>();
  for (const anchor of domainAnchors) {
    const labelKey = normalizeLabel(anchor.label);
    if (labelKey && !byLabel.has(labelKey)) byLabel.set(labelKey, anchor.facetId);
    if (anchor.nodeId) {
      if (!byNodeId.has(anchor.nodeId)) byNodeId.set(anchor.nodeId, new Set());
      byNodeId.get(anchor.nodeId)!.add(anchor.facetId);
    }
    for (const memberNodeId of anchor.memberNodeIds ?? []) {
      if (!byNodeId.has(memberNodeId)) byNodeId.set(memberNodeId, new Set());
      byNodeId.get(memberNodeId)!.add(anchor.facetId);
    }
  }
  return { byLabel, byNodeId };
}

/**
 * 端点解析：nodeId 相关的全部星系锚点（概念块 id，或领域 facet id 集合）。
 *
 * 返回值二选一：
 * - `{ kind: 'block', blockId }` — 概念块，连线画到概念；
 * - `{ kind: 'domains', facetIds }` — 领域集合，每个领域画一条到核心的线。
 */
export interface ResolvedEndpoint {
  kind: 'block' | 'domains';
  blockId?: string;
  facetIds?: string[];
}

export function resolveKnowledgeEndpoint(
  nodeId: string,
  blockIdByNodeId: ReadonlyMap<string, string>,
  domainIndex: ReturnType<typeof buildDomainIndex>,
): ResolvedEndpoint | null {
  const blockId = blockIdByNodeId.get(nodeId);
  if (blockId) return { kind: 'block', blockId };
  const domains = domainIndex.byNodeId.get(nodeId);
  if (domains && domains.size > 0) return { kind: 'domains', facetIds: [...domains] };
  return null;
}

/**
 * 领域子树成员索引：每棵领域章节子树内的全部 nodeRef。嵌套章节（如 Token 章节
 * 又在 python 章节下）的成员同时登记进两层领域——祖先链上的每个活跃领域都收下它。
 * 章节节点本身不算自己的成员。
 */
export function collectDomainMembers(
  tree: KnowledgeTreeNode,
  domainAnchors: readonly KnowledgeDomainAnchor[],
): void {
  const byNodeId = new Map<string, KnowledgeDomainAnchor>();
  for (const anchor of domainAnchors) {
    if (anchor.nodeId) byNodeId.set(anchor.nodeId, anchor);
  }
  if (byNodeId.size === 0) return;

  const walk = (node: KnowledgeTreeNode, activeAnchors: readonly KnowledgeDomainAnchor[]) => {
    const anchor = node.nodeRef ? byNodeId.get(node.nodeRef) : undefined;
    const nextActive = anchor ? [...activeAnchors, anchor] : activeAnchors;
    if (anchor && !anchor.memberNodeIds) anchor.memberNodeIds = [];
    // 登记进沿途所有活跃领域（章节节点自身除外）
    if (node.nodeRef && !anchor) {
      for (const active of nextActive) {
        const members = active.memberNodeIds!;
        if (!members.includes(node.nodeRef)) members.push(node.nodeRef);
      }
    }
    for (const child of node.children ?? []) walk(child, nextActive);
  };
  walk(tree, []);
}

/**
 * 把知识边投影成星系连线。
 *
 * @param knowledgeEdges 节点池级语义关系（右侧「系统连接」同源数据）
 * @param blocks 星系底册积木（可见概念集）
 * @param existingConnections 积木画布手工连线（用于按节点对去重）
 * @param nodeLabels nodeId → 节点标签（用于领域标签匹配；可省略）
 * @param domainAnchors 星系领域锚点（facetId + 标签 [+ nodeId + memberNodeIds]）
 * @param conceptDomains 概念块 → 宿主领域 facetId 集合（管辖关系推断；
 *        概念→领域的系统连接会同时把概念的宿主领域连向目标领域，可省略）
 */
export function projectKnowledgeEdges(
  knowledgeEdges: readonly KnowledgeEdge[],
  blocks: readonly { id: string; nodeId?: string }[],
  existingConnections: readonly BlockConnection[],
  nodeLabels?: ReadonlyMap<string, string>,
  domainAnchors?: readonly KnowledgeDomainAnchor[],
  conceptDomains?: ReadonlyMap<string, readonly string[]>,
): KnowledgeEdgeProjection {
  const blockIdByNodeId = new Map<string, string>();
  const nodeIdByBlockId = new Map<string, string>();
  for (const block of blocks) {
    const nodeId = resolveBlockNodeId(block);
    if (!nodeId) continue;
    nodeIdByBlockId.set(block.id, nodeId);
    if (!blockIdByNodeId.has(nodeId)) blockIdByNodeId.set(nodeId, block.id);
  }

  const domainIndex = buildDomainIndex(domainAnchors ?? []);

  // 手工连线已有的概念对（排除管辖端：管辖边不是概念关系）
  const isGovernor = (blockId: string) =>
    blockId.startsWith('cat_') || blockId.startsWith('domain_');
  const existingPairs = new Set<string>();
  for (const connection of existingConnections) {
    if (isGovernor(connection.sourceBlockId) || isGovernor(connection.targetBlockId)) continue;
    const source = nodeIdByBlockId.get(connection.sourceBlockId);
    const target = nodeIdByBlockId.get(connection.targetBlockId);
    if (source && target && source !== target) {
      existingPairs.add(pairKey(source, target));
    }
  }

  const connections: BlockConnection[] = [];
  let dedupedCount = 0;
  const seen = new Set<string>();
  const emit = (
    srcId: string,
    dstId: string,
    pairNodeId: string,
    label: string,
  ): boolean => {
    if (srcId === dstId) return false;
    if (existingPairs.has(pairNodeId) || seen.has(pairNodeId)) {
      dedupedCount += 1;
      return false;
    }
    seen.add(pairNodeId);
    connections.push({
      id: `knowledgelink_${pairNodeId.replace(/[^a-zA-Z0-9_-]/g, '_')}_${connections.length}`,
      sourceBlockId: srcId,
      targetBlockId: dstId,
      label,
      color: KNOWLEDGE_CONNECTION_COLOR,
      kind: 'knowledge',
    });
    return true;
  };

  for (const edge of knowledgeEdges) {
    if (isTaxonomyEdge(edge)) continue;
    const source = resolveKnowledgeEndpoint(edge.source, blockIdByNodeId, domainIndex)
      ?? resolveByLabel(edge.source, nodeLabels, domainIndex);
    const target = resolveKnowledgeEndpoint(edge.target, blockIdByNodeId, domainIndex)
      ?? resolveByLabel(edge.target, nodeLabels, domainIndex);
    if (!source || !target) continue;

  const label = edge.label || edge.type;
  // 概念端 → 领域端时，概念的宿主领域也一并连向目标（系统连接体现领域间关系）
  const hostDomainsOf = (blockId: string, exclude: string[]): string[] => {
    if (!conceptDomains) return [];
    const hosts = conceptDomains.get(blockId) ?? [];
    return hosts.filter((h) => !exclude.includes(h));
  };

    if (source.kind === 'block' && target.kind === 'block'
      && !isGovernor(source.blockId!) && !isGovernor(target.blockId!)) {
      const pairNodeId = pairKey(edge.source, edge.target);
      emit(source.blockId!, target.blockId!, pairNodeId, label);
      // 两端各是不同领域宿主时，领域↔领域也连一条（如 with[异常体系] → 内存管理核心）
      const srcHosts = hostDomainsOf(source.blockId!, []);
      const dstHosts = hostDomainsOf(target.blockId!, srcHosts);
      for (const srcFacet of srcHosts) {
        for (const dstFacet of dstHosts) {
          if (srcFacet === dstFacet) continue;
          emit(srcFacet, dstFacet, `domain:${srcFacet}|domain:${dstFacet}`, label);
        }
      }
    } else if (source.kind === 'block') {
      // 概念端连到领域端（显式领域解析，或概念对里有一端是管辖块）：
      // 领域端恒为 sourceBlockId（方向归一），连线从领域核心指向概念
      const conceptBlock = source.blockId!;
      const targetFacets = target.kind === 'domains' ? target.facetIds! : [target.blockId!];
      for (const facetId of targetFacets) {
        emit(
          facetId,
          conceptBlock,
          `domain:${facetId}|${edge.source}`,
          label,
        );
      }
      // 概念的宿主领域（不在目标领域集里）也连向目标领域
      for (const srcFacet of hostDomainsOf(conceptBlock, targetFacets)) {
        for (const dstFacet of targetFacets) {
          emit(srcFacet, dstFacet, `domain:${srcFacet}|domain:${dstFacet}`, label);
        }
      }
    } else if (target.kind === 'block') {
      for (const facetId of source.facetIds!) {
        emit(
          facetId,
          target.blockId!,
          `domain:${facetId}|${edge.target}`,
          label,
        );
      }
      for (const dstFacet of hostDomainsOf(target.blockId!, source.facetIds!)) {
        for (const srcFacet of source.facetIds!) {
          emit(srcFacet, dstFacet, `domain:${srcFacet}|domain:${dstFacet}`, label);
        }
      }
    } else {
      for (const srcFacet of source.facetIds!) {
        for (const dstFacet of target.facetIds!) {
          if (srcFacet === dstFacet) continue;
          emit(srcFacet, dstFacet, `domain:${srcFacet}|domain:${dstFacet}`, label);
        }
      }
    }
  }
  return { connections, dedupedCount };
}

/** 领域标签兜底匹配：端点节点标签恰等于某领域标签（如 with → 内存管理）。 */
function resolveByLabel(
  nodeId: string,
  nodeLabels: ReadonlyMap<string, string> | undefined,
  domainIndex: ReturnType<typeof buildDomainIndex>,
): ResolvedEndpoint | null {
  if (!nodeLabels) return null;
  const label = nodeLabels.get(nodeId);
  if (!label) return null;
  const facetId = domainIndex.byLabel.get(normalizeLabel(label));
  if (!facetId) return null;
  return { kind: 'domains', facetIds: [facetId] };
}
