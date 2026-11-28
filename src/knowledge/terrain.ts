/**
 * 地形视图（TerrainView）的纯逻辑层：把积木画布的结构底册投影成"懂的地形图"。
 *
 * 坐标全部由结构推导（最长路径层级 + 类别泳道），手摆 x/y 不再参与布局；
 * 迷雾四态（实心/半知/空壳/骨架）从节点池与掌握账本推导，零手工维护。
 * 这里保持无副作用：布局、分区、判卷全部可被 node --test 覆盖。
 */
import type { BlockConnection, BlockItem } from './conceptBlocks';

/** 泳道顺序：左→右。骨架与理论永远垫底收尾。 */
export const TERRAIN_ZONES = [
  { id: 'kw', label: '关键字', color: '#ec4899' },
  { id: 'dt', label: '数据类型', color: '#3b82f6' },
  { id: 'tok', label: 'Token', color: '#8b5cf6' },
  { id: 'oop', label: '面向对象', color: '#10b981' },
  { id: 'fn', label: '函数与作用域', color: '#f59e0b' },
  { id: 'lex', label: '词法分析', color: '#06b6d4' },
  { id: 'skeleton', label: '骨架与理论', color: '#64748b' },
] as const;

export type TerrainZoneId = (typeof TERRAIN_ZONES)[number]['id'];

/** 类别块 → 泳道（地基带的 cat_ 与 domain_ 块由此归位）。 */
const ZONE_BY_FOUNDATION_ID: Record<string, TerrainZoneId> = {
  cat_keywords: 'kw',
  cat_builtin_types: 'dt',
  cat_tokens: 'tok',
  cat_data_model: 'oop',
  cat_functions_scope: 'fn',
  cat_lexical_analysis: 'lex',
};

const ZONE_BY_KIND: Record<string, TerrainZoneId> = {
  keyword: 'kw',
  type: 'dt',
  token: 'tok',
  model: 'oop',
  function: 'fn',
};

export type FogState = 'solid' | 'unverified' | 'hollow' | 'neutral';

/** 掌握账本里单节点的记录。 */
export interface MasteryEntry {
  level: number;
  checkedAt: string;
}

/** 节点池里地形需要的最小投影（store 首屏是索引态：hasRoot/tabCount；整池态才有 card）。 */
export interface PoolNodeProjection {
  label?: string;
  hasRoot?: boolean;
  tabCount?: number;
  card?: { rootContent?: string; tabs?: unknown[] } | undefined;
}

export interface TerrainNode {
  id: string;
  label: string;
  nodeId?: string;
  color: string;
  zone: string;
  /** 连线图最长路径层级：0 = 地基，越大越衍生。 */
  tier: number;
  x: number;
  y: number;
  width: number;
  fog: FogState;
}

export interface TerrainEdge {
  id: string;
  source: string;
  target: string;
  label: string;
  /** 因果/过程边（机制路径层真源）。 */
  isMechanism?: boolean;
}

export interface TerrainLane {
  zone: string;
  label: string;
  color: string;
  x: number;
  width: number;
}

export interface TerrainRegion {
  nodes: TerrainNode[];
  edges: TerrainEdge[];
  lanes: TerrainLane[];
  width: number;
  height: number;
}

export interface PoolLookup {
  [nodeId: string]: PoolNodeProjection | undefined;
}

export type MasteryLookup = Record<string, MasteryEntry | undefined>;

// ── 布局常量 ──────────────────────────────────────────────────────────

const NODE_W = 116;
const NODE_H = 42;
const GAP_X = 10;
const GAP_Y = 14;
const LANE_PAD = 14;
const SLOTS_PER_ROW = 3;
const REGION_PAD = 24;

function blockWidth(label: string): number {
  let textW = 0;
  for (const ch of label || '') {
    textW += ch.charCodeAt(0) <= 127 ? 6.2 : 10.5;
  }
  return Math.max(64, Math.min(NODE_W, Math.round(textW + 22)));
}

/** 泳道归属：类别块出边优先，其次 kind，最后落骨架泳道。 */
export function zoneOf(
  block: BlockItem,
  zoneEdges: ReadonlyMap<string, TerrainZoneId>,
): TerrainZoneId {
  const byEdge = zoneEdges.get(block.id);
  if (byEdge) return byEdge;
  const byFoundation = ZONE_BY_FOUNDATION_ID[block.id];
  if (byFoundation) return byFoundation;
  const byKind = ZONE_BY_KIND[block.kind ?? ''];
  if (byKind) return byKind;
  return 'skeleton';
}

/** 迷雾推导：无 nodeId / 池缺失 = 骨架；无卡肉 = 空壳；账本验证过 = 实心；其余 = 半知。 */
export function fogOf(
  block: Pick<BlockItem, 'nodeId'>,
  pool: PoolLookup,
  mastery: MasteryLookup,
): FogState {
  if (!block.nodeId) return 'neutral';
  const node = pool[block.nodeId];
  if (!node) return 'neutral';
  // 首屏索引态用 hasRoot/tabCount，整池态用 card 正文/分节
  const hasMeat = Boolean(
    node.hasRoot ||
      (node.tabCount && node.tabCount > 0) ||
      (node.card?.rootContent && node.card.rootContent.trim().length > 0) ||
      (node.card?.tabs && node.card.tabs.length > 0),
  );
  if (!hasMeat) return 'hollow';
  if ((mastery[block.nodeId]?.level ?? 0) >= 1) return 'solid';
  return 'unverified';
}

/**
 * 连线图层级：tier = 从地基（被依赖的起点）沿入边走到该块的最长路径。
 * 指向别人者沉底（tier 0），被推导者逐层上升。
 * 环安全：强连通分量（Tarjan）收缩后按 DAG 求最长路，环上成员共享层级。
 */
export function computeTiers(
  ids: readonly string[],
  edges: readonly TerrainEdge[],
): Map<string, number> {
  const idSet = new Set(ids);
  const out = new Map<string, string[]>();
  const selfLoop = new Set<string>();
  for (const e of edges) {
    if (!idSet.has(e.source) || !idSet.has(e.target)) continue;
    if (e.source === e.target) {
      selfLoop.add(e.source);
      continue;
    }
    const list = out.get(e.source) ?? [];
    if (!list.includes(e.target)) list.push(e.target);
    out.set(e.source, list);
  }

  // Tarjan 强连通分量（栈实现，节点规模 ≤ 数百）
  const index = new Map<string, number>();
  const low = new Map<string, number>();
  const onStack = new Set<string>();
  const tarjanStack: string[] = [];
  const sccOf = new Map<string, number>();
  const sccs: string[][] = [];
  let counter = 0;

  const strongconnect = (v: string): void => {
    index.set(v, counter);
    low.set(v, counter);
    counter += 1;
    tarjanStack.push(v);
    onStack.add(v);
    for (const w of out.get(v) ?? []) {
      if (!index.has(w)) {
        strongconnect(w);
        low.set(v, Math.min(low.get(v)!, low.get(w)!));
      } else if (onStack.has(w)) {
        low.set(v, Math.min(low.get(v)!, index.get(w)!));
      }
    }
    if (low.get(v) === index.get(v)) {
      const component: string[] = [];
      let w: string;
      do {
        w = tarjanStack.pop()!;
        onStack.delete(w);
        component.push(w);
        sccOf.set(w, sccs.length);
      } while (w !== v);
      sccs.push(component);
    }
  };
  for (const id of ids) {
    if (!index.has(id)) strongconnect(id);
  }

  // 收缩图上的最长路：tier(scc) = max(tier(上游) + 1)，无上游 = 0
  const sccIn = new Map<number, number[]>();
  for (const e of edges) {
    if (!idSet.has(e.source) || !idSet.has(e.target) || e.source === e.target) continue;
    const from = sccOf.get(e.source)!;
    const to = sccOf.get(e.target)!;
    if (from === to) continue;
    const list = sccIn.get(to) ?? [];
    if (!list.includes(from)) list.push(from);
    sccIn.set(to, list);
  }
  const sccTier = new Map<number, number>();
  const tierOfScc = (s: number): number => {
    const cached = sccTier.get(s);
    if (cached !== undefined) return cached;
    sccTier.set(s, 0); // 环防抖（收缩图无环，此处只为防御）
    let d = 0;
    for (const upstream of sccIn.get(s) ?? []) {
      d = Math.max(d, tierOfScc(upstream) + 1);
    }
    sccTier.set(s, d);
    return d;
  };

  const result = new Map<string, number>();
  for (const id of ids) {
    // 环上成员共享"进入这个环的位置"的层级，不再互相加层
    result.set(id, tierOfScc(sccOf.get(id)!));
  }
  return result;
}

function hasCardMeat(node: PoolNodeProjection | undefined): boolean {
  return Boolean(
    node?.hasRoot ||
      (node?.tabCount && node.tabCount > 0) ||
      (node?.card?.rootContent && node.card.rootContent.trim().length > 0) ||
      (node?.card?.tabs && node.card.tabs.length > 0),
  );
}

/**
 * 地形投影主入口：积木画布底册 → 自动布局的地形区域。
 * 手摆 x/y 不参与；同一底册永远得到同一张地形（确定性）。
 * options.lanes/laneOf 供树分支等外部底册注入自定义泳道；缺省走 Python 画布泳道逻辑。
 */
export function computeTerrain(
  blocks: readonly BlockItem[],
  connections: readonly BlockConnection[],
  pool: PoolLookup,
  mastery: MasteryLookup,
  options?: TerrainOptions,
): TerrainRegion {
  // 结构真源边（画布连线即当前对 Python 域的治理记录）
  const blockIds = new Set(blocks.map((b) => b.id));
  const edges: TerrainEdge[] = connections
    .filter((c) => blockIds.has(c.sourceBlockId) && blockIds.has(c.targetBlockId))
    .map((c) => ({
      id: c.id,
      source: c.sourceBlockId,
      target: c.targetBlockId,
      label: c.label,
      isMechanism: options?.causalEdgeIds?.has(c.id) ?? false,
    }));

  // 泳道归属：外部注入优先，否则走类别块（cat_*）出边推导
  const zoneEdges = new Map<string, TerrainZoneId>();
  if (!options?.laneOf) {
    for (const e of edges) {
      if (e.source.startsWith('cat_') && !zoneEdges.has(e.target)) {
        const zone = ZONE_BY_FOUNDATION_ID[e.source];
        if (zone) zoneEdges.set(e.target, zone);
      }
    }
  }

  const tiers = computeTiers(
    blocks.map((b) => b.id),
    edges,
  );

  const laneDefs: Array<{ id: string; label: string; color: string }> = options?.lanes
    ? [...options.lanes]
    : TERRAIN_ZONES.map((z) => ({ id: z.id, label: z.label, color: z.color }));
  const laneIds = laneDefs.map((l) => l.id);

  const byZone = new Map<string, BlockItem[]>();
  for (const lane of laneDefs) byZone.set(lane.id, []);
  const fallbackLane = laneIds[laneIds.length - 1];
  for (const b of blocks) {
    const zone = options?.laneOf ? options.laneOf(b) : zoneOf(b, zoneEdges);
    const bucket = byZone.get(zone) ?? byZone.get(fallbackLane);
    bucket!.push(b);
  }

  // 泳道内自底向上 packing：tier 升序（地基沉底），同层按 label 稳定排序
  const nodes: TerrainNode[] = [];
  const lanes: TerrainLane[] = [];
  const slotStep = NODE_W + GAP_X;
  const rowH = NODE_H + GAP_Y;
  let laneX = REGION_PAD;
  let maxRows = 0;

  for (const lane of laneDefs) {
    const members = byZone.get(lane.id)!;
    members.sort((a, b) => {
      const ta = tiers.get(a.id) ?? 0;
      const tb = tiers.get(b.id) ?? 0;
      if (ta !== tb) return ta - tb;
      return (a.label || a.id).localeCompare(b.label || b.id, 'zh');
    });
    const laneWidth = LANE_PAD * 2 + SLOTS_PER_ROW * NODE_W + (SLOTS_PER_ROW - 1) * GAP_X;
    const rows = Math.max(1, Math.ceil(members.length / SLOTS_PER_ROW));
    maxRows = Math.max(maxRows, rows);

    members.forEach((b, index) => {
      const row = Math.floor(index / SLOTS_PER_ROW);
      const slot = index % SLOTS_PER_ROW;
      // 自底向上：index 越大越靠上（tier 越大越衍生）
      const yFromBottom = row * rowH;
      nodes.push({
        id: b.id,
        label: b.label,
        nodeId: b.nodeId,
        color: b.color,
        zone: lane.id,
        tier: tiers.get(b.id) ?? 0,
        x: laneX + LANE_PAD + slot * slotStep,
        y: yFromBottom, // 最终坐标在算出区域高度后统一翻转
        width: blockWidth(b.label),
        fog: fogOf(b, pool, mastery),
      });
    });

    lanes.push({ zone: lane.id, label: lane.label, color: lane.color, x: laneX, width: laneWidth });
    laneX += laneWidth + GAP_X * 2;
  }

  const width = laneX;
  const height = maxRows * rowH + REGION_PAD * 2;

  // 翻转 y：行 0（地基）贴底
  for (const n of nodes) {
    n.y = height - REGION_PAD - n.y - NODE_H;
  }

  return { nodes, edges, lanes, width, height };
}

// ── 外部底册（树分支投影）────────────────────────────────────────────

/** 自定义泳道注入：外部底册（树分支）自带泳道定义与归属函数。 */
export interface TerrainOptions {
  lanes?: ReadonlyArray<{ id: string; label: string; color: string }>;
  laneOf?: (block: BlockItem) => string;
  /** 因果边 id 集合（机制路径层），底册提供方按边 type 标定。 */
  causalEdgeIds?: ReadonlySet<string>;
}

/** 树分支的最小投影（避免整个 TreeNode 类型渗入纯逻辑）。 */
export interface TreeBranchLite {
  id: string;
  name: string;
  nodeRef?: string;
  children?: TreeBranchLite[];
}

/** 边的最小投影（knowledge-edges 的 type 词表在这里参与方向判定）。 */
export interface EdgeLite {
  id: string;
  source: string;
  target: string;
  type?: string;
  label?: string;
}

/**
 * 分类学/依赖边：target 端是地基（child extends parent、member belongs-to container）。
 * 投影层级前把 source/target 翻转，使"指向别人者沉底"的语义成立。
 */
export const FOUNDATION_IS_TARGET_TYPES: ReadonlySet<string> = new Set([
  'belongs-to', 'instance-of', 'extends', 'implements', 'is-a',
  'depends-on', 'dependency', 'uses', 'requires', 'needs-for',
  'constrained-by', '属于', '依赖',
]);

/** 因果/过程边：机制路径层的真源（source 是推动者，方向保留）。 */
export const CAUSAL_EDGE_TYPES: ReadonlySet<string> = new Set([
  'enables', 'leads-to', 'triggers', 'transitions-to', 'causality', 'state-transition',
  'produces', 'guards', '使能', '触发', '执行', '先后', '阶段', '演进', '产出',
]);

const BRANCH_LANE_PALETTE = ['#ec4899', '#3b82f6', '#8b5cf6', '#10b981', '#f59e0b', '#06b6d4', '#a855f7', '#ef4444', '#84cc16', '#f97316'];

export interface BranchSubstrate {
  blocks: BlockItem[];
  connections: BlockConnection[];
  lanes: Array<{ id: string; label: string; color: string }>;
  laneOf: (block: BlockItem) => string;
  /** 选中分支的池节点 id 集合（fog 与时间层都靠它对齐）。 */
  refIds: Set<string>;
}

/**
 * 树分支 → 地形底册：直接子分支成为泳道，分支直属引用进「本域总纲」泳道；
 * 域内边按方向语义翻转后作为结构真源。树项没有 nodeRef 时仍渲染（骨架态）。
 */
export function buildBranchSubstrate(
  branch: TreeBranchLite,
  edges: readonly EdgeLite[],
  palette: (index: number) => string = (i) => BRANCH_LANE_PALETTE[i % BRANCH_LANE_PALETTE.length],
): BranchSubstrate {
  const lanes: Array<{ id: string; label: string; color: string }> = [];
  const laneOfById = new Map<string, string>();
  const blocks: BlockItem[] = [];
  const refIds = new Set<string>();

  const pushBlock = (treeId: string, name: string, nodeRef: string | undefined, laneId: string): void => {
    const id = nodeRef ?? `tree:${treeId}`;
    if (laneOfById.has(id)) return;
    laneOfById.set(id, laneId);
    blocks.push({ id, label: name, color: '#64748b', x: 0, y: 0, nodeId: nodeRef });
    if (nodeRef) refIds.add(nodeRef);
  };

  // 分支本体与直属叶子引用 → 总纲泳道（垫底）
  const coreLaneId = 'core';
  lanes.push({ id: coreLaneId, label: '本域总纲', color: '#64748b' });
  pushBlock(branch.id, branch.name, branch.nodeRef, coreLaneId);
  for (const item of branch.children ?? []) {
    if (item.children?.length) continue;
    pushBlock(item.id, item.name, item.nodeRef, coreLaneId);
  }

  // 每个直接子分支 = 一条泳道，其下所有引用归入
  let laneIndex = 0;
  for (const child of branch.children ?? []) {
    if (!child.children?.length) continue;
    const laneId = `lane:${child.id}`;
    const color = palette(laneIndex);
    lanes.push({ id: laneId, label: child.name, color });
    laneIndex += 1;
    const collect = (node: TreeBranchLite): void => {
      pushBlock(node.id, node.name, node.nodeRef, laneId);
      for (const sub of node.children ?? []) collect(sub);
    };
    collect(child);
  }

  // 域内边：翻转后作为结构真源
  const idSet = new Set(laneOfById.keys());
  const connections: BlockConnection[] = [];
  for (const e of edges) {
    if (!idSet.has(e.source) || !idSet.has(e.target) || e.source === e.target) continue;
    const flip = e.type ? FOUNDATION_IS_TARGET_TYPES.has(e.type) : false;
    connections.push({
      id: e.id,
      sourceBlockId: flip ? e.target : e.source,
      targetBlockId: flip ? e.source : e.target,
      label: e.label ?? e.type ?? '',
    });
  }

  return {
    blocks,
    connections,
    lanes,
    laneOf: (block) => laneOfById.get(block.id) ?? coreLaneId,
    refIds,
  };
}

// ── 测绘（指认题）────────────────────────────────────────────────────

/** 与目标块直接相连的块（判卷真值）。 */
export function truthNeighbors(targetId: string, edges: readonly TerrainEdge[]): Set<string> {
  const truth = new Set<string>();
  for (const e of edges) {
    if (e.source === targetId) truth.add(e.target);
    if (e.target === targetId) truth.add(e.source);
  }
  truth.delete(targetId);
  return truth;
}

/**
 * 挑一块出题：优先连接数 ≥ 3 且绑了池节点的块；rand 注入保证可测。
 * 没有合格目标时返回 null。
 */
export function pickQuizTarget(
  nodes: readonly TerrainNode[],
  edges: readonly TerrainEdge[],
  rand: () => number = Math.random,
): TerrainNode | null {
  const degree = new Map<string, number>();
  for (const e of edges) {
    degree.set(e.source, (degree.get(e.source) ?? 0) + 1);
    degree.set(e.target, (degree.get(e.target) ?? 0) + 1);
  }
  const eligible = nodes.filter((n) => n.nodeId && (degree.get(n.id) ?? 0) >= 3);
  if (eligible.length === 0) return null;
  return eligible[Math.floor(rand() * eligible.length)] ?? null;
}

export interface QuizVerdict {
  pass: boolean;
  missing: string[]; // 真值里有、你没点到的（label）
  extra: string[]; // 你点了、但真值里没有的（label）
}

/** 指认题判卷：全对才 pass。 */
export function judgePicks(
  pickedIds: readonly string[],
  truthIds: ReadonlySet<string>,
  labelOf: (id: string) => string,
): QuizVerdict {
  const picked = new Set(pickedIds);
  const missing: string[] = [];
  const extra: string[] = [];
  for (const id of truthIds) {
    if (!picked.has(id)) missing.push(labelOf(id));
  }
  for (const id of picked) {
    if (!truthIds.has(id)) extra.push(labelOf(id));
  }
  return { pass: missing.length === 0 && extra.length === 0, missing, extra };
}

// ── 测绘（遮蔽题）────────────────────────────────────────────────────

export interface MaskQuiz {
  /** 被抽走的块（答案）。 */
  masked: TerrainNode;
  /** 遮蔽发生的枢纽块（题干主体）。 */
  hub: TerrainNode;
  /** 候选芯片：答案 + 干扰项，已按 rand 打乱。 */
  candidates: TerrainNode[];
}

/** 遮蔽题出题：抽掉枢纽块的一个邻居，混入三个无关干扰项。 */
export function pickMaskQuiz(
  nodes: readonly TerrainNode[],
  edges: readonly TerrainEdge[],
  rand: () => number = Math.random,
): MaskQuiz | null {
  const neighborsOf = new Map<string, string[]>();
  for (const e of edges) {
    if (!neighborsOf.get(e.source)?.includes(e.target)) neighborsOf.set(e.source, [...(neighborsOf.get(e.source) ?? []), e.target]);
    if (!neighborsOf.get(e.target)?.includes(e.source)) neighborsOf.set(e.target, [...(neighborsOf.get(e.target) ?? []), e.source]);
  }
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const hubs = nodes.filter((n) => (neighborsOf.get(n.id)?.length ?? 0) >= 2);
  if (hubs.length === 0) return null;
  const hub = hubs[Math.floor(rand() * hubs.length)];
  if (!hub) return null;
  const neighborIds = (neighborsOf.get(hub.id) ?? []).filter((id) => byId.has(id));
  const maskedId = neighborIds[Math.floor(rand() * neighborIds.length)];
  const masked = byId.get(maskedId!);
  if (!masked) return null;
  const distractorPool = nodes.filter((n) => n.id !== masked.id && n.id !== hub.id && !neighborIds.includes(n.id));
  const distractors: TerrainNode[] = [];
  const pool = [...distractorPool];
  while (distractors.length < 3 && pool.length > 0) {
    const i = Math.floor(rand() * pool.length);
    distractors.push(pool.splice(i, 1)[0]!);
  }
  const candidates = [masked, ...distractors];
  // Fisher-Yates 打乱（rand 注入，可测）
  for (let i = candidates.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    [candidates[i], candidates[j]] = [candidates[j]!, candidates[i]!];
  }
  return { masked, hub, candidates };
}
