/**
 * 星系视图的纯逻辑层：分面 = 集合，管辖 = 隶属，多面块 = 交集。
 * node --test 可直接覆盖归属推断，UI 保持无单元测试。
 */
import type { BlockConnection, BlockItem } from './conceptBlocks';
import { resolveBlockNodeId } from './viewIndex';

export interface GalaxyFacet {
  id: string;
  label: string;
  /** 目录树用来定位该领域的节点池 id（与 tree-data 的 nodeRef 对齐）。 */
  nodeId?: string;
  color: string;
  /** 数据显式层级：来自 concept-blocks 的 level 字段，0 为顶层领域。 */
  level?: number;
  members: string[];
}

export interface GalaxyNode {
  id: string;
  label: string;
  nodeId?: string;
  desc?: string;
  color: string;
  /** 所属面（按管辖边出现顺序，≥2 个 = 跨界桥梁） */
  facets: string[];
  /** 关联边数 */
  degree: number;
}

export interface GalaxyGraph {
  nodes: GalaxyNode[];
  facets: GalaxyFacet[];
}

/**
 * 过程 / 机制说明型节点的标签：以「执行顺序」「优化流程」这类短语收尾。
 *
 * 它们描述的是「怎么做」，属于机制视图的素材，不是可独立检索的概念名词；
 * 星系图只呈现概念，积木画布与节点池仍保留它们。
 */
const MECHANISM_LABEL = /(?:执行|处理|匹配|运行|调用|加载|初始化|优化|查找|遍历|回收|调度|编译|构建|发布|弃用)(?:顺序|流程|过程|步骤|阶段)$/;

export function isMechanismBlock(block: Pick<BlockItem, 'label'>): boolean {
  return MECHANISM_LABEL.test(block.label.trim());
}

/**
 * 从星系底册里摘掉机制说明节点，并同步摘掉它们的连线。
 *
 * 只在渲染前过滤，不写回 data/concept-blocks.json；积木画布仍能看到这些块。
 */
export function withoutMechanismBlocks(
  blocks: readonly BlockItem[],
  connections: readonly BlockConnection[],
): { blocks: BlockItem[]; connections: BlockConnection[] } {
  const hiddenIds = new Set(blocks.filter(isMechanismBlock).map((block) => block.id));
  if (hiddenIds.size === 0) {
    return { blocks: [...blocks], connections: [...connections] };
  }
  return {
    blocks: blocks.filter((block) => !hiddenIds.has(block.id)),
    connections: connections.filter(
      (connection) =>
        !hiddenIds.has(connection.sourceBlockId) && !hiddenIds.has(connection.targetBlockId),
    ),
  };
}

/**
 * 管辖者的直连边是显式多面归属；其余边只补全尚无归属的子概念。
 * 已有归属的节点不因普通跨域关系被拉进另一个领域，避免污染桥梁计数。
 */
export function buildGalaxyGraph(
  blocks: readonly BlockItem[],
  connections: readonly BlockConnection[],
): GalaxyGraph {
  const governors = blocks.filter((b) => b.id.startsWith('cat_') || b.id.startsWith('domain_'));
  const governorIds = new Set(governors.map((g) => g.id));
  const byId = new Map(blocks.map((b) => [b.id, b]));

  const facetOf = new Map<string, string[]>();
  for (const g of governors) facetOf.set(g.id, [g.id]);
  for (const c of connections) {
    if (!governorIds.has(c.sourceBlockId) || !byId.has(c.targetBlockId)) continue;
    if (governorIds.has(c.targetBlockId)) continue; // 管辖者→管辖者 = 跨面关系，不改隶属
    const list = facetOf.get(c.targetBlockId) ?? [];
    if (!list.includes(c.sourceBlockId)) list.push(c.sourceBlockId);
    facetOf.set(c.targetBlockId, list);
  }

  // 先按有向父子边向外传播，再沿其余边补全孤立分支；两种遍历都只接受首个主面。
  for (const directed of [true, false]) {
    let changed = true;
    while (changed) {
      changed = false;
      for (const c of connections) {
        if (governorIds.has(c.sourceBlockId) || governorIds.has(c.targetBlockId)) continue;
        const srcF = facetOf.get(c.sourceBlockId);
        const dstF = facetOf.get(c.targetBlockId);
        if (srcF?.length && !dstF?.length) {
          facetOf.set(c.targetBlockId, [srcF[0]]);
          changed = true;
        } else if (!directed && dstF?.length && !srcF?.length) {
          facetOf.set(c.sourceBlockId, [dstF[0]]);
          changed = true;
        }
      }
    }
  }

  // 完全断连的块只能按命名分组归队；无前缀线索的孤块保持未归属，不凭空造关系。
  for (const b of blocks) {
    if (governorIds.has(b.id) || facetOf.get(b.id)?.length) continue;
    const prefix = b.id.split('_').slice(0, 2).join('_');
    const sibling = blocks.find(
      (other) => other.id !== b.id && other.id.startsWith(`${prefix}_`) && facetOf.get(other.id)?.length,
    );
    if (sibling) facetOf.set(b.id, [facetOf.get(sibling.id)![0]]);
  }

  const degree = new Map<string, number>();
  for (const c of connections) {
    degree.set(c.sourceBlockId, (degree.get(c.sourceBlockId) ?? 0) + 1);
    degree.set(c.targetBlockId, (degree.get(c.targetBlockId) ?? 0) + 1);
  }

  const facets: GalaxyFacet[] = governors.map((g) => ({
    id: g.id,
    label: g.label,
    nodeId: resolveBlockNodeId(g) ?? undefined,
    color: g.color,
    level: g.level,
    members: blocks
      .filter((b) => b.id !== g.id && facetOf.get(b.id)?.includes(g.id))
      .map((b) => b.id),
  }));

  const nodes: GalaxyNode[] = blocks.map((b) => ({
    id: b.id,
    label: b.label,
    // 手工块常常只写 blockId，节点池 id 藏在别名表里；联动定位需要解析后的 id。
    nodeId: resolveBlockNodeId(b) ?? undefined,
    desc: b.desc,
    color: b.color,
    facets: facetOf.get(b.id) ?? [],
    degree: degree.get(b.id) ?? 0,
  }));

  return { nodes, facets };
}
