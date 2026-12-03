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

export interface ProjectedPoint {
  sx: number;
  sy: number;
  depth: number;
  scale: number;
  visible: boolean;
  rx: number;
  ry: number;
  rz: number;
}

export interface Domain3D {
  facet: GalaxyFacet;
  pos: Vec3;
  radius: number;
  orbitRadius: number;
  tiltX: number;
  tiltZ: number;
  rankScore: number;
  exclusiveCount: number;
  totalCount: number;
  isHub: boolean;
  archetype: 'beacon' | 'constellation' | 'ring';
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
}

export interface Edge3D {
  id: string;
  srcId: string;
  dstId: string;
  kind: 'cross-node' | 'bridge-domain' | 'pillar-child';
  color: string;
  label?: string;
}

export interface GalaxyScene3D {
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
    return scoreB - scoreA;
  });

  // 1) 将领域分为「主星系（有独有成员）」与「枢纽灯塔（0 独有跨界中继）」，用秩序三层星盘排列（不混乱）
  const mainFacets = rankedFacets.filter((f) => (exclusiveByFacet.get(f.id)?.length ?? 0) > 0);
  const hubFacets = rankedFacets.filter((f) => (exclusiveByFacet.get(f.id)?.length ?? 0) === 0);

  // 贪心邻接链：让连线最强的主星系在环上彼此相邻
  const orderedMain: GalaxyFacet[] = [];
  const remainingMain = new Set(mainFacets.map((f) => f.id));
  if (mainFacets.length > 0) {
    let cur = mainFacets[0];
    orderedMain.push(cur);
    remainingMain.delete(cur.id);
    while (remainingMain.size > 0) {
      let best: GalaxyFacet | null = null;
      let bestWeight = -1;
      for (const cand of mainFacets) {
        if (!remainingMain.has(cand.id)) continue;
        const key = cur.id < cand.id ? `${cur.id}|${cand.id}` : `${cand.id}|${cur.id}`;
        const w = domainPairWeight.get(key) ?? 0;
        if (w > bestWeight) {
          bestWeight = w;
          best = cand;
        }
      }
      cur = best ?? mainFacets.find((f) => remainingMain.has(f.id))!;
      orderedMain.push(cur);
      remainingMain.delete(cur.id);
    }
  }

  const posMap = new Map<string, Vec3>();
  // 上层内环（核心 3~4 颗最高权重星系，高位错落） + 中层主环（其余主星系）
  const innerCount = Math.min(3, orderedMain.length);
  orderedMain.forEach((f, idx) => {
    if (idx < innerCount) {
      const theta = (idx / Math.max(1, innerCount)) * Math.PI * 2 - Math.PI * 0.25;
      const r = 265;
      const y = -92 + (idx % 2) * 32;
      posMap.set(f.id, { x: Math.cos(theta) * r, y, z: Math.sin(theta) * r });
    } else {
      const outerIdx = idx - innerCount;
      const outerTotal = Math.max(1, orderedMain.length - innerCount);
      const theta = (outerIdx / outerTotal) * Math.PI * 2 + 0.22;
      const r = 535;
      const y = -10 + ((outerIdx % 3) - 1) * 30;
      posMap.set(f.id, { x: Math.cos(theta) * r, y, z: Math.sin(theta) * r });
    }
  });

  // 下层外环：跨界枢纽灯塔放在与关联主星系方向一致的对应扇区，并做角度防重合
  const usedHubAngles: number[] = [];
  hubFacets.forEach((f, idx) => {
    let sx = 0;
    let sz = 0;
    let cnt = 0;
    for (const [key, w] of domainPairWeight.entries()) {
      const [a, b] = key.split('|');
      const other = a === f.id ? b : b === f.id ? a : null;
      if (other && posMap.has(other)) {
        const op = posMap.get(other)!;
        sx += op.x * w;
        sz += op.z * w;
        cnt += w;
      }
    }
    let ang = cnt > 0 ? Math.atan2(sz, sx) : (idx / Math.max(1, hubFacets.length)) * Math.PI * 2;
    for (let attempt = 0; attempt < 16; attempt += 1) {
      const conflict = usedHubAngles.some((ua) => {
        const diff = Math.atan2(Math.sin(ang - ua), Math.cos(ang - ua));
        return Math.abs(diff) < 0.48;
      });
      if (!conflict) break;
      ang += 0.44;
    }
    usedHubAngles.push(ang);
    const r = 645;
    posMap.set(f.id, { x: Math.cos(ang) * r, y: 90, z: Math.sin(ang) * r });
  });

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
    const orbitRadius = isHub ? 52 : Math.max(135, 110 + Math.sqrt(exc.length) * 34);
    return {
      facet,
      pos,
      radius: isHub ? 17 : Math.min(28, 16 + Math.sqrt(exc.length) * 1.6),
      orbitRadius,
      tiltX: ((idx % 5) - 2) * 0.28 + 0.22,
      tiltZ: (((idx * 3) % 5) - 2) * 0.22,
      rankScore,
      exclusiveCount: exc.length,
      totalCount: facet.members.length,
      isHub,
      archetype,
    };
  });
  const domainMap = new Map(domains.map((d) => [d.facet.id, d]));

  // 生成概念 3D 坐标 + 内部父子边
  const concepts: Concept3D[] = [];
  const edges: Edge3D[] = [];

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

    // 计算内部邻接归属支柱
    const adj = new Map<string, string[]>();
    for (const c of connections) {
      if (!excSet.has(c.sourceBlockId) || !excSet.has(c.targetBlockId)) continue;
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

    // 排序：有跨界连线的、支柱节点、度数高的排在前面/内环
    const sortedExc = [...exc].sort((a, b) => {
      const da = (nodeCrossDegree.get(a.id) ?? 0) * 10 + (directIds.has(a.id) ? 4 : 0);
      const db = (nodeCrossDegree.get(b.id) ?? 0) * 10 + (directIds.has(b.id) ? 4 : 0);
      return db - da || a.label.localeCompare(b.label);
    });

    const innerNodes = sortedExc.filter((n) => directIds.has(n.id) || (nodeCrossDegree.get(n.id) ?? 0) > 0);
    const outerNodes = sortedExc.filter((n) => !directIds.has(n.id) && (nodeCrossDegree.get(n.id) ?? 0) === 0);

    // 记录支柱角度并按扇区归簇子节点，让「主干 → 枝叶」在 3D 空间物理相邻
    const pillarAngle = new Map<string, number>();
    const pillarChildCounts = new Map<string, number>();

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
          angle = baseAngle + ((idx % 5) - 2) * 0.22;
        }
      } else if (!isInner && pid && pillarAngle.has(pid)) {
        const subIdx = pillarChildCounts.get(pid) ?? 0;
        pillarChildCounts.set(pid, subIdx + 1);
        const spread = ((subIdx % 5) - 2) * 0.17 + Math.floor(subIdx / 5) * 0.08;
        angle = pillarAngle.get(pid)! + spread;
      }

      if (directIds.has(n.id)) {
        pillarAngle.set(n.id, angle);
      }

      const ringR = rMin + ((idx % 4) / 3) * (rMax - rMin);
      const localY = yLayer + ((idx % 7) - 3) * 14;
      const off = rotateOrbitOffset(
        Math.cos(angle) * ringR,
        localY,
        Math.sin(angle) * ringR,
        d.tiltX,
        d.tiltZ,
      );

      const hasCross = (nodeCrossDegree.get(n.id) ?? 0) > 0;
      concepts.push({
        node: n,
        pos: { x: d.pos.x + off.x, y: d.pos.y + off.y, z: d.pos.z + off.z },
        facetId: d.facet.id,
        pillarId: pid && pid !== n.id ? pid : undefined,
        isBridge: false,
        isPillar: directIds.has(n.id),
        hasCrossEdge: hasCross,
        rankScore: (nodeCrossDegree.get(n.id) ?? 0) + (directIds.has(n.id) ? 2 : 0),
        color: d.facet.color,
      });
    };

    const startIdx = concepts.length;
    innerNodes.forEach((n, idx) =>
      placeNodeOnOrbit(n, idx, innerNodes.length, d.orbitRadius * 0.56, d.orbitRadius * 0.8, -14, true),
    );
    outerNodes.forEach((n, idx) =>
      placeNodeOnOrbit(n, idx, outerNodes.length, d.orbitRadius * 0.9, d.orbitRadius * 1.32, 16, false),
    );

    // 同领域内部 3D 最小间距松弛：在三维空间直接拉开文字节点，既不互相遮挡又保证转动零跳动
    const domainNodes = concepts.slice(startIdx);
    for (let pass = 0; pass < 24; pass += 1) {
      for (let i = 0; i < domainNodes.length; i += 1) {
        for (let j = i + 1; j < domainNodes.length; j += 1) {
          const a = domainNodes[i].pos;
          const b = domainNodes[j].pos;
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const dz = b.z - a.z;
          const dist = Math.hypot(dx, dy, dz) || 0.1;
          const minGap = 62;
          if (dist < minGap) {
            const push = ((minGap - dist) / dist) * 0.25;
            a.x -= dx * push;
            a.y -= dy * push;
            a.z -= dz * push;
            b.x += dx * push;
            b.y += dy * push;
            b.z += dz * push;
          }
        }
      }
    }

    // 内部支柱 → 子概念 3D 微连线
    for (const n of exc) {
      const pid = ownerPillar.get(n.id);
      if (pid && pid !== n.id) {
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

  // 跨界桥梁节点放在关联领域的上层悬浮空间重心，并做间距斥力分离，避免堆叠成串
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
    const cy = (count > 0 ? sy / count : 0) - 52 - (idx % 3) * 20;
    const cz = count > 0 ? sz / count : 0;
    return { cn, pos: { x: cx, y: cy, z: cz } };
  });

  for (let pass = 0; pass < 18; pass += 1) {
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
          a.y -= dy * push * 0.5;
          a.z -= dz * push;
          b.x += dx * push;
          b.y += dy * push * 0.5;
          b.z += dz * push;
        }
      }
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
    });

    for (const fid of cn.facets) {
      edges.push({
        id: `br-${cn.id}-${fid}`,
        srcId: cn.id,
        dstId: fid,
        kind: 'bridge-domain',
        color: facetById.get(fid)?.color ?? '#fbbf24',
      });
    }
  });

  // 节点级跨领域连线
  for (const c of crossNodeEdges) {
    edges.push({
      id: `n2n-${c.id}`,
      srcId: c.sourceBlockId,
      dstId: c.targetBlockId,
      kind: 'cross-node',
      color: '#38bdf8',
      label: c.label,
    });
  }

  const conceptMap = new Map(concepts.map((c) => [c.node.id, c]));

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
export function estimateLabelDimensions(label: string, isBridge: boolean): { w: number; h: number } {
  let units = 0;
  for (let i = 0; i < label.length; i += 1) {
    units += label.charCodeAt(i) > 255 ? 11.5 : 6.8;
  }
  const bridgeExtra = isBridge ? 36 : 0;
  return {
    w: Math.max(40, Math.min(200, Math.round(units + 18 + bridgeExtra))),
    h: isBridge ? 24 : 21,
  };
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
