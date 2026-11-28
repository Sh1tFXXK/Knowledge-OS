import { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import { Sparkles, Orbit, CircleDot, X } from 'lucide-react';
import { useGraphStore } from '../store/useGraph';
import {
  buildGalaxyGraph,
  vennDistance,
  vennRadius,
  vennRegions,
  regionSpots,
  type GalaxyNode,
} from '../knowledge/galaxy';
import { loadConceptBlocks } from '../knowledge/conceptBlocksPersistence';
import {
  PYTHON_CORE_ONTOLOGY_BLOCKS,
  PYTHON_CORE_ONTOLOGY_CONNECTIONS,
} from './pythonOntologyData';

/**
 * 星系视图：分面 = 引力源，多面块被同时拉扯 → 交叉天然悬在星系之间。
 * 两种模式：力导向（全量自组织）与韦恩对焦（任选两面看三区）。
 * 节点不是积木卡——是星体：圆的大小 = 连接度，颜色 = 主面。
 */

const WORLD_W = 1500;
const WORLD_H = 1000;
const MIN_DIST = 34; // 星体最小间距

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
  const [vennA, setVennA] = useState('cat_keywords');
  const [vennB, setVennB] = useState('cat_functions_scope');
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
  const nodeById = useMemo(() => new Map(graph.nodes.map((n) => [n.id, n])), [graph]);

  // ── 力导向模拟（rAF 直改 transform，不走 React 状态）────────────────
  const worldRef = useRef<HTMLDivElement>(null);
  const nodesRef = useRef<SimNode[]>([]);
  const nodeElsRef = useRef(new Map<string, HTMLDivElement>());
  const rafRef = useRef(0);
  const setNodeEl = useCallback((id: string, el: HTMLDivElement | null) => {
    if (el) nodeElsRef.current.set(id, el);
    else nodeElsRef.current.delete(id);
  }, []);

  useEffect(() => {
    if (mode !== 'galaxy') return;
    // 初始：面锚点均布在大圆上，成员撒在锚点附近
    const anchors = new Map<string, { x: number; y: number }>();
    const cx = WORLD_W / 2;
    const cy = WORLD_H / 2;
    const R = Math.min(WORLD_W, WORLD_H) * 0.36;
    graph.facets.forEach((f, i) => {
      const angle = (i / graph.facets.length) * Math.PI * 2 - Math.PI / 2;
      anchors.set(f.id, { x: cx + R * Math.cos(angle), y: cy + R * Math.sin(angle) });
    });
    nodesRef.current = graph.nodes.map((n, i) => {
      const anchorList = n.facets.map((f) => anchors.get(f)).filter(Boolean) as Array<{ x: number; y: number }>;
      const ax = anchorList.reduce((acc, p) => acc + p.x, 0) / Math.max(1, anchorList.length);
      const ay = anchorList.reduce((acc, p) => acc + p.y, 0) / Math.max(1, anchorList.length);
      const jitter = ((i * 97) % 60) - 30; // 确定性抖动
      return {
        id: n.id, label: n.label, nodeId: n.nodeId, color: n.color,
        facets: n.facets, degree: n.degree,
        x: ax + jitter, y: ay + ((i * 53) % 48) - 24,
        vx: 0, vy: 0,
      };
    });
    const anchorEntries = [...anchors.entries()];
    const tick = () => {
      const nodes = nodesRef.current;
      // 1) 面引力：节点被它所属的每个面锚点拉扯（多面 = 多向合力 → 悬在星系之间）
      for (const n of nodes) {
        for (const f of n.facets) {
          const a = anchors.get(f);
          if (!a) continue;
          n.vx += (a.x - n.x) * 0.0035;
          n.vy += (a.y - n.y) * 0.0035;
        }
        // 2) 中心重力（防飞散）
        n.vx += (cx - n.x) * 0.0006;
        n.vy += (cy - n.y) * 0.0006;
        // 3) 速度阻尼
        n.vx *= 0.86;
        n.vy *= 0.86;
      }
      // 4) 星体排斥（O(n²)，237² 可接受）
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
      // 5) 积分 + 世界边界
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

  // ── 韦恩对焦 ────────────────────────────────────────────────────────
  const venn = useMemo(() => {
    const fa = facetById.get(vennA);
    const fb = facetById.get(vennB);
    if (!fa || !fb) return null;
    const regions = vennRegions(fa.members, fb.members);
    const rA = vennRadius(fa.members.length);
    const rB = vennRadius(fb.members.length);
    const d = vennDistance(rA, rB);
    const cx = WORLD_W / 2;
    const cy = WORLD_H / 2;
    return {
      fa, fb, regions, rA, rB,
      cA: { x: cx - d / 2, y: cy },
      cB: { x: cx + d / 2, y: cy },
      overlapW: Math.max(120, rA + rB - d),
    };
  }, [vennA, vennB, facetById]);

  // 视口适配：星系世界缩放居中（两模式通用）
  const canvasRef = useRef<HTMLDivElement>(null);
  const fitGalaxy = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const scale = Math.min(
      (canvas.clientWidth - 32) / WORLD_W,
      (canvas.clientHeight - 32) / WORLD_H,
      1.3,
    );
    const s = Math.max(0.3, scale);
    worldRef.current?.style.setProperty('transform', `translate(${(canvas.clientWidth - WORLD_W * s) / 2}px, ${(canvas.clientHeight - WORLD_H * s) / 2}px) scale(${s})`);
  }, []);
  useEffect(() => {
    fitGalaxy();
  }, [mode, fitGalaxy]);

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

  // 韦恩区域节点
  const vennNodes = useMemo(() => {
    if (mode !== 'venn' || !venn) return null;
    const pick = (ids: readonly string[]) => ids.map((id) => nodeById.get(id)!).filter(Boolean);
    return {
      onlyA: pick(venn.regions.onlyA),
      both: pick(venn.regions.both),
      onlyB: pick(venn.regions.onlyB),
    };
  }, [mode, venn, nodeById]);

  const vennSpots = useMemo(() => {
    if (!vennNodes || !venn) return null;
    const mid = {
      x: (venn.cA.x + venn.cB.x) / 2,
      y: venn.cA.y,
    };
    return {
      both: regionSpots(mid, vennNodes.both.length),
      onlyA: regionSpots(venn.cA, vennNodes.onlyA.length, 0.5),
      onlyB: regionSpots(venn.cB, vennNodes.onlyB.length, Math.PI),
    };
  }, [vennNodes, venn]);

  const renderStar = (n: GalaxyNode, x?: number, y?: number) => {
    const r = 7 + Math.min(10, n.degree * 0.7);
    const isCross = n.facets.length >= 2;
    const isSelected = selectedId === n.id;
    return (
      <div
        key={`${mode}-${n.id}-${x ?? 'sim'}`}
        ref={(el) => setNodeEl(n.id, el)}
        className={`galaxy-star${isCross ? ' is-cross' : ''}${isSelected ? ' is-selected' : ''}`}
        style={x != null && y != null
          ? { transform: `translate(${x}px, ${y}px)` }
          : undefined}
        onClick={() => onNodeClick(n)}
        title={`${n.label} · ${n.facets.map((f) => facetById.get(f)?.label ?? f).join(' + ')}`}
      >
        <span
          className="galaxy-star-body"
          style={{ width: r * 2, height: r * 2, background: n.color }}
        />
        <span className="galaxy-star-label">{n.label}</span>
      </div>
    );
  };

  return (
    <div className="galaxy-wrap">
      <div className="galaxy-header">
        <div className="galaxy-title">
          <Sparkles size={15} />
          <b>星系 · Python 本体</b>
          <span className="galaxy-title-note">面 = 引力源 · 交叉块悬在星系之间</span>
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
            <CircleDot size={13} /> 韦恩对焦
          </button>
        </div>
      </div>

      {mode === 'venn' && venn && (
        <div className="galaxy-venn-picker">
          <select className="galaxy-select" value={vennA} onChange={(e) => setVennA(e.target.value)}>
            {graph.facets.map((f) => (
              <option key={f.id} value={f.id}>{f.label}（{f.members.length}）</option>
            ))}
          </select>
          <span className="galaxy-venn-x">×</span>
          <select className="galaxy-select" value={vennB} onChange={(e) => setVennB(e.target.value)}>
            {graph.facets.map((f) => (
              <option key={f.id} value={f.id}>{f.label}（{f.members.length}）</option>
            ))}
          </select>
          <span className="galaxy-venn-counts">
            仅 {venn.fa.label} {venn.regions.onlyA.length} ·
            <b> 交集 {venn.regions.both.length}</b> ·
            仅 {venn.fb.label} {venn.regions.onlyB.length}
          </span>
        </div>
      )}

      <div className="galaxy-canvas" ref={canvasRef}>
        <div className="galaxy-world" ref={worldRef} style={{ width: WORLD_W, height: WORLD_H }}>
          {mode === 'venn' && venn && vennNodes && vennSpots && (
            <>
              <svg className="galaxy-venn-svg" width={WORLD_W} height={WORLD_H}>
                <circle cx={venn.cA.x} cy={venn.cA.y} r={venn.rA}
                  fill={venn.fa.color} fillOpacity={0.1}
                  stroke={venn.fa.color} strokeOpacity={0.55} strokeWidth={1.5} />
                <circle cx={venn.cB.x} cy={venn.cB.y} r={venn.rB}
                  fill={venn.fb.color} fillOpacity={0.1}
                  stroke={venn.fb.color} strokeOpacity={0.55} strokeWidth={1.5} />
                <text x={venn.cA.x} y={venn.cA.y - venn.rA + 20} textAnchor="middle"
                  fill={venn.fa.color} fontSize={13} fontWeight={700}>{venn.fa.label}</text>
                <text x={venn.cB.x} y={venn.cB.y - venn.rB + 20} textAnchor="middle"
                  fill={venn.fb.color} fontSize={13} fontWeight={700}>{venn.fb.label}</text>
              </svg>
              {vennNodes.onlyA.map((n, i) => renderStar(n, vennSpots.onlyA[i]?.x, vennSpots.onlyA[i]?.y))}
              {vennNodes.both.map((n, i) => renderStar(n, vennSpots.both[i]?.x, vennSpots.both[i]?.y))}
              {vennNodes.onlyB.map((n, i) => renderStar(n, vennSpots.onlyB[i]?.x, vennSpots.onlyB[i]?.y))}
              {vennNodes.both.length === 0 && (
                <div className="galaxy-venn-empty">这两个面暂时没有共同的概念</div>
              )}
            </>
          )}
          {mode === 'galaxy' && graph.nodes.map((n) => renderStar(n))}
        </div>
        {mode === 'venn' && venn === null && (
          <button className="galaxy-close" onClick={() => setMode('galaxy')}>
            <X size={14} />
          </button>
        )}
      </div>
    </div>
  );
}
