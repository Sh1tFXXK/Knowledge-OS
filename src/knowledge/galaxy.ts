/**
 * 星系视图的纯逻辑层：分面 = 集合，管辖 = 隶属，多面块 = 交集。
 * 韦恩区域计算与星系图构建都在这里，node --test 可覆盖。
 */
import type { BlockConnection, BlockItem } from './conceptBlocks';

export interface GalaxyFacet {
  id: string;
  label: string;
  color: string;
  members: string[];
}

export interface GalaxyNode {
  id: string;
  label: string;
  nodeId?: string;
  color: string;
  /** 所属面（按连线出现顺序，≥1 个；≥2 个 = 交叉块） */
  facets: string[];
  /** 管辖边数（星体大小） */
  degree: number;
}

export interface GalaxyGraph {
  nodes: GalaxyNode[];
  facets: GalaxyFacet[];
}

/** 星系图：面 = 集合，成员 = 元素，交叉块天然多集合。 */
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

  const degree = new Map<string, number>();
  for (const c of connections) {
    degree.set(c.sourceBlockId, (degree.get(c.sourceBlockId) ?? 0) + 1);
    degree.set(c.targetBlockId, (degree.get(c.targetBlockId) ?? 0) + 1);
  }

  const facets: GalaxyFacet[] = governors.map((g) => ({
    id: g.id,
    label: g.label,
    color: g.color,
    members: blocks
      .filter((b) => b.id !== g.id && facetOf.get(b.id)?.includes(g.id))
      .map((b) => b.id),
  }));

  const nodes: GalaxyNode[] = blocks.map((b) => ({
    id: b.id,
    label: b.label,
    nodeId: b.nodeId,
    color: b.color,
    facets: facetOf.get(b.id) ?? [],
    degree: degree.get(b.id) ?? 0,
  }));

  void governorIds;
  return { nodes, facets };
}

export interface VennRegions {
  onlyA: string[];
  onlyB: string[];
  both: string[];
}

/** 韦恩三区：仅在 A / 仅在 B / 交集（A、B 为面的成员 id 列表）。 */
export function vennRegions(
  membersA: readonly string[],
  membersB: readonly string[],
): VennRegions {
  const setA = new Set(membersA);
  const setB = new Set(membersB);
  const both: string[] = [];
  const onlyA: string[] = [];
  for (const id of membersA) {
    if (setB.has(id)) both.push(id);
    else onlyA.push(id);
  }
  const onlyB: string[] = [];
  for (const id of membersB) {
    if (!setA.has(id)) onlyB.push(id);
  }
  return { onlyA, onlyB, both };
}

/** 韦恩圆半径：面积正比于成员数。 */
export function vennRadius(count: number): number {
  return Math.max(70, Math.sqrt(Math.max(1, count)) * 14);
}

/** 两圆心距：让交集区可见（重叠 55%）。 */
export function vennDistance(rA: number, rB: number): number {
  return (rA + rB) * 0.55;
}

/** 区域内节点的螺旋落位（确定性，围绕区域中心）。 */
export function regionSpots(
  center: { x: number; y: number },
  count: number,
  startAngle = 0,
): Array<{ x: number; y: number }> {
  const spots: Array<{ x: number; y: number }> = [];
  const golden = Math.PI * (3 - Math.sqrt(5)); // 向日葵螺旋：均匀且确定
  for (let i = 0; i < count; i += 1) {
    const r = 16 * Math.sqrt(i + 1);
    const angle = startAngle + i * golden;
    spots.push({
      x: Math.round(center.x + r * Math.cos(angle)),
      y: Math.round(center.y + r * Math.sin(angle) * 0.72),
    });
  }
  return spots;
}

// ── 全量韦恩：所有面 + 所有概念一次呈现 ──────────────────────────────

export interface VennCircle {
  facetId: string;
  label: string;
  color: string;
  x: number;
  y: number;
  r: number;
  members: number;
}

export interface VennLine {
  from: { x: number; y: number };
  to: { x: number; y: number };
  color: string;
}

export interface AllVennLayout {
  circles: VennCircle[];
  nodePositions: Map<string, { x: number; y: number }>;
  lines: VennLine[];
  width: number;
  height: number;
}

/**
 * 全量韦恩布局：面圆按网格排布（半径 ∝ 成员数）。
 * 交叉块（≥2 面）是主角：落在各所属圆重心交汇处，大幅面、常显；
 * 单面概念是小暗点，各自缩在所属圆内。隶属线只给交叉块——重点在交叉。
 */
export function allVennLayout(
  graph: GalaxyGraph,
  width = 1560,
): AllVennLayout {
  const facetCount = graph.facets.length;
  const cols = Math.ceil(Math.sqrt(facetCount));
  const cellW = width / cols;
  const cellH = Math.max(400, cellW * 0.95);

  const circles: VennCircle[] = [];
  const centerOf = new Map<string, { x: number; y: number }>();
  const governorIds = new Set(graph.facets.map((f) => f.id));
  graph.facets.forEach((f, i) => {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const r = Math.max(115, vennRadius(f.members.length + 1));
    const x = 100 + col * cellW + cellW / 2;
    const y = 100 + row * cellH + cellH / 2;
    centerOf.set(f.id, { x, y });
    circles.push({ facetId: f.id, label: f.label, color: f.color, x, y, r, members: f.members.length });
  });
  const height = Math.ceil(facetCount / cols) * cellH + 240;

  const governorsList = circles.map((c) => ({ id: c.facetId, color: c.color, label: c.label }));
  const hubIds = new Set<string>(governorsList.map((g) => g.id));
  const occupied: Array<{ x: number; y: number; w: number; h: number }> = circles.map((c) => ({
    x: c.x - c.r, y: c.y - c.r, w: c.r * 2, h: c.r * 2,
  }));
  occupied.push(...governorsList.map((g) => {
    const p = centerOf.get(g.id)!;
    return { x: p.x - 80, y: p.y - 20, w: 160, h: 40 };
  }));
  const overlaps = (x: number, y: number, w: number, h: number) =>
    occupied.some((r) => x < r.x + r.w && x + w > r.x && y < r.y + r.h && y + h > r.y);
  const placeFree = (id: string, px: number, py: number, w: number, h: number): { x: number; y: number } => {
    let x = Math.round(px);
    let y = Math.round(py);
    let guard = 0;
    while (overlaps(x, y, w, h) && guard < 96) {
      x += 30;
      if ((guard + 1) % 6 === 0) { x = Math.round(px); y += 28; }
      guard += 1;
    }
    occupied.push({ x, y, w, h });
    return { x, y };
  };

  const nodePositions = new Map<string, { x: number; y: number }>();
  const lines: VennLine[] = [];
  const isGov = (id: string) => governorIds.has(id);
  // 管辖者枢纽本身就是节点（面的概念本体），落在各自圆心
  for (const g of governorsList) {
    const c = centerOf.get(g.id);
    if (c) nodePositions.set(g.id, { ...c });
  }
  const crosses = graph.nodes
    .filter((n) => n.facets.length >= 2 && !hubIds.has(n.id))
    .sort((a, b) => a.id.localeCompare(b.id));
  const singles = graph.nodes
    .filter((n) => n.facets.length === 1 && !isGov(n.id))
    .sort((a, b) => a.id.localeCompare(b.id));

  // 交叉块：主角。各所属圆重心交汇，大幅面。
  for (const n of crosses) {
    const pts = n.facets.map((f) => centerOf.get(f)).filter((p): p is { x: number; y: number } => Boolean(p));
    const cx = pts.reduce((acc, p) => acc + p.x, 0) / Math.max(1, pts.length);
    const cy = pts.reduce((acc, p) => acc + p.y, 0) / Math.max(1, pts.length);
    const { x, y } = placeFree(n.id, cx, cy, 170, 44);
    nodePositions.set(n.id, { x, y });
    for (const f of n.facets) {
      const to = centerOf.get(f);
      if (to) lines.push({ from: { x, y }, to, color: govColor(graph, f) });
    }
  }

  // 单面概念：所属圆内小暗点（背景层）
  for (const n of singles) {
    const c = centerOf.get(n.facets[0]);
    if (!c) continue;
    const { x, y } = placeFree(n.id, c.x, c.y, 64, 24);
    nodePositions.set(n.id, { x, y });
  }

  return { circles, nodePositions, lines, width, height };
}

function govColor(graph: GalaxyGraph, facetId: string): string {
  return graph.facets.find((f) => f.id === facetId)?.color ?? '#64748b';
}

const COMPACT_MARGIN_V = 90;

/** 十六进制色 → rgba 字符串（Canvas 绘制用）。 */
export function hexA(hex: string, alpha: number): string {
  const h = hex.replace('#', '');
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}
