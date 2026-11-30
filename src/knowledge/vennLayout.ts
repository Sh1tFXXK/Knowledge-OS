/**
 * 空间韦恩图布局：领域 = 半透明集合圆，概念 = 圆内的紧凑标签。
 *
 * 纯几何、无 DOM 依赖，输出世界坐标；星系视图只负责缩放/平移和涂装。
 * - 每个领域把专属概念排成一团紧凑的概念云（向日葵螺旋），云与云互不重叠；
 * - 领域圆包住自己的概念云，按领域关系强度相互靠近，圆与圆自然重叠成韦恩图；
 * - 跨界概念落在所属领域圆的重心（集合交集），再沿螺旋避让已放标签。
 *
 * 这样内容永远不重叠，重叠只发生在半透明的集合圆之间——既有韦恩语义，
 * 又能在很小的空间里塞下 777 个概念。
 */

export interface VennDomainSpec {
  id: string;
  label: string;
  color: string;
  /** 仅属于该领域的节点数。 */
  count: number;
}

export interface VennPairSpec {
  a: string;
  b: string;
  count: number;
}

export interface VennNodeSpec {
  id: string;
  label: string;
  facets: readonly string[];
}

export interface VennDomainLayout {
  id: string;
  label: string;
  color: string;
  x: number;
  y: number;
  r: number;
  count: number;
}

export interface VennNodeLayout {
  id: string;
  label: string;
  x: number;
  y: number;
  w: number;
  h: number;
  bridge: boolean;
  facets: readonly string[];
}

export interface VennLayout {
  domains: VennDomainLayout[];
  nodes: VennNodeLayout[];
  width: number;
  height: number;
}

const CHIP_H = 13;
const WORLD_PAD = 48;
const BOX_PAD = 22;

/** 标签越宽，占位越大；CJK 按 7.6px、ASCII 按 5.0px 估。 */
export function vennChipWidth(label: string): number {
  let ascii = 0;
  let wide = 0;
  for (const ch of label) {
    if (ch.charCodeAt(0) < 128) ascii += 1;
    else wide += 1;
  }
  return Math.max(28, Math.min(140, 10 + ascii * 5.4 + wide * 8.8));
}

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

function rectsOverlap(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

class RectHash {
  private readonly cell: number;
  private readonly map = new Map<string, Rect[]>();

  constructor(cell = 48) {
    this.cell = cell;
  }

  add(rect: Rect): void {
    const x0 = Math.floor(rect.x / this.cell);
    const x1 = Math.floor((rect.x + rect.w) / this.cell);
    const y0 = Math.floor(rect.y / this.cell);
    const y1 = Math.floor((rect.y + rect.h) / this.cell);
    for (let x = x0; x <= x1; x += 1) {
      for (let y = y0; y <= y1; y += 1) {
        const k = `${x}:${y}`;
        const list = this.map.get(k) ?? [];
        list.push(rect);
        this.map.set(k, list);
      }
    }
  }

  hits(rect: Rect): boolean {
    return this.countHits(rect) > 0;
  }

  countHits(rect: Rect): number {
    const x0 = Math.floor(rect.x / this.cell);
    const x1 = Math.floor((rect.x + rect.w) / this.cell);
    const y0 = Math.floor(rect.y / this.cell);
    const y1 = Math.floor((rect.y + rect.h) / this.cell);
    const seen = new Set<Rect>();
    for (let x = x0; x <= x1; x += 1) {
      for (let y = y0; y <= y1; y += 1) {
        const list = this.map.get(`${x}:${y}`);
        if (!list) continue;
        for (const other of list) {
          if (rectsOverlap(rect, other)) seen.add(other);
        }
      }
    }
    return seen.size;
  }
}

interface DomainBox {
  spec: VennDomainSpec;
  /** 集合圆圆心（也是内容云的圆心）。 */
  x: number;
  y: number;
  w: number;
  h: number;
  vx: number;
  vy: number;
  /** 集合圆半径（包住圆内标签）。 */
  r: number;
  /** 排好序的专属节点。 */
  nodes: VennNodeSpec[];
}

/** 矩形领地布局：不重叠 + 关系弹簧。尺寸取集合圆的外接正方形，让圆之间保留适度重叠。 */
function placeDomainBoxes(
  domains: readonly VennDomainSpec[],
  pairs: readonly VennPairSpec[],
  radiusById: ReadonlyMap<string, number>,
): DomainBox[] {
  const averageRadius = domains.reduce((sum, spec) => sum + (radiusById.get(spec.id) ?? 70), 0)
    / Math.max(1, domains.length);
  const boxes: DomainBox[] = domains.map((spec, index) => {
    const r = radiusById.get(spec.id) ?? 70;
    const size = r * 1.55;
    const angle = index * 2.399963229728653;
    const radius = 1.7 * averageRadius * Math.sqrt(index + 0.4);
    return {
      spec,
      x: Math.cos(angle) * radius,
      y: Math.sin(angle) * radius,
      w: size,
      h: size,
      vx: 0,
      vy: 0,
      r,
      nodes: [],
    };
  });
  const byId = new Map(boxes.map((box) => [box.spec.id, box]));
  const links = pairs
    .map((pair) => ({
      a: byId.get(pair.a),
      b: byId.get(pair.b),
      weight: 0.5 + Math.log1p(pair.count) / 2.4,
    }))
    .filter((link): link is { a: DomainBox; b: DomainBox; weight: number } => Boolean(link.a && link.b));

  for (let iter = 0; iter < 900; iter += 1) {
    for (const box of boxes) {
      box.vx *= 0.8;
      box.vy *= 0.8;
    }

    // 关系弹簧：只负责把强关联的领域拉近，碰撞负责保持可读间距。
    for (const link of links) {
      const dx = link.b.x - link.a.x;
      const dy = link.b.y - link.a.y;
      const dist = Math.max(1, Math.hypot(dx, dy));
      const max = (link.a.r + link.b.r) * 2.1;
      if (dist <= max) continue;
      const force = (dist - max) * 0.0011 * link.weight;
      const fx = (dx / dist) * force;
      const fy = (dy / dist) * force;
      link.a.vx += fx;
      link.a.vy += fy;
      link.b.vx -= fx;
      link.b.vy -= fy;
    }

    // 正方形碰撞：沿穿透较浅的轴推开，圆之间因此自然保留 20% 左右的重叠。
    for (let i = 0; i < boxes.length; i += 1) {
      for (let j = i + 1; j < boxes.length; j += 1) {
        const a = boxes[i];
        const b = boxes[j];
        const overlapX = (a.w + b.w) / 2 + BOX_PAD - Math.abs(b.x - a.x);
        const overlapY = (a.h + b.h) / 2 + BOX_PAD - Math.abs(b.y - a.y);
        if (overlapX <= 0 || overlapY <= 0) continue;
        if (overlapX < overlapY) {
          const sign = b.x >= a.x ? 1 : -1;
          const force = overlapX * 0.16;
          a.vx -= sign * force;
          b.vx += sign * force;
        } else {
          const sign = b.y >= a.y ? 1 : -1;
          const force = overlapY * 0.16;
          a.vy -= sign * force;
          b.vy += sign * force;
        }
      }
    }

    for (const box of boxes) {
      const speed = Math.hypot(box.vx, box.vy);
      const clamp = speed > 10 ? 10 / speed : 1;
      box.x += box.vx * clamp;
      box.y += box.vy * clamp;
    }
  }
  return boxes;
}

function insideCircle(x: number, y: number, cx: number, cy: number, r: number): boolean {
  return Math.hypot(x - cx, y - cy) <= r;
}

/**
 * 领域内标签：向日葵螺旋 + 碰撞避让。
 *
 * 不做行列对齐——行列会让 79 个点排成呆板的竖列；螺旋让每个领域的节点
 * 长成一团有机的「概念云」，同时优先落在只属于本领域的区域（集合差集）。
 */
function packDomainSpiral(
  box: DomainBox,
  nodes: readonly VennNodeSpec[],
  others: readonly DomainBox[],
  globalHash: RectHash,
  seed: number,
): VennNodeLayout[] {
  if (nodes.length === 0) return [];
  const ordered = [...nodes].sort(
    (a, b) => vennChipWidth(b.label) - vennChipWidth(a.label) || a.label.localeCompare(b.label),
  );
  let radius = box.r;

  for (let attempt = 0; attempt < 14; attempt += 1) {
    const placed: VennNodeLayout[] = [];
    const localHash = new RectHash(36);
    let failed = false;

    for (const node of ordered) {
      const w = vennChipWidth(node.label);
      let best: { x: number; y: number; score: number } | null = null;
      for (let step = 0; step < 2600; step += 1) {
        const angle = step * 2.399963229728653 + seed;
        const dist = step === 0 ? 0 : 4.1 * Math.sqrt(step);
        if (dist > radius - 6) break;
        const cx = box.x + Math.cos(angle) * dist;
        const cy = box.y + Math.sin(angle) * dist;
        const rect: Rect = { x: cx - w / 2, y: cy - CHIP_H / 2, w, h: CHIP_H };
        const localHit = localHash.countHits(rect);
        const globalHit = globalHash.countHits(rect);
        const otherHits = others.reduce(
          (count, other) => count + (insideCircle(cx, cy, other.x, other.y, other.r - 4) ? 1 : 0),
          0,
        );
        const score = (localHit + globalHit) * 10000 + otherHits * 12 + dist;
        if (!best || score < best.score) best = { x: cx, y: cy, score };
        if (localHit === 0 && globalHit === 0 && otherHits === 0) break;
      }
      if (!best) { failed = true; break; }
      const rect: Rect = { x: best.x - w / 2, y: best.y - CHIP_H / 2, w, h: CHIP_H };
      if (localHash.hits(rect) || globalHash.hits(rect)) { failed = true; break; }
      localHash.add(rect);
      placed.push({
        id: node.id,
        label: node.label,
        x: best.x,
        y: best.y,
        w,
        h: CHIP_H,
        bridge: false,
        facets: node.facets,
      });
    }

    if (!failed && placed.length === ordered.length) {
      for (const item of placed) {
        globalHash.add({ x: item.x - item.w / 2, y: item.y - item.h / 2, w: item.w, h: item.h });
      }
      box.r = radius;
      return placed;
    }
    radius += 9;
  }
  return [];
}

/** 跨界节点：落在所属领域圆的重心，螺旋避让所有已放标签。 */
function placeBridgeNodes(
  nodes: readonly VennNodeSpec[],
  boxes: readonly DomainBox[],
  hash: RectHash,
): VennNodeLayout[] {
  const placed: VennNodeLayout[] = [];
  const ordered = [...nodes].sort(
    (a, b) => b.facets.length - a.facets.length || a.label.localeCompare(b.label),
  );

  for (const node of ordered) {
    const domains = node.facets
      .map((id) => boxes.find((box) => box.spec.id === id))
      .filter((box): box is DomainBox => Boolean(box));
    if (domains.length === 0) continue;
    const w = vennChipWidth(node.label);
    const targetX = domains.reduce((sum, box) => sum + box.x, 0) / domains.length;
    const targetY = domains.reduce((sum, box) => sum + box.y, 0) / domains.length;

    let best: { x: number; y: number; score: number } | null = null;
    for (let step = 0; step < 1600; step += 1) {
      const angle = step * 2.399963229728653;
      const radius = step === 0 ? 0 : 5 * Math.sqrt(step);
      const cx = targetX + Math.cos(angle) * radius;
      const cy = targetY + Math.sin(angle) * radius;
      const rect: Rect = { x: cx - w / 2, y: cy - CHIP_H / 2, w, h: CHIP_H };
      const hitCount = hash.countHits(rect);
      const inside = domains.filter((box) => insideCircle(cx, cy, box.x, box.y, box.r)).length;
      const score = hitCount * 10000
        + (domains.length - inside) * 24
        + radius;
      if (!best || score < best.score) best = { x: cx, y: cy, score };
      if (hitCount === 0 && inside === domains.length) break;
    }
    if (!best) continue;
    const scoreAt = (cx: number, cy: number): number => {
      const rect: Rect = { x: cx - w / 2, y: cy - CHIP_H / 2, w, h: CHIP_H };
      const hitCount = hash.countHits(rect);
      const inside = domains.filter((box) => insideCircle(cx, cy, box.x, box.y, box.r)).length;
      return hitCount * 10000
        + (domains.length - inside) * 24
        + Math.hypot(cx - targetX, cy - targetY);
    };
    if (best.score >= 10000) {
      for (const span of [220, 380]) {
        for (let gx = -span; gx <= span; gx += 6) {
          for (let gy = -span; gy <= span; gy += 6) {
            const score = scoreAt(targetX + gx, targetY + gy);
            if (score < best.score) best = { x: targetX + gx, y: targetY + gy, score };
            if (best.score === 0) break;
          }
          if (best.score === 0) break;
        }
        if (best.score === 0) break;
      }
    }
    const rect: Rect = { x: best.x - w / 2, y: best.y - CHIP_H / 2, w, h: CHIP_H };
    hash.add(rect);
    placed.push({
      id: node.id,
      label: node.label,
      x: best.x,
      y: best.y,
      w,
      h: CHIP_H,
      bridge: true,
      facets: node.facets,
    });
  }
  return placed;
}

export function layoutVenn(
  domainsInput: readonly VennDomainSpec[],
  pairs: readonly VennPairSpec[],
  nodesInput: readonly VennNodeSpec[],
): VennLayout {
  const exclusiveByDomain = new Map<string, VennNodeSpec[]>();
  for (const domain of domainsInput) exclusiveByDomain.set(domain.id, []);
  const bridges: VennNodeSpec[] = [];
  for (const node of nodesInput) {
    if (node.facets.length >= 2) {
      bridges.push(node);
      continue;
    }
    const facet = node.facets[0];
    if (facet) exclusiveByDomain.get(facet)?.push(node);
  }

  // 集合圆半径按标签总面积估；圆越大，能容纳的概念云越松。
  const radiusById = new Map<string, number>();
  for (const domain of domainsInput) {
    const nodes = exclusiveByDomain.get(domain.id) ?? [];
    const area = nodes.reduce(
      (sum, node) => sum + (vennChipWidth(node.label) + 3) * (CHIP_H + 2),
      0,
    );
    radiusById.set(domain.id, Math.max(40, Math.sqrt(area / (Math.PI * 0.55)) + 14));
  }

  const boxes = placeDomainBoxes(domainsInput, pairs, radiusById);
  // 宽屏友好：把圆心的 x 拉开、y 略压扁，整张图从正方形变成 16:9 左右的星云，
  // 同样的信息量在浏览器里能占满横向空间，而不是缩在中间一条。
  for (const box of boxes) {
    box.x *= 2;
    box.y *= 0.75;
  }
  for (const box of boxes) box.nodes = exclusiveByDomain.get(box.spec.id) ?? [];

  const placedNodes: VennNodeLayout[] = [];
  const hash = new RectHash(36);
  const packOrder = [...boxes].sort((a, b) => b.r - a.r);
  for (let index = 0; index < packOrder.length; index += 1) {
    const box = packOrder[index];
    const others = boxes.filter((candidate) => candidate !== box);
    placedNodes.push(
      ...packDomainSpiral(box, box.nodes, others, hash, index * 1.7),
    );
  }
  placedNodes.push(...placeBridgeNodes(bridges, boxes, hash));

  // 世界包围盒：集合圆 + 标签都要在画布内。
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const box of boxes) {
    minX = Math.min(minX, box.x - box.r);
    minY = Math.min(minY, box.y - box.r);
    maxX = Math.max(maxX, box.x + box.r);
    maxY = Math.max(maxY, box.y + box.r);
  }
  for (const node of placedNodes) {
    minX = Math.min(minX, node.x - node.w / 2);
    minY = Math.min(minY, node.y - node.h / 2);
    maxX = Math.max(maxX, node.x + node.w / 2);
    maxY = Math.max(maxY, node.y + node.h / 2);
  }
  const dx = WORLD_PAD - minX;
  const dy = WORLD_PAD - minY;
  for (const box of boxes) {
    box.x += dx;
    box.y += dy;
  }
  for (const node of placedNodes) {
    node.x += dx;
    node.y += dy;
  }

  return {
    domains: boxes.map((box) => ({
      id: box.spec.id,
      label: box.spec.label,
      color: box.spec.color,
      x: box.x,
      y: box.y,
      r: box.r,
      count: box.spec.count,
    })),
    nodes: placedNodes,
    width: maxX - minX + WORLD_PAD * 2,
    height: maxY - minY + WORLD_PAD * 2,
  };
}
