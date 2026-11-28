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
  zone: TerrainZoneId;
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
}

export interface TerrainLane {
  zone: TerrainZoneId;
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
 */
export function computeTerrain(
  blocks: readonly BlockItem[],
  connections: readonly BlockConnection[],
  pool: PoolLookup,
  mastery: MasteryLookup,
): TerrainRegion {
  // 结构真源边（画布连线即当前对 Python 域的治理记录）
  const blockIds = new Set(blocks.map((b) => b.id));
  const edges: TerrainEdge[] = connections
    .filter((c) => blockIds.has(c.sourceBlockId) && blockIds.has(c.targetBlockId))
    .map((c) => ({ id: c.id, source: c.sourceBlockId, target: c.targetBlockId, label: c.label }));

  // 泳道归属：类别块（cat_*）的出边 = "X 属于该类别"的证据
  const zoneEdges = new Map<string, TerrainZoneId>();
  for (const e of edges) {
    if (e.source.startsWith('cat_') && !zoneEdges.has(e.target)) {
      const zone = ZONE_BY_FOUNDATION_ID[e.source];
      if (zone) zoneEdges.set(e.target, zone);
    }
  }

  const tiers = computeTiers(
    blocks.map((b) => b.id),
    edges,
  );

  const byZone = new Map<TerrainZoneId, BlockItem[]>();
  for (const zone of TERRAIN_ZONES) byZone.set(zone.id, []);
  for (const b of blocks) {
    byZone.get(zoneOf(b, zoneEdges))!.push(b);
  }

  // 泳道内自底向上 packing：tier 升序（地基沉底），同层按 label 稳定排序
  const nodes: TerrainNode[] = [];
  const lanes: TerrainLane[] = [];
  const slotStep = NODE_W + GAP_X;
  const rowH = NODE_H + GAP_Y;
  let laneX = REGION_PAD;
  let maxRows = 0;

  for (const zone of TERRAIN_ZONES) {
    const members = byZone.get(zone.id)!;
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
        zone: zone.id,
        tier: tiers.get(b.id) ?? 0,
        x: laneX + LANE_PAD + slot * slotStep,
        y: yFromBottom, // 最终坐标在算出区域高度后统一翻转
        width: blockWidth(b.label),
        fog: fogOf(b, pool, mastery),
      });
    });

    lanes.push({ zone: zone.id, label: zone.label, color: zone.color, x: laneX, width: laneWidth });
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
