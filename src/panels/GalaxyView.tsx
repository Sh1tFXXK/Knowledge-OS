import {
  useState,
  useRef,
  useEffect,
  useMemo,
  useCallback,
} from 'react';
import {
  Box,
  Compass,
  Eye,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  Search,
  X,
} from 'lucide-react';
import { useGraphStore } from '../store/useGraph';
import { buildGalaxyGraph } from '../knowledge/galaxy';
import {
  buildGalaxyScene3D,
  computeOctahedronFaces,
  hexA,
  projectPoint3D,
  sampleOrbitRing3D,
  type Camera3D,
  type Vec3,
} from '../knowledge/galaxy3d';
import { loadConceptBlocks } from '../knowledge/conceptBlocksPersistence';
import {
  PYTHON_CORE_ONTOLOGY_BLOCKS,
  PYTHON_CORE_ONTOLOGY_CONNECTIONS,
} from './pythonOntologyData';

const DEFAULT_CAMERA: Camera3D = {
  yaw: 0.52,
  pitch: 0.44,
  zoom: 0.68,
  panX: 90,
  panY: -10,
  fov: 880,
};

export default function GalaxyView() {
  const nodePool = useGraphStore((s) => s.nodePool);
  const addNotification = useGraphStore((s) => s.addNotification);
  const setSelectedNodeOnly = useGraphStore((s) => s.setSelectedNodeOnly);
  const openCard = useGraphStore((s) => s.openCard);

  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);
  const [hoveredDomainId, setHoveredDomainId] = useState<string | null>(null);
  const [activeDomainId, setActiveDomainId] = useState<string | null>(null);
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [autoRotate, setAutoRotate] = useState(false);
  const [labelMode, setLabelMode] = useState<'smart' | 'all'>('all');
  const [isFullscreen, setIsFullscreen] = useState(false);

  const wrapRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const domainLabelRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const conceptLabelRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const labelOffsetRef = useRef<Map<string, { dx: number; dy: number }>>(new Map());

  const camRef = useRef<Camera3D>({ ...DEFAULT_CAMERA });
  const targetCamRef = useRef<Camera3D | null>(null);
  const velRef = useRef({ vyaw: 0, vpitch: 0 });
  const dragRef = useRef<{
    active: boolean;
    mode: 'orbit' | 'pan';
    lastX: number;
    lastY: number;
    moved: boolean;
  }>({ active: false, mode: 'orbit', lastX: 0, lastY: 0, moved: false });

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

  const scene = useMemo(
    () => buildGalaxyScene3D(graph, substrate.connections),
    [graph, substrate.connections],
  );

  const facetById = useMemo(() => new Map(graph.facets.map((f) => [f.id, f])), [graph]);

  const activeFocusId = hoveredNodeId ?? selectedNodeId;

  // 当前聚焦节点的邻接节点与领域集合
  const focusContext = useMemo(() => {
    const peerIds = new Set<string>();
    const peerDomainIds = new Set<string>();
    if (activeFocusId) {
      peerIds.add(activeFocusId);
      const c = scene.conceptMap.get(activeFocusId);
      if (c) {
        for (const f of c.node.facets) peerDomainIds.add(f);
      }
      for (const e of scene.edges) {
        if (e.srcId === activeFocusId) {
          peerIds.add(e.dstId);
          if (scene.domainMap.has(e.dstId)) peerDomainIds.add(e.dstId);
        } else if (e.dstId === activeFocusId) {
          peerIds.add(e.srcId);
          if (scene.domainMap.has(e.srcId)) peerDomainIds.add(e.srcId);
        }
      }
    }
    if (hoveredDomainId) {
      peerDomainIds.add(hoveredDomainId);
    }
    if (activeDomainId) {
      peerDomainIds.add(activeDomainId);
    }
    return { peerIds, peerDomainIds };
  }, [activeFocusId, hoveredDomainId, activeDomainId, scene]);

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const flyToWorldPos = useCallback((pos: Vec3, targetZoom = 1.48) => {
    const stage = stageRef.current;
    if (!stage) return;
    velRef.current = { vyaw: 0, vpitch: 0 };
    const nextYaw = Math.atan2(-pos.x, -pos.z || 1) * 0.35 + camRef.current.yaw * 0.65;
    const probeCam: Camera3D = {
      ...camRef.current,
      yaw: nextYaw,
      pitch: Math.max(0.18, Math.min(0.65, camRef.current.pitch)),
      zoom: targetZoom,
      panX: 0,
      panY: 0,
    };
    const p = projectPoint3D(pos, probeCam, stage.clientWidth, stage.clientHeight);
    if (p.visible) {
      probeCam.panX = stage.clientWidth * 0.54 - p.sx;
      probeCam.panY = stage.clientHeight * 0.5 - p.sy;
    }
    targetCamRef.current = probeCam;
  }, []);

  const handleSelectNode = useCallback(
    (id: string, flyTo = false) => {
      const c = scene.conceptMap.get(id);
      if (!c) return;
      setSelectedNodeId(id);
      if (flyTo) {
        setAutoRotate(false);
        flyToWorldPos(c.pos, 1.56);
      }
      const facetNames = c.node.facets.map((f) => facetById.get(f)?.label ?? f);
      if (c.node.nodeId && nodePool[c.node.nodeId]) {
        setSelectedNodeOnly(c.node.nodeId);
        openCard(c.node.nodeId);
        addNotification(`已选中「${c.node.label}」，右侧解释卡可查看详情`, 'info');
      } else {
        addNotification(`概念「${c.node.label}」（${facetNames.join(' × ')}）`, 'info');
      }
    },
    [scene.conceptMap, facetById, nodePool, setSelectedNodeOnly, openCard, addNotification, flyToWorldPos],
  );

  const setViewPreset = useCallback((preset: 'iso' | 'top' | 'front') => {
    velRef.current = { vyaw: 0, vpitch: 0 };
    setActiveDomainId(null);
    if (preset === 'iso') {
      targetCamRef.current = { ...DEFAULT_CAMERA };
    } else if (preset === 'top') {
      targetCamRef.current = { ...camRef.current, yaw: 0, pitch: 1.38, zoom: 0.76, panX: 0, panY: 0 };
    } else {
      targetCamRef.current = { ...camRef.current, yaw: 0, pitch: 0.08, zoom: 0.85, panX: 0, panY: 0 };
    }
  }, []);

  const focusDomain = useCallback(
    (facetId: string) => {
      const d = scene.domainMap.get(facetId);
      if (!d) return;
      setActiveDomainId((prev) => {
        if (prev === facetId) {
          targetCamRef.current = { ...DEFAULT_CAMERA };
          return null;
        }
        setAutoRotate(false);
        flyToWorldPos(d.pos, d.isHub ? 1.38 : 1.48);
        return facetId;
      });
    },
    [scene.domainMap, flyToWorldPos],
  );

  // 60fps 3D 渲染循环：Canvas 立体模型 + 同步 DOM 3D 投影标签
  useEffect(() => {
    let rafId = 0;
    let startTime = performance.now();

    const renderFrame = (now: number) => {
      const t = (now - startTime) * 0.001;
      const stage = stageRef.current;
      const canvas = canvasRef.current;
      if (!stage || !canvas) {
        rafId = requestAnimationFrame(renderFrame);
        return;
      }

      const width = stage.clientWidth || 1200;
      const height = stage.clientHeight || 720;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      if (canvas.width !== Math.floor(width * dpr) || canvas.height !== Math.floor(height * dpr)) {
        canvas.width = Math.floor(width * dpr);
        canvas.height = Math.floor(height * dpr);
      }

      const ctx = canvas.getContext('2d');
      if (!ctx) {
        rafId = requestAnimationFrame(renderFrame);
        return;
      }

      // 更新相机平滑飞跃插值、惯性与自动旋转
      const cam = camRef.current;
      const targetCam = targetCamRef.current;
      if (!dragRef.current.active && targetCam) {
        const lerp = 0.14;
        cam.yaw += (targetCam.yaw - cam.yaw) * lerp;
        cam.pitch += (targetCam.pitch - cam.pitch) * lerp;
        cam.zoom += (targetCam.zoom - cam.zoom) * lerp;
        cam.panX += (targetCam.panX - cam.panX) * lerp;
        cam.panY += (targetCam.panY - cam.panY) * lerp;
        const done =
          Math.abs(targetCam.yaw - cam.yaw) < 0.002 &&
          Math.abs(targetCam.pitch - cam.pitch) < 0.002 &&
          Math.abs(targetCam.zoom - cam.zoom) < 0.003 &&
          Math.abs(targetCam.panX - cam.panX) < 0.5 &&
          Math.abs(targetCam.panY - cam.panY) < 0.5;
        if (done) {
          camRef.current = { ...targetCam };
          targetCamRef.current = null;
        }
      } else if (!dragRef.current.active) {
        if (Math.abs(velRef.current.vyaw) > 0.0001 || Math.abs(velRef.current.vpitch) > 0.0001) {
          cam.yaw += velRef.current.vyaw;
          cam.pitch = Math.max(-1.42, Math.min(1.42, cam.pitch + velRef.current.vpitch));
          velRef.current.vyaw *= 0.91;
          velRef.current.vpitch *= 0.91;
        } else if (autoRotate && !hoveredNodeId && !hoveredDomainId && !activeDomainId) {
          cam.yaw += 0.00075;
        }
      }

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, width, height);

      // 0) 视差深空星云光晕（随相机旋转产生 3D 包裹纵深感）
      const nebShiftX = Math.sin(cam.yaw) * 140;
      const nebShiftY = Math.sin(cam.pitch) * 80;
      const neb1 = ctx.createRadialGradient(
        width * 0.28 - nebShiftX,
        height * 0.34 - nebShiftY,
        20,
        width * 0.28 - nebShiftX,
        height * 0.34 - nebShiftY,
        width * 0.42,
      );
      neb1.addColorStop(0, 'rgba(56, 189, 248, 0.08)');
      neb1.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = neb1;
      ctx.fillRect(0, 0, width, height);

      const neb2 = ctx.createRadialGradient(
        width * 0.74 + nebShiftX * 0.8,
        height * 0.68 + nebShiftY * 0.8,
        20,
        width * 0.74 + nebShiftX * 0.8,
        height * 0.68 + nebShiftY * 0.8,
        width * 0.38,
      );
      neb2.addColorStop(0, 'rgba(245, 158, 11, 0.065)');
      neb2.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = neb2;
      ctx.fillRect(0, 0, width, height);

      // 1) 深空 3D 粒子星空（带轻微呼吸闪烁）
      for (let si = 0; si < scene.stars.length; si += 1) {
        const s = scene.stars[si];
        const p = projectPoint3D(s.pos, cam, width, height);
        if (!p.visible || p.sx < -10 || p.sx > width + 10 || p.sy < -10 || p.sy > height + 10) {
          continue;
        }
        const twinkle = 0.75 + 0.25 * Math.sin(t * 1.4 + si * 0.7);
        ctx.fillStyle = `rgba(186, 230, 253, ${(s.alpha * twinkle).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(p.sx, p.sy, Math.max(0.55, s.size * p.scale), 0, Math.PI * 2);
        ctx.fill();
      }

      // 2) 3D 赤道全息星盘刻度 + 微弱旋转雷达扫描扇区
      const gridY = 175;
      const sweepBase = t * 0.28;
      const sweepOrigin = projectPoint3D({ x: 0, y: gridY, z: 0 }, cam, width, height);
      if (sweepOrigin.visible) {
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(sweepOrigin.sx, sweepOrigin.sy);
        for (let si = 0; si <= 14; si += 1) {
          const sa = sweepBase + (si / 14) * 0.55;
          const sp = projectPoint3D(
            { x: Math.cos(sa) * 600, y: gridY, z: Math.sin(sa) * 600 },
            cam,
            width,
            height,
          );
          if (sp.visible) ctx.lineTo(sp.sx, sp.sy);
        }
        ctx.closePath();
        const sweepGrad = ctx.createRadialGradient(
          sweepOrigin.sx,
          sweepOrigin.sy,
          10,
          sweepOrigin.sx,
          sweepOrigin.sy,
          480 * sweepOrigin.scale,
        );
        sweepGrad.addColorStop(0, 'rgba(56, 189, 248, 0.08)');
        sweepGrad.addColorStop(1, 'rgba(56, 189, 248, 0)');
        ctx.fillStyle = sweepGrad;
        ctx.fill();
        ctx.restore();
      }

      ctx.lineWidth = 1;
      for (const r of [265, 535, 680]) {
        ctx.beginPath();
        let started = false;
        for (let i = 0; i <= 72; i += 1) {
          const a = (i / 72) * Math.PI * 2;
          const p = projectPoint3D(
            { x: Math.cos(a) * r, y: gridY, z: Math.sin(a) * r },
            cam,
            width,
            height,
          );
          if (!p.visible) continue;
          if (!started) {
            ctx.moveTo(p.sx, p.sy);
            started = true;
          } else {
            ctx.lineTo(p.sx, p.sy);
          }
        }
        ctx.strokeStyle =
          r === 265
            ? 'rgba(56, 189, 248, 0.22)'
            : r === 535
              ? 'rgba(148, 163, 184, 0.14)'
              : 'rgba(148, 163, 184, 0.07)';
        ctx.stroke();
      }
      for (let i = 0; i < 12; i += 1) {
        const a = (i / 12) * Math.PI * 2;
        const p0 = projectPoint3D({ x: Math.cos(a) * 180, y: gridY, z: Math.sin(a) * 180 }, cam, width, height);
        const p1 = projectPoint3D(
          { x: Math.cos(a) * 680, y: gridY, z: Math.sin(a) * 680 },
          cam,
          width,
          height,
        );
        if (p0.visible && p1.visible) {
          ctx.beginPath();
          ctx.moveTo(p0.sx, p0.sy);
          ctx.lineTo(p1.sx, p1.sy);
          ctx.strokeStyle = 'rgba(148, 163, 184, 0.065)';
          ctx.stroke();
        }
      }

      // 预计算所有领域和概念的 3D 投影
      const domainProj = new Map<string, ReturnType<typeof projectPoint3D>>();
      for (const d of scene.domains) {
        domainProj.set(d.facet.id, projectPoint3D(d.pos, cam, width, height));
      }
      const conceptProj = new Map<string, ReturnType<typeof projectPoint3D>>();
      for (const c of scene.concepts) {
        conceptProj.set(c.node.id, projectPoint3D(c.pos, cam, width, height));
      }

      const hasFocus = Boolean(activeFocusId || hoveredDomainId || activeDomainId);

      // 2.5) 赤道网格全息高度基准线 + 足迹光环（建立真实三维高度纵深感）
      for (const d of scene.domains) {
        const pCenter = domainProj.get(d.facet.id);
        const pFoot = projectPoint3D({ x: d.pos.x, y: gridY, z: d.pos.z }, cam, width, height);
        if (!pCenter?.visible || !pFoot.visible) continue;
        const isDomHighlight = focusContext.peerDomainIds.has(d.facet.id);
        const pinAlpha = hasFocus ? (isDomHighlight ? 0.45 : 0.06) : d.isHub ? 0.24 : 0.16;

        ctx.save();
        ctx.beginPath();
        ctx.setLineDash([2, 3]);
        ctx.moveTo(pCenter.sx, pCenter.sy);
        ctx.lineTo(pFoot.sx, pFoot.sy);
        ctx.strokeStyle = hexA(d.facet.color, pinAlpha);
        ctx.lineWidth = 0.9;
        ctx.stroke();

        ctx.setLineDash([]);
        const footRx = Math.max(5, 11 * pFoot.scale);
        ctx.beginPath();
        ctx.ellipse(pFoot.sx, pFoot.sy, footRx, footRx * 0.42, 0, 0, Math.PI * 2);
        ctx.strokeStyle = hexA(d.facet.color, pinAlpha * 1.4);
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.restore();
      }

      // 3) 3D 空间连线（按中点深度排序）
      const drawEdges: Array<{
        depth: number;
        edge: (typeof scene.edges)[number];
        pA: ReturnType<typeof projectPoint3D>;
        pB: ReturnType<typeof projectPoint3D>;
        vA: Vec3;
        vB: Vec3;
      }> = [];

      for (const e of scene.edges) {
        const vA = scene.conceptMap.get(e.srcId)?.pos ?? scene.domainMap.get(e.srcId)?.pos;
        const vB = scene.conceptMap.get(e.dstId)?.pos ?? scene.domainMap.get(e.dstId)?.pos;
        const pA = conceptProj.get(e.srcId) ?? domainProj.get(e.srcId);
        const pB = conceptProj.get(e.dstId) ?? domainProj.get(e.dstId);
        if (!vA || !vB || !pA || !pB || !pA.visible || !pB.visible) continue;
        drawEdges.push({ depth: (pA.depth + pB.depth) * 0.5, edge: e, pA, pB, vA, vB });
      }
      drawEdges.sort((a, b) => b.depth - a.depth);

      for (const item of drawEdges) {
        const { edge, pA, pB, vA, vB } = item;
        const focusDomId = hoveredDomainId ?? activeDomainId;
        const isRelated =
          focusContext.peerIds.has(edge.srcId) && focusContext.peerIds.has(edge.dstId);
        const isDomainFocus =
          focusDomId &&
          (edge.srcId === focusDomId ||
            edge.dstId === focusDomId ||
            scene.conceptMap.get(edge.srcId)?.facetId === focusDomId ||
            scene.conceptMap.get(edge.dstId)?.facetId === focusDomId);

        if (edge.kind === 'pillar-child') {
          // 默认全景不绘制繁杂内部连线，聚焦或悬停领域/节点时再点亮，拒绝视觉嘈杂
          if (!isRelated && !isDomainFocus) continue;
          ctx.beginPath();
          ctx.moveTo(pA.sx, pA.sy);
          ctx.lineTo(pB.sx, pB.sy);
          ctx.strokeStyle = hexA(edge.color, 0.56);
          ctx.lineWidth = Math.max(0.8, 1.2 * ((pA.scale + pB.scale) * 0.5));
          ctx.stroke();
          continue;
        }

        // 3D 空间拱形弧线中点
        const dist3d = Math.hypot(vB.x - vA.x, vB.y - vA.y, vB.z - vA.z);
        const mid3d: Vec3 = {
          x: (vA.x + vB.x) * 0.5,
          y: (vA.y + vB.y) * 0.5 - Math.min(82, dist3d * 0.16),
          z: (vA.z + vB.z) * 0.5,
        };
        const pMid = projectPoint3D(mid3d, cam, width, height);
        if (!pMid.visible) continue;

        ctx.save();
        ctx.beginPath();
        ctx.moveTo(pA.sx, pA.sy);
        ctx.quadraticCurveTo(pMid.sx, pMid.sy, pB.sx, pB.sy);

        if (edge.kind === 'cross-node') {
          const active = Boolean(isRelated || isDomainFocus);
          const alpha = hasFocus ? (active ? 0.94 : 0.05) : 0.42;

          if (active) {
            ctx.save();
            ctx.globalCompositeOperation = 'lighter';
            ctx.strokeStyle = 'rgba(56, 189, 248, 0.28)';
            ctx.lineWidth = 6 * Math.max(0.65, pMid.scale);
            ctx.stroke();
            ctx.restore();
          }

          ctx.setLineDash(active ? [7, 3] : [4, 5]);
          ctx.lineDashOffset = -t * 20;
          ctx.strokeStyle = active ? `rgba(56, 189, 248, ${alpha})` : `rgba(125, 211, 252, ${alpha})`;
          ctx.lineWidth = (active ? 2.2 : 1.1) * Math.max(0.65, pMid.scale);
          ctx.stroke();

          // 极简单点光粒（聚焦时配柔和尾迹）
          if (!hasFocus || active) {
            ctx.setLineDash([]);
            const baseU = (t * 0.3 + (edge.srcId.length % 7) * 0.14) % 1;
            const steps = active ? 3 : 0;
            for (let tail = steps; tail >= 0; tail -= 1) {
              const u = Math.max(0, baseU - tail * 0.02);
              const omt = 1 - u;
              const px = omt * omt * pA.sx + 2 * omt * u * pMid.sx + u * u * pB.sx;
              const py = omt * omt * pA.sy + 2 * omt * u * pMid.sy + u * u * pB.sy;
              const tAlpha = tail === 0 ? (active ? 0.96 : 0.72) : 0.4 - tail * 0.1;
              const tRad = (tail === 0 ? (active ? 2.4 : 1.7) : 1.5 - tail * 0.3) * Math.max(0.65, pMid.scale);
              ctx.fillStyle = `rgba(224, 242, 254, ${tAlpha})`;
              ctx.beginPath();
              ctx.arc(px, py, Math.max(0.8, tRad), 0, Math.PI * 2);
              ctx.fill();
            }
          }

          if (isRelated && edge.label) {
            const mx = 0.25 * pA.sx + 0.5 * pMid.sx + 0.25 * pB.sx;
            const my = 0.25 * pA.sy + 0.5 * pMid.sy + 0.25 * pB.sy;
            ctx.font = '600 10.5px system-ui, -apple-system, sans-serif';
            const tw = ctx.measureText(edge.label).width + 12;
            ctx.fillStyle = 'rgba(7, 13, 28, 0.92)';
            ctx.strokeStyle = 'rgba(56, 189, 248, 0.75)';
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.roundRect(mx - tw * 0.5, my - 9.5, tw, 19, 6);
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = '#e0f2fe';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(edge.label, mx, my + 0.5);
          }
        } else {
          // bridge-domain：静止态保持低噪克制透明度，聚焦时亮起
          const active = Boolean(isRelated || isDomainFocus);
          const alpha = hasFocus ? (active ? 0.85 : 0.04) : 0.22;
          ctx.strokeStyle = hexA(edge.color, alpha);
          ctx.lineWidth = (active ? 2.0 : 1.0) * Math.max(0.6, pMid.scale);
          ctx.stroke();
        }
        ctx.restore();
      }

      // 4) 画家算法汇总绘制 3D 实体：领域球体+倾斜轨道环 + 概念微球 + 八面体桥梁晶体
      type Renderable3D =
        | { kind: 'domain'; depth: number; d: (typeof scene.domains)[number]; p: ReturnType<typeof projectPoint3D> }
        | { kind: 'concept'; depth: number; c: (typeof scene.concepts)[number]; p: ReturnType<typeof projectPoint3D> };

      const renderables: Renderable3D[] = [];
      for (const d of scene.domains) {
        const p = domainProj.get(d.facet.id);
        if (p?.visible) renderables.push({ kind: 'domain', depth: p.depth, d, p });
      }
      for (const c of scene.concepts) {
        const p = conceptProj.get(c.node.id);
        if (p?.visible) renderables.push({ kind: 'concept', depth: p.depth, c, p });
      }
      renderables.sort((a, b) => b.depth - a.depth);

      for (const item of renderables) {
        if (item.kind === 'domain') {
          const { d, p } = item;
          const r = d.radius * p.scale;
          const isDomHighlight = focusContext.peerDomainIds.has(d.facet.id);
          const domAlpha = hasFocus ? (isDomHighlight ? 1 : 0.25) : 1;

          // 3D 倾斜双层轨道环（按前后深度拆分，实现真实球体前后遮挡）
          const ringPts = sampleOrbitRing3D(d.pos, d.orbitRadius, d.tiltX, d.tiltZ, 48);
          const ringProj = ringPts.map((rp) => projectPoint3D(rp, cam, width, height));
          const innerRingPts = d.isHub
            ? []
            : sampleOrbitRing3D(d.pos, d.orbitRadius * 0.68, d.tiltX, d.tiltZ, 36);
          const innerRingProj = innerRingPts.map((rp) => projectPoint3D(rp, cam, width, height));

          const drawRingHalf = (
            pts: ReturnType<typeof projectPoint3D>[],
            wantFront: boolean,
            alphaScale: number,
            lw: number,
          ) => {
            ctx.save();
            ctx.lineWidth = lw;
            for (let i = 0; i < pts.length; i += 1) {
              const rp0 = pts[i];
              const rp1 = pts[(i + 1) % pts.length];
              if (!rp0.visible || !rp1.visible) continue;
              const front = rp0.depth < p.depth;
              if (front !== wantFront) continue;
              ctx.beginPath();
              ctx.moveTo(rp0.sx, rp0.sy);
              ctx.lineTo(rp1.sx, rp1.sy);
              ctx.strokeStyle = hexA(d.facet.color, (front ? 0.42 : 0.14) * alphaScale * domAlpha);
              ctx.stroke();
            }
            ctx.restore();
          };

          // 后半环（位于球体背后）
          drawRingHalf(ringProj, false, 1, Math.max(0.85, 1.2 * p.scale));
          if (innerRingProj.length > 0) {
            drawRingHalf(innerRingProj, false, 0.65, Math.max(0.65, 0.85 * p.scale));
          }

          // 3D 体积星云光晕 + 双形态核心（星门棱镜灯塔 vs 陀螺仪行星太阳）
          ctx.save();
          ctx.globalAlpha = domAlpha;
          const nebulaR = r * (d.isHub ? 3.1 : 4.1);
          const glow = ctx.createRadialGradient(p.sx, p.sy, r * 0.25, p.sx, p.sy, nebulaR);
          glow.addColorStop(0, hexA(d.facet.color, isDomHighlight ? 0.56 : 0.34));
          glow.addColorStop(0.45, hexA(d.facet.color, isDomHighlight ? 0.22 : 0.1));
          glow.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = glow;
          ctx.beginPath();
          ctx.arc(p.sx, p.sy, nebulaR, 0, Math.PI * 2);
          ctx.fill();

          const sphereR = Math.max(4, r);
          if (d.archetype === 'beacon') {
            // 星门灯塔：旋转 3D 双锥晶体（主色调着色）
            const beaconFaces = computeOctahedronFaces(
              d.pos,
              d.radius * 1.15,
              -t * 0.6 + d.rankScore,
              cam,
              width,
              height,
            );
            for (const bf of beaconFaces) {
              ctx.beginPath();
              ctx.moveTo(bf.pts[0].sx, bf.pts[0].sy);
              ctx.lineTo(bf.pts[1].sx, bf.pts[1].sy);
              ctx.lineTo(bf.pts[2].sx, bf.pts[2].sy);
              ctx.closePath();
              ctx.fillStyle = hexA(d.facet.color, 0.35 + bf.shade * 0.58);
              ctx.fill();
              ctx.strokeStyle = hexA('#ffffff', 0.45);
              ctx.lineWidth = 0.9;
              ctx.stroke();
            }
            ctx.strokeStyle = hexA(d.facet.color, 0.85);
            ctx.lineWidth = 1.2;
            ctx.setLineDash([3, 3]);
            ctx.beginPath();
            ctx.arc(p.sx, p.sy, Math.max(7, sphereR * 1.55), 0, Math.PI * 2);
            ctx.stroke();
          } else {
            const sphereGrad = ctx.createRadialGradient(
              p.sx - sphereR * 0.36,
              p.sy - sphereR * 0.36,
              sphereR * 0.08,
              p.sx,
              p.sy,
              sphereR,
            );
            sphereGrad.addColorStop(0, '#ffffff');
            sphereGrad.addColorStop(0.22, d.facet.color);
            sphereGrad.addColorStop(0.75, hexA(d.facet.color, 0.58));
            sphereGrad.addColorStop(1, '#030712');
            ctx.fillStyle = sphereGrad;
            ctx.beginPath();
            ctx.arc(p.sx, p.sy, sphereR, 0, Math.PI * 2);
            ctx.fill();

            // 菲涅尔大气边缘轮廓光 + 精密星象仪表刻度弧
            ctx.strokeStyle = hexA(d.facet.color, isDomHighlight ? 0.9 : 0.52);
            ctx.lineWidth = Math.max(0.9, 1.25 * p.scale);
            ctx.beginPath();
            ctx.arc(p.sx, p.sy, sphereR, 0, Math.PI * 2);
            ctx.stroke();

            if (d.archetype === 'constellation') {
              // 垂直正交进动陀螺仪光环
              const gymPts = sampleOrbitRing3D(
                d.pos,
                sphereR * 1.65 / Math.max(0.4, p.scale),
                d.tiltX + Math.PI * 0.48,
                d.tiltZ + t * 0.2,
                32,
              );
              ctx.save();
              ctx.beginPath();
              let gStarted = false;
              for (const gp of gymPts) {
                const projG = projectPoint3D(gp, cam, width, height);
                if (!projG.visible) continue;
                if (!gStarted) {
                  ctx.moveTo(projG.sx, projG.sy);
                  gStarted = true;
                } else {
                  ctx.lineTo(projG.sx, projG.sy);
                }
              }
              ctx.closePath();
              ctx.strokeStyle = hexA(d.facet.color, isDomHighlight ? 0.55 : 0.24);
              ctx.lineWidth = 0.85;
              ctx.stroke();
              ctx.restore();
            }

            const dialR = sphereR * 1.48;
            const dialRot = t * 0.28 + d.rankScore * 0.1;
            ctx.save();
            ctx.strokeStyle = hexA(d.facet.color, isDomHighlight ? 0.65 : 0.28);
            ctx.lineWidth = 0.9;
            ctx.setLineDash([4, 5]);
            ctx.beginPath();
            ctx.arc(p.sx, p.sy, dialR, dialRot, dialRot + Math.PI * 1.35);
            ctx.stroke();
            ctx.restore();
          }
          ctx.restore();

          // 前半环（掠过球体前方）
          drawRingHalf(ringProj, true, 1, Math.max(0.85, 1.25 * p.scale));
          if (innerRingProj.length > 0) {
            drawRingHalf(innerRingProj, true, 0.65, Math.max(0.65, 0.85 * p.scale));
          }
        } else {
          // 节点用字表示：画布仅在聚焦或桥梁节点处绘制柔和光晕与呼吸脉冲环，不画遮挡文字的实心球
          const { c, p } = item;
          const isMatch = !normalizedQuery || c.node.label.toLowerCase().includes(normalizedQuery);
          const isFocus = focusContext.peerIds.has(c.node.id);
          const nodeAlpha =
            (!isMatch ? 0.16 : 1) * (hasFocus ? (isFocus ? 1 : 0.22) : 1);

          if (c.isBridge || isFocus) {
            ctx.save();
            ctx.globalAlpha = nodeAlpha;
            const haloR = (c.isBridge ? 20 : 18) * p.scale;
            const glowCol = c.isBridge ? '#fbbf24' : c.hasCrossEdge ? '#38bdf8' : c.color;
            const gemGlow = ctx.createRadialGradient(p.sx, p.sy, 2, p.sx, p.sy, haloR);
            gemGlow.addColorStop(0, hexA(glowCol, isFocus ? 0.42 : 0.18));
            gemGlow.addColorStop(1, 'rgba(0,0,0,0)');
            ctx.fillStyle = gemGlow;
            ctx.beginPath();
            ctx.arc(p.sx, p.sy, haloR, 0, Math.PI * 2);
            ctx.fill();

            if (isFocus) {
              const pulse = (t * 1.5) % 1;
              ctx.strokeStyle = hexA(glowCol, (1 - pulse) * 0.8);
              ctx.lineWidth = 1.35;
              ctx.beginPath();
              ctx.arc(p.sx, p.sy, (10 + pulse * 18) * p.scale, 0, Math.PI * 2);
              ctx.stroke();
            }
            ctx.restore();
          }
        }
      }

      ctx.restore();

      // 5) 节点直接以文字居中锚定在各自精确 3D 坐标上（零跳动、零引线、连线直达文字中心）
      for (const d of scene.domains) {
        const el = domainLabelRefs.current.get(d.facet.id);
        const p = domainProj.get(d.facet.id);
        if (!el || !p) continue;
        if (!p.visible || p.sx < -120 || p.sx > width + 120 || p.sy < -80 || p.sy > height + 80) {
          el.style.opacity = '0';
          el.style.pointerEvents = 'none';
          continue;
        }
        const s = Math.max(0.94, Math.min(1.18, p.scale * 1.04));
        const depthOpacity = Math.max(0.92, Math.min(1, 1.52 - p.depth / 2600));
        const isDomHighlight = focusContext.peerDomainIds.has(d.facet.id);
        const finalOpacity = hasFocus ? (isDomHighlight ? 1 : activeDomainId ? 0.14 : 0.22) : depthOpacity;
        el.style.transform = `translate3d(${p.sx.toFixed(1)}px, ${p.sy.toFixed(1)}px, 0) translate(-50%, -50%) scale(${s.toFixed(3)})`;
        el.style.zIndex = String(Math.max(1, Math.round(2400 - p.depth)));
        el.style.opacity = String(finalOpacity.toFixed(3));
        el.style.pointerEvents = 'auto';
      }

      for (const c of scene.concepts) {
        const el = conceptLabelRefs.current.get(c.node.id);
        const p = conceptProj.get(c.node.id);
        if (!el || !p) continue;
        const isMatch = !normalizedQuery || c.node.label.toLowerCase().includes(normalizedQuery);
        const isInHoverDomain = Boolean(
          hoveredDomainId &&
            (c.facetId === hoveredDomainId || c.node.facets.includes(hoveredDomainId)),
        );
        const isInActiveDomain = Boolean(
          activeDomainId &&
            (c.facetId === activeDomainId || c.node.facets.includes(activeDomainId)),
        );
        const isFocus = focusContext.peerIds.has(c.node.id) || isInActiveDomain || isInHoverDomain;
        const shouldShowInSmart =
          c.isBridge ||
          c.hasCrossEdge ||
          isFocus ||
          (Boolean(normalizedQuery) && isMatch) ||
          cam.zoom >= 1.25;

        const visible =
          p.visible &&
          (labelMode === 'all' || shouldShowInSmart) &&
          p.sx > 12 &&
          p.sx < width - 12 &&
          p.sy > 14 &&
          p.sy < height - 14;

        if (!visible) {
          el.style.opacity = '0';
          el.style.pointerEvents = 'none';
          continue;
        }

        const s = Math.max(0.92, Math.min(1.14, p.scale * 0.98));
        const depthOpacity = Math.max(0.9, Math.min(1, 1.5 - p.depth / 2500));
        const finalOpacity =
          (!isMatch ? 0.14 : depthOpacity) *
          (hasFocus ? (isFocus ? 1 : activeDomainId && labelMode === 'smart' ? 0 : 0.18) : 1);

        el.style.transform = `translate3d(${p.sx.toFixed(1)}px, ${p.sy.toFixed(1)}px, 0) translate(-50%, -50%) scale(${s.toFixed(3)})`;
        el.style.zIndex = String(
          Math.max(1, Math.round(2100 - p.depth + (c.isBridge ? 120 : 0) + (isFocus ? 350 : 0))),
        );
        el.style.opacity = String(finalOpacity.toFixed(3));
        el.style.pointerEvents = finalOpacity > 0.15 ? 'auto' : 'none';
      }

      rafId = requestAnimationFrame(renderFrame);
    };

    rafId = requestAnimationFrame(renderFrame);
    return () => cancelAnimationFrame(rafId);
  }, [scene, autoRotate, labelMode, activeFocusId, hoveredDomainId, activeDomainId, focusContext, normalizedQuery]);

  // 鼠标拖拽旋转/平移 + 滚轮缩放
  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button, aside')) return;
    targetCamRef.current = null;
    const isPan = e.button === 2 || e.button === 1 || e.shiftKey;
    dragRef.current = {
      active: true,
      mode: isPan ? 'pan' : 'orbit',
      lastX: e.clientX,
      lastY: e.clientY,
      moved: false,
    };
    velRef.current = { vyaw: 0, vpitch: 0 };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag.active) return;
    const dx = e.clientX - drag.lastX;
    const dy = e.clientY - drag.lastY;
    if (Math.abs(dx) > 2 || Math.abs(dy) > 2) drag.moved = true;
    drag.lastX = e.clientX;
    drag.lastY = e.clientY;

    if (drag.mode === 'orbit') {
      const dyaw = dx * 0.0065;
      const dpitch = dy * 0.0055;
      camRef.current.yaw += dyaw;
      camRef.current.pitch = Math.max(-1.42, Math.min(1.42, camRef.current.pitch + dpitch));
      velRef.current = { vyaw: dyaw * 0.75, vpitch: dpitch * 0.75 };
    } else {
      camRef.current.panX += dx;
      camRef.current.panY += dy;
    }
  };

  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragRef.current.active) {
      dragRef.current.active = false;
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
    }
  };

  const onWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    targetCamRef.current = null;
    const factor = e.deltaY > 0 ? 0.91 : 1.09;
    camRef.current.zoom = Math.max(0.42, Math.min(2.8, camRef.current.zoom * factor));
  };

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
  const bridgeCount = scene.concepts.filter((c) => c.isBridge).length;

  const activeFocusConcept = activeFocusId ? scene.conceptMap.get(activeFocusId) ?? null : null;
  const activeFocusPeers = useMemo(() => {
    if (!activeFocusConcept) return [];
    const list: Array<{ id: string; label: string; relation?: string; color: string }> = [];
    const seen = new Set<string>();
    for (const e of scene.edges) {
      if (e.kind === 'bridge-domain') continue;
      const otherId =
        e.srcId === activeFocusConcept.node.id
          ? e.dstId
          : e.dstId === activeFocusConcept.node.id
            ? e.srcId
            : null;
      if (!otherId || seen.has(otherId)) continue;
      const peer = scene.conceptMap.get(otherId);
      if (!peer) continue;
      seen.add(otherId);
      list.push({
        id: peer.node.id,
        label: peer.node.label,
        relation: e.label,
        color: peer.color,
      });
    }
    return list.slice(0, 8);
  }, [activeFocusConcept, scene]);

  return (
    <div className={`galaxy-wrap${isFullscreen ? ' is-fullscreen' : ''}`} ref={wrapRef}>
      <header className="galaxy-header">
        <div className="galaxy-title">
          <span className="galaxy-title-icon">
            <Box size={14} />
          </span>
          <b>Python 本体 · 3D 星系模型</b>
          <div className="galaxy-stats">
            <span className="galaxy-stat-pill">领域 {graph.facets.length}</span>
            <span className="galaxy-stat-pill">概念 {totalConcepts}（不重复）</span>
            <span className="galaxy-stat-pill is-amber">3D 晶体桥梁 {bridgeCount}</span>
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
            className={`galaxy-btn${autoRotate ? ' is-on' : ''}`}
            onClick={() => setAutoRotate((v) => !v)}
            title="开启/暂停 3D 自转"
          >
            {autoRotate ? <Pause size={13} /> : <Play size={13} />}
            <span>{autoRotate ? '自转中' : '已暂停'}</span>
          </button>

          <button
            type="button"
            className={`galaxy-btn${labelMode === 'all' ? ' is-on' : ''}`}
            onClick={() => setLabelMode((m) => (m === 'smart' ? 'all' : 'smart'))}
            title="简洁全景只显示领域与关键桥梁；全量模式显示全部概念标签"
          >
            <Eye size={13} />
            <span>{labelMode === 'all' ? '全量概念' : '简洁全景'}</span>
          </button>

          <button
            type="button"
            className="galaxy-btn"
            onClick={() => setViewPreset('top')}
            title="3D 俯视图"
          >
            <Compass size={13} />
            <span>俯视</span>
          </button>

          <button
            type="button"
            className="galaxy-btn"
            onClick={() => setViewPreset('iso')}
            title="重置 3D 视角"
          >
            <RotateCcw size={13} />
            <span>重置</span>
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

      <div
        className="galaxy-3d-stage"
        ref={stageRef}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onWheel={onWheel}
        onContextMenu={(e) => e.preventDefault()}
      >
        <canvas ref={canvasRef} className="galaxy-3d-canvas" />

        <div className="galaxy-3d-labels">
          {scene.domains.map((d) => (
            <div
              key={d.facet.id}
              ref={(el) => {
                if (el) domainLabelRefs.current.set(d.facet.id, el);
                else domainLabelRefs.current.delete(d.facet.id);
              }}
              className={`galaxy-3d-domain-label${d.isHub ? ' is-hub' : ''}${focusContext.peerDomainIds.has(d.facet.id) ? ' is-highlight' : ''}`}
              style={{ '--facet-color': d.facet.color } as React.CSSProperties}
              onMouseEnter={() => setHoveredDomainId(d.facet.id)}
              onMouseLeave={() => setHoveredDomainId(null)}
              onClick={() => focusDomain(d.facet.id)}
              title="点击聚焦放大该领域"
            >
              <span className="galaxy-domain-dot" style={{ background: d.facet.color }} />
              <b>{d.facet.label}</b>
              <span className="galaxy-3d-count">{d.totalCount}</span>
            </div>
          ))}

          {scene.concepts.map((c) => {
            const isSelected = selectedNodeId === c.node.id;
            const isPeer = focusContext.peerIds.has(c.node.id);
            return (
              <button
                key={c.node.id}
                type="button"
                ref={(el) => {
                  if (el) conceptLabelRefs.current.set(c.node.id, el);
                  else conceptLabelRefs.current.delete(c.node.id);
                }}
                className={`galaxy-3d-node-label${c.isBridge ? ' is-bridge' : ''}${c.hasCrossEdge ? ' is-linked' : ''}${c.isPillar ? ' is-pillar' : ''}${isSelected || isPeer ? ' is-selected' : ''}`}
                style={{ '--facet-color': c.color } as React.CSSProperties}
                onMouseEnter={() => setHoveredNodeId(c.node.id)}
                onMouseLeave={() => setHoveredNodeId(null)}
                onClick={() => handleSelectNode(c.node.id)}
              >
                <span>
                  {c.isBridge && <em className="galaxy-3d-bridge-diamond">◆ </em>}
                  {c.node.label}
                </span>
                {c.isBridge && (
                  <small className="galaxy-3d-bridge-tag">
                    ×{c.node.facets.length}
                  </small>
                )}
              </button>
            );
          })}
        </div>

        {/* 左侧星座雷达导航：一键 3D 滑翔聚焦 */}
        <aside className={`galaxy-3d-dock${dockCollapsed ? ' is-collapsed' : ''}`}>
          <div className="galaxy-3d-dock-head">
            <span>{dockCollapsed ? '星域' : '星域导航'}</span>
            <button
              type="button"
              className="galaxy-3d-dock-toggle"
              onClick={() => setDockCollapsed((v) => !v)}
              title={dockCollapsed ? '展开星域导航' : '收起星域导航'}
            >
              {dockCollapsed ? '▸' : '◂'}
            </button>
          </div>
          {!dockCollapsed && (
            <div className="galaxy-3d-dock-list">
              <button
                type="button"
                className={`galaxy-3d-dock-item${!activeDomainId ? ' is-active' : ''}`}
                onClick={() => setViewPreset('iso')}
              >
                <span className="galaxy-domain-dot" style={{ background: '#38bdf8' }} />
                <span className="galaxy-3d-dock-name">全景星系</span>
                <span className="galaxy-3d-count">{totalConcepts}</span>
              </button>
              {scene.domains.map((d) => (
                <button
                  key={d.facet.id}
                  type="button"
                  className={`galaxy-3d-dock-item${activeDomainId === d.facet.id ? ' is-active' : ''}`}
                  onMouseEnter={() => setHoveredDomainId(d.facet.id)}
                  onMouseLeave={() => setHoveredDomainId(null)}
                  onClick={() => focusDomain(d.facet.id)}
                >
                  <span className="galaxy-domain-dot" style={{ background: d.facet.color }} />
                  <span className="galaxy-3d-dock-name">{d.facet.label}</span>
                  <span className="galaxy-3d-dock-type" title={d.isHub ? '跨界星门灯塔' : '主星系'}>
                    {d.isHub ? '◆' : '●'}
                  </span>
                  <span className="galaxy-3d-count">{d.totalCount}</span>
                </button>
              ))}
            </div>
          )}
        </aside>

        {activeFocusConcept && (
          <aside className="galaxy-3d-inspector">
            <div className="galaxy-3d-inspector-head">
              <span
                className="galaxy-domain-dot"
                style={{ background: activeFocusConcept.color }}
              />
              <b>{activeFocusConcept.node.label}</b>
              <span className="galaxy-3d-inspector-facets">
                {activeFocusConcept.node.facets
                  .map((fid) => facetById.get(fid)?.label ?? fid)
                  .join(' × ')}
              </span>
            </div>
            {activeFocusPeers.length > 0 && (
              <div className="galaxy-3d-inspector-peers">
                {activeFocusPeers.map((peer) => (
                  <button
                    key={peer.id}
                    type="button"
                    className="galaxy-3d-peer-pill"
                    onClick={() => handleSelectNode(peer.id, true)}
                    title="点击飞向并选中该关联节点"
                  >
                    {peer.relation && <em>{peer.relation}</em>}
                    <span>{peer.label}</span>
                  </button>
                ))}
              </div>
            )}
          </aside>
        )}

        <div className="galaxy-3d-hud">
          <span>左键拖拽：360° 旋转</span>
          <span>滚轮：缩放景深</span>
          <span>右键 / Shift+拖拽：平移</span>
          <span>点击领域：聚焦放大</span>
          <span className="galaxy-3d-legend">
            <i className="is-cyan" /> 节点直连
          </span>
          <span className="galaxy-3d-legend">
            <i className="is-amber" /> 3D 晶体桥梁
          </span>
        </div>
      </div>
    </div>
  );
}
