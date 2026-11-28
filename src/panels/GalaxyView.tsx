import { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import { Sparkles, Orbit, CircleDot } from 'lucide-react';
import { useGraphStore } from '../store/useGraph';
import {
  allVennLayout,
  buildGalaxyGraph,
  type GalaxyNode,
} from '../knowledge/galaxy';
import { loadConceptBlocks } from '../knowledge/conceptBlocksPersistence';
import {
  PYTHON_CORE_ONTOLOGY_BLOCKS,
  PYTHON_CORE_ONTOLOGY_CONNECTIONS,
} from './pythonOntologyData';

/**
 * 星系视图：分面 = 引力源，多面块被同时拉扯 → 交叉天然悬在星系之间。
 * 两种模式：力导向（物理自组织）与全量韦恩（所有面成圆、所有概念按隶属落位）。
 * 节点不是积木卡——是星体：圆的大小 = 连接度，颜色 = 主面，琥珀环 = 交叉块。
 */

const WORLD_W = 1560;
const WORLD_H = 1100;
const MIN_DIST = 34;

interface SimNode {
  id: string;
  label: string;
  nodeId?: string;
  color: string;
  facets: string[];
  degree: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
}

export default function GalaxyView() {
  const nodePool = useGraphStore((s) => s.nodePool);
  const addNotification = useGraphStore((s) => s.addNotification);
  const setSelectedNodeOnly = useGraphStore((s) => s.setSelectedNodeOnly);
  const openCard = useGraphStore((s) => s.openCard);

  const [mode, setMode] = useState<'galaxy' | 'venn'>('galaxy');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  // 底册 = 积木画布真源（data/concept-blocks.json，含全部治理边）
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

  // ── 力导向模拟（rAF 直改 transform，不走 React 状态）────────────────
  const worldRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const nodesRef = useRef<SimNode[]>([]);
  const nodeElsRef = useRef(new Map<string, HTMLDivElement>());
  const rafRef = useRef(0);
  const setNodeEl = useCallback((id: string, el: HTMLDivElement | null) => {
    if (el) nodeElsRef.current.set(id, el);
    else nodeElsRef.current.delete(id);
  }, []);

  useEffect(() => {
    if (mode !== 'galaxy') return;
    const cx = WORLD_W / 2;
    const cy = WORLD_H / 2;
    const R = Math.min(WORLD_W, WORLD_H) * 0.36;
    const anchors = new Map<string, { x: number; y: number }>();
    graph.facets.forEach((f, i) => {
      const angle = (i / graph.facets.length) * Math.PI * 2 - Math.PI / 2;
      anchors.set(f.id, { x: cx + R * Math.cos(angle), y: cy + R * Math.sin(angle) });
    });
    nodesRef.current = graph.nodes.map((n, i) => {
      const anchorList = n.facets
        .map((f) => anchors.get(f))
        .filter((p): p is { x: number; y: number } => Boolean(p));
      const ax = anchorList.reduce((acc, p) => acc + p.x, 0) / Math.max(1, anchorList.length);
      const ay = anchorList.reduce((acc, p) => acc + p.y, 0) / Math.max(1, anchorList.length);
      const jitter = ((i * 97) % 60) - 30;
      return {
        id: n.id, label: n.label, nodeId: n.nodeId, color: n.color,
        facets: n.facets, degree: n.degree,
        x: ax + jitter, y: ay + ((i * 53) % 48) - 24,
        vx: 0, vy: 0,
      };
    });
    const tick = () => {
      const nodes = nodesRef.current;
      for (const n of nodes) {
        for (const f of n.facets) {
          const a = anchors.get(f);
          if (!a) continue;
          n.vx += (a.x - n.x) * 0.0035;
          n.vy += (a.y - n.y) * 0.0035;
        }
        n.vx += (cx - n.x) * 0.0006;
        n.vy += (cy - n.y) * 0.0006;
        n.vx *= 0.86;
        n.vy *= 0.86;
      }
      for (let i = 0; i < nodes.length; i += 1) {
        for (let j = i + 1; j < nodes.length; j += 1) {
          const a = nodes[i];
          const b = nodes[j];
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const d2 = dx * dx + dy * dy;
          if (d2 > 120 * 120 || d2 === 0) continue;
          const d = Math.sqrt(d2) || 1;
          const push = ((MIN_DIST * 2.2) / d) * 0.4;
          const fx = (dx / d) * push;
          const fy = (dy / d) * push;
          a.vx -= fx;
          a.vy -= fy;
          b.vx += fx;
          b.vy += fy;
        }
      }
      for (const n of nodes) {
        n.x += n.vx;
        n.y += n.vy;
        n.x = Math.max(30, Math.min(WORLD_W - 30, n.x));
        n.y = Math.max(26, Math.min(WORLD_H - 30, n.y));
        const el = nodeElsRef.current.get(n.id);
        if (el) el.style.transform = `translate(${n.x}px, ${n.y}px)`;
      }
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafRef.current);
  }, [graph, mode]);

  // ── 视口适配 ────────────────────────────────────────────────────────
  const fitGalaxy = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const scale = Math.min(
      (canvas.clientWidth - 24) / WORLD_W,
      (canvas.clientHeight - 24) / WORLD_H,
      1.3,
    );
    const s = Math.max(0.3, scale);
    if (worldRef.current) {
      worldRef.current.style.transform = `translate(${(canvas.clientWidth - WORLD_W * s) / 2}px, ${(canvas.clientHeight - WORLD_H * s) / 2}px) scale(${s})`;
    }
  }, []);
  useEffect(() => {
    fitGalaxy();
  }, [mode, fitGalaxy]);

  // ── 全量韦恩布局 ────────────────────────────────────────────────────
  const vennLayout = useMemo(() => {
    if (mode !== 'venn') return null;
    return allVennLayout(graph, 1560);
  }, [mode, graph]);

  // ── 交互 ────────────────────────────────────────────────────────────
  const onNodeClick = useCallback(
    (n: GalaxyNode) => {
      setSelectedId(n.id);
      if (n.nodeId && nodePool[n.nodeId]) {
        setSelectedNodeOnly(n.nodeId);
        openCard(n.nodeId);
        addNotification(`已选中「${n.label}」，右侧解释卡可查看详情`, 'info');
      } else {
        addNotification(`概念「${n.label}」`, 'info');
      }
    },
    [nodePool, setSelectedNodeOnly, openCard, addNotification],
  );

  const renderStar = (n: GalaxyNode, x?: number, y?: number, keySuffix = '') => {
    const r = 7 + Math.min(10, n.degree * 0.7);
    const isCross = n.facets.length >= 2;
    const isSelected = selectedId === n.id;
    return (
      <div
        key={`${n.id}${keySuffix}`}
        ref={mode === 'galaxy' ? (el) => setNodeEl(n.id, el) : undefined}
        className={`galaxy-star${isCross ? ' is-cross' : ''}${isSelected ? ' is-selected' : ''}`}
        style={x != null && y != null ? { transform: `translate(${x}px, ${y}px)` } : undefined}
        onClick={() => onNodeClick(n)}
        title={`${n.label} · ${n.facets.map((f) => facetById.get(f)?.label ?? f).join(' + ')}`}
      >
        <span className="galaxy-star-body" style={{ width: r * 2, height: r * 2, background: n.color }} />
        <span className="galaxy-star-label">{n.label}</span>
      </div>
    );
  };

  const crossCount = graph.nodes.filter((n) => n.facets.length >= 2).length;

  return (
    <div className="galaxy-wrap">
      <div className="galaxy-header">
        <div className="galaxy-title">
          <Sparkles size={15} />
          <b>星系 · Python 本体</b>
          <span className="galaxy-title-note">
            {mode === 'venn'
              ? `面 ${graph.facets.length} · 概念 ${graph.nodes.length} · 交叉 ${crossCount} —— 所有概念、所有领域，一个不漏`
              : '面 = 引力源 · 交叉块被多向引力拉扯，悬在星系之间'}
          </span>
        </div>
        <div className="galaxy-actions">
          <button
            className={`galaxy-btn${mode === 'galaxy' ? ' is-on' : ''}`}
            onClick={() => setMode('galaxy')}
          >
            <Orbit size={13} /> 力导向
          </button>
          <button
            className={`galaxy-btn${mode === 'venn' ? ' is-on' : ''}`}
            onClick={() => setMode('venn')}
          >
            <CircleDot size={13} /> 全量韦恩
          </button>
        </div>
      </div>

      <div className="galaxy-canvas" ref={canvasRef}>
        <div className="galaxy-world" ref={worldRef} style={{ width: WORLD_W, height: WORLD_H }}>
          {mode === 'venn' && vennLayout ? (
            <>
              <svg className="galaxy-venn-svg" width={vennLayout.width} height={vennLayout.height}>
                {vennLayout.lines.map((l, i) => (
                  <line key={`l-${i}`} x1={l.from.x} y1={l.from.y} x2={l.to.x} y2={l.to.y}
                    stroke={l.color} strokeOpacity={0.13} strokeWidth={1} />
                ))}
                {vennLayout.circles.map((c) => (
                  <circle key={c.facetId} cx={c.x} cy={c.y} r={c.r}
                    fill={c.color} fillOpacity={0.08}
                    stroke={c.color} strokeOpacity={0.5} strokeWidth={1.4} />
                ))}
                {vennLayout.circles.map((c) => (
                  <text key={`t-${c.facetId}`} x={c.x} y={c.y - c.r + 22} textAnchor="middle"
                    fill={c.color} fontSize={13} fontWeight={700}>
                    {c.label} · {c.members}
                  </text>
                ))}
              </svg>
              {graph.nodes.map((n) => {
                const pos = vennLayout.nodePositions.get(n.id);
                if (!pos) return null;
                return renderStar(n, pos.x, pos.y, '-venn');
              })}
            </>
          ) : mode === 'galaxy' ? (
            graph.nodes.map((n) => renderStar(n))
          ) : null}
        </div>
      </div>
    </div>
  );
}
