import {
  useState,
  useRef,
  useEffect,
  useLayoutEffect,
  useMemo,
  useCallback,
} from 'react';
import { GitBranch, Maximize2, Minimize2, Search, X, Box } from 'lucide-react';
import { useGraphStore } from '../store/useGraph';
import { buildGalaxyGraph, type GalaxyFacet, type GalaxyNode } from '../knowledge/galaxy';
import { loadConceptBlocks } from '../knowledge/conceptBlocksPersistence';
import {
  PYTHON_CORE_ONTOLOGY_BLOCKS,
  PYTHON_CORE_ONTOLOGY_CONNECTIONS,
} from './pythonOntologyData';

/**
 * 相连即相邻 · 唯一节点关系图：
 * - 每个概念全图仅出现一次：单域概念落在所属领域卡片内，跨界概念作为独立桥梁节点置于相邻领域之间；
 * - SVG 贝塞尔连线将桥梁概念直连到其所属的每一个领域卡片，1:1 清晰可读。
 */

interface PillarGroup {
  pillar: GalaxyNode;
  children: GalaxyNode[];
}

interface DomainExclusiveData {
  facet: GalaxyFacet;
  pillars: PillarGroup[];
  flatItems: GalaxyNode[];
  exclusiveCount: number;
  totalCount: number;
}

interface ClusterGroup {
  domains: DomainExclusiveData[];
  bridges: GalaxyNode[];
}

interface SplitCluster {
  left: DomainExclusiveData[];
  right: DomainExclusiveData[];
}

function clusterKeyOf(cluster: ClusterGroup): string {
  return cluster.domains.map((domain) => domain.facet.id).sort().join('|');
}

/**
 * 把簇内领域分到桥的两侧：尽量让每条跨界边都横跨中线，
 * 同侧边越少，桥节点越接近“架在两个领域之间”而不是堆在一边。
 */
function splitClusterDomains(cluster: ClusterGroup): SplitCluster {
  const domains = cluster.domains;
  const n = domains.length;
  if (n <= 1) return { left: domains, right: [] };

  const facetIds = domains.map((domain) => domain.facet.id);
  const weightOf = (domain: DomainExclusiveData) => 2 + Math.sqrt(domain.exclusiveCount);
  const scoreMask = (mask: number) => {
    let leftWeight = 0;
    for (let i = 0; i < n; i += 1) {
      if (mask & (1 << i)) leftWeight += weightOf(domains[i]);
    }
    let internal = 0;
    for (const bridge of cluster.bridges) {
      const sides = new Set<boolean>();
      for (const facetId of bridge.facets) {
        const idx = facetIds.indexOf(facetId);
        if (idx >= 0) sides.add(Boolean(mask & (1 << idx)));
      }
      if (sides.size <= 1) internal += 1;
    }
    return internal * 1000 + Math.abs(leftWeight * 2 - domains.reduce((sum, d) => sum + weightOf(d), 0));
  };

  let bestMask = 1;
  if (n <= 12) {
    let bestScore = Infinity;
    for (let mask = 1; mask < (1 << n) - 1; mask += 1) {
      const score = scoreMask(mask);
      if (score < bestScore) {
        bestScore = score;
        bestMask = mask;
      }
    }
  } else {
    // 大簇用确定性贪心：高连接度领域先分左右，其余领域优先投向邻居的对侧。
    const degree = new Map(
      facetIds.map((facetId) => [
        facetId,
        cluster.bridges.filter((bridge) => bridge.facets.includes(facetId)).length,
      ]),
    );
    const order = [...domains].sort(
      (a, b) => (degree.get(b.facet.id) ?? 0) - (degree.get(a.facet.id) ?? 0),
    );
    const side = new Map<string, boolean>();
    order.forEach((domain, index) => {
      let leftLinks = 0;
      let rightLinks = 0;
      for (const bridge of cluster.bridges) {
        if (!bridge.facets.includes(domain.facet.id)) continue;
        for (const facetId of bridge.facets) {
          if (side.get(facetId) === true) leftLinks += 1;
          if (side.get(facetId) === false) rightLinks += 1;
        }
      }
      side.set(domain.facet.id, index === 0 || rightLinks > leftLinks);
    });
    bestMask = facetIds.reduce((mask, facetId, index) => (
      side.get(facetId) ? mask | (1 << index) : mask
    ), 0);
    if (bestMask === 0 || bestMask === (1 << n) - 1) bestMask = 1;
  }

  const left: DomainExclusiveData[] = [];
  const right: DomainExclusiveData[] = [];
  domains.forEach((domain, index) => {
    (bestMask & (1 << index) ? left : right).push(domain);
  });
  return { left, right };
}

interface BridgeEdge {
  id: string;
  srcId: string;
  dstId: string;
  d: string;
  color: string;
  label?: string;
  active: boolean;
  dimmed: boolean;
  kind: 'node' | 'bridge';
  anchor?: { x: number; y: number };
}

export default function GalaxyView() {
  const nodePool = useGraphStore((s) => s.nodePool);
  const addNotification = useGraphStore((s) => s.addNotification);
  const openCard = useGraphStore((s) => s.openCard);

  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  // 悬停与桥接几何走 ref + 命令式 DOM 写入：杜绝 hover 触发整树重渲染
  const hoverRef = useRef<string | null>(null);
  const peerAdjRef = useRef(new Map<string, Set<string>>());
  const edgesRef = useRef<BridgeEdge[]>([]);
  const [bridgeEdges, setBridgeEdges] = useState<BridgeEdge[]>([]);
  const edgeSigRef = useRef('');
  const edgeGroupRefs = useRef(new Map<string, SVGGElement>());
  const slotTopRefs = useRef(new Map<string, HTMLElement>());
  const [bridgeTopsVersion, setBridgeTopsVersion] = useState(0);
  const [searchQuery, setSearchQuery] = useState('');
  // 默认 2D：无 GPU / 低端设备上 3D 透视合成成本高；3D 作为可选的观赏效果
  const [is3D, setIs3D] = useState(false);
  const tiltRafRef = useRef(0);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const boardRef = useRef<HTMLDivElement>(null);
  const domainRefs = useRef<Map<string, HTMLElement>>(new Map());
  const nodeRefs = useRef<Map<string, HTMLElement>>(new Map());
  const clusterBodyRefs = useRef<Map<string, HTMLElement>>(new Map());

  // 底册 = 积木画布真源
  const [substrate, setSubstrate] = useState({
    blocks: PYTHON_CORE_ONTOLOGY_BLOCKS,
    connections: PYTHON_CORE_ONTOLOGY_CONNECTIONS,
  });
  useEffect(() => {
    let cancelled = false;
    void loadConceptBlocks({
      blocks: PYTHON_CORE_ONTOLOGY_BLOCKS,
      connections: PYTHON_CORE_ONTOLOGY_CONNECTIONS,
    }).then((result) => {
      if (cancelled || result.source === 'defaults') return;
      setSubstrate({ blocks: result.save.blocks, connections: result.save.connections });
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const graph = useMemo(
    () => buildGalaxyGraph(substrate.blocks, substrate.connections),
    [substrate],
  );

  const facetById = useMemo(() => new Map(graph.facets.map((f) => [f.id, f])), [graph]);
  const nodeById = useMemo(() => new Map(graph.nodes.map((n) => [n.id, n])), [graph]);
  const governorIds = useMemo(() => new Set(graph.facets.map((f) => f.id)), [graph]);

  const crossNodes = useMemo(
    () =>
      graph.nodes
        .filter((n) => n.facets.length >= 2 && !governorIds.has(n.id))
        .sort((a, b) => b.facets.length - a.facets.length || a.label.localeCompare(b.label)),
    [graph.nodes, governorIds],
  );
  const crossIdSet = useMemo(() => new Set(crossNodes.map((n) => n.id)), [crossNodes]);

  // 每个领域仅包含「专属单域概念」（交叉概念不重复放进领域内，而是作为唯一桥梁节点）
  const domainDataMap = useMemo(() => {
    const map = new Map<string, DomainExclusiveData>();
    for (const facet of graph.facets) {
      const exclusiveSet = new Set(
        facet.members.filter((id) => !governorIds.has(id) && !crossIdSet.has(id)),
      );
      const directIds = new Set<string>();
      for (const c of substrate.connections) {
        if (c.sourceBlockId === facet.id && exclusiveSet.has(c.targetBlockId)) {
          directIds.add(c.targetBlockId);
        }
      }

      const adj = new Map<string, string[]>();
      for (const c of substrate.connections) {
        if (!exclusiveSet.has(c.sourceBlockId) || !exclusiveSet.has(c.targetBlockId)) continue;
        if (!adj.has(c.sourceBlockId)) adj.set(c.sourceBlockId, []);
        if (!adj.has(c.targetBlockId)) adj.set(c.targetBlockId, []);
        adj.get(c.sourceBlockId)!.push(c.targetBlockId);
        adj.get(c.targetBlockId)!.push(c.sourceBlockId);
      }

      const ownerPillar = new Map<string, string>();
      const queue: Array<{ id: string; root: string }> = [];
      for (const pid of directIds) {
        ownerPillar.set(pid, pid);
        queue.push({ id: pid, root: pid });
      }
      while (queue.length > 0) {
        const { id, root } = queue.shift()!;
        for (const nb of adj.get(id) ?? []) {
          if (!ownerPillar.has(nb)) {
            ownerPillar.set(nb, root);
            queue.push({ id: nb, root });
          }
        }
      }

      const childrenByPillar = new Map<string, GalaxyNode[]>();
      for (const pid of directIds) childrenByPillar.set(pid, []);
      const orphans: GalaxyNode[] = [];

      for (const mid of exclusiveSet) {
        if (directIds.has(mid)) continue;
        const node = nodeById.get(mid);
        if (!node) continue;
        const pid = ownerPillar.get(mid);
        if (pid && childrenByPillar.has(pid)) {
          childrenByPillar.get(pid)!.push(node);
        } else {
          orphans.push(node);
        }
      }

      const pillars: PillarGroup[] = [];
      const flatItems: GalaxyNode[] = [];

      for (const pid of directIds) {
        const pNode = nodeById.get(pid);
        if (!pNode) continue;
        const kids = (childrenByPillar.get(pid) ?? []).sort((a, b) => a.label.localeCompare(b.label));
        if (kids.length > 0) {
          pillars.push({ pillar: pNode, children: kids });
        } else {
          flatItems.push(pNode);
        }
      }

      pillars.sort((a, b) => b.children.length - a.children.length);
      flatItems.push(...orphans);
      flatItems.sort((a, b) => a.label.localeCompare(b.label));

      map.set(facet.id, {
        facet,
        pillars,
        flatItems,
        exclusiveCount: exclusiveSet.size,
        totalCount: facet.members.length,
      });
    }
    return map;
  }, [graph.facets, governorIds, crossIdSet, substrate.connections, nodeById]);

  // 按跨界连通分量聚类：每簇包含相邻的领域 + 属于该簇的唯一跨界桥梁概念
  const clusters = useMemo(() => {
    const adj = new Map<string, Set<string>>();
    for (const f of graph.facets) adj.set(f.id, new Set());
    for (const cn of crossNodes) {
      for (let i = 0; i < cn.facets.length; i += 1) {
        for (let j = i + 1; j < cn.facets.length; j += 1) {
          adj.get(cn.facets[i])?.add(cn.facets[j]);
          adj.get(cn.facets[j])?.add(cn.facets[i]);
        }
      }
    }

    const visited = new Set<string>();
    const connectedClusters: ClusterGroup[] = [];
    const standalone: DomainExclusiveData[] = [];

    for (const f of graph.facets) {
      if (visited.has(f.id)) continue;
      if ((adj.get(f.id)?.size ?? 0) === 0) {
        visited.add(f.id);
        const d = domainDataMap.get(f.id);
        if (d) standalone.push(d);
        continue;
      }

      const compIds: string[] = [];
      const q = [f.id];
      visited.add(f.id);
      while (q.length > 0) {
        const cur = q.shift()!;
        compIds.push(cur);
        for (const nb of adj.get(cur) ?? []) {
          if (!visited.has(nb)) {
            visited.add(nb);
            q.push(nb);
          }
        }
      }

      compIds.sort((a, b) => (adj.get(a)?.size ?? 0) - (adj.get(b)?.size ?? 0));
      const ordered: string[] = [];
      const used = new Set<string>();
      const walk = (id: string) => {
        if (used.has(id)) return;
        used.add(id);
        ordered.push(id);
        const nbs = [...(adj.get(id) ?? [])].sort(
          (a, b) => (adj.get(b)?.size ?? 0) - (adj.get(a)?.size ?? 0),
        );
        for (const nb of nbs) walk(nb);
      };
      walk(compIds[0]);

      const compSet = new Set(ordered);
      const bridges = crossNodes.filter((cn) => cn.facets.some((fid) => compSet.has(fid)));
      const domains = ordered
        .map((id) => domainDataMap.get(id))
        .filter((d): d is DomainExclusiveData => Boolean(d));

      connectedClusters.push({ domains, bridges });
    }

    connectedClusters.sort((a, b) => b.domains.length - a.domains.length);
    standalone.sort((a, b) => b.totalCount - a.totalCount);
    return { connectedClusters, standalone };
  }, [graph.facets, crossNodes, domainDataMap]);

  // 桥节点落在所属领域卡片的纵向重心，再沿中线避让排开。
  const updateBridgeLayout = useCallback(() => {
    const next = new Map<string, number>();
    for (const cluster of clusters.connectedClusters) {
      const body = clusterBodyRefs.current.get(clusterKeyOf(cluster));
      if (!body) continue;
      const bodyTop = body.getBoundingClientRect().top;
      const items = cluster.bridges.map((bridge) => {
        const centers: number[] = [];
        for (const facetId of bridge.facets) {
          const el = domainRefs.current.get(facetId);
          if (!el) continue;
          const rect = el.getBoundingClientRect();
          centers.push(rect.top + rect.height / 2 - bodyTop);
        }
        const target = centers.length > 0
          ? centers.reduce((sum, y) => sum + y, 0) / centers.length
          : 0;
        const height = nodeRefs.current.get(bridge.id)?.offsetHeight ?? 40;
        return { id: bridge.id, target, height };
      }).sort((a, b) => a.target - b.target || a.id.localeCompare(b.id));

      let cursor = 0;
      for (const item of items) {
        const top = Math.max(cursor, Math.round(item.target - item.height / 2), 0);
        next.set(item.id, top);
        cursor = top + item.height + 6;
      }
    }
    // 命令式写入 slot top：不经过 React 状态，消灭测量→渲染乒乓
    let changed = false;
    for (const [id, top] of next) {
      const el = slotTopRefs.current.get(id);
      if (el && Math.abs((parseFloat(el.style.top) || 0) - top) >= 1) {
        el.style.top = `${top}px`;
        changed = true;
      }
    }
    if (changed) setBridgeTopsVersion((v) => v + 1);
  }, [clusters.connectedClusters]);

  const normalizedQuery = searchQuery.trim().toLowerCase();

  // 焦点（悬停优先，其次选中）：只读 ref，不驱动渲染；高亮走 class/样式直涂
  const focusRef = useRef<string | null>(null);
  const getFocusId = () => hoverRef.current ?? selectedNodeId;

  // 跨领域「节点→节点」真实连线（非管辖者之间的跨领域边）
  const crossNodeEdges = useMemo(() => {
    return substrate.connections.filter((c) => {
      if (governorIds.has(c.sourceBlockId) || governorIds.has(c.targetBlockId)) return false;
      const srcFacet = nodeById.get(c.sourceBlockId)?.facets[0];
      const dstFacet = nodeById.get(c.targetBlockId)?.facets[0];
      const srcCross = crossIdSet.has(c.sourceBlockId);
      const dstCross = crossIdSet.has(c.targetBlockId);
      return srcFacet !== dstFacet || srcCross || dstCross;
    });
  }, [substrate.connections, governorIds, nodeById, crossIdSet]);

  // 邻接表：交叉块的跨领域同伴（悬停高亮用）
  const peerAdj = useMemo(() => {
    const adj = new Map<string, Set<string>>();
    for (const c of crossNodeEdges) {
      if (!adj.has(c.sourceBlockId)) adj.set(c.sourceBlockId, new Set());
      if (!adj.has(c.targetBlockId)) adj.set(c.targetBlockId, new Set());
      adj.get(c.sourceBlockId)!.add(c.targetBlockId);
      adj.get(c.targetBlockId)!.add(c.sourceBlockId);
    }
    return adj;
  }, [crossNodeEdges]);

  useEffect(() => {
    peerAdjRef.current = peerAdj;
  }, [peerAdj]);

  // 焦点涂装：领域卡/桥节点/同伴芯片/连线 全部 class+样式直涂，不触发渲染
  const paintFocus = useCallback(() => {
    const focusId = hoverRef.current ?? selectedNodeId;
    const hasFocus = focusId != null;
    const focusFacets = hasFocus ? (nodeById.get(focusId!)?.facets ?? []) : [];

    domainRefs.current.forEach((el, id) => {
      const hl = hasFocus && focusFacets.includes(id);
      el.classList.toggle('is-highlighted', hl);
      el.classList.toggle('is-dimmed', hasFocus && !hl);
    });

    nodeRefs.current.forEach((el, id) => {
      if (crossIdSet.has(id)) {
        el.classList.toggle('is-selected', focusId === id);
        el.classList.toggle('is-dimmed', hasFocus && focusId !== id);
        return;
      }
      const peers = hasFocus ? peerAdjRef.current.get(focusId!) : null;
      el.classList.toggle('is-selected', Boolean(peers?.has(id)));
      el.classList.toggle('is-dimmed', hasFocus && !(peers?.has(id) ?? false) && id !== focusId);
    });

    edgeGroupRefs.current.forEach((g, id) => {
      const e = edgesRef.current.find((x) => x.id === id);
      if (!e) return;
      const active = hasFocus && (e.srcId === focusId || (e.kind === 'bridge' && e.dstId === focusId));
      const searchDim = normalizedQuery
        && !(nodeById.get(e.srcId)?.label ?? '').toLowerCase().includes(normalizedQuery)
        && !(e.kind === 'bridge' ? '' : (nodeById.get(e.dstId)?.label ?? '')).toLowerCase().includes(normalizedQuery);
      g.classList.toggle('is-active', active);
      g.classList.toggle('is-dimmed', (hasFocus && !active) || Boolean(searchDim));
    });
  }, [selectedNodeId, crossIdSet, nodeById, normalizedQuery]);

  const handleSelectNode = useCallback(
    (n: GalaxyNode) => {
      setSelectedNodeId(n.id);
      const facetNames = n.facets.map((f) => facetById.get(f)?.label ?? f);
      // openCard 已同时设置全局知识节点；这里不再调用会取消局部选中的方法。
      if (n.nodeId && nodePool[n.nodeId]) {
        openCard(n.nodeId);
        addNotification(`已选中「${n.label}」，右侧解释卡可查看详情`, 'info');
      } else {
        addNotification(`概念「${n.label}」（${facetNames.join(' × ')}）`, 'info');
      }
    },
    [facetById, nodePool, openCard, addNotification],
  );

  // 读取元素相对于 boardRef 的本地布局坐标（不受 3D 透视旋转偏移影响）
  const getLocalRect = useCallback((el: HTMLElement, root: HTMLElement) => {
    let left = 0;
    let top = 0;
    let cur: HTMLElement | null = el;
    while (cur && cur !== root) {
      left += cur.offsetLeft;
      top += cur.offsetTop;
      cur = cur.offsetParent as HTMLElement | null;
    }
    return {
      left,
      top,
      width: el.offsetWidth,
      height: el.offsetHeight,
      right: left + el.offsetWidth,
      bottom: top + el.offsetHeight,
    };
  }, []);

  // 计算节点级连线（概念→概念精确直连 + 跨界桥梁→所属领域连线）
  const recomputeBridges = useCallback(() => {
    const board = boardRef.current;
    if (!board) return;
    const next: BridgeEdge[] = [];

    const connectRects = (
      a: ReturnType<typeof getLocalRect>,
      b: ReturnType<typeof getLocalRect>,
    ) => {
      const aLeft = a.right + 16 < b.left;
      const bLeft = b.right + 16 < a.left;
      if (aLeft || bLeft) {
        const l = aLeft ? a : b;
        const r = aLeft ? b : a;
        const x1 = l.right;
        const y1 = l.top + l.height / 2;
        const x2 = r.left;
        const y2 = r.top + r.height / 2;
        const dx = Math.max(24, Math.abs(x2 - x1) * 0.45);
        return `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
      }
      const topR = a.top <= b.top ? a : b;
      const botR = a.top <= b.top ? b : a;
      const x1 = topR.left + topR.width / 2;
      const y1 = topR.bottom;
      const x2 = botR.left + botR.width / 2;
      const y2 = botR.top;
      const dy = Math.max(18, Math.abs(y2 - y1) * 0.45);
      return `M ${x1} ${y1} C ${x1} ${y1 + dy}, ${x2} ${y2 - dy}, ${x2} ${y2}`;
    };

    // 1) 精确「节点 → 节点」跨领域连线（如 class→类、def→方法、元类→type、类→object）
    // 中性几何：焦点/搜索高亮全部改命令式涂装（paintFocus），几何不依赖交互状态
    for (const c of crossNodeEdges) {
      const elA = nodeRefs.current.get(c.sourceBlockId);
      const elB = nodeRefs.current.get(c.targetBlockId);
      if (!elA || !elB) continue;
      const rA = getLocalRect(elA, board);
      const rB = getLocalRect(elB, board);

      next.push({
        id: `n2n-${c.id}`,
        srcId: c.sourceBlockId,
        dstId: c.targetBlockId,
        d: connectRects(rA, rB),
        color: '#7dd3fc',
        label: c.label,
        active: false,
        dimmed: false,
        kind: 'node',
      });
    }

    // 2) 跨界桥梁 → 所属领域锚点
    for (const cn of crossNodes) {
      const bEl = nodeRefs.current.get(cn.id);
      if (!bEl) continue;
      const br = getLocalRect(bEl, board);

      for (const fid of cn.facets) {
        const dEl = domainRefs.current.get(fid);
        if (!dEl) continue;
        const dr = getLocalRect(dEl, board);
        const color = facetById.get(fid)?.color ?? '#f59e0b';

        const x1 = br.left + br.width / 2;
        const y1 = br.bottom;
        const x2 = dr.left + dr.width / 2;
        const y2 = dr.top - 2;
        const dy = Math.max(18, Math.abs(y2 - y1) * 0.45);
        const d = `M ${x1} ${y1} C ${x1} ${y1 + dy}, ${x2} ${y2 - dy}, ${x2} ${y2}`;

        next.push({
          id: `edge-${cn.id}-${fid}`,
          srcId: cn.id,
          dstId: fid,
          d,
          color,
          active: false,
          dimmed: false,
          kind: 'bridge',
          anchor: { x: x2, y: y2 },
        });
      }
    }
    // 写入 ref；仅当边 id 清单变化才 setState（增删 path 元素），几何只更新 d 属性
    const sig = next.map((e) => e.id).join('|');
    edgesRef.current = next;
    if (sig !== edgeSigRef.current) {
      edgeSigRef.current = sig;
      setBridgeEdges(next);
    } else {
      for (const e of next) {
        const g = edgeGroupRefs.current.get(e.id);
        if (!g) continue;
        const paths = g.querySelectorAll('path');
        if (paths[0]) paths[0].setAttribute('d', e.d);
        if (paths[1]) paths[1].setAttribute('d', e.d);
      }
    }
  }, [crossNodeEdges, crossNodes, facetById, getLocalRect, nodeById, normalizedQuery]);

  useLayoutEffect(() => {
    updateBridgeLayout();
  }, [updateBridgeLayout]);

  useLayoutEffect(() => {
    recomputeBridges();
    paintFocus();
  }, [recomputeBridges, clusters, bridgeTopsVersion, paintFocus]);

  useEffect(() => {
    const board = boardRef.current;
    if (!board) return;
    const onResize = () => {
      requestAnimationFrame(() => {
        updateBridgeLayout();
        recomputeBridges();
      });
    };
    const ro = new ResizeObserver(onResize);
    ro.observe(board);
    window.addEventListener('resize', onResize);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', onResize);
    };
  }, [recomputeBridges, updateBridgeLayout]);

  const toggleFullscreen = useCallback(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    } else if (wrap.requestFullscreen) {
      wrap.requestFullscreen().catch(() => {});
    }
  }, []);

  useEffect(() => {
    paintFocus();
  }, [selectedNodeId, normalizedQuery, paintFocus]);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(document.fullscreenElement === wrapRef.current);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && document.fullscreenElement) {
        document.exitFullscreen().catch(() => {});
      }
    };
    document.addEventListener('fullscreenchange', onFsChange);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      window.removeEventListener('keydown', onKey);
    };
  }, []);

  const totalConcepts = graph.nodes.length - graph.facets.length;

  const renderExclusiveChip = (n: GalaxyNode) => {
    const isMatch = !normalizedQuery || n.label.toLowerCase().includes(normalizedQuery);

    const wideCls = n.label.length > 14 ? ' is-wide-3' : n.label.length > 7 ? ' is-wide-2' : '';

    return (
      <button
        key={n.id}
        type="button"
        data-galaxy-node-id={n.id}
        ref={(el) => {
          if (el) nodeRefs.current.set(n.id, el);
          else nodeRefs.current.delete(n.id);
        }}
        className={`galaxy-chip${wideCls}${!isMatch ? ' is-dimmed' : ''}`}
        onMouseEnter={() => { hoverRef.current = n.id; paintFocus(); }}
        onMouseLeave={() => { hoverRef.current = null; paintFocus(); }}
        onClick={() => handleSelectNode(n)}
      >
        <span className="galaxy-chip-label">{n.label}</span>
      </button>
    );
  };

  const renderBridgeNode = (bn: GalaxyNode) => {
    const isSelected = selectedNodeId === bn.id;
    const isMatch = !normalizedQuery || bn.label.toLowerCase().includes(normalizedQuery);
    return (
      <button
        key={bn.id}
        type="button"
        data-galaxy-node-id={bn.id}
        ref={(el) => {
          if (el) nodeRefs.current.set(bn.id, el);
          else nodeRefs.current.delete(bn.id);
        }}
        className={`galaxy-bridge-node${isSelected ? ' is-selected' : ''}${!isMatch ? ' is-dimmed' : ''}`}
        aria-pressed={isSelected}
        onMouseEnter={() => { hoverRef.current = bn.id; paintFocus(); }}
        onMouseLeave={() => { hoverRef.current = null; paintFocus(); }}
        onClick={() => handleSelectNode(bn)}
      >
        <b>{bn.label}</b>
        <span className="galaxy-bridge-facets">
          {bn.facets.map((fid) => facetById.get(fid)?.label ?? fid).join(' × ')}
        </span>
      </button>
    );
  };

  const getDomainLayoutKind = (data: DomainExclusiveData): 'hub' | 'tree' | 'matrix' | 'orbit' => {
    if (data.exclusiveCount === 0) return 'hub';
    if (data.pillars.length >= 2 || (data.pillars.length === 1 && data.exclusiveCount >= 6)) {
      return 'tree';
    }
    if (data.pillars.length === 0 && data.exclusiveCount >= 16) {
      return 'matrix';
    }
    return 'orbit';
  };

  const renderDomainCard = (data: DomainExclusiveData) => {
    const { facet, pillars, flatItems, exclusiveCount, totalCount } = data;
    const kind = getDomainLayoutKind(data);
    const isLarge = exclusiveCount >= 18;
    const isSymbolMatrix = kind === 'matrix' && facet.label.toLowerCase().includes('token');

    if (kind === 'hub') {
      return (
        <article
          key={facet.id}
          data-galaxy-facet-id={facet.id}
          ref={(el) => {
            if (el) domainRefs.current.set(facet.id, el);
            else domainRefs.current.delete(facet.id);
          }}
          className="galaxy-domain-card is-hub"
          style={{ '--facet-color': facet.color } as React.CSSProperties}
          title={`${facet.label} · 跨界枢纽域（关联 ${totalCount} 个跨界概念）`}
        >
          <span className="galaxy-hub-ring" aria-hidden="true" />
          <span className="galaxy-domain-dot" style={{ background: facet.color }} />
          <b className="galaxy-hub-title">{facet.label}</b>
          <span className="galaxy-hub-badge">+{totalCount}</span>
        </article>
      );
    }

    return (
      <article
        key={facet.id}
        data-galaxy-facet-id={facet.id}
        ref={(el) => {
          if (el) domainRefs.current.set(facet.id, el);
          else domainRefs.current.delete(facet.id);
        }}
        className="galaxy-domain-card"
        style={{ '--facet-color': facet.color } as React.CSSProperties}
      >
        <header className="galaxy-domain-head">
          <span className="galaxy-domain-dot" style={{ background: facet.color }} />
          <b>{facet.label}</b>
          <span className="galaxy-domain-kind-tag">
            {kind === 'tree' ? '树状' : kind === 'matrix' ? '矩阵' : '星轨'}
          </span>
          <span className="galaxy-domain-count" title={`独有 ${exclusiveCount} / 总成员 ${totalCount}`}>
            {exclusiveCount === totalCount ? totalCount : `${exclusiveCount}+${totalCount - exclusiveCount}`}
          </span>
        </header>

        {kind === 'tree' && (
          <div className="galaxy-domain-body is-tree-body">
            {pillars.map(({ pillar, children }) => (
              <div key={pillar.id} className="galaxy-tree-branch">
                <div className="galaxy-tree-stem">
                  {renderExclusiveChip(pillar)}
                </div>
                <div className="galaxy-tree-leaves">
                  {children.map((c) => renderExclusiveChip(c))}
                </div>
              </div>
            ))}

            {flatItems.length > 0 && (
              <div className="galaxy-tree-base">
                {flatItems.map((item) => renderExclusiveChip(item))}
              </div>
            )}
          </div>
        )}

        {kind === 'matrix' && (
          <div className={`galaxy-domain-body is-matrix-body${isSymbolMatrix ? ' is-tokens' : ''}`}>
            {flatItems.map((item) => renderExclusiveChip(item))}
          </div>
        )}

        {kind === 'orbit' && (
          <div className="galaxy-domain-body is-orbit-body">
            <div className="galaxy-orbit-ring">
              {pillars.map(({ pillar, children }) => (
                <div key={pillar.id} className="galaxy-orbit-cluster">
                  {renderExclusiveChip(pillar)}
                  {children.map((c) => renderExclusiveChip(c))}
                </div>
              ))}
              {flatItems.map((item) => renderExclusiveChip(item))}
            </div>
          </div>
        )}
      </article>
    );
  };

  const renderCluster = (cluster: ClusterGroup, index: number) => {
    const { left, right } = splitClusterDomains(cluster);
    const key = clusterKeyOf(cluster);
    const renderStack = (domains: DomainExclusiveData[], side: 'left' | 'right') => (
      <div className={`galaxy-domain-stack is-${side}`}>
        {domains.map((domain) => renderDomainCard(domain))}
      </div>
    );

    return (
      <section
        key={key}
        className="galaxy-cluster-block"
        aria-label={`关联簇 ${index}`}
        data-galaxy-cluster={key}
      >
        <div
          className="galaxy-cluster-body"
          ref={(el) => {
            if (el) clusterBodyRefs.current.set(key, el);
            else clusterBodyRefs.current.delete(key);
          }}
        >
          {renderStack(left, 'left')}
          <div className="galaxy-cluster-bridges is-rail" aria-label="跨界桥">
            {cluster.bridges.map((bridge) => (
              <div
                key={bridge.id}
                className="galaxy-bridge-slot"
                ref={(el) => {
                  if (el) slotTopRefs.current.set(bridge.id, el);
                  else slotTopRefs.current.delete(bridge.id);
                }}
                style={{ top: '0px' }}
              >
                {renderBridgeNode(bridge)}
              </div>
            ))}
          </div>
          {renderStack(right, 'right')}
        </div>
      </section>
    );
  };

  return (
    <div className={`galaxy-wrap${isFullscreen ? ' is-fullscreen' : ''}`} ref={wrapRef}>
      <header className="galaxy-header">
        <div className="galaxy-title">
          <span className="galaxy-title-icon">
            <GitBranch size={14} />
          </span>
          <b>Python 本体 · 唯一节点关系图</b>
          <div className="galaxy-stats">
            <span className="galaxy-stat-pill">领域 {graph.facets.length}</span>
            <span className="galaxy-stat-pill">概念 {totalConcepts}（不重复）</span>
            <span className="galaxy-stat-pill is-amber">跨界桥梁 {crossNodes.length}</span>
          </div>
          <div className="galaxy-legend" aria-label="连线图例">
            <span className="galaxy-legend-item">
              <i className="galaxy-legend-line is-node" />
              概念直连
            </span>
            <span className="galaxy-legend-item">
              <i className="galaxy-legend-line is-bridge" />
              桥接所属领域
            </span>
            <span className="galaxy-legend-hint">悬停节点高亮连接</span>
          </div>
        </div>

        <div className="galaxy-actions">
          <label className="galaxy-search" aria-label="搜索概念">
            <Search size={12} className="galaxy-search-icon" />
            <input
              type="text"
              className="galaxy-search-input"
              placeholder="搜索概念..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
            {searchQuery && (
              <button
                type="button"
                className="galaxy-search-clear"
                onClick={() => setSearchQuery('')}
                title="清除搜索"
              >
                <X size={11} />
              </button>
            )}
          </label>

          <button
            type="button"
            className={`galaxy-btn${is3D ? ' is-on' : ''}`}
            onClick={() => setIs3D((v) => !v)}
            title="切换 3D 立体纵深视角"
          >
            <Box size={13} />
            <span>{is3D ? '3D 立体' : '2D 平面'}</span>
          </button>

          <button
            type="button"
            className="galaxy-btn"
            onClick={toggleFullscreen}
            title="占领全屏 (Esc 退出)"
          >
            {isFullscreen ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
            <span>{isFullscreen ? '退出全屏' : '占领全屏'}</span>
          </button>
        </div>
      </header>

      <main
        className="galaxy-board-scroll"
        onMouseMove={(e) => {
          if (!is3D) return;
          // rAF 节流 + CSS 变量直写：不再为每次鼠标移动重渲染整棵树
          const nx = (e.clientX - (boardRef.current?.getBoundingClientRect().left ?? 0)) / Math.max(1, boardRef.current?.offsetWidth ?? 1) - 0.5;
          const ny = (e.clientY - (boardRef.current?.getBoundingClientRect().top ?? 0)) / Math.max(1, boardRef.current?.offsetHeight ?? 1) - 0.5;
          if (tiltRafRef.current) return;
          tiltRafRef.current = requestAnimationFrame(() => {
            tiltRafRef.current = 0;
            const board = boardRef.current;
            if (!board) return;
            board.style.setProperty('--tilt-rx', `${(7 - ny * 5).toFixed(2)}deg`);
            board.style.setProperty('--tilt-ry', `${(nx * 6).toFixed(2)}deg`);
          });
        }}
        onMouseLeave={() => {
          if (!is3D) return;
          if (tiltRafRef.current) { cancelAnimationFrame(tiltRafRef.current); tiltRafRef.current = 0; }
          boardRef.current?.style.setProperty('--tilt-rx', '7deg');
          boardRef.current?.style.setProperty('--tilt-ry', '0deg');
        }}
      >
        <div className="galaxy-board-clip">
        <div
          className={`galaxy-board${is3D ? ' is-3d' : ''}`}
          ref={boardRef}
        >
          <svg className="galaxy-bridge-svg" aria-hidden="true">
            {bridgeEdges.map((e) => (
              <g
                key={e.id}
                ref={(el) => {
                  if (el) edgeGroupRefs.current.set(e.id, el);
                  else edgeGroupRefs.current.delete(e.id);
                }}
                className={`galaxy-edge is-${e.kind}`}
              >
                <path
                  className="galaxy-edge-halo"
                  d={e.d}
                  fill="none"
                  stroke={e.kind === 'bridge' ? '#fbbf24' : e.color}
                  strokeWidth={e.active ? 9 : e.kind === 'node' ? 5 : 6}
                  strokeOpacity={e.dimmed ? 0 : e.active ? 0.26 : e.kind === 'node' ? 0.13 : 0.15}
                />
                <path
                  className="galaxy-edge-line"
                  d={e.d}
                  fill="none"
                  stroke={e.color}
                  strokeWidth={e.active ? 2.6 : e.kind === 'node' ? 1.8 : 1.6}
                  strokeDasharray={e.kind === 'bridge' ? '6 4' : undefined}
                  strokeOpacity={e.dimmed ? 0.06 : e.active ? 0.98 : e.kind === 'node' ? 0.68 : 0.58}
                />
                {e.anchor && (
                  <circle
                    className="galaxy-edge-anchor"
                    cx={e.anchor.x}
                    cy={e.anchor.y}
                    r={e.active ? 3.4 : 2.2}
                    fill={e.active ? '#fde68a' : e.color}
                    stroke="#0b1120"
                    strokeWidth="1"
                    opacity={e.dimmed ? 0.06 : e.active ? 1 : 0.8}
                  />
                )}
              </g>
            ))}
          </svg>

          <div className="galaxy-clusters">
            {/* 主舞台：最大连通簇铺满左侧，内部领域分居桥轨两侧 */}
            <div className="galaxy-cluster-col is-hero">
              {clusters.connectedClusters.slice(0, 1).map((cluster, idx) => renderCluster(cluster, idx + 1))}
            </div>

            {/* 副舞台：其余连通簇与独立领域纵向归拢，填满右侧留白 */}
            <div className="galaxy-cluster-col is-side">
              {clusters.connectedClusters.slice(1).map((cluster, idx) => renderCluster(cluster, idx + 2))}
              {clusters.standalone.length > 0 && (
                <section className="galaxy-cluster-domains is-standalone" aria-label="独立领域">
                  {clusters.standalone.map((d) => renderDomainCard(d))}
                </section>
              )}
            </div>
          </div>
        </div>
        </div>
      </main>
    </div>
  );
}
