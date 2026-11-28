import { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import { Sparkles, Orbit, CircleDot, Maximize2 } from 'lucide-react';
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
 * 星系视图（底层重构版）：
 * - 物理在 Web Worker（TypedArray 定积分，收敛自停），主线程零物理
 * - 渲染在单张 Canvas（星体/标签/引力源一帧一画），不再用 237 个 DOM 节点
 * - 交互 = 命中检测（最近星体），点选仍联动右侧解释卡
 * 两种模式：力导向（Worker 物理）与全量韦恩（静态一画）。
 */

const WORLD_W = 1560;
const WORLD_H = 1100;
const MIN_DIST = 34;

interface SimMeta {
  id: string;
  label: string;
  nodeId?: string;
  color: string;
  facets: string[];
  degree: number;
}

export default function GalaxyView() {
  const nodePool = useGraphStore((s) => s.nodePool);
  const addNotification = useGraphStore((s) => s.addNotification);
  const setSelectedNodeOnly = useGraphStore((s) => s.setSelectedNodeOnly);
  const openCard = useGraphStore((s) => s.openCard);

  const [mode, setMode] = useState<'galaxy' | 'venn'>('galaxy');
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

  // ── 共享几何：面锚点（大圆均布） ────────────────────────────────────
  const anchorsRef = useRef<Float32Array>(new Float32Array(0));
  useEffect(() => {
    const cx = WORLD_W / 2;
    const cy = WORLD_H / 2;
    const R = Math.min(WORLD_W, WORLD_H) * 0.36;
    const arr = new Float32Array(graph.facets.length * 2);
    graph.facets.forEach((f, i) => {
      const angle = (i / graph.facets.length) * Math.PI * 2 - Math.PI / 2;
      arr[i * 2] = cx + R * Math.cos(angle);
      arr[i * 2 + 1] = cy + R * Math.sin(angle);
    });
    anchorsRef.current = arr;
  }, [graph]);

  // ── Worker 物理 ─────────────────────────────────────────────────────
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const workerRef = useRef<Worker | null>(null);
  const worldPosRef = useRef<Float32Array>(new Float32Array(0));
  const hoverIdxRef = useRef(-1);
  const viewRef = useRef({ s: 0.8, tx: 0, ty: 0 });
  const scheduleDrawRef = useRef<() => void>(() => {});
  const metaRef = useRef<SimMeta[]>([]);
  const anchorsDrawRef = useRef<Array<{ x: number; y: number; label: string; color: string; members: number }>>([]);
  const vennDrawRef = useRef<ReturnType<typeof allVennLayout> | null>(null);
  const vennNodesRef = useRef<GalaxyNode[]>([]);

  // ── Canvas 绘制 ─────────────────────────────────────────────────────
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

    // 视口适配
    const s = Math.min((vw - 24) / WORLD_W, (vh - 24) / WORLD_H, 1.3);
    const scale = Math.max(0.3, s);
    const tx = (vw - WORLD_W * scale) / 2;
    const ty = (vh - WORLD_H * scale) / 2;
    viewRef.current = { s: scale, tx, ty };
    ctx.translate(tx, ty);
    ctx.scale(scale, scale);

    // 星云背景：三层色雾
    const nebula = [
      { x: WORLD_W * 0.24, y: WORLD_H * 0.28, r: 520, c: 'rgba(56, 89, 168, 0.12)' },
      { x: WORLD_W * 0.78, y: WORLD_H * 0.22, r: 460, c: 'rgba(192, 84, 145, 0.09)' },
      { x: WORLD_W * 0.62, y: WORLD_H * 0.82, r: 500, c: 'rgba(24, 150, 118, 0.07)' },
    ];
    for (const nb of nebula) {
      const g = ctx.createRadialGradient(nb.x, nb.y, 0, nb.x, nb.y, nb.r);
      g.addColorStop(0, nb.c);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, WORLD_W, WORLD_H);
    }
    // 点阵
    ctx.fillStyle = 'rgba(148, 163, 184, 0.12)';
    const dotStep = 26;
    for (let gx = dotStep; gx < WORLD_W; gx += dotStep) {
      for (let gy = dotStep; gy < WORLD_H; gy += dotStep) {
        ctx.fillRect(gx, gy, 1.5, 1.5);
      }
    }

    if (mode === 'venn' && vennDrawRef.current) {
      const L = vennDrawRef.current;
      ctx.lineWidth = 1;
      for (const l of L.lines) {
        ctx.strokeStyle = l.color;
        ctx.globalAlpha = 0.18;
        ctx.beginPath();
        ctx.moveTo(l.from.x, l.from.y);
        ctx.lineTo(l.to.x, l.to.y);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      for (const c of L.circles) {
        const g = ctx.createRadialGradient(c.x, c.y, 0, c.x, c.y, c.r);
        g.addColorStop(0, hexA(c.color, 0.14));
        g.addColorStop(1, hexA(c.color, 0.03));
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(c.x, c.y, c.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = hexA(c.color, 0.6);
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.fillStyle = hexA(c.color, 0.95);
        ctx.font = '700 14px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(`${c.label} · ${c.members}`, c.x, c.y - c.r + 24);
      }
      for (const n of vennNodesRef.current) {
        const p = L.nodePositions.get(n.id);
        if (!p) continue;
        drawStar(
          ctx, n, p.x, p.y, selectedId === n.id, false,
          n.facets.map((f) => facetById.get(f)?.label ?? f),
        );
      }
      drawVignette(ctx, WORLD_W, WORLD_H);
      ctx.textAlign = 'left';
      return;
    }

    // 力导向：面锚点光晕
    const metas = metaRef.current;
    const anchorList = anchorsDrawRef.current;
    for (const a of anchorList) {
      const haloR = 26 + Math.min(26, a.members * 0.5);
      const g = ctx.createRadialGradient(a.x, a.y, 0, a.x, a.y, haloR);
      g.addColorStop(0, hexA(a.color, 0.20));
      g.addColorStop(1, hexA(a.color, 0));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(a.x, a.y, haloR, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(a.x, a.y, 14 + Math.min(16, a.members * 0.28), 0, Math.PI * 2);
      ctx.strokeStyle = hexA(a.color, 0.55);
      ctx.lineWidth = 1.4;
      ctx.stroke();
      ctx.fillStyle = hexA(a.color, 0.95);
      ctx.font = '700 13.5px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`${a.label} · ${a.members}`, a.x, a.y - 22 - 14 - Math.min(16, a.members * 0.28));
    }

    // 引力场线：星体 → 所属面锚点（力的形状；交叉块加亮以显多向拉扯）
    const world = worldPosRef.current;
    for (let i = 0; i < metas.length; i += 1) {
      const m = metas[i];
      if (i * 2 + 1 >= world.length) break;
      const isCross = m.facets.length >= 2;
      for (const f of m.facets) {
        const a = anchorList.find((x) => x.label === (facetById.get(f)?.label ?? ''));
        if (!a) continue;
        ctx.strokeStyle = isCross ? hexA(a.color, 0.30) : hexA(a.color, 0.09);
        ctx.lineWidth = isCross ? 1.6 : 1;
        ctx.beginPath();
        ctx.moveTo(world[i * 2], world[i * 2 + 1]);
        ctx.lineTo(a.x, a.y);
        ctx.stroke();
      }
    }

    // 星体：光晕 + 核
    const hover = hoverIdxRef.current;
    for (let i = 0; i < metas.length; i += 1) {
      const m = metas[i];
      if (i * 2 + 1 >= world.length) break;
      drawStar(
        ctx, m, world[i * 2], world[i * 2 + 1], selectedId === m.id, hover === i,
        m.facets.map((f) => facetById.get(f)?.label ?? f),
      );
    }
    drawVignette(ctx, WORLD_W, WORLD_H);
    ctx.textAlign = 'left';

    function drawStarShape(
      ctx2: CanvasRenderingContext2D,
      n: GalaxyNode,
      px: number,
      py: number,
      isSelected: boolean,
    ) {
      const r = 7 + Math.min(10, n.degree * 0.7);
      const isCross = n.facets.length >= 2;
      ctx2.beginPath();
      ctx2.arc(px, py, r, 0, Math.PI * 2);
      ctx2.fillStyle = n.color;
      ctx2.globalAlpha = 0.92;
      ctx2.fill();
      ctx2.globalAlpha = 1;
      if (isCross) {
        ctx2.strokeStyle = 'rgba(245, 158, 11, 0.75)';
        ctx2.lineWidth = 2.4;
        ctx2.stroke();
      }
      if (isSelected) {
        ctx2.strokeStyle = '#38bdf8';
        ctx2.lineWidth = 2.6;
        ctx2.stroke();
      }
      ctx2.fillStyle = '#cbd5e1';
      ctx2.font = '10.5px system-ui, sans-serif';
      ctx2.textAlign = 'center';
      ctx2.fillText(n.label, px, py + r + 12);
    }
  }, [mode, selectedId]);

  const drawRef = useRef<() => void>(() => {});
  useEffect(() => {
    drawRef.current = draw;
  }, [draw]);
  useEffect(() => {
    scheduleDrawRef.current = () => drawRef.current();
  }, []);

  // ── Worker 生命周期 ─────────────────────────────────────────────────
  useEffect(() => {
    if (mode !== 'galaxy') {
      workerRef.current?.postMessage({ type: 'stop' });
      return;
    }
    const metas: SimMeta[] = graph.nodes.map((n) => ({
      id: n.id, label: n.label, nodeId: n.nodeId, color: n.color,
      facets: n.facets, degree: n.degree,
    }));
    metaRef.current = metas;
    anchorsDrawRef.current = graph.facets.map((f, i) => ({
      x: anchorsRef.current[i * 2],
      y: anchorsRef.current[i * 2 + 1],
      label: f.label,
      color: f.color,
      members: f.members.length,
    }));
    const count = graph.nodes.length;
    const px = new Float32Array(count);
    const py = new Float32Array(count);
    const facetIdx: number[][] = [];
    graph.nodes.forEach((n, i) => {
      const fl = n.facets
        .map((f) => graph.facets.findIndex((g) => g.id === f))
        .filter((fi) => fi >= 0);
      facetIdx.push(fl);
      let ax = 0;
      let ay = 0;
      for (const fi of fl) {
        ax += anchorsRef.current[fi * 2];
        ay += anchorsRef.current[fi * 2 + 1];
      }
      ax = ax / Math.max(1, fl.length);
      ay = ay / Math.max(1, fl.length);
      px[i] = ax + ((i * 97) % 60) - 30;
      py[i] = ay + ((i * 53) % 48) - 24;
    });
    const worker = new Worker(
      new URL('../workers/galaxyForce.worker.ts', import.meta.url),
      { type: 'module' },
    );
    workerRef.current = worker;
    worker.onmessage = (e: MessageEvent) => {
      const msg = e.data as { type: string; data?: ArrayBuffer };
      if (msg.type === 'positions' && msg.data) {
        worldPosRef.current = new Float32Array(msg.data);
        scheduleDrawRef.current();
      }
      if (msg.type === 'settled') {
        scheduleDrawRef.current();
      }
    };
    worker.postMessage({
      type: 'init',
      count,
      px: px.buffer,
      py: py.buffer,
      facets: facetIdx,
      anchors: anchorsRef.current.buffer.slice(0),
      worldW: WORLD_W,
      worldH: WORLD_H,
    });
    scheduleDrawRef.current();
    return () => {
      worker.postMessage({ type: 'stop' });
      worker.terminate();
      workerRef.current = null;
    };
  }, [graph, mode]);

  // ── 命中检测（屏幕坐标 → 世界坐标 → 最近星体） ─────────────────────
  const pickStar = useCallback(
    (clientX: number, clientY: number): number => {
      const canvas = canvasRef.current;
      if (!canvas) return -1;
      const rect = canvas.getBoundingClientRect();
      const mx = clientX - rect.left;
      const my = clientY - rect.top;
      const { s, tx, ty } = viewRef.current;
      const wx = (mx - tx) / s;
      const wy = (my - ty) / s;
      if (mode === 'venn') {
        let best = -1;
        let bestD = 26 * 26;
        vennNodesRef.current.forEach((n, i) => {
          const p = vennDrawRef.current?.nodePositions.get(n.id);
          if (!p) return;
          const d2 = (p.x - wx) ** 2 + (p.y - wy) ** 2;
          if (d2 < bestD) { bestD = d2; best = i; }
        });
        return best;
      }
      const world = worldPosRef.current;
      let best = -1;
      let bestD = 22 * 22;
      for (let i = 0; i < metaRef.current.length; i += 1) {
        if (i * 2 + 1 >= world.length) break;
        const dx = world[i * 2] - wx;
        const dy = world[i * 2 + 1] - wy;
        const d2 = dx * dx + dy * dy;
        if (d2 < bestD) { bestD = d2; best = i; }
      }
      return best;
    },
    [mode],
  );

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

  const onCanvasMove = useCallback((e: React.MouseEvent) => {
    const idx = pickStar(e.clientX, e.clientY);
    if (idx !== hoverIdxRef.current) {
      hoverIdxRef.current = idx;
      scheduleDrawRef.current();
    }
  }, [pickStar]);

  const onCanvasClick = useCallback((e: React.MouseEvent) => {
    const idx = pickStar(e.clientX, e.clientY);
    if (idx < 0) return;
    const meta = mode === 'venn' ? vennNodesRef.current[idx] : metaRef.current[idx];
    if (!meta) return;
    onNodeClick(meta);
  }, [mode, onNodeClick]);

  // ── 全量韦恩静态布局 ────────────────────────────────────────────────
  useEffect(() => {
    if (mode !== 'venn') {
      vennDrawRef.current = null;
      vennNodesRef.current = [];
      return;
    }
    vennDrawRef.current = allVennLayout(graph, 1560);
    vennNodesRef.current = graph.nodes;
    scheduleDrawRef.current();
  }, [mode, graph]);

  useEffect(() => {
    const onResize = () => scheduleDrawRef.current();
    window.addEventListener('resize', onResize);
    const onFsChange = () => {
      setIsFullscreen(document.fullscreenElement === wrapRef.current);
      scheduleDrawRef.current();
    };
    document.addEventListener('fullscreenchange', onFsChange);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && document.fullscreenElement) {
        document.exitFullscreen().catch(() => {});
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('resize', onResize);
      document.removeEventListener('fullscreenchange', onFsChange);
      window.removeEventListener('keydown', onKey);
    };
  }, []);

  const toggleFullscreen = useCallback(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    } else if (wrap.requestFullscreen) {
      wrap.requestFullscreen().catch(() => {});
    }
  }, []);

  return (
    <div className={`galaxy-wrap${isFullscreen ? ' is-fullscreen' : ''}`} ref={wrapRef}>
      <div className="galaxy-header">
        <div className="galaxy-title">
          <Sparkles size={15} />
          <b>星系 · Python 本体</b>
          <span className="galaxy-title-note">
            {mode === 'venn'
              ? `面 ${graph.facets.length} · 概念 ${graph.nodes.length} · 交叉 ${graph.nodes.filter((n) => n.facets.length >= 2).length} —— 所有概念、所有领域，一个不漏`
              : '物理在 Worker · Canvas 渲染 · 收敛自停'}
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
          <button
            className={`galaxy-btn${isFullscreen ? ' is-on' : ''}`}
            onClick={toggleFullscreen}
            title={isFullscreen ? '退出全屏 (Esc)' : '占领全屏'}
          >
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
            scheduleDrawRef.current();
          }}
          onClick={onCanvasClick}
        />
      </div>
    </div>
  );
}


// ── 绘制辅助 ─────────────────────────────────────────────────────────

function hexA(hex: string, alpha: number): string {
  const h = hex.replace('#', '');
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function facetColorOf(graph: { facets: Array<{ id: string; color: string }> }, facetId: string): string {
  return graph.facets.find((f) => f.id === facetId)?.color ?? '#64748b';
}

function drawVignette(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  const g = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.42, w / 2, h / 2, Math.max(w, h) * 0.75);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(1, 'rgba(0,0,0,0.5)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}

function drawStar(
  ctx: CanvasRenderingContext2D,
  n: { label: string; color: string; facets: string[]; degree: number },
  px: number,
  py: number,
  isSelected: boolean,
  isHover: boolean,
  facetNames: readonly string[],
): void {
  const r = 7 + Math.min(10, n.degree * 0.7);
  const isCross = n.facets.length >= 2;
  // 光晕
  const glow = ctx.createRadialGradient(px, py, 0, px, py, r * 2.6);
  glow.addColorStop(0, hexA(n.color, isHover || isSelected ? 0.55 : 0.3));
  glow.addColorStop(1, hexA(n.color, 0));
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(px, py, r * 2.6, 0, Math.PI * 2);
  ctx.fill();
  // 核
  ctx.beginPath();
  ctx.arc(px, py, r, 0, Math.PI * 2);
  ctx.fillStyle = n.color;
  ctx.fill();
  if (isCross) {
    ctx.strokeStyle = 'rgba(245, 158, 11, 0.85)';
    ctx.lineWidth = 2;
    ctx.stroke();
  }
  if (isSelected) {
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2.4;
    ctx.stroke();
  }
  if (isHover) {
    ctx.strokeStyle = 'rgba(255,255,255,0.7)';
    ctx.lineWidth = 1.4;
    ctx.stroke();
  }
  ctx.fillStyle = isHover ? '#f1f5f9' : isCross ? '#fbbf24' : '#b8c4d6';
  ctx.font = '10.5px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(n.label, px, py + r + 13);
  if (isCross && facetNames.length > 0) {
    // 交叉写进文案：概念名下方 amber 一行「面A×面B」
    ctx.fillStyle = 'rgba(245, 158, 11, 0.85)';
    ctx.font = '9px system-ui, sans-serif';
    ctx.fillText(facetNames.join('×'), px, py + r + 24);
  }
}
