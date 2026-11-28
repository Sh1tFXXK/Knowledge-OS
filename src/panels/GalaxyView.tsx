import { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import { Sparkles, Maximize2 } from 'lucide-react';
import { useGraphStore } from '../store/useGraph';
import {
  allVennLayout,
  buildGalaxyGraph,
  hexA,
  type GalaxyNode,
} from '../knowledge/galaxy';
import { loadConceptBlocks } from '../knowledge/conceptBlocksPersistence';
import {
  PYTHON_CORE_ONTOLOGY_BLOCKS,
  PYTHON_CORE_ONTOLOGY_CONNECTIONS,
} from './pythonOntologyData';

/**
 * 星系视图（合并终态）：韦恩图的重点在交叉。
 * - 面圆（15 个）承载所有领域；单面概念 = 圆内的小暗点（背景层）
 * - 交叉块 = 主角：大星体、常显复合标签「def〔关键字×函数〕」、琥珀扇线连向每个所属面
 * - 交集区发光：交叉块所在处有琥珀光晕，一眼看到"哪里在交叉"
 * 一张确定性的信息图：布局纯计算，无物理、无模式切换。
 */

const WORLD_W = 1560;
const WORLD_H = 1400;

interface RenderItem {
  node: GalaxyNode;
  x: number;
  y: number;
  isCross: boolean;
  facetNames: string[];
}

export default function GalaxyView() {
  const nodePool = useGraphStore((s) => s.nodePool);
  const addNotification = useGraphStore((s) => s.addNotification);
  const setSelectedNodeOnly = useGraphStore((s) => s.setSelectedNodeOnly);
  const openCard = useGraphStore((s) => s.openCard);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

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

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const hoverIdxRef = useRef(-1);
  const viewRef = useRef({ s: 0.8, tx: 0, ty: 0 });
  const scheduleDrawRef = useRef<() => void>(() => {});

  const layout = useMemo(() => allVennLayout(graph, 1560), [graph]);

  // 渲染清单：交叉块在前（主角层），单面暗点在后（背景层）
  const renderList = useMemo((): RenderItem[] => {
    const items: RenderItem[] = [];
    const facetNamesOf = (n: GalaxyNode) => n.facets.map((f) => facetById.get(f)?.label ?? f);
    for (const n of graph.nodes) {
      const pos = layout.nodePositions.get(n.id);
      if (!pos) continue;
      items.push({ node: n, x: pos.x, y: pos.y, isCross: n.facets.length >= 2, facetNames: facetNamesOf(n) });
    }
    return items.sort((a, b) => Number(a.isCross) - Number(b.isCross));
  }, [graph, layout]);

  // ── 绘制 ────────────────────────────────────────────────────────────
  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const dpr = window.devicePixelRatio || 1;
    const vw = canvas.clientWidth;
    const vh = canvas.clientHeight;
    if (canvas.width !== Math.round(vw * dpr) || canvas.height !== Math.round(vh * dpr)) {
      canvas.width = Math.round(vw * dpr);
      canvas.height = Math.round(vh * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, vw, vh);

    const s = Math.min((vw - 20) / layout.width, (vh - 20) / layout.height, 1.3);
    const scale = Math.max(0.3, s);
    const tx = (vw - layout.width * scale) / 2;
    const ty = (vh - layout.height * scale) / 2;
    viewRef.current = { s: scale, tx, ty };
    ctx.translate(tx, ty);
    ctx.scale(scale, scale);

    // 1) 面圆（渐变填充 + 描边 + 标签）
    for (const c of layout.circles) {
      const g = ctx.createRadialGradient(c.x, c.y, 0, c.x, c.y, c.r);
      g.addColorStop(0, hexA(c.color, 0.13));
      g.addColorStop(1, hexA(c.color, 0.03));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(c.x, c.y, c.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = hexA(c.color, 0.55);
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.fillStyle = hexA(c.color, 0.95);
      ctx.font = '700 14px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`${c.label} · ${c.members}`, c.x, c.y - c.r + 24);
    }

    // 2) 交叉块的隶属扇线（主角的线，amber 扇向每个所属面）
    for (const item of renderList) {
      if (!item.isCross) continue;
      for (const f of item.node.facets) {
        const to = layout.circles.find((c) => c.facetId === f);
        if (!to) continue;
        ctx.strokeStyle = hexA(to.color, 0.32);
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(item.x, item.y);
        ctx.lineTo(to.x, to.y);
        ctx.stroke();
      }
    }

    // 3) 交集区光晕：交叉块所在处琥珀辉光（重点在交叉）
    for (const item of renderList) {
      if (!item.isCross) continue;
      const g = ctx.createRadialGradient(item.x, item.y, 0, item.x, item.y, 76);
      g.addColorStop(0, 'rgba(245, 158, 11, 0.20)');
      g.addColorStop(1, 'rgba(245, 158, 11, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(item.x, item.y, 76, 0, Math.PI * 2);
      ctx.fill();
    }

    // 4) 单面概念：实心点 + 常显小标签（内容的主体，主次分明而非消失）
    const hoverIdx = hoverIdxRef.current;
    renderList.forEach((item, idx) => {
      if (item.isCross) return;
      const isHover = hoverIdx === idx;
      ctx.beginPath();
      ctx.arc(item.x, item.y, isHover ? 7 : 5.5, 0, Math.PI * 2);
      ctx.fillStyle = hexA(item.node.color, isHover ? 1 : 0.85);
      ctx.fill();
      if (isHover) {
        ctx.strokeStyle = 'rgba(255,255,255,0.6)';
        ctx.lineWidth = 1.4;
        ctx.stroke();
      }
      ctx.fillStyle = isHover ? '#f1f5f9' : '#9fb0c3';
      ctx.font = `${isHover ? 700 : 400} 9.5px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillText(item.node.label, item.x, item.y - 9);
    });

    // 5) 交叉块：大星体 + 常显复合标签
    renderList.forEach((item, idx) => {
      if (!item.isCross) return;
      const n = item.node;
      const r = 9 + Math.min(12, n.degree * 0.8);
      const isHover = hoverIdx === idx;
      const isSelected = selectedId === n.id;
      const glow = ctx.createRadialGradient(item.x, item.y, 0, item.x, item.y, r * 2.4);
      glow.addColorStop(0, `rgba(245, 158, 11, ${isHover || isSelected ? 0.55 : 0.32})`);
      glow.addColorStop(1, 'rgba(245, 158, 11, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(item.x, item.y, r * 2.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(item.x, item.y, r, 0, Math.PI * 2);
      ctx.fillStyle = n.color;
      ctx.fill();
      ctx.strokeStyle = 'rgba(245, 158, 11, 0.9)';
      ctx.lineWidth = 2.2;
      ctx.stroke();
      ctx.fillStyle = '#f1f5f9';
      ctx.font = '700 11.5px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(n.label, item.x, item.y - r - 6);
      ctx.fillStyle = 'rgba(245, 158, 11, 0.9)';
      ctx.font = '9.5px system-ui, sans-serif';
      ctx.fillText(item.facetNames.join('×'), item.x, item.y + r + 14);
      if (isHover || isSelected) {
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(item.x, item.y, r + 4, 0, Math.PI * 2);
        ctx.stroke();
      }
      void idx;
    });

    // 6) 暗角
    const vg = ctx.createRadialGradient(layout.width / 2, layout.height / 2, Math.min(layout.width, layout.height) * 0.42, layout.width / 2, layout.height / 2, Math.max(layout.width, layout.height) * 0.75);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, 'rgba(0,0,0,0.45)');
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, layout.width, layout.height);
  }, [graph, layout, renderList, selectedId]);

  const drawRef = useRef<() => void>(() => {});
  useEffect(() => {
    drawRef.current = draw;
  }, [draw]);
  const scheduleDraw = useCallback(() => {
    requestAnimationFrame(() => drawRef.current());
  }, []);
  useEffect(() => {
    scheduleDraw();
  }, [draw, scheduleDraw]);

  // ── 命中检测（交叉块优先） ──────────────────────────────────────────
  const pickItem = useCallback(
    (clientX: number, clientY: number): number => {
      const canvas = canvasRef.current;
      if (!canvas) return -1;
      const rect = canvas.getBoundingClientRect();
      const mx = clientX - rect.left;
      const my = clientY - rect.top;
      const { s, tx, ty } = viewRef.current;
      const wx = (mx - tx) / s;
      const wy = (my - ty) / s;
      let best = -1;
      let bestD = 20 * 20;
      renderList.forEach((item, i) => {
        const d2 = (item.x - wx) ** 2 + (item.y - wy) ** 2;
        const radius = item.isCross ? 34 : 24;
        if (d2 < radius * radius && d2 < bestD) { bestD = d2; best = i; }
      });
      return best;
    },
    [renderList],
  );

  const onCanvasMove = useCallback((e: React.MouseEvent) => {
    const idx = pickItem(e.clientX, e.clientY);
    if (idx !== hoverIdxRef.current) {
      hoverIdxRef.current = idx;
      scheduleDraw();
    }
  }, [pickItem, scheduleDraw]);

  const onCanvasClick = useCallback((e: React.MouseEvent) => {
    const idx = pickItem(e.clientX, e.clientY);
    if (idx < 0) return;
    const item = renderList[idx];
    if (!item) return;
    const n = item.node;
    setSelectedId(n.id);
    if (n.nodeId && nodePool[n.nodeId]) {
      setSelectedNodeOnly(n.nodeId);
      openCard(n.nodeId);
      addNotification(`已选中「${n.label}」，右侧解释卡可查看详情`, 'info');
    } else {
      addNotification(`概念「${n.label}」（${item.facetNames.join('×')}）`, 'info');
    }
  }, [renderList, nodePool, setSelectedNodeOnly, openCard, addNotification]);

  // ── 全屏 ────────────────────────────────────────────────────────────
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
    const onFsChange = () => {
      setIsFullscreen(document.fullscreenElement === wrapRef.current);
      scheduleDraw();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && document.fullscreenElement) {
        document.exitFullscreen().catch(() => {});
      }
    };
    const onResize = () => scheduleDraw();
    document.addEventListener('fullscreenchange', onFsChange);
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onResize);
    };
  }, [scheduleDraw]);

  return (
    <div className={`galaxy-wrap${isFullscreen ? ' is-fullscreen' : ''}`} ref={wrapRef}>
      <div className="galaxy-header">
        <div className="galaxy-title">
          <Sparkles size={15} />
          <b>星系 · Python 本体</b>
          <span className="galaxy-title-note">
            面 {graph.facets.length} · 概念 {graph.nodes.length} · 交叉 {renderList.filter((i) => i.isCross).length} —— 重点在交叉：amber 星体横跨多个领域
          </span>
        </div>
        <div className="galaxy-actions">
          <button className="galaxy-btn" onClick={toggleFullscreen} title="占领全屏 (Esc 退出)">
            <Maximize2 size={13} /> {isFullscreen ? '退出全屏' : '占领全屏'}
          </button>
        </div>
      </div>

      <div className="galaxy-canvas">
        <canvas
          ref={canvasRef}
          className="galaxy-canvas-el"
          style={{ width: '100%', height: '100%' }}
          onMouseMove={onCanvasMove}
          onMouseLeave={() => {
            hoverIdxRef.current = -1;
            scheduleDraw();
          }}
          onClick={onCanvasClick}
        />
      </div>
    </div>
  );
}
