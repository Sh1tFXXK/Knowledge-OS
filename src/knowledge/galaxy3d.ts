import type { BlockConnection } from './conceptBlocks';
import type { GalaxyFacet, GalaxyGraph, GalaxyNode } from './galaxy';

export function hexA(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return `rgba(56, 189, 248, ${alpha})`;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface Camera3D {
  yaw: number;
  pitch: number;
  zoom: number;
  panX: number;
  panY: number;
  fov: number;
}

interface ProjectedPoint {
  sx: number;
  sy: number;
  depth: number;
  scale: number;
  visible: boolean;
  rx: number;
  ry: number;
  rz: number;
}

interface PillarNest3D {
  id: string;
  pos: Vec3;
  radius: number;
}

export interface Domain3D {
  facet: GalaxyFacet;
  pos: Vec3;
  radius: number;
  orbitRadius: number;
  shellRadius: number;
  tiltX: number;
  tiltZ: number;
  rankScore: number;
  exclusiveCount: number;
  totalCount: number;
  isHub: boolean;
  archetype: 'beacon' | 'constellation' | 'ring';
  /** 视觉层级：顶层领域最重，随领域规模递减 */
  visualWeight: number;
  visualLevel: 'root-domain' | 'domain';
  /** 特效强度：由 visualWeight 连续映射；顶层领域拉满，类别领域按体量衰减 */
  effectWeight: number;
  pillarNests: PillarNest3D[];
}

export interface Concept3D {
  node: GalaxyNode;
  pos: Vec3;
  facetId: string;
  pillarId?: string;
  isBridge: boolean;
  isPillar: boolean;
  hasCrossEdge: boolean;
  rankScore: number;
  color: string;
  /** 视觉层级：领域核心 > 支柱/枢纽概念 > 基本叶节点 */
  visualWeight: number;
  visualLevel: 'concept' | 'leaf';
  /** 特效强度：由 visualWeight 连续映射；基本节点几乎熄灭 */
  effectWeight: number;
}

interface Edge3D {
  id: string;
  srcId: string;
  dstId: string;
  kind: 'cross-node' | 'bridge-domain' | 'pillar-child' | 'intra-node' | 'domain-link' | 'knowledge';
  color: string;
  label?: string;
  bundleMid?: Vec3;
}

interface GalaxyScene3D {
  domains: Domain3D[];
  domainMap: Map<string, Domain3D>;
  concepts: Concept3D[];
  conceptMap: Map<string, Concept3D>;
  edges: Edge3D[];
  stars: Array<{ pos: Vec3; size: number; alpha: number }>;
}

/** 将 3D 世界坐标旋转并透视投影到 2D 屏幕坐标 */
export function projectPoint3D(
  p: Vec3,
  cam: Camera3D,
  width: number,
  height: number,
): ProjectedPoint {
  const cy = Math.cos(cam.yaw);
  const sy = Math.sin(cam.yaw);
  const cp = Math.cos(cam.pitch);
  const sp = Math.sin(cam.pitch);

  // 绕 Y 轴偏航 (yaw)
  const x1 = p.x * cy + p.z * sy;
  const z1 = -p.x * sy + p.z * cy;
  const y1 = p.y;

  // 绕 X 轴俯仰 (pitch)
  const y2 = y1 * cp - z1 * sp;
  const z2 = y1 * sp + z1 * cp;
  const x2 = x1;

  const camDist = cam.fov / Math.max(0.25, cam.zoom);
  const depth = camDist + z2;
  if (depth < 40) {
    return { sx: -9999, sy: -9999, depth, scale: 0, visible: false, rx: x2, ry: y2, rz: z2 };
  }
  const scale = cam.fov / depth;
  return {
    sx: width * 0.5 + cam.panX + x2 * scale,
    sy: height * 0.5 + cam.panY + y2 * scale,
    depth,
    scale,
    visible: true,
    rx: x2,
    ry: y2,
    rz: z2,
  };
}

/** 将局部轨道坐标按领域倾角旋转到世界坐标偏移 */
function rotateOrbitOffset(lx: number, ly: number, lz: number, tiltX: number, tiltZ: number): Vec3 {
  const cx = Math.cos(tiltX);
  const sx = Math.sin(tiltX);
  const y1 = ly * cx - lz * sx;
  const z1 = ly * sx + lz * cx;

  const cz = Math.cos(tiltZ);
  const sz = Math.sin(tiltZ);
  const x2 = lx * cz - y1 * sz;
  const y2 = lx * sz + y1 * cz;

  return { x: x2, y: y2, z: z1 };
}

/** 计算给定领域倾角下的 3D 轨道环采样点 */
export function sampleOrbitRing3D(
  center: Vec3,
  radius: number,
  tiltX: number,
  tiltZ: number,
  segments = 48,
): Vec3[] {
  const pts: Vec3[] = [];
  for (let i = 0; i < segments; i += 1) {
    const a = (i / segments) * Math.PI * 2;
    const off = rotateOrbitOffset(Math.cos(a) * radius, 0, Math.sin(a) * radius, tiltX, tiltZ);
    pts.push({
      x: center.x + off.x,
      y: center.y + off.y,
      z: center.z + off.z,
    });
  }
  return pts;
}

/** 3D 八面体晶体面片（带背面剔除和方向光照） */
export function computeOctahedronFaces(
  center: Vec3,
  radius: number,
  spin: number,
  cam: Camera3D,
  width: number,
  height: number,
): Array<{ pts: Array<{ sx: number; sy: number }>; shade: number; avgZ: number }> {
  const cs = Math.cos(spin);
  const ss = Math.sin(spin);
  const rawVerts: Vec3[] = [
    { x: 0, y: -radius * 1.28, z: 0 }, // 0 top
    { x: radius * cs, y: 0, z: radius * ss }, // 1
    { x: -radius * ss, y: 0, z: radius * cs }, // 2
    { x: -radius * cs, y: 0, z: -radius * ss }, // 3
    { x: radius * ss, y: 0, z: -radius * cs }, // 4
    { x: 0, y: radius * 1.28, z: 0 }, // 5 bottom
  ];

  const proj = rawVerts.map((v) =>
    projectPoint3D({ x: center.x + v.x, y: center.y + v.y, z: center.z + v.z }, cam, width, height),
  );
  if (proj.some((p) => !p.visible)) return [];

  const faces: [number, number, number][] = [
    [0, 1, 2],
    [0, 2, 3],
    [0, 3, 4],
    [0, 4, 1],
    [5, 2, 1],
    [5, 3, 2],
    [5, 4, 3],
    [5, 1, 4],
  ];

  // 固定左上方主光源
  const lx = -0.45;
  const ly = -0.75;
  const lz = -0.48;

  const out: Array<{ pts: Array<{ sx: number; sy: number }>; shade: number; avgZ: number }> = [];
  for (const [i0, i1, i2] of faces) {
    const p0 = proj[i0];
    const p1 = proj[i1];
    const p2 = proj[i2];
    // 屏幕空间叉积判断朝向
    const cross2d = (p1.sx - p0.sx) * (p2.sy - p0.sy) - (p1.sy - p0.sy) * (p2.sx - p0.sx);
    if (cross2d <= 0) continue;

    // 视图空间法线用于计算明暗
    const ux = p1.rx - p0.rx;
    const uy = p1.ry - p0.ry;
    const uz = p1.rz - p0.rz;
    const vx = p2.rx - p0.rx;
    const vy = p2.ry - p0.ry;
    const vz = p2.rz - p0.rz;
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    const nLen = Math.hypot(nx, ny, nz) || 1;
    const dot = (nx * lx + ny * ly + nz * lz) / nLen;
    const shade = Math.max(0.28, Math.min(1, 0.56 + dot * 0.44));

    out.push({
      pts: [
        { sx: p0.sx, sy: p0.sy },
        { sx: p1.sx, sy: p1.sy },
        { sx: p2.sx, sy: p2.sy },
      ],
      shade,
      avgZ: (p0.depth + p1.depth + p2.depth) / 3,
    });
  }
  out.sort((a, b) => b.avgZ - a.avgZ);
  return out;
}

/**
 * 构建真正的 3D 知识星系模型：
 * 1) 基于跨界桥梁 + 概念级跨领域连线计算加权引力与排名，将强关联领域聚拢在核心区；
 * 2) 每个领域拥有独立 3D 坐标与倾角轨道，内部支柱与卫星按 3D 球面/双环排列；
 * 3) 有跨界连线的概念朝向目标领域方向排列，缩短连线并实现「相连即相邻」。
 */
export function buildGalaxyScene3D(
  graph: GalaxyGraph,
  connections: BlockConnection[],
): GalaxyScene3D {
  const governorIds = new Set(graph.facets.map((f) => f.id));
  const nodeById = new Map(graph.nodes.map((n) => [n.id, n]));
  const facetById = new Map(graph.facets.map((f) => [f.id, f]));

  const crossNodes = graph.nodes.filter((n) => n.facets.length >= 2 && !governorIds.has(n.id));
  const crossIdSet = new Set(crossNodes.map((n) => n.id));

  const crossNodeEdges = connections.filter((c) => {
    if (governorIds.has(c.sourceBlockId) || governorIds.has(c.targetBlockId)) return false;
    const srcFacet = nodeById.get(c.sourceBlockId)?.facets[0];
    const dstFacet = nodeById.get(c.targetBlockId)?.facets[0];
    return srcFacet !== dstFacet || crossIdSet.has(c.sourceBlockId) || crossIdSet.has(c.targetBlockId);
  });

  // 统计每个概念和领域的跨界连线权重（用于排名高一点 & 相连相邻）
  const nodeCrossDegree = new Map<string, number>();
  const nodeCrossTargetFacets = new Map<string, Set<string>>();
  const domainPairWeight = new Map<string, number>();
  const domainCrossScore = new Map<string, number>();

  const addPairWeight = (f1: string, f2: string, w: number) => {
    if (f1 === f2) return;
    const key = f1 < f2 ? `${f1}|${f2}` : `${f2}|${f1}`;
    domainPairWeight.set(key, (domainPairWeight.get(key) ?? 0) + w);
    domainCrossScore.set(f1, (domainCrossScore.get(f1) ?? 0) + w);
    domainCrossScore.set(f2, (domainCrossScore.get(f2) ?? 0) + w);
  };

  for (const cn of crossNodes) {
    nodeCrossDegree.set(cn.id, cn.facets.length * 3);
    for (let i = 0; i < cn.facets.length; i += 1) {
      for (let j = i + 1; j < cn.facets.length; j += 1) {
        addPairWeight(cn.facets[i], cn.facets[j], 3.2);
      }
    }
  }

  for (const c of crossNodeEdges) {
    nodeCrossDegree.set(c.sourceBlockId, (nodeCrossDegree.get(c.sourceBlockId) ?? 0) + 2);
    nodeCrossDegree.set(c.targetBlockId, (nodeCrossDegree.get(c.targetBlockId) ?? 0) + 2);

    const nA = nodeById.get(c.sourceBlockId);
    const nB = nodeById.get(c.targetBlockId);
    if (!nA || !nB) continue;

    if (!nodeCrossTargetFacets.has(nA.id)) nodeCrossTargetFacets.set(nA.id, new Set());
    if (!nodeCrossTargetFacets.has(nB.id)) nodeCrossTargetFacets.set(nB.id, new Set());
    for (const f of nB.facets) nodeCrossTargetFacets.get(nA.id)!.add(f);
    for (const f of nA.facets) nodeCrossTargetFacets.get(nB.id)!.add(f);

    for (const fa of nA.facets) {
      for (const fb of nB.facets) {
        addPairWeight(fa, fb, 2.4);
      }
    }
  }

  const govToGovEdges = connections.filter(
    (c) => governorIds.has(c.sourceBlockId) && governorIds.has(c.targetBlockId) && c.sourceBlockId !== c.targetBlockId,
  );
  for (const c of govToGovEdges) {
    addPairWeight(c.sourceBlockId, c.targetBlockId, 3.0);
  }

  // 视觉权重只由数据决定：显式 level（tree-data 派生）决定层级，成员规模决定同级体量。
  // 不再按 domain_/cat_ 前缀或固定顶层名单自造层级。
  const maxMembers = Math.max(1, ...graph.facets.map((f) => f.members.length));
  const facetLevelOf = (facet: GalaxyFacet): number =>
    Math.max(0, Math.round(Number.isFinite(facet.level) ? (facet.level as number) : 0));
  const maxLevel = Math.max(1, ...graph.facets.map(facetLevelOf));
  const domainVisualWeight = (level: number, totalCount: number): number => {
    const levelNorm = 1 - Math.min(1, Math.max(0, level) / maxLevel);
    const sizeNorm = Math.sqrt(Math.min(1, totalCount / maxMembers));
    return 0.6 + 0.25 * levelNorm + 0.15 * sizeNorm;
  };
  const conceptVisualWeight = (
    node: GalaxyNode,
    opts: { isPillar: boolean; hasCross: boolean; isBridge?: boolean },
  ): number => {
    let weight = 0.16 + 0.3 * Math.sqrt(Math.min(1, node.degree / 12));
    if (opts.isPillar) weight += 0.04;
    if (opts.hasCross) weight += 0.04;
    if (opts.isBridge) weight += 0.05;
    return Math.min(0.55, weight);
  };
  /** 特效强度只由数据派生的 visualWeight 连续换算，不做顶层/类别分支。 */
  const domainEffectWeight = (weight: number): number => {
    const t = Math.max(0, Math.min(1, (weight - 0.6) / 0.4));
    return 0.45 + 0.55 * Math.pow(t, 1.15);
  };
  const conceptEffectWeight = (weight: number): number => {
    const t = Math.max(0, Math.min(1, (weight - 0.16) / 0.39));
    return 0.4 * Math.pow(t, 1.8);
  };

  // 统计每个领域的独有概念数
  const exclusiveByFacet = new Map<string, GalaxyNode[]>();
  for (const f of graph.facets) exclusiveByFacet.set(f.id, []);
  for (const n of graph.nodes) {
    if (governorIds.has(n.id) || crossIdSet.has(n.id)) continue;
    const fid = n.facets[0];
    if (fid && exclusiveByFacet.has(fid)) {
      exclusiveByFacet.get(fid)!.push(n);
    }
  }

  // 领域按关联排名降序排列（强关联核心域优先）
  const rankedFacets = [...graph.facets].sort((a, b) => {
    const scoreA = (domainCrossScore.get(a.id) ?? 0) * 5 + a.members.length * 0.4;
    const scoreB = (domainCrossScore.get(b.id) ?? 0) * 5 + b.members.length * 0.4;
    return scoreB - scoreA || a.id.localeCompare(b.id);
  });

  // 预计算每个领域的嵌套壳半径（严格包裹内部概念）
  const shellRadiusMap = new Map<string, number>();
  const orbitRadiusMap = new Map<string, number>();
  for (const f of rankedFacets) {
    const exc = exclusiveByFacet.get(f.id) ?? [];
    const isHub = exc.length === 0;
    const orbitR = isHub ? 52 : Math.max(125, 98 + Math.sqrt(exc.length) * 32);
    const shellR = isHub ? 62 : Math.round(orbitR * 1.22);
    orbitRadiusMap.set(f.id, orbitR);
    shellRadiusMap.set(f.id, shellR);
  }

  // 1) 真实内连驱动的 3D 力导向布局：用 3D Fibonacci 球面做确定性初值，按真实连线权重聚拢并消除重叠
  const posMap = new Map<string, Vec3>();
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));
  const totalFacets = Math.max(1, rankedFacets.length);
  rankedFacets.forEach((f, idx) => {
    const t = totalFacets === 1 ? 0 : idx / (totalFacets - 1);
    const yNorm = 1 - t * 2;
    const rHoriz = Math.sqrt(Math.max(0, 1 - yNorm * yNorm));
    const theta = goldenAngle * idx;
    const seedR = 320 + (idx / totalFacets) * 380;
    posMap.set(f.id, {
      x: Math.cos(theta) * rHoriz * seedR,
      y: yNorm * seedR * 0.58,
      z: Math.sin(theta) * rHoriz * seedR,
    });
  });

  const disp = new Map<string, Vec3>();
  for (const f of rankedFacets) disp.set(f.id, { x: 0, y: 0, z: 0 });

  for (let iter = 0; iter < 110; iter += 1) {
    const temp = 42 * Math.pow(0.975, iter);
    for (const f of rankedFacets) {
      const d = disp.get(f.id)!;
      d.x = 0;
      d.y = 0;
      d.z = 0;
    }

    // 领域间斥力（保证嵌套壳之间留有明确空间间隙，永不穿插）
    for (let i = 0; i < rankedFacets.length; i += 1) {
      const fA = rankedFacets[i];
      const pA = posMap.get(fA.id)!;
      const rA = shellRadiusMap.get(fA.id)!;
      for (let j = i + 1; j < rankedFacets.length; j += 1) {
        const fB = rankedFacets[j];
        const pB = posMap.get(fB.id)!;
        const rB = shellRadiusMap.get(fB.id)!;
        const dx = pB.x - pA.x;
        const dy = pB.y - pA.y;
        const dz = pB.z - pA.z;
        const dist = Math.hypot(dx, dy, dz) || 0.1;
        const minDist = rA + rB + 130;
        if (dist < minDist * 1.45) {
          const rep = dist < minDist
            ? (minDist - dist) * 0.72 + 12
            : ((minDist * 1.45 - dist) / minDist) * 14;
          const fx = (dx / dist) * rep;
          const fy = (dy / dist) * rep;
          const fz = (dz / dist) * rep;
          disp.get(fA.id)!.x -= fx;
          disp.get(fA.id)!.y -= fy;
          disp.get(fA.id)!.z -= fz;
          disp.get(fB.id)!.x += fx;
          disp.get(fB.id)!.y += fy;
          disp.get(fB.id)!.z += fz;
        }
      }
    }

    // 基于真实跨界连线 & 桥梁共享的引力弹簧（相连即相邻）
    for (const [key, weight] of domainPairWeight.entries()) {
      const [idA, idB] = key.split('|');
      const pA = posMap.get(idA);
      const pB = posMap.get(idB);
      if (!pA || !pB) continue;
      const rA = shellRadiusMap.get(idA)!;
      const rB = shellRadiusMap.get(idB)!;
      const dx = pB.x - pA.x;
      const dy = pB.y - pA.y;
      const dz = pB.z - pA.z;
      const dist = Math.hypot(dx, dy, dz) || 0.1;
      const ideal = rA + rB + Math.max(110, 240 - Math.min(120, weight * 14));
      if (dist > ideal) {
        const pull = Math.min(48, (dist - ideal) * 0.048 * Math.min(3.5, 0.7 + weight * 0.25));
        const fx = (dx / dist) * pull;
        const fy = (dy / dist) * pull;
        const fz = (dz / dist) * pull;
        disp.get(idA)!.x += fx;
        disp.get(idA)!.y += fy;
        disp.get(idA)!.z += fz;
        disp.get(idB)!.x -= fx;
        disp.get(idB)!.y -= fy;
        disp.get(idB)!.z -= fz;
      }
    }

    // 柔和向心引力 + 适度 Y 轴压缩保持观感舒展
    for (const f of rankedFacets) {
      const p = posMap.get(f.id)!;
      const d = disp.get(f.id)!;
      d.x -= p.x * 0.032;
      d.y -= p.y * 0.055;
      d.z -= p.z * 0.032;

      const dLen = Math.hypot(d.x, d.y, d.z) || 1;
      const step = Math.min(dLen, temp);
      p.x += (d.x / dLen) * step;
      p.y += (d.y / dLen) * step;
      p.z += (d.z / dLen) * step;
    }
  }

  // 最终硬约束分离：确保任意两领域嵌套壳绝不交叉重叠，并整体居中到原点
  for (let pass = 0; pass < 30; pass += 1) {
    let anyPush = false;
    for (let i = 0; i < rankedFacets.length; i += 1) {
      const fA = rankedFacets[i];
      const pA = posMap.get(fA.id)!;
      const rA = shellRadiusMap.get(fA.id)!;
      for (let j = i + 1; j < rankedFacets.length; j += 1) {
        const fB = rankedFacets[j];
        const pB = posMap.get(fB.id)!;
        const rB = shellRadiusMap.get(fB.id)!;
        const dx = pB.x - pA.x;
        const dy = pB.y - pA.y;
        const dz = pB.z - pA.z;
        const dist = Math.hypot(dx, dy, dz) || 0.1;
        const minDist = rA + rB + 110;
        if (dist < minDist) {
          anyPush = true;
          const push = ((minDist - dist) / dist) * 0.52;
          pA.x -= dx * push;
          pA.y -= dy * push;
          pA.z -= dz * push;
          pB.x += dx * push;
          pB.y += dy * push;
          pB.z += dz * push;
        }
      }
    }
    if (!anyPush) break;
  }

  if (rankedFacets.length > 0) {
    let cx = 0;
    let cy = 0;
    let cz = 0;
    for (const f of rankedFacets) {
      const p = posMap.get(f.id)!;
      cx += p.x;
      cy += p.y;
      cz += p.z;
    }
    cx /= rankedFacets.length;
    cy /= rankedFacets.length;
    cz /= rankedFacets.length;
    for (const f of rankedFacets) {
      const p = posMap.get(f.id)!;
      p.x -= cx;
      p.y -= cy;
      p.z -= cz;
    }
  }

  // 构建 Domain3D 列表
  const domains: Domain3D[] = rankedFacets.map((facet, idx) => {
    const exc = exclusiveByFacet.get(facet.id) ?? [];
    const isHub = exc.length === 0;
    const excSet = new Set(exc.map((n) => n.id));
    let directChildrenCount = 0;
    for (const c of connections) {
      if (c.sourceBlockId === facet.id && excSet.has(c.targetBlockId)) directChildrenCount += 1;
    }
    const archetype: Domain3D['archetype'] = isHub
      ? 'beacon'
      : directChildrenCount > 0 && exc.length > directChildrenCount
        ? 'constellation'
        : 'ring';
    const pos = posMap.get(facet.id)!;
    const rankScore = (domainCrossScore.get(facet.id) ?? 0) * 5 + facet.members.length * 0.4;
    const orbitRadius = orbitRadiusMap.get(facet.id)!;
    const shellRadius = shellRadiusMap.get(facet.id)!;
    const level = facetLevelOf(facet);
    const visualWeight = domainVisualWeight(level, facet.members.length);
    const visualLevel: Domain3D['visualLevel'] = level === 0 ? 'root-domain' : 'domain';
    return {
      facet,
      pos,
      radius: isHub ? 17 : Math.min(28, 16 + Math.sqrt(exc.length) * 1.6),
      orbitRadius,
      shellRadius,
      tiltX: ((idx % 5) - 2) * 0.24 + 0.18,
      tiltZ: (((idx * 3) % 5) - 2) * 0.18,
      rankScore,
      exclusiveCount: exc.length,
      totalCount: facet.members.length,
      isHub,
      archetype,
      visualWeight,
      visualLevel,
      effectWeight: domainEffectWeight(visualWeight),
      pillarNests: [],
    };
  });
  const domainMap = new Map(domains.map((d) => [d.facet.id, d]));

  // 生成概念 3D 坐标 + 嵌套支柱壳 + 全部真实内部/外部关系边
  const concepts: Concept3D[] = [];
  const edges: Edge3D[] = [];
  const existingConceptEdgePairs = new Set<string>();

  for (const d of domains) {
    const exc = exclusiveByFacet.get(d.facet.id) ?? [];
    if (exc.length === 0) continue;

    const excSet = new Set(exc.map((n) => n.id));
    const directIds = new Set<string>();
    for (const c of connections) {
      if (c.sourceBlockId === d.facet.id && excSet.has(c.targetBlockId)) {
        directIds.add(c.targetBlockId);
      }
    }

    // 真实同域概念边
    const intraConns = connections.filter(
      (c) =>
        !governorIds.has(c.sourceBlockId) &&
        !governorIds.has(c.targetBlockId) &&
        excSet.has(c.sourceBlockId) &&
        excSet.has(c.targetBlockId) &&
        c.sourceBlockId !== c.targetBlockId,
    );

    const adj = new Map<string, string[]>();
    for (const c of intraConns) {
      if (!adj.has(c.sourceBlockId)) adj.set(c.sourceBlockId, []);
      if (!adj.has(c.targetBlockId)) adj.set(c.targetBlockId, []);
      adj.get(c.sourceBlockId)!.push(c.targetBlockId);
      adj.get(c.targetBlockId)!.push(c.sourceBlockId);
    }

    const ownerPillar = new Map<string, string>();
    const q: Array<{ id: string; root: string }> = [];
    for (const pid of directIds) {
      ownerPillar.set(pid, pid);
      q.push({ id: pid, root: pid });
    }
    while (q.length > 0) {
      const { id, root } = q.shift()!;
      for (const nb of adj.get(id) ?? []) {
        if (!ownerPillar.has(nb)) {
          ownerPillar.set(nb, root);
          q.push({ id: nb, root });
        }
      }
    }

    const sortedExc = [...exc].sort((a, b) => {
      const da = (nodeCrossDegree.get(a.id) ?? 0) * 10 + (directIds.has(a.id) ? 4 : 0);
      const db = (nodeCrossDegree.get(b.id) ?? 0) * 10 + (directIds.has(b.id) ? 4 : 0);
      return db - da || a.label.localeCompare(b.label);
    });

    const innerNodes = sortedExc.filter((n) => directIds.has(n.id) || (nodeCrossDegree.get(n.id) ?? 0) > 0);
    const outerNodes = sortedExc.filter((n) => !directIds.has(n.id) && (nodeCrossDegree.get(n.id) ?? 0) === 0);

    const pillarPosMap = new Map<string, Vec3>();
    const pillarAngle = new Map<string, number>();
    const pillarChildCounts = new Map<string, number>();
    const startIdx = concepts.length;

    const placeNodeOnOrbit = (
      n: GalaxyNode,
      idx: number,
      total: number,
      rMin: number,
      rMax: number,
      yLayer: number,
      isInner: boolean,
    ) => {
      const targets = nodeCrossTargetFacets.get(n.id);
      const pid = ownerPillar.get(n.id);
      let angle = (idx / Math.max(1, total)) * Math.PI * 2;
      let worldPos: Vec3 | null = null;

      if (targets && targets.size > 0) {
        let tx = 0;
        let tz = 0;
        let count = 0;
        for (const fid of targets) {
          const td = domainMap.get(fid);
          if (td) {
            tx += td.pos.x - d.pos.x;
            tz += td.pos.z - d.pos.z;
            count += 1;
          }
        }
        if (count > 0) {
          const baseAngle = Math.atan2(tz, tx);
          angle = baseAngle + ((idx % 5) - 2) * 0.2;
        }
      } else if (!isInner && pid && pillarPosMap.has(pid)) {
        // 子概念真实嵌套环绕在所属支柱周围
        const pCenter = pillarPosMap.get(pid)!;
        const subIdx = pillarChildCounts.get(pid) ?? 0;
        pillarChildCounts.set(pid, subIdx + 1);
        const subAng = (pillarAngle.get(pid) ?? 0) + (subIdx * 1.15 - 0.6);
        const subR = 46 + (subIdx % 3) * 14;
        const subOff = rotateOrbitOffset(
          Math.cos(subAng) * subR,
          ((subIdx % 3) - 1) * 14,
          Math.sin(subAng) * subR,
          d.tiltX,
          d.tiltZ,
        );
        worldPos = {
          x: pCenter.x + subOff.x,
          y: pCenter.y + subOff.y,
          z: pCenter.z + subOff.z,
        };
      }

      if (!worldPos) {
        const ringR = rMin + ((idx % 4) / 3) * (rMax - rMin);
        const localY = yLayer + ((idx % 7) - 3) * 12;
        const off = rotateOrbitOffset(
          Math.cos(angle) * ringR,
          localY,
          Math.sin(angle) * ringR,
          d.tiltX,
          d.tiltZ,
        );
        worldPos = {
          x: d.pos.x + off.x,
          y: d.pos.y + off.y,
          z: d.pos.z + off.z,
        };
      }

      if (directIds.has(n.id)) {
        pillarAngle.set(n.id, angle);
        pillarPosMap.set(n.id, worldPos);
      }

      const hasCross = (nodeCrossDegree.get(n.id) ?? 0) > 0;
      const visualWeight = conceptVisualWeight(n, { isPillar: directIds.has(n.id), hasCross });
      concepts.push({
        node: n,
        pos: worldPos,
        facetId: d.facet.id,
        pillarId: pid && pid !== n.id ? pid : undefined,
        isBridge: false,
        isPillar: directIds.has(n.id),
        hasCrossEdge: hasCross,
        rankScore: (nodeCrossDegree.get(n.id) ?? 0) + (directIds.has(n.id) ? 2 : 0),
        color: d.facet.color,
        visualWeight,
        visualLevel: n.degree <= 1 && !hasCross ? 'leaf' : 'concept',
        effectWeight: conceptEffectWeight(visualWeight),
      });
    };

    innerNodes.forEach((n, idx) =>
      placeNodeOnOrbit(n, idx, innerNodes.length, d.orbitRadius * 0.58, d.orbitRadius * 0.92, -8, true),
    );
    outerNodes.forEach((n, idx) =>
      placeNodeOnOrbit(n, idx, outerNodes.length, d.orbitRadius * 0.78, d.orbitRadius * 1.06, 16, false),
    );

    // 同领域内部 3D 最小间距松弛 + 严格嵌套约束（保持所有成员落在领域包围壳内）
    const domainNodes = concepts.slice(startIdx);
    const maxLocalR = d.shellRadius * 0.92;
    for (let pass = 0; pass < 24; pass += 1) {
      for (let i = 0; i < domainNodes.length; i += 1) {
        for (let j = i + 1; j < domainNodes.length; j += 1) {
          const a = domainNodes[i].pos;
          const b = domainNodes[j].pos;
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const dz = b.z - a.z;
          const dist = Math.hypot(dx, dy, dz) || 0.1;
          const minGap = 54;
          if (dist < minGap) {
            const push = ((minGap - dist) / dist) * 0.24;
            a.x -= dx * push;
            a.y -= dy * push;
            a.z -= dz * push;
            b.x += dx * push;
            b.y += dy * push;
            b.z += dz * push;
          }
        }
      }
      for (const dn of domainNodes) {
        const dx = dn.pos.x - d.pos.x;
        const dy = dn.pos.y - d.pos.y;
        const dz = dn.pos.z - d.pos.z;
        const dist = Math.hypot(dx, dy, dz) || 0.1;
        if (dist > maxLocalR) {
          const scale = maxLocalR / dist;
          dn.pos.x = d.pos.x + dx * scale;
          dn.pos.y = d.pos.y + dy * scale;
          dn.pos.z = d.pos.z + dz * scale;
        }
      }
    }

    // 计算每个支柱的嵌套子壳（当支柱拥有 ≥ 2 个子节点时展示局部嵌套边界）
    const domainNodeById = new Map(domainNodes.map((dn) => [dn.node.id, dn]));
    for (const pid of directIds) {
      const pNode = domainNodeById.get(pid);
      if (!pNode) continue;
      const children = domainNodes.filter((dn) => dn.pillarId === pid && dn.node.id !== pid);
      if (children.length < 2) continue;
      let maxChildDist = 36;
      for (const ch of children) {
        const cd = Math.hypot(
          ch.pos.x - pNode.pos.x,
          ch.pos.y - pNode.pos.y,
          ch.pos.z - pNode.pos.z,
        );
        if (cd + 14 > maxChildDist) maxChildDist = cd + 14;
      }
      d.pillarNests.push({
        id: pid,
        pos: pNode.pos,
        radius: Math.min(d.shellRadius * 0.45, maxChildDist),
      });
    }

    // 保留全部真实同域概念边（带语义 Bundling 控制点，贴合领域中心避免杂乱）
    for (const c of intraConns) {
      const pairKey = c.sourceBlockId < c.targetBlockId
        ? `${c.sourceBlockId}|${c.targetBlockId}`
        : `${c.targetBlockId}|${c.sourceBlockId}`;
      existingConceptEdgePairs.add(pairKey);
      const pA = domainNodeById.get(c.sourceBlockId)?.pos;
      const pB = domainNodeById.get(c.targetBlockId)?.pos;
      let bundleMid: Vec3 | undefined;
      if (pA && pB) {
        const mx = (pA.x + pB.x) * 0.5;
        const my = (pA.y + pB.y) * 0.5;
        const mz = (pA.z + pB.z) * 0.5;
        bundleMid = {
          x: mx * 0.78 + d.pos.x * 0.22,
          y: my * 0.78 + d.pos.y * 0.22 - 14,
          z: mz * 0.78 + d.pos.z * 0.22,
        };
      }
      edges.push({
        id: `intra-${c.id}`,
        srcId: c.sourceBlockId,
        dstId: c.targetBlockId,
        kind: 'intra-node',
        color: d.facet.color,
        label: c.label,
        bundleMid,
      });
    }

    // 补全未被同域边直接覆盖的「支柱 → 子概念」嵌套归属丝
    for (const n of exc) {
      const pid = ownerPillar.get(n.id);
      if (pid && pid !== n.id) {
        const pairKey = pid < n.id ? `${pid}|${n.id}` : `${n.id}|${pid}`;
        if (!existingConceptEdgePairs.has(pairKey)) {
          edges.push({
            id: `in-${pid}-${n.id}`,
            srcId: pid,
            dstId: n.id,
            kind: 'pillar-child',
            color: d.facet.color,
          });
        }
      }
    }
  }

  // 跨界桥梁节点放在关联宿主领域包围壳的交界重心处，并做间距斥力分离
  const bridgePositions: Array<{ cn: GalaxyNode; pos: Vec3 }> = crossNodes.map((cn, idx) => {
    let sx = 0;
    let sy = 0;
    let sz = 0;
    let count = 0;
    for (const fid of cn.facets) {
      const td = domainMap.get(fid);
      if (td) {
        sx += td.pos.x;
        sy += td.pos.y;
        sz += td.pos.z;
        count += 1;
      }
    }
    const cx = count > 0 ? sx / count : 0;
    const cy = (count > 0 ? sy / count : 0) - 24 - (idx % 3) * 14;
    const cz = count > 0 ? sz / count : 0;
    return { cn, pos: { x: cx, y: cy, z: cz } };
  });

  for (let pass = 0; pass < 20; pass += 1) {
    for (let i = 0; i < bridgePositions.length; i += 1) {
      for (let j = i + 1; j < bridgePositions.length; j += 1) {
        const a = bridgePositions[i].pos;
        const b = bridgePositions[j].pos;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dz = b.z - a.z;
        const dist = Math.hypot(dx, dy, dz) || 0.1;
        const minGap = 62;
        if (dist < minGap) {
          const push = ((minGap - dist) / dist) * 0.35;
          a.x -= dx * push;
          a.y -= dy * push * 0.6;
          a.z -= dz * push;
          b.x += dx * push;
          b.y += dy * push * 0.6;
          b.z += dz * push;
        }
      }
    }
  }

  // 桥梁 → 宿主域的归属光丝带上语义文案：这条线为什么存在（如 with→内存管理=确定性资源清理）。
  // 按桥梁块 × 宿主域查手工管辖边的标签，查不到的保持无文案（纯归属）。
  const govLabelByPair = new Map<string, string>();
  for (const c of connections) {
    if (!(governorIds.has(c.sourceBlockId) || governorIds.has(c.targetBlockId))) continue;
    if (governorIds.has(c.sourceBlockId)) {
      govLabelByPair.set(`${c.targetBlockId}|${c.sourceBlockId}`, c.label);
    } else {
      govLabelByPair.set(`${c.sourceBlockId}|${c.targetBlockId}`, c.label);
    }
  }

  bridgePositions.forEach(({ cn, pos }) => {
    concepts.push({
      node: cn,
      pos,
      facetId: cn.facets[0] ?? '',
      isBridge: true,
      isPillar: false,
      hasCrossEdge: true,
      rankScore: cn.facets.length * 4 + (nodeCrossDegree.get(cn.id) ?? 0),
      color: '#fbbf24',
      visualWeight: conceptVisualWeight(cn, { isPillar: false, hasCross: true, isBridge: true }),
      visualLevel: 'concept',
      effectWeight: conceptEffectWeight(
        conceptVisualWeight(cn, { isPillar: false, hasCross: true, isBridge: true }),
      ),
    });

    for (const fid of cn.facets) {
      edges.push({
        id: `br-${cn.id}-${fid}`,
        srcId: cn.id,
        dstId: fid,
        kind: 'bridge-domain',
        color: facetById.get(fid)?.color ?? '#fbbf24',
        label: govLabelByPair.get(`${cn.id}|${fid}`),
      });
    }
  });

  const conceptPosMap = new Map(concepts.map((c) => [c.node.id, c]));

  // 节点级跨领域连线（按两端宿主域中点合流 Bundling，形成清晰星际航道）
  for (const c of crossNodeEdges) {
    const cA = conceptPosMap.get(c.sourceBlockId);
    const cB = conceptPosMap.get(c.targetBlockId);
    let bundleMid: Vec3 | undefined;
    if (cA && cB) {
      const dA = domainMap.get(cA.facetId);
      const dB = domainMap.get(cB.facetId);
      const mx = (cA.pos.x + cB.pos.x) * 0.5;
      const my = (cA.pos.y + cB.pos.y) * 0.5;
      const mz = (cA.pos.z + cB.pos.z) * 0.5;
      const dist3d = Math.hypot(cB.pos.x - cA.pos.x, cB.pos.y - cA.pos.y, cB.pos.z - cA.pos.z);
      if (dA && dB && dA !== dB) {
        const domMidX = (dA.pos.x + dB.pos.x) * 0.5;
        const domMidY = (dA.pos.y + dB.pos.y) * 0.5;
        const domMidZ = (dA.pos.z + dB.pos.z) * 0.5;
        bundleMid = {
          x: mx * 0.52 + domMidX * 0.48,
          y: my * 0.52 + domMidY * 0.48 - Math.min(72, dist3d * 0.14),
          z: mz * 0.52 + domMidZ * 0.48,
        };
      } else {
        bundleMid = {
          x: mx,
          y: my - Math.min(68, dist3d * 0.15),
          z: mz,
        };
      }
    }
    edges.push({
      id: `n2n-${c.id}`,
      srcId: c.sourceBlockId,
      dstId: c.targetBlockId,
      kind: 'cross-node',
      color: '#38bdf8',
      label: c.label,
      bundleMid,
    });
  }

  // 领域级管辖/关联连线（gov -> gov）
  for (const c of govToGovEdges) {
    const dA = domainMap.get(c.sourceBlockId);
    const dB = domainMap.get(c.targetBlockId);
    if (!dA || !dB) continue;
    const dist3d = Math.hypot(dB.pos.x - dA.pos.x, dB.pos.y - dA.pos.y, dB.pos.z - dA.pos.z);
    edges.push({
      id: `dom-${c.id}`,
      srcId: c.sourceBlockId,
      dstId: c.targetBlockId,
      kind: 'domain-link',
      color: dA.facet.color,
      label: c.label,
      bundleMid: {
        x: (dA.pos.x + dB.pos.x) * 0.5,
        y: (dA.pos.y + dB.pos.y) * 0.5 - Math.min(90, dist3d * 0.18),
        z: (dA.pos.z + dB.pos.z) * 0.5,
      },
    });
  }

  // 系统连接：来自节点池知识边的概念级语义关系（支撑 / 需要 / 导致 / 依赖…）。
  // 两端都在星系里的非隶属知识边已由投影层映射成 kind:'knowledge' 连线，
  // 用紫色航道与跨域航道区分，聚焦时同样亮起并显示关系文案。
  // 一端是概念、另一端是领域核心（如 with → 内存管理）的也在此渲染。
  for (const c of connections) {
    if (c.kind !== 'knowledge') continue;
    const cA = conceptPosMap.get(c.sourceBlockId);
    const cB = conceptPosMap.get(c.targetBlockId);
    const dA = domainMap.get(c.sourceBlockId);
    const dB = domainMap.get(c.targetBlockId);
    // 支持概念↔概念与概念↔领域核心两种端型
    let posA: Vec3 | undefined;
    let posB: Vec3 | undefined;
    if (cA && cB && cA !== cB) {
      posA = cA.pos;
      posB = cB.pos;
    } else if (cA && dB) {
      posA = cA.pos;
      posB = dB.pos;
    } else if (dA && cB) {
      posA = dA.pos;
      posB = cB.pos;
    } else if (dA && dB && c.sourceBlockId !== c.targetBlockId) {
      posA = dA.pos;
      posB = dB.pos;
    }
    if (!posA || !posB) continue;
    const mx = (posA.x + posB.x) * 0.5;
    const my = (posA.y + posB.y) * 0.5;
    const mz = (posA.z + posB.z) * 0.5;
    const dist3d = Math.hypot(posB.x - posA.x, posB.y - posA.y, posB.z - posA.z);
    edges.push({
      id: `knowledgelink-${c.id}`,
      srcId: c.sourceBlockId,
      dstId: c.targetBlockId,
      kind: 'knowledge',
      color: c.color ?? '#c084fc',
      label: c.label,
      bundleMid: { x: mx, y: my - Math.min(64, dist3d * 0.14), z: mz },
    });
  }

  const conceptMap = conceptPosMap;

  // 背景 3D 深空粒子（确定性伪随机，不抖动）
  const stars: Array<{ pos: Vec3; size: number; alpha: number }> = [];
  for (let i = 0; i < 160; i += 1) {
    const t1 = Math.sin(i * 12.9898) * 43758.5453;
    const t2 = Math.sin(i * 78.233) * 19341.123;
    const t3 = Math.sin(i * 39.425) * 28411.71;
    const r1 = t1 - Math.floor(t1);
    const r2 = t2 - Math.floor(t2);
    const r3 = t3 - Math.floor(t3);
    const rad = 650 + r1 * 700;
    const th = r2 * Math.PI * 2;
    const ph = (r3 - 0.5) * Math.PI;
    stars.push({
      pos: {
        x: Math.cos(th) * Math.cos(ph) * rad,
        y: Math.sin(ph) * rad,
        z: Math.sin(th) * Math.cos(ph) * rad,
      },
      size: 0.9 + (i % 3) * 0.55,
      alpha: 0.2 + (i % 5) * 0.12,
    });
  }

  return { domains, domainMap, concepts, conceptMap, edges, stars };
}

export interface CameraFitInsets {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/**
 * 把一组世界坐标完整装进相机取景框。
 *
 * 透视投影下屏幕尺寸并不与 zoom 成正比，所以先迭代收敛 zoom，
 * 再按最终包围盒中心反推 pan。这样拖动/缩放过的相机、任意窗口尺寸
 * 都能得到同一套「装得下且居中」的结果，而不是照搬旧尺寸的 pan/zoom。
 */
export function fitCameraToPoints3D(
  points: readonly Vec3[],
  base: Camera3D,
  width: number,
  height: number,
  insets: CameraFitInsets,
  minZoom: number,
  maxZoom: number,
): Camera3D | null {
  const targetW = width - insets.left - insets.right;
  const targetH = height - insets.top - insets.bottom;
  if (points.length === 0 || targetW < 80 || targetH < 80) return null;

  const safeCenterX = insets.left + targetW * 0.5;
  const safeCenterY = insets.top + targetH * 0.5;
  let zoom = Math.max(minZoom, Math.min(maxZoom, base.zoom));

  // 先用基准 zoom 固定“这个朝向下真正可渲染”的点集。
  // 若边迭代 zoom 边吸收新进入视野的背面点，包围盒会越算越大，
  // 最终把镜头一路缩到 MIN_ZOOM。
  const baseProbe: Camera3D = { ...base, zoom, panX: 0, panY: 0 };
  const visiblePoints = points.filter(
    (p) => projectPoint3D(p, baseProbe, width, height).visible,
  );
  if (visiblePoints.length === 0) return null;

  const projectBounds = (probeZoom: number) => {
    const probe: Camera3D = { ...base, zoom: probeZoom, panX: 0, panY: 0 };
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const p of visiblePoints) {
      const projected = projectPoint3D(p, probe, width, height);
      if (!projected.visible) continue;
      minX = Math.min(minX, projected.sx);
      minY = Math.min(minY, projected.sy);
      maxX = Math.max(maxX, projected.sx);
      maxY = Math.max(maxY, projected.sy);
    }
    if (!Number.isFinite(minX) || !Number.isFinite(minY)) return null;
    return { minX, minY, maxX, maxY };
  };

  for (let i = 0; i < 5; i += 1) {
    const bounds = projectBounds(zoom);
    if (!bounds) return null;
    const spanX = bounds.maxX - bounds.minX;
    const spanY = bounds.maxY - bounds.minY;
    if (spanX < 1 || spanY < 1) break;
    const nextZoom = Math.max(
      minZoom,
      Math.min(maxZoom, zoom * Math.min(targetW / spanX, targetH / spanY) * 0.96),
    );
    if (Math.abs(nextZoom - zoom) < 0.0005) {
      zoom = nextZoom;
      break;
    }
    zoom = nextZoom;
  }

  const bounds = projectBounds(zoom);
  if (!bounds) return null;
  const centerX = (bounds.minX + bounds.maxX) * 0.5;
  const centerY = (bounds.minY + bounds.maxY) * 0.5;
  return {
    ...base,
    zoom,
    panX: safeCenterX - centerX,
    panY: safeCenterY - centerY,
  };
}

/**
 * 以光标位置为缩放中心调整相机 zoom，保证焦点平面上光标处世界点不漂移
 */
export function zoomCameraAtPoint(
  cam: Camera3D,
  factor: number,
  cursorX: number,
  cursorY: number,
  width: number,
  height: number,
  minZoom = 0.28,
  maxZoom = 3.2,
): Camera3D {
  const nextZoom = Math.max(minZoom, Math.min(maxZoom, cam.zoom * factor));
  const actualRatio = nextZoom / Math.max(0.001, cam.zoom);
  const cx = width * 0.5;
  const cy = height * 0.5;
  return {
    ...cam,
    zoom: nextZoom,
    panX: cursorX - cx - (cursorX - cx - cam.panX) * actualRatio,
    panY: cursorY - cy - (cursorY - cy - cam.panY) * actualRatio,
  };
}

export interface LabelCandidate {
  id: string;
  sx: number;
  sy: number;
  w: number;
  h: number;
  priority: number;
  forceVisible: boolean;
}

export interface LabelObstacle {
  sx: number;
  sy: number;
  w: number;
  h: number;
}

/** 估算概念胶囊标签的屏幕宽高 */
const labelDimCache = new Map<string, { w: number; h: number }>();

export function estimateLabelDimensions(label: string, isBridge: boolean): { w: number; h: number } {
  const key = isBridge ? `b${label}` : label;
  const cached = labelDimCache.get(key);
  if (cached) return cached;
  let units = 0;
  for (let i = 0; i < label.length; i += 1) {
    units += label.charCodeAt(i) > 255 ? 11.5 : 6.8;
  }
  const bridgeExtra = isBridge ? 36 : 0;
  const dims = {
    w: Math.max(40, Math.min(200, Math.round(units + 18 + bridgeExtra))),
    h: isBridge ? 24 : 21,
  };
  if (labelDimCache.size > 4096) labelDimCache.clear();
  labelDimCache.set(key, dims);
  return dims;
}

/**
 * 基于空间哈希的 2D 屏幕标签碰撞避让：
 * - 先注册领域胶囊占区（obstacles），再落位强制显示项（焦点/命中/搜索），普通标签自动让开；
 * - 其余按优先级贪心占位，互不遮挡；
 * - 被避让的节点退化为 Canvas 星点，仍可悬浮/点击。
 */
export function computeVisibleConceptLabels(
  candidates: readonly LabelCandidate[],
  width: number,
  height: number,
  cellSize = 64,
  obstacles: readonly LabelObstacle[] = [],
): Set<string> {
  const visible = new Set<string>();
  const ordered = [...candidates].sort(
    (a, b) => Number(b.forceVisible) - Number(a.forceVisible) || b.priority - a.priority,
  );

  interface Box {
    x0: number;
    y0: number;
    x1: number;
    y1: number;
  }
  const grid = new Map<string, Box[]>();
  const padX = 5;
  const padY = 4;

  const overlaps = (box: Box): boolean => {
    const c0 = Math.floor(box.x0 / cellSize);
    const c1 = Math.floor(box.x1 / cellSize);
    const r0 = Math.floor(box.y0 / cellSize);
    const r1 = Math.floor(box.y1 / cellSize);
    for (let cx = c0; cx <= c1; cx += 1) {
      for (let cy = r0; cy <= r1; cy += 1) {
        const list = grid.get(`${cx}:${cy}`);
        if (!list) continue;
        for (const other of list) {
          if (box.x0 < other.x1 && box.x1 > other.x0 && box.y0 < other.y1 && box.y1 > other.y0) {
            return true;
          }
        }
      }
    }
    return false;
  };

  const insert = (box: Box) => {
    const c0 = Math.floor(box.x0 / cellSize);
    const c1 = Math.floor(box.x1 / cellSize);
    const r0 = Math.floor(box.y0 / cellSize);
    const r1 = Math.floor(box.y1 / cellSize);
    for (let cx = c0; cx <= c1; cx += 1) {
      for (let cy = r0; cy <= r1; cy += 1) {
        const key = `${cx}:${cy}`;
        const list = grid.get(key) ?? [];
        list.push(box);
        grid.set(key, list);
      }
    }
  };

  for (const obs of obstacles) {
    insert({
      x0: obs.sx - obs.w * 0.5 - padX,
      y0: obs.sy - obs.h * 0.5 - padY,
      x1: obs.sx + obs.w * 0.5 + padX,
      y1: obs.sy + obs.h * 0.5 + padY,
    });
  }

  for (const item of ordered) {
    if (item.sx < 16 || item.sx > width - 16 || item.sy < 16 || item.sy > height - 16) {
      continue;
    }
    const box: Box = {
      x0: item.sx - item.w * 0.5 - padX,
      y0: item.sy - item.h * 0.5 - padY,
      x1: item.sx + item.w * 0.5 + padX,
      y1: item.sy + item.h * 0.5 + padY,
    };
    if (item.forceVisible || !overlaps(box)) {
      visible.add(item.id);
      insert(box);
    }
  }
  return visible;
}

export interface HitTestTarget {
  id: string;
  sx: number;
  sy: number;
  depth: number;
  hitRadius: number;
}

/** 拾取 Canvas 上的退化星点或领域球体（近景优先） */
export function hitTestGalaxy3D(
  mx: number,
  my: number,
  domains: readonly HitTestTarget[],
  concepts: readonly HitTestTarget[],
): { kind: 'domain' | 'concept'; id: string } | null {
  let bestConcept: HitTestTarget | null = null;
  for (const c of concepts) {
    if (Math.hypot(mx - c.sx, my - c.sy) <= c.hitRadius) {
      if (!bestConcept || c.depth < bestConcept.depth) bestConcept = c;
    }
  }
  if (bestConcept) return { kind: 'concept', id: bestConcept.id };

  let bestDomain: HitTestTarget | null = null;
  for (const d of domains) {
    if (Math.hypot(mx - d.sx, my - d.sy) <= d.hitRadius) {
      if (!bestDomain || d.depth < bestDomain.depth) bestDomain = d;
    }
  }
  if (bestDomain) return { kind: 'domain', id: bestDomain.id };
  return null;
}
