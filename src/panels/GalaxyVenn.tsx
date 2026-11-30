import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { GalaxyFacet, GalaxyGraph, GalaxyNode } from '../knowledge/galaxy';
import { layoutVenn } from '../knowledge/vennLayout';

export interface VennDomainPair {
  a: string;
  b: string;
  count: number;
}

interface ConceptEdge {
  id: string;
  sourceBlockId: string;
  targetBlockId: string;
  kind?: string;
}

interface GalaxyVennProps {
  graph: GalaxyGraph;
  crossIdSet: ReadonlySet<string>;
  nodeEdges: readonly ConceptEdge[];
  domainPairs: readonly VennDomainPair[];
  peerAdj: ReadonlyMap<string, Set<string>>;
  selectedNodeId: string | null;
  normalizedQuery: string;
  facetById: ReadonlyMap<string, GalaxyFacet>;
  nodeById: ReadonlyMap<string, GalaxyNode>;
  onSelect: (node: GalaxyNode) => void;
}

interface EdgeGroup {
  el: SVGGElement;
  src: string;
  dst: string;
  kind: 'node' | 'pair' | 'member';
}

interface VennEdge {
  id: string;
  d: string;
  kind: 'node' | 'pair' | 'member';
  src: string;
  dst: string;
  intra: boolean;
}

interface View {
  scale: number;
  x: number;
  y: number;
  user: boolean;
}

function curvePath(
  a: { x: number; y: number },
  b: { x: number; y: number },
  bend = 0.1,
): string {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  const amount = Math.min(28, len * bend);
  const mx = (a.x + b.x) / 2 - (dy / len) * amount;
  const my = (a.y + b.y) / 2 + (dx / len) * amount;
  return `M ${a.x.toFixed(1)} ${a.y.toFixed(1)} Q ${mx.toFixed(1)} ${my.toFixed(1)} ${b.x.toFixed(1)} ${b.y.toFixed(1)}`;
}

/** 伪随机但确定性：同一条数据每次渲染 z 高度一致（刷新后不跳变）。 */
function jitter(seed: string, amp: number): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (((h >>> 0) % 1000) / 1000 - 0.5) * 2 * amp;
}

/**
 * 空间韦恩图：领域是半透明集合圆，概念是圆内标签，交集里放跨界概念。
 *
 * 布局是纯函数（vennLayout），这里只做三件事：
 * 1. 把世界坐标渲染成 SVG 圆 + 绝对定位标签；
 * 2. 滚轮缩放 / 拖拽平移，用语义缩放控制「点 → 桥标签 → 全标签」；
 * 3. 悬停/搜索时命令式涂装，不触发 800 个节点的 React 重渲染。
 */
export default function GalaxyVenn({
  graph,
  crossIdSet,
  nodeEdges,
  domainPairs,
  peerAdj,
  selectedNodeId,
  normalizedQuery,
  facetById,
  nodeById,
  onSelect,
}: GalaxyVennProps) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const worldRef = useRef<HTMLDivElement>(null);
  const zoomLabelRef = useRef<HTMLSpanElement>(null);
  const nodeRefs = useRef(new Map<string, HTMLButtonElement>());
  const circleRefs = useRef(new Map<string, SVGCircleElement>());
  const labelRefs = useRef(new Map<string, HTMLDivElement>());
  const edgeRefs = useRef(new Map<string, EdgeGroup>());
  const hoverNodeRef = useRef<string | null>(null);
  const hoverDomainRef = useRef<string | null>(null);
  const viewRef = useRef<View>({ scale: 1, x: 0, y: 0, user: false });
  const dragRef = useRef<{ px: number; py: number; ox: number; oy: number } | null>(null);
  const [is3D, setIs3D] = useState(true);
  const tiltRafRef = useRef(0);

  const governorIds = useMemo(() => new Set(graph.facets.map((facet) => facet.id)), [graph.facets]);

  const layout = useMemo(() => {
    const domains = graph.facets.map((facet) => ({
      id: facet.id,
      label: facet.label,
      color: facet.color,
      count: facet.members.filter((id) => !governorIds.has(id) && !crossIdSet.has(id)).length,
    }));
    const nodes = graph.nodes
      .filter((node) => !governorIds.has(node.id))
      .map((node) => ({ id: node.id, label: node.label, facets: node.facets }));
    return layoutVenn(domains, domainPairs, nodes);
  }, [graph, governorIds, crossIdSet, domainPairs]);

  const domainById = useMemo(
    () => new Map(layout.domains.map((domain) => [domain.id, domain])),
    [layout.domains],
  );

  // 3D 深度：领域按半径分近/中/远三层，点悬浮在各自圆心±22px 的 z 高度。
  const depth = useMemo(() => {
    const maxR = Math.max(...layout.domains.map((d) => d.r), 1);
    const domainZ = new Map(layout.domains.map((d) => {
      const t = d.r / maxR; // 0..1
      return [d.id, Math.round(-60 + t * 90)]; // 小圆远(-60) → 大圆近(+30)
    }));
    const nodeZ = new Map(layout.nodes.map((node) => {
      const base = node.bridge ? 40 : (domainZ.get(node.facets[0]) ?? 0);
      return [node.id, Math.round(base + jitter(node.id, 22))];
    }));
    return { domainZ, nodeZ };
  }, [layout]);

  // 鼠标视差：rAF 节流，直接写 CSS 变量，不重渲染 800 个节点。
  const handleTilt = useCallback((event: React.MouseEvent<HTMLDivElement>) => {
    if (!is3D) return;
    const el = event.currentTarget;
    const nx = event.clientX / Math.max(1, el.offsetWidth ?? window.innerWidth) - 0.5;
    const ny = event.clientY / Math.max(1, el.offsetHeight ?? window.innerHeight) - 0.5;
    if (tiltRafRef.current) return;
    tiltRafRef.current = requestAnimationFrame(() => {
      tiltRafRef.current = 0;
      el.style.setProperty('--venn-rx', `${(9 - ny * 9).toFixed(2)}deg`);
      el.style.setProperty('--venn-ry', `${(nx * 11).toFixed(2)}deg`);
    });
  }, [is3D]);

  const resetTilt = useCallback(() => {
    if (tiltRafRef.current) { cancelAnimationFrame(tiltRafRef.current); tiltRafRef.current = 0; }
    const el = viewportRef.current;
    if (!el) return;
    el.style.setProperty('--venn-rx', '9deg');
    el.style.setProperty('--venn-ry', '0deg');
  }, []);

  const domainRelations = useMemo(() => {
    const map = new Map<string, Array<{ label: string; count: number }>>();
    for (const pair of domainPairs) {
      const a = domainById.get(pair.a);
      const b = domainById.get(pair.b);
      if (!a || !b) continue;
      const listA = map.get(pair.a) ?? [];
      listA.push({ label: b.label, count: pair.count });
      map.set(pair.a, listA);
      const listB = map.get(pair.b) ?? [];
      listB.push({ label: a.label, count: pair.count });
      map.set(pair.b, listB);
    }
    for (const list of map.values()) list.sort((x, y) => y.count - x.count);
    return map;
  }, [domainPairs, domainById]);

  const edges = useMemo<VennEdge[]>(() => {
    const nodePos = new Map(layout.nodes.map((node) => [node.id, node]));
    const domainPos = new Map(layout.domains.map((domain) => [domain.id, domain]));
    const out: VennEdge[] = [];
    for (const edge of nodeEdges) {
      const a = nodePos.get(edge.sourceBlockId);
      const b = nodePos.get(edge.targetBlockId);
      if (!a || !b) continue;
      const srcFacet = nodeById.get(edge.sourceBlockId)?.facets[0];
      const dstFacet = nodeById.get(edge.targetBlockId)?.facets[0];
      out.push({
        id: `n-${edge.id}`,
        d: curvePath(a, b, 0.09),
        kind: 'node',
        src: edge.sourceBlockId,
        dst: edge.targetBlockId,
        intra: Boolean(srcFacet && dstFacet && srcFacet === dstFacet),
      });
    }
    for (const pair of domainPairs) {
      const a = domainPos.get(pair.a);
      const b = domainPos.get(pair.b);
      if (!a || !b) continue;
      out.push({
        id: `p-${pair.a}-${pair.b}`,
        d: `M ${a.x.toFixed(1)} ${a.y.toFixed(1)} L ${b.x.toFixed(1)} ${b.y.toFixed(1)}`,
        kind: 'pair',
        src: pair.a,
        dst: pair.b,
        intra: false,
      });
    }
    for (const node of layout.nodes) {
      if (!node.bridge) continue;
      for (const facetId of node.facets) {
        const domain = domainPos.get(facetId);
        if (!domain) continue;
        out.push({
          id: `m-${node.id}-${facetId}`,
          d: `M ${node.x.toFixed(1)} ${node.y.toFixed(1)} L ${domain.x.toFixed(1)} ${domain.y.toFixed(1)}`,
          kind: 'member',
          src: node.id,
          dst: facetId,
          intra: false,
        });
      }
    }
    return out;
  }, [layout, nodeEdges, domainPairs, nodeById]);

  const paintFocus = useCallback(() => {
    const focusId = hoverNodeRef.current ?? selectedNodeId;
    const domainFocus = focusId ? null : hoverDomainRef.current;
    const hasFocus = Boolean(focusId || domainFocus);
    const searching = Boolean(normalizedQuery);
    const focusFacets = new Set(focusId ? nodeById.get(focusId)?.facets ?? [] : []);
    const peers = focusId ? peerAdj.get(focusId) : undefined;

    nodeRefs.current.forEach((el, id) => {
      const node = nodeById.get(id);
      const label = (node?.label ?? '').toLowerCase();
      const searchDim = searching && !label.includes(normalizedQuery);
      let active = false;
      if (focusId) active = id === focusId || Boolean(peers?.has(id));
      else if (domainFocus) active = Boolean(node?.facets.includes(domainFocus));
      el.classList.toggle('is-focus', active);
      el.classList.toggle('is-dimmed', searchDim || (!searching && hasFocus && !active));
    });

    circleRefs.current.forEach((el, id) => {
      const active = focusId ? focusFacets.has(id) : domainFocus === id;
      el.classList.toggle('is-focus', active);
      el.classList.toggle('is-dimmed', !searching && hasFocus && !active);
    });

    labelRefs.current.forEach((el, id) => {
      const active = focusId ? focusFacets.has(id) : domainFocus === id;
      el.classList.toggle('is-focus', active);
      el.classList.toggle('is-dimmed', !searching && hasFocus && !active);
    });

    edgeRefs.current.forEach((edge) => {
      let active = false;
      if (focusId) {
        active = edge.src === focusId || edge.dst === focusId
          || (edge.kind === 'pair' && focusFacets.has(edge.src) && focusFacets.has(edge.dst));
      } else if (domainFocus) {
        active = (edge.kind === 'pair' && (edge.src === domainFocus || edge.dst === domainFocus))
          || (edge.kind === 'member' && edge.dst === domainFocus)
          || (edge.kind === 'node'
            && Boolean(nodeById.get(edge.src)?.facets.includes(domainFocus)
              || nodeById.get(edge.dst)?.facets.includes(domainFocus)));
      }
      const srcLabel = (nodeById.get(edge.src)?.label ?? facetById.get(edge.src)?.label ?? '').toLowerCase();
      const dstLabel = (nodeById.get(edge.dst)?.label ?? facetById.get(edge.dst)?.label ?? '').toLowerCase();
      const searchDim = searching && !srcLabel.includes(normalizedQuery) && !dstLabel.includes(normalizedQuery);
      edge.el.classList.toggle('is-active', active);
      edge.el.classList.toggle('is-dimmed', (!searching && hasFocus && !active) || searchDim);
    });
  }, [selectedNodeId, nodeById, peerAdj, normalizedQuery, facetById]);

  const declutterLabels = useCallback(() => {
    const entries = [...labelRefs.current.entries()]
      .map(([id, el]) => ({
        id,
        el,
        rect: el.getBoundingClientRect(),
        count: domainById.get(id)?.count ?? 0,
      }))
      .sort((a, b) => b.count - a.count);
    const kept: DOMRect[] = [];
    for (const entry of entries) {
      const overlap = kept.some((rect) => entry.rect.left < rect.right
        && entry.rect.right > rect.left
        && entry.rect.top < rect.bottom
        && entry.rect.bottom > rect.top);
      entry.el.classList.toggle('is-hidden', overlap);
      if (!overlap) kept.push(entry.rect);
    }
  }, [domainById]);

  const applyView = useCallback(() => {
    const world = worldRef.current;
    if (!world) return;
    const { scale, x, y } = viewRef.current;
    world.style.transform = `translate3d(${x}px, ${y}px, 0) scale(${scale})`;
    world.style.setProperty('--venn-inv', (1 / scale).toFixed(4));
    const dot = scale < 0.8;
    const bridgeLabels = !dot && scale < 1.1;
    world.classList.toggle('is-dot', dot);
    world.classList.toggle('is-bridge-labels', bridgeLabels);
    world.classList.toggle('is-labels', !dot && !bridgeLabels);
    if (zoomLabelRef.current) zoomLabelRef.current.textContent = `${Math.round(scale * 100)}%`;
    declutterLabels();
  }, [declutterLabels]);

  const fit = useCallback(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const scale = Math.min(
      viewport.clientWidth / Math.max(1, layout.width),
      viewport.clientHeight / Math.max(1, layout.height),
    ) * 0.94;
    viewRef.current = {
      scale,
      x: (viewport.clientWidth - layout.width * scale) / 2,
      y: (viewport.clientHeight - layout.height * scale) / 2,
      user: false,
    };
    applyView();
  }, [layout.width, layout.height, applyView]);

  useLayoutEffect(() => {
    fit();
  }, [fit]);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const observer = new ResizeObserver(() => {
      if (viewRef.current.user) applyView();
      else fit();
    });
    observer.observe(viewport);
    return () => observer.disconnect();
  }, [fit, applyView]);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = viewport.getBoundingClientRect();
      const cx = event.clientX - rect.left;
      const cy = event.clientY - rect.top;
      const view = viewRef.current;
      const nextScale = Math.min(3.2, Math.max(0.16, view.scale * Math.exp(-event.deltaY * 0.0012)));
      const ratio = nextScale / view.scale;
      view.x = cx - (cx - view.x) * ratio;
      view.y = cy - (cy - view.y) * ratio;
      view.scale = nextScale;
      view.user = true;
      applyView();
    };
    viewport.addEventListener('wheel', onWheel, { passive: false });
    return () => viewport.removeEventListener('wheel', onWheel);
  }, [applyView]);

  const zoomBy = useCallback((factor: number) => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const cx = viewport.clientWidth / 2;
    const cy = viewport.clientHeight / 2;
    const view = viewRef.current;
    const nextScale = Math.min(3.2, Math.max(0.16, view.scale * factor));
    const ratio = nextScale / view.scale;
    view.x = cx - (cx - view.x) * ratio;
    view.y = cy - (cy - view.y) * ratio;
    view.scale = nextScale;
    view.user = true;
    applyView();
  }, [applyView]);

  useEffect(() => {
    paintFocus();
  }, [paintFocus, layout]);

  const handlePointerDown = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement;
    if (target.closest('.galaxy-venn-node, .galaxy-venn-domain-label, .galaxy-venn-controls')) return;
    dragRef.current = {
      px: event.clientX,
      py: event.clientY,
      ox: viewRef.current.x,
      oy: viewRef.current.y,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    event.currentTarget.classList.add('is-dragging');
  }, []);

  const handlePointerMove = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    viewRef.current.x = drag.ox + event.clientX - drag.px;
    viewRef.current.y = drag.oy + event.clientY - drag.py;
    viewRef.current.user = true;
    applyView();
  }, [applyView]);

  const handlePointerUp = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return;
    dragRef.current = null;
    event.currentTarget.classList.remove('is-dragging');
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }, []);

  const renderEdge = (edge: VennEdge) => (
    <g
      key={edge.id}
      className={`galaxy-venn-edge is-${edge.kind}${edge.intra ? ' is-intra' : ''}`}
      ref={(el) => {
        if (el) edgeRefs.current.set(edge.id, { el, src: edge.src, dst: edge.dst, kind: edge.kind });
        else edgeRefs.current.delete(edge.id);
      }}
    >
      <path d={edge.d} />
    </g>
  );

  return (
    <div
      className={`galaxy-venn${is3D ? ' is-3d' : ''}`}
      ref={viewportRef}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onMouseMove={handleTilt}
      onMouseLeave={resetTilt}
      aria-label="空间韦恩图"
    >
      <div
        className="galaxy-venn-world"
        ref={worldRef}
        style={{ width: `${layout.width}px`, height: `${layout.height}px` }}
      >
        <div className="galaxy-venn-stage">
        {/* 远景星层：负 z 后退，随鼠标视差产生纵深 */}
        <div className="galaxy-venn-stars" aria-hidden="true">
          {Array.from({ length: 90 }, (_, i) => (
            <span
              key={i}
              className="galaxy-venn-star"
              style={{
                left: `${(jitter(`star-x-${i}`, 0.5) + 0.5) * 100}%`,
                top: `${(jitter(`star-y-${i}`, 0.5) + 0.5) * 100}%`,
                transform: `translateZ(${Math.round(-180 + (i % 3) * 55)}px)`,
                animationDelay: `${(i % 7) * 0.7}s`,
                opacity: 0.25 + ((i * 37) % 50) / 100,
              }}
            />
          ))}
        </div>
        <svg
          className="galaxy-venn-svg"
          viewBox={`0 0 ${layout.width} ${layout.height}`}
          width={layout.width}
          height={layout.height}
          aria-hidden="true"
        >
          <g className="galaxy-venn-pairs">
            {edges.filter((edge) => edge.kind === 'pair').map(renderEdge)}
          </g>
          <g className="galaxy-venn-circles">
            {layout.domains.map((domain) => (
              <circle
                key={domain.id}
                className="galaxy-venn-circle"
                cx={domain.x}
                cy={domain.y}
                r={domain.r}
                style={{
                  fill: domain.color,
                  stroke: domain.color,
                  transform: `translateZ(${depth.domainZ.get(domain.id) ?? 0}px)`,
                  '--depth': ((depth.domainZ.get(domain.id) ?? 0) / 60).toFixed(2),
                } as React.CSSProperties}
                vectorEffect="non-scaling-stroke"
                ref={(el) => {
                  if (el) circleRefs.current.set(domain.id, el);
                  else circleRefs.current.delete(domain.id);
                }}
              >
                <title>{`${domain.label} · ${domain.count} 个专属概念`}</title>
              </circle>
            ))}
          </g>
          <g className="galaxy-venn-concept-edges">
            {edges.filter((edge) => edge.kind === 'node').map(renderEdge)}
          </g>
          <g className="galaxy-venn-members">
            {edges.filter((edge) => edge.kind === 'member').map(renderEdge)}
          </g>
        </svg>

        {layout.domains.map((domain) => {
          const relations = domainRelations.get(domain.id) ?? [];
          const title = [
            `${domain.label} · 专属 ${domain.count} 个概念`,
            relations.length > 0
              ? `关联领域：${relations.slice(0, 10).map((relation) => `${relation.label}(${relation.count})`).join(' · ')}${relations.length > 10 ? ' …' : ''}`
              : '关联领域：无',
          ].join('\n');
          return (
            <div
              key={domain.id}
              className="galaxy-venn-domain-label"
              style={{ left: `${domain.x}px`, top: `${domain.y - domain.r + 14}px`, color: domain.color }}
              title={title}
              ref={(el) => {
                if (el) labelRefs.current.set(domain.id, el);
                else labelRefs.current.delete(domain.id);
              }}
              onMouseEnter={() => { hoverDomainRef.current = domain.id; paintFocus(); }}
              onMouseLeave={() => { hoverDomainRef.current = null; paintFocus(); }}
            >
              <span className="galaxy-venn-domain-name">{domain.label}</span>
              <span className="galaxy-venn-domain-count">{domain.count}</span>
            </div>
          );
        })}

        {layout.nodes.map((node) => {
          const data = nodeById.get(node.id);
          const color = node.bridge
            ? '#fbbf24'
            : (facetById.get(node.facets[0])?.color ?? data?.color ?? '#7dd3fc');
          const facetNames = node.facets.map((id) => facetById.get(id)?.label ?? id).join(' × ');
          const related = peerAdj.get(node.id)?.size ?? 0;
          const z = depth.nodeZ.get(node.id) ?? 0;
          return (
            <button
              key={node.id}
              type="button"
              className={`galaxy-venn-node${node.bridge ? ' is-bridge' : ''}`}
              style={{
                left: `${node.x - node.w / 2}px`,
                top: `${node.y - node.h / 2}px`,
                width: `${node.w}px`,
                height: `${node.h}px`,
                transform: `translateZ(${z}px)`,
                color,
                '--node-color': color,
              } as React.CSSProperties}
              title={[
                node.label,
                node.bridge ? `跨界：${facetNames}` : facetNames,
                related > 0 ? `${related} 条概念关系` : '',
              ].filter(Boolean).join('\n')}
              ref={(el) => {
                if (el) nodeRefs.current.set(node.id, el);
                else nodeRefs.current.delete(node.id);
              }}
              onPointerDown={(event) => event.stopPropagation()}
              onMouseEnter={() => { hoverNodeRef.current = node.id; paintFocus(); }}
              onMouseLeave={() => { hoverNodeRef.current = null; paintFocus(); }}
              onClick={() => { if (data) onSelect(data); }}
            >
              <span className="galaxy-venn-dot" />
              <span className="galaxy-venn-label">{node.label}</span>
            </button>
          );
        })}
        </div>
      </div>

      <div className="galaxy-venn-hint">滚轮缩放 · 拖拽平移 · 移动鼠标看视差 · 悬停点亮关系</div>
      <div className="galaxy-venn-controls">
        <button
          type="button"
          className={is3D ? 'is-on' : ''}
          onClick={() => { setIs3D((v) => !v); if (is3D) resetTilt(); }}
          title={is3D ? '切换为平面视角' : '切换为立体视角（领域分层悬浮）'}
        >
          {is3D ? '立体' : '平面'}
        </button>
        <button type="button" onClick={() => zoomBy(1.25)} title="放大">＋</button>
        <button type="button" onClick={() => zoomBy(0.8)} title="缩小">−</button>
        <button type="button" onClick={fit} title="适应画布">适应</button>
        <span className="galaxy-venn-zoom" ref={zoomLabelRef}>100%</span>
      </div>
    </div>
  );
}
