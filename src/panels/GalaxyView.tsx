import {
  useState,
  useRef,
  useEffect,
  useMemo,
  useCallback,
  memo,
} from 'react';
import {
  Box,
  ChevronLeft,
  ChevronRight,
  Compass,
  Crosshair,
  Eye,
  Maximize2,
  Minimize2,
  Minus,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Search,
  X,
} from 'lucide-react';
import { useGraphStore } from '../store/useGraph';
import { buildGalaxyGraph } from '../knowledge/galaxy';
import {
  buildGalaxyScene3D,
  computeOctahedronFaces,
  computeVisibleConceptLabels,
  estimateLabelDimensions,
  fitCameraToPoints3D,
  hexA,
  hitTestGalaxy3D,
  projectPoint3D,
  sampleOrbitRing3D,
  zoomCameraAtPoint,
  type Camera3D,
  type CameraFitInsets,
  type Concept3D,
  type HitTestTarget,
  type LabelCandidate,
  type LabelObstacle,
  type Vec3,
} from '../knowledge/galaxy3d';
import { loadConceptBlocks } from '../knowledge/conceptBlocksPersistence';
import { subscribeDataFileChanges } from '../knowledge/dataFileSync';
import {
  PYTHON_CORE_ONTOLOGY_BLOCKS,
  PYTHON_CORE_ONTOLOGY_CONNECTIONS,
} from './pythonOntologyData';

const MIN_ZOOM = 0.35;
const MAX_ZOOM = 3.2;

const DEFAULT_CAMERA: Camera3D = {
  yaw: 0.52,
  pitch: 0.72,
  zoom: 0.5,
  panX: 0,
  panY: 0,
  fov: 880,
};

const CAMERA_PITCH_MIN = -1.42;
const CAMERA_PITCH_MAX = 1.42;
const TOP_PITCH = 1.42;
const FRONT_PITCH = 0.08;

/**
 * 概念标签独立成 memo 组件：悬停/聚焦只改变少数标签的 selected/peer 布尔值，
 * 其余标签直接跳过 reconcile，避免一次 hover 就重渲染全部上千个标签。
 */
const ConceptLabel = memo(function ConceptLabel({
  concept,
  selected,
  peer,
  facetById,
  registerRef,
  onHover,
  onLeave,
  onSelect,
}: {
  concept: Concept3D;
  selected: boolean;
  peer: boolean;
  facetById: ReadonlyMap<string, { color: string; label: string }>;
  registerRef: (id: string, el: HTMLButtonElement | null) => void;
  onHover: (id: string) => void;
  onLeave: () => void;
  onSelect: (id: string) => void;
}) {
  const c = concept;
  const bridgeHostColors = c.isBridge
    ? [...new Set(c.node.facets)]
        .map((fid) => facetById.get(fid)?.color)
        .filter((col): col is string => Boolean(col))
    : [];
  const bridgeHostLabels = c.isBridge
    ? [...new Set(c.node.facets)]
        .map((fid) => facetById.get(fid)?.label)
        .filter((label): label is string => Boolean(label))
    : [];
  const bridgeRing =
    bridgeHostColors.length > 1
      ? `conic-gradient(${bridgeHostColors
          .map((col, i) => {
            const from = (i * 100) / bridgeHostColors.length;
            const to = ((i + 1) * 100) / bridgeHostColors.length;
            return `${col} ${from.toFixed(1)}% ${to.toFixed(1)}%`;
          })
          .join(', ')})`
      : undefined;
  return (
    <button
      type="button"
      ref={(el) => registerRef(c.node.id, el)}
      className={`galaxy-3d-node-label${c.isBridge ? ' is-bridge' : ''}${c.hasCrossEdge ? ' is-linked' : ''}${c.isPillar ? ' is-pillar' : ''}${selected || peer ? ' is-selected' : ''}`}
      style={{ '--facet-color': c.color } as React.CSSProperties}
      title={bridgeHostLabels.length > 1 ? `交叉：${bridgeHostLabels.join(' × ')}` : undefined}
      onMouseEnter={() => onHover(c.node.id)}
      onMouseLeave={onLeave}
      onClick={() => onSelect(c.node.id)}
    >
      {bridgeRing && (
        <span
          className="galaxy-3d-bridge-ring"
          style={{ backgroundImage: bridgeRing }}
          aria-hidden="true"
        />
      )}
      <span>
        {c.isBridge && <em className="galaxy-3d-bridge-diamond">◆ </em>}
        {c.node.label}
      </span>
      {c.isBridge && (
        <small className="galaxy-3d-bridge-tag">×{c.node.facets.length}</small>
      )}
    </button>
  );
});

export default function GalaxyView() {
  const nodePool = useGraphStore((s) => s.nodePool);
  const storeSelectedNodeId = useGraphStore((s) => s.selectedNodeId);
  const ensureNodeContent = useGraphStore((s) => s.ensureNodeContent);
  const addNotification = useGraphStore((s) => s.addNotification);
  const setSelectedNodeOnly = useGraphStore((s) => s.setSelectedNodeOnly);
  const openCard = useGraphStore((s) => s.openCard);

  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);
  const [hoveredDomainId, setHoveredDomainId] = useState<string | null>(null);
  const [activeDomainId, setActiveDomainId] = useState<string | null>(null);
  const [hoveredPair, setHoveredPair] = useState<{ a: string; b: string } | null>(null);
  const [focusedPair, setFocusedPair] = useState<{ a: string; b: string } | null>(null);
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [dockQuery, setDockQuery] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [matchCursor, setMatchCursor] = useState(0);
  const [autoRotate, setAutoRotate] = useState(false);
  const [labelMode, setLabelMode] = useState<'smart' | 'all'>('all');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [zoomPct, setZoomPct] = useState(Math.round(DEFAULT_CAMERA.zoom * 100));

  const wrapRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const dockRef = useRef<HTMLElement>(null);
  const rightStackRef = useRef<HTMLDivElement>(null);
  const domainLabelRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const conceptLabelRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const labelOffsetRef = useRef<Map<string, { dx: number; dy: number }>>(new Map());
  const viewportViewRef = useRef<{
    width: number;
    height: number;
    safeX: number;
    safeY: number;
  } | null>(null);
  const cameraInsetsRef = useRef<CameraFitInsets | null>(null);

  const camRef = useRef<Camera3D>({ ...DEFAULT_CAMERA });
  const autoFitRef = useRef(true);
  const cameraUserAdjustedRef = useRef(false);
  const targetCamRef = useRef<Camera3D | null>(null);
  const velRef = useRef({ vyaw: 0, vpitch: 0 });
  const dragRef = useRef<{
    active: boolean;
    mode: 'orbit' | 'pan';
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
    moved: boolean;
  }>({ active: false, mode: 'orbit', startX: 0, startY: 0, lastX: 0, lastY: 0, moved: false });

  const lastHitTargetsRef = useRef<{
    domains: HitTestTarget[];
    concepts: HitTestTarget[];
  }>({ domains: [], concepts: [] });

  const scheduleRenderRef = useRef<(immediate?: boolean) => void>(() => {});
  const nebCacheRef = useRef<{ key: string; c1: HTMLCanvasElement; c2: HTMLCanvasElement } | null>(null);
  const lastZoomPctRef = useRef(Math.round(DEFAULT_CAMERA.zoom * 100));
  const syncZoomBadge = useCallback((zoom: number) => {
    const pct = Math.round(zoom * 100);
    if (pct !== lastZoomPctRef.current) {
      lastZoomPctRef.current = pct;
      setZoomPct(pct);
    }
  }, []);

  // 底册 = 积木画布真源。与目录树共用 /api/data-events 同步通道：
  // 文件被外部改写（脚本、另一个标签页、积木画布保存）时重新装载，
  // 避免「目录树已经更新、星系还停在打开页面时的旧底册」。
  const [substrate, setSubstrate] = useState({
    blocks: PYTHON_CORE_ONTOLOGY_BLOCKS,
    connections: PYTHON_CORE_ONTOLOGY_CONNECTIONS,
  });
  useEffect(() => {
    let cancelled = false;
    let reloadSeq = 0;
    const reload = () => {
      const seq = ++reloadSeq;
      void loadConceptBlocks({
        blocks: PYTHON_CORE_ONTOLOGY_BLOCKS,
        connections: PYTHON_CORE_ONTOLOGY_CONNECTIONS,
      }).then((result) => {
        // 只采用最后一次请求的结果，防止旧响应覆盖新底册
        if (cancelled || seq !== reloadSeq || result.source === 'defaults') return;
        setSubstrate({ blocks: result.save.blocks, connections: result.save.connections });
      });
    };
    reload();
    const unsubscribe = subscribeDataFileChanges((message) => {
      if (message.file === 'concept-blocks.json') reload();
    });
    return () => {
      cancelled = true;
      unsubscribe();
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

  // 领域壳的三圈 3D 采样只跟场景有关，预先算好；渲染循环里只做投影，
  // 避免每帧重复 15×3×56 次三角函数。
  const shellRings3D = useMemo(() => {
    const map = new Map<string, Vec3[][]>();
    for (const d of scene.domains) {
      map.set(d.facet.id, [
        sampleOrbitRing3D(d.pos, d.shellRadius, 0.14, d.tiltZ * 0.6, 56),
        sampleOrbitRing3D(d.pos, d.shellRadius, Math.PI * 0.5, d.tiltZ + 0.42, 56),
        sampleOrbitRing3D(d.pos, d.shellRadius, Math.PI * 0.44, Math.PI * 0.5 - 0.22, 56),
      ]);
    }
    return map;
  }, [scene]);

  // 取景只关心真实概念与领域中心；领域壳半径通过 inset 留白兜底。
  const sceneFitPoints = useMemo(
    () => [...scene.concepts.map((c) => c.pos), ...scene.domains.map((d) => d.pos)],
    [scene],
  );

  // 左右两侧都是实心悬浮面板，取景和飞行都必须避开；
  // 面板收起时按实际 DOM 宽度回退，避免把镜头推到不存在的空白里。
  const getCameraInsets = useCallback((): CameraFitInsets => {
    const stage = stageRef.current;
    const fallbackDockWidth = dockCollapsed ? 70 : 204;
    if (!stage) return { left: fallbackDockWidth, right: 354, top: 16, bottom: 64 };
    const rect = stage.getBoundingClientRect();
    const dockRect = dockRef.current?.getBoundingClientRect();
    const stackRect = rightStackRef.current?.getBoundingClientRect();
    const left = dockRect && dockRect.width > 0
      ? Math.max(20, dockRect.right - rect.left + 14)
      : fallbackDockWidth;
    const right = stackRect && stackRect.width > 0 && stackRect.height > 0
      ? Math.max(20, rect.right - stackRect.left + 14)
      : 28;
    return { left, right, top: 16, bottom: 64 };
  }, [dockCollapsed]);

  const getFocusViewport = useCallback(() => {
    const stage = stageRef.current;
    if (!stage) return { x: 0, y: 0 };
    const rect = stage.getBoundingClientRect();
    const insets = getCameraInsets();
    const usableW = Math.max(120, rect.width - insets.left - insets.right);
    return {
      x: insets.left + usableW * 0.5,
      y: insets.top + Math.max(100, rect.height - insets.top - insets.bottom) * 0.5,
    };
  }, [getCameraInsets]);

  const fitSceneCamera = useCallback(
    (yaw: number, pitch: number): Camera3D | null => {
      const stage = stageRef.current;
      if (!stage) return null;
      return fitCameraToPoints3D(
        sceneFitPoints,
        {
          ...DEFAULT_CAMERA,
          yaw,
          pitch,
          zoom: DEFAULT_CAMERA.zoom,
          panX: 0,
          panY: 0,
        },
        stage.clientWidth,
        stage.clientHeight,
        getCameraInsets(),
        MIN_ZOOM,
        MAX_ZOOM,
      );
    },
    [sceneFitPoints, getCameraInsets],
  );

  // 交叉领域：由多宿主概念（桥梁）反推领域对，替代连线成为「谁与谁交叉」的主表达
  const crossDomain = useMemo(() => {
    const pairConcepts = new Map<string, { a: string; b: string; ids: string[]; labels: string[] }>();
    const domainPartners = new Map<string, Set<string>>();
    for (const c of scene.concepts) {
      const facets = [...new Set(c.node.facets)].filter((fid) => scene.domainMap.has(fid));
      if (facets.length < 2) continue;
      for (let i = 0; i < facets.length; i += 1) {
        for (let j = i + 1; j < facets.length; j += 1) {
          const [a, b] = facets[i] < facets[j] ? [facets[i], facets[j]] : [facets[j], facets[i]];
          const key = `${a}::${b}`;
          let entry = pairConcepts.get(key);
          if (!entry) {
            entry = { a, b, ids: [], labels: [] };
            pairConcepts.set(key, entry);
          }
          entry.ids.push(c.node.id);
          entry.labels.push(c.node.label);
          if (!domainPartners.has(a)) domainPartners.set(a, new Set());
          if (!domainPartners.has(b)) domainPartners.set(b, new Set());
          domainPartners.get(a)!.add(b);
          domainPartners.get(b)!.add(a);
        }
      }
    }
    const pairs = [...pairConcepts.values()]
      .map((p) => ({
        ...p,
        key: `${p.a}::${p.b}`,
        labelA: facetById.get(p.a)?.label ?? p.a,
        labelB: facetById.get(p.b)?.label ?? p.b,
        colorA: facetById.get(p.a)?.color ?? '#38bdf8',
        colorB: facetById.get(p.b)?.color ?? '#fbbf24',
      }))
      .sort(
        (x, y) =>
          y.ids.length - x.ids.length ||
          (facetById.get(x.a)?.label ?? x.a).localeCompare(facetById.get(y.a)?.label ?? y.a),
      );
    return { pairs, pairMap: new Map(pairs.map((p) => [p.key, p])), domainPartners };
  }, [scene.concepts, scene.domainMap, facetById]);

  const activeFocusId = hoveredNodeId ?? selectedNodeId;

  // 悬停/选中的桥梁节点 → 它所属的交叉领域对（让交叉场随概念一起点亮）
  const nodeCrossPair = useMemo(() => {
    if (!activeFocusId) return null;
    const c = scene.conceptMap.get(activeFocusId);
    if (!c?.isBridge) return null;
    const facets = [...new Set(c.node.facets)].filter((fid) => scene.domainMap.has(fid));
    if (facets.length < 2) return null;
    const [a, b] = facets[0] < facets[1] ? [facets[0], facets[1]] : [facets[1], facets[0]];
    return crossDomain.pairMap.get(`${a}::${b}`) ?? null;
  }, [activeFocusId, scene.conceptMap, scene.domainMap, crossDomain]);

  const activeCrossPair = useMemo(() => {
    if (focusedPair) {
      const [a, b] = focusedPair.a < focusedPair.b ? [focusedPair.a, focusedPair.b] : [focusedPair.b, focusedPair.a];
      return crossDomain.pairMap.get(`${a}::${b}`) ?? null;
    }
    if (hoveredPair) {
      const [a, b] = hoveredPair.a < hoveredPair.b ? [hoveredPair.a, hoveredPair.b] : [hoveredPair.b, hoveredPair.a];
      return crossDomain.pairMap.get(`${a}::${b}`) ?? null;
    }
    if (hoveredDomainId) {
      const partners = [...(crossDomain.domainPartners.get(hoveredDomainId) ?? [])];
      if (partners.length === 1) {
        const other = partners[0];
        const [a, b] = hoveredDomainId < other ? [hoveredDomainId, other] : [other, hoveredDomainId];
        const pair = crossDomain.pairMap.get(`${a}::${b}`);
        if (pair) return pair;
      }
    }
    return nodeCrossPair;
  }, [focusedPair, hoveredPair, hoveredDomainId, nodeCrossPair, crossDomain]);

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
      for (const partner of crossDomain.domainPartners.get(hoveredDomainId) ?? []) {
        peerDomainIds.add(partner);
      }
    }
    if (activeDomainId) {
      peerDomainIds.add(activeDomainId);
    }
    if (activeCrossPair) {
      peerDomainIds.add(activeCrossPair.a);
      peerDomainIds.add(activeCrossPair.b);
      for (const id of activeCrossPair.ids) peerIds.add(id);
    }
    return { peerIds, peerDomainIds };
  }, [activeFocusId, hoveredDomainId, activeDomainId, activeCrossPair, scene, crossDomain]);

  const normalizedQuery = searchQuery.trim().toLowerCase();

  // canonical nodeId -> 星系概念块 id（用于与右栏反向同步）
  const blockIdByNodeId = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of scene.concepts) {
      if (c.node.nodeId && !map.has(c.node.nodeId)) {
        map.set(c.node.nodeId, c.node.id);
      }
    }
    return map;
  }, [scene.concepts]);

  useEffect(() => {
    if (!storeSelectedNodeId) {
      setSelectedNodeId((prev) => {
        if (!prev) return prev;
        const c = scene.conceptMap.get(prev);
        return c?.node.nodeId ? null : prev;
      });
      return;
    }
    const matchedBlockId = blockIdByNodeId.get(storeSelectedNodeId);
    if (matchedBlockId) {
      setSelectedNodeId((prev) => (prev === matchedBlockId ? prev : matchedBlockId));
    }
  }, [storeSelectedNodeId, blockIdByNodeId, scene.conceptMap]);

  // 搜索匹配列表（精确/前缀优先，其次包含与节点权重）
  const matchedConcepts = useMemo(() => {
    if (!normalizedQuery) return [];
    const list: Array<{ id: string; score: number }> = [];
    for (const c of scene.concepts) {
      const label = c.node.label.toLowerCase();
      if (!label.includes(normalizedQuery)) continue;
      const exact = label === normalizedQuery ? 3000 : label.startsWith(normalizedQuery) ? 1500 : 0;
      list.push({ id: c.node.id, score: exact + c.rankScore });
    }
    list.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
    return list.map((item) => item.id);
  }, [normalizedQuery, scene.concepts]);

  const matchedIdSet = useMemo(() => new Set(matchedConcepts), [matchedConcepts]);
  const activeMatchId = matchedConcepts.length > 0
    ? matchedConcepts[Math.min(matchCursor, matchedConcepts.length - 1)]
    : null;

  useEffect(() => {
    setMatchCursor(0);
  }, [normalizedQuery]);

  const flyToWorldPos = useCallback((pos: Vec3, targetZoom = 1.48) => {
    const stage = stageRef.current;
    if (!stage) return;
    cameraUserAdjustedRef.current = true;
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
      const focus = getFocusViewport();
      probeCam.panX = focus.x - p.sx;
      probeCam.panY = focus.y - p.sy;
    }
    targetCamRef.current = probeCam;
    scheduleRenderRef.current();
  }, [getFocusViewport]);

  const handleSelectNode = useCallback(
    (id: string, flyTo = false) => {
      const c = scene.conceptMap.get(id);
      if (!c) return;
      cameraUserAdjustedRef.current = true;
      setAutoRotate(false);
      setSelectedNodeId(id);
      if (flyTo) {
        flyToWorldPos(c.pos, 1.56);
      }
      const facetNames = c.node.facets.map((f) => facetById.get(f)?.label ?? f);
      if (c.node.nodeId && nodePool[c.node.nodeId]) {
        setSelectedNodeOnly(c.node.nodeId);
        void ensureNodeContent(c.node.nodeId);
        openCard(c.node.nodeId);
        addNotification(`已选中「${c.node.label}」，右侧解释卡可查看详情`, 'info');
      } else {
        addNotification(`概念「${c.node.label}」（${facetNames.join(' × ')}）`, 'info');
      }
      scheduleRenderRef.current(true);
    },
    [
      scene.conceptMap,
      facetById,
      nodePool,
      setSelectedNodeOnly,
      ensureNodeContent,
      openCard,
      addNotification,
      flyToWorldPos,
    ],
  );

  const handleHoverConcept = useCallback((id: string) => {
    setHoveredNodeId(id);
  }, []);

  const handleLeaveConcept = useCallback(() => {
    setHoveredNodeId(null);
  }, []);

  const registerConceptLabel = useCallback(
    (id: string, el: HTMLButtonElement | null) => {
      if (el) conceptLabelRefs.current.set(id, el);
      else conceptLabelRefs.current.delete(id);
    },
    [],
  );

  const clearSelection = useCallback(() => {
    setAutoRotate(false);
    setSelectedNodeId(null);
    setActiveDomainId(null);
    setFocusedPair(null);
    setHoveredPair(null);
    if (storeSelectedNodeId) openCard(null);
    scheduleRenderRef.current(true);
  }, [storeSelectedNodeId, openCard]);

  const stepSearchMatch = useCallback(
    (delta: number) => {
      if (matchedConcepts.length === 0) return;
      const nextIdx =
        (matchCursor + delta + matchedConcepts.length) % matchedConcepts.length;
      setMatchCursor(nextIdx);
      handleSelectNode(matchedConcepts[nextIdx], true);
    },
    [matchedConcepts, matchCursor, handleSelectNode],
  );

  const setViewPreset = useCallback((preset: 'iso' | 'top' | 'front') => {
    cameraUserAdjustedRef.current = true;
    velRef.current = { vyaw: 0, vpitch: 0 };
    setAutoRotate(false);
    setActiveDomainId(null);
    setFocusedPair(null);
    const fitted = preset === 'iso'
      ? fitSceneCamera(DEFAULT_CAMERA.yaw, DEFAULT_CAMERA.pitch)
      : fitSceneCamera(0, preset === 'top' ? TOP_PITCH : FRONT_PITCH);
    targetCamRef.current = fitted ?? (
      preset === 'iso'
        ? { ...DEFAULT_CAMERA }
        : {
            ...camRef.current,
            yaw: 0,
            pitch: preset === 'top' ? TOP_PITCH : FRONT_PITCH,
            zoom: preset === 'top' ? 0.76 : 0.85,
            panX: 0,
            panY: 0,
          }
    );
    scheduleRenderRef.current();
  }, [fitSceneCamera]);

  const zoomBy = useCallback(
    (factor: number) => {
      const stage = stageRef.current;
      if (!stage) return;
      cameraUserAdjustedRef.current = true;
      targetCamRef.current = null;
      const next = zoomCameraAtPoint(
        camRef.current,
        factor,
        stage.clientWidth * 0.5,
        stage.clientHeight * 0.5,
        stage.clientWidth,
        stage.clientHeight,
        MIN_ZOOM,
        MAX_ZOOM,
      );
      camRef.current = next;
      syncZoomBadge(next.zoom);
      scheduleRenderRef.current(true);
    },
    [syncZoomBadge],
  );

  const focusDomain = useCallback(
    (facetId: string) => {
      const d = scene.domainMap.get(facetId);
      if (!d) return;
      cameraUserAdjustedRef.current = true;
      setAutoRotate(false);
      setFocusedPair(null);
      setActiveDomainId((prev) => {
        if (prev === facetId) {
          targetCamRef.current = fitSceneCamera(DEFAULT_CAMERA.yaw, DEFAULT_CAMERA.pitch)
            ?? { ...DEFAULT_CAMERA };
          scheduleRenderRef.current(true);
          return null;
        }
        flyToWorldPos(d.pos, d.isHub ? 1.15 : 0.86);
        return facetId;
      });
    },
    [scene.domainMap, flyToWorldPos, fitSceneCamera],
  );

  // 交叉领域对聚焦：飞到两域中点，双域同亮，共享桥梁概念强制显名
  const focusCrossPair = useCallback(
    (a: string, b: string) => {
      cameraUserAdjustedRef.current = true;
      const next = focusedPair && focusedPair.a === a && focusedPair.b === b ? null : { a, b };
      setFocusedPair(next);
      setActiveDomainId(null);
      setSelectedNodeId(null);
      setAutoRotate(false);
      if (!next) {
        targetCamRef.current = fitSceneCamera(DEFAULT_CAMERA.yaw, DEFAULT_CAMERA.pitch)
          ?? { ...DEFAULT_CAMERA };
        scheduleRenderRef.current(true);
        return;
      }
      const dA = scene.domainMap.get(a);
      const dB = scene.domainMap.get(b);
      if (!dA || !dB) return;
      const mid: Vec3 = {
        x: (dA.pos.x + dB.pos.x) * 0.5,
        y: (dA.pos.y + dB.pos.y) * 0.5,
        z: (dA.pos.z + dB.pos.z) * 0.5,
      };
      flyToWorldPos(mid, 0.95);
    },
    [focusedPair, scene.domainMap, flyToWorldPos, fitSceneCamera],
  );

  // 底册异步载入会把默认快照替换成真实数据：只要用户还没动过相机，
  // 场景一换就重新取景，避免停在旧底册的包围盒上（首屏常见“图很小/偏一边”）。
  useEffect(() => {
    if (cameraUserAdjustedRef.current) return;
    autoFitRef.current = true;
    scheduleRenderRef.current(true);
  }, [scene]);

  // 3D 渲染循环（按需调度：静止且无动画时自动停帧，节省 CPU/GPU）
  useEffect(() => {
    let rafId = 0;
    let startTime = performance.now();
    let disposed = false;
    cameraInsetsRef.current = null;

    const renderFrame = (now: number) => {
      rafId = 0;
      if (disposed) return;
      const t = (now - startTime) * 0.001;
      const stage = stageRef.current;
      const canvas = canvasRef.current;
      if (!stage || !canvas) return;

      const width = stage.clientWidth || 1200;
      const height = stage.clientHeight || 720;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      if (canvas.width !== Math.floor(width * dpr) || canvas.height !== Math.floor(height * dpr)) {
        canvas.width = Math.floor(width * dpr);
        canvas.height = Math.floor(height * dpr);
      }

      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      // 更新相机平滑飞跃插值、惯性与自动旋转
      const cam = camRef.current;
      const lastView = viewportViewRef.current;
      const sizeChanged = Boolean(
        lastView && (lastView.width !== width || lastView.height !== height),
      );
      // 面板宽度只在布局变化时重测；逐帧 getBoundingClientRect 会强制布局，
      // 旋转/惯性动画期间代价明显。
      if (!cameraInsetsRef.current || sizeChanged) {
        cameraInsetsRef.current = getCameraInsets();
      }
      const insets = cameraInsetsRef.current;

      // 首帧自动取景：按当前容器真实可用区域装下整张星图
      if (autoFitRef.current && width > 320 && height > 240) {
        autoFitRef.current = false;
        const fitted = fitCameraToPoints3D(
          sceneFitPoints,
          { ...cam, panX: 0, panY: 0 },
          width,
          height,
          insets,
          MIN_ZOOM,
          MAX_ZOOM,
        );
        if (fitted) Object.assign(cam, fitted);
      }

      // 窗口/全屏/侧栏变化后，把同一视觉中心搬到新的安全区中心。
      // 只按容器中心补偿会在右侧详情面板展开时把星系推到面板底下。
      const safeX = insets.left + Math.max(120, width - insets.left - insets.right) * 0.5;
      const safeY = insets.top + Math.max(100, height - insets.top - insets.bottom) * 0.5;
      const viewChanged = Boolean(
        lastView &&
          (sizeChanged ||
            Math.abs(lastView.safeX - safeX) > 0.5 ||
            Math.abs(lastView.safeY - safeY) > 0.5),
      );
      if (lastView && viewChanged) {
        if (!cameraUserAdjustedRef.current) {
          const fitted = fitCameraToPoints3D(
            sceneFitPoints,
            { ...cam, panX: 0, panY: 0 },
            width,
            height,
            insets,
            MIN_ZOOM,
            MAX_ZOOM,
          );
          if (fitted) Object.assign(cam, fitted);
        } else {
          const dx = safeX - lastView.safeX;
          const dy = safeY - lastView.safeY;
          cam.panX += dx;
          cam.panY += dy;
          if (targetCamRef.current) {
            targetCamRef.current = {
              ...targetCamRef.current,
              panX: targetCamRef.current.panX + dx,
              panY: targetCamRef.current.panY + dy,
            };
          }
        }
      }
      viewportViewRef.current = { width, height, safeX, safeY };

      const targetCam = targetCamRef.current;
      let isAnimating = false;
      if (!dragRef.current.active) {
        if (targetCam) {
          isAnimating = true;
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
            Object.assign(cam, targetCam);
            targetCamRef.current = null;
            isAnimating = false;
          }
        }
        // 目标镜头结束后同一帧继续判断惯性和自转，
        // 否则会停在最后一帧、按钮却仍显示「自转中」。
        if (!targetCamRef.current) {
          if (Math.abs(velRef.current.vyaw) > 0.0001 || Math.abs(velRef.current.vpitch) > 0.0001) {
            isAnimating = true;
            cam.yaw += velRef.current.vyaw;
            cam.pitch = Math.max(
              CAMERA_PITCH_MIN,
              Math.min(CAMERA_PITCH_MAX, cam.pitch + velRef.current.vpitch),
            );
            velRef.current.vyaw *= 0.91;
            velRef.current.vpitch *= 0.91;
          } else if (autoRotate && !hoveredNodeId && !hoveredDomainId && !activeDomainId) {
            isAnimating = true;
            cam.yaw += 0.00075;
          }
        }
      } else {
        isAnimating = true;
      }
      syncZoomBadge(cam.zoom);

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, width, height);

      // 0) 视差深空星云光晕：整层烘焙成位图后按偏移量 blit。
      // 每帧重建两个全屏径向渐变是软件光栅下最贵的固定开销之一；
      // 星云只是平移，缓存后每帧只付一次 drawImage。
      const nebShiftX = Math.sin(cam.yaw) * 140;
      const nebShiftY = Math.sin(cam.pitch) * 80;
      const NEB_MARGIN = 150;
      const nebKey = `${Math.round(width)}x${Math.round(height)}`;
      let nebCache = nebCacheRef.current;
      if (!nebCache || nebCache.key !== nebKey) {
        const w2 = width + NEB_MARGIN * 2;
        const h2 = height + NEB_MARGIN * 2;
        const bake = (
          cx: number,
          cy: number,
          radius: number,
          color: string,
        ): HTMLCanvasElement => {
          const c = document.createElement('canvas');
          c.width = Math.ceil(w2);
          c.height = Math.ceil(h2);
          const bctx = c.getContext('2d');
          if (bctx) {
            const g = bctx.createRadialGradient(cx, cy, 20, cx, cy, radius);
            g.addColorStop(0, color);
            g.addColorStop(1, 'rgba(0, 0, 0, 0)');
            bctx.fillStyle = g;
            bctx.fillRect(0, 0, w2, h2);
          }
          return c;
        };
        nebCache = {
          key: nebKey,
          c1: bake(
            width * 0.28 + NEB_MARGIN,
            height * 0.34 + NEB_MARGIN,
            width * 0.42,
            'rgba(56, 189, 248, 0.08)',
          ),
          c2: bake(
            width * 0.74 + NEB_MARGIN,
            height * 0.68 + NEB_MARGIN,
            width * 0.38,
            'rgba(245, 158, 11, 0.065)',
          ),
        };
        nebCacheRef.current = nebCache;
      }
      const nebW = width + NEB_MARGIN * 2;
      const nebH = height + NEB_MARGIN * 2;
      ctx.drawImage(
        nebCache.c1,
        -NEB_MARGIN - nebShiftX,
        -NEB_MARGIN - nebShiftY,
        nebW,
        nebH,
      );
      ctx.drawImage(
        nebCache.c2,
        -NEB_MARGIN - nebShiftX * 0.8,
        -NEB_MARGIN - nebShiftY * 0.8,
        nebW,
        nebH,
      );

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

      // 2) 布局由真实内连驱动，不再绘制固定赤道星盘；深空只保留星云与粒子

      // 预计算所有领域和概念的 3D 投影
      const domainProj = new Map<string, ReturnType<typeof projectPoint3D>>();
      for (const d of scene.domains) {
        domainProj.set(d.facet.id, projectPoint3D(d.pos, cam, width, height));
      }
      const conceptProj = new Map<string, ReturnType<typeof projectPoint3D>>();
      for (const c of scene.concepts) {
        conceptProj.set(c.node.id, projectPoint3D(c.pos, cam, width, height));
      }

      const hasFocus = Boolean(
        activeFocusId || hoveredDomainId || activeDomainId || focusedPair || hoveredPair,
      );

      // 2.5) 领域标签锚点：基于屏幕空间贪心避让，把标签放到壳边缘并保持彼此可读
      interface DomainLabelBox {
        x0: number;
        y0: number;
        x1: number;
        y1: number;
      }
      const domainLabelPos = new Map<
        string,
        { sx: number; sy: number; scale: number; depth: number }
      >();
      const domainLabelBoxes: DomainLabelBox[] = [];
      const labelOverlapArea = (a: DomainLabelBox, b: DomainLabelBox) =>
        Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) *
        Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
      const staticLabelObstacles: DomainLabelBox[] = [
        { x0: 0, y0: 0, x1: 206, y1: Math.min(height, 480) },
      ];
      if (activeFocusId) {
        staticLabelObstacles.push({ x0: width - 372, y0: 0, x1: width, y1: 196 });
      }

      const labelDomainOrder = [...scene.domains].sort((a, b) => {
        const pa = domainProj.get(a.facet.id);
        const pb = domainProj.get(b.facet.id);
        const ha = focusContext.peerDomainIds.has(a.facet.id) ? 1 : 0;
        const hb = focusContext.peerDomainIds.has(b.facet.id) ? 1 : 0;
        if (ha !== hb) return hb - ha;
        if (a.totalCount !== b.totalCount) return b.totalCount - a.totalCount;
        return (pa?.depth ?? 0) - (pb?.depth ?? 0);
      });

      for (const d of labelDomainOrder) {
        const p = domainProj.get(d.facet.id);
        if (!p?.visible) continue;
        // 低倍全景里先隐藏无独有成员的抽象领域标签，避免核心区标签打架；
        // 拉近、悬停或聚焦后自动浮现，星域导航始终可直达。
        if (
          d.isHub &&
          cam.zoom < 0.9 &&
          !focusContext.peerDomainIds.has(d.facet.id) &&
          activeDomainId !== d.facet.id
        ) {
          continue;
        }
        const est = estimateLabelDimensions(d.facet.label, false);
        const scale = Math.max(0.82, Math.min(1.1, 0.72 + p.scale * 0.28));
        const bw = (est.w + 16) * scale;
        const bh = 26 * scale;
        const shellPx = d.shellRadius * p.scale;
        const outward =
          Math.abs(p.sx - width * 0.5) < 24 && Math.abs(p.sy - height * 0.5) < 24
            ? -Math.PI / 2
            : Math.atan2(p.sy - height * 0.5, p.sx - width * 0.5);
        const maxR = Math.max(240, Math.min(310, Math.min(width, height) * 0.42));
        const radii = [
          Math.max(30, shellPx * 0.55),
          Math.max(58, shellPx * 0.78),
          Math.max(90, shellPx * 0.98),
          Math.max(130, shellPx * 1.18),
          Math.max(180, shellPx * 1.42),
          maxR,
        ].map((r) => Math.min(r, maxR));

        let best: { sx: number; sy: number; score: number } | null = null;
        for (let ri = 0; ri < radii.length; ri += 1) {
          for (let ai = 0; ai < 16; ai += 1) {
            const ang = outward + (ai / 16) * Math.PI * 2;
            const sx = Math.max(60, Math.min(width - 60, p.sx + Math.cos(ang) * radii[ri]));
            const sy = Math.max(24, Math.min(height - 24, p.sy + Math.sin(ang) * radii[ri]));
            const box: DomainLabelBox = {
              x0: sx - bw * 0.5,
              y0: sy - bh * 0.5,
              x1: sx + bw * 0.5,
              y1: sy + bh * 0.5,
            };
            const angleDiff = Math.abs(
              Math.atan2(Math.sin(ang - outward), Math.cos(ang - outward)),
            );
            let score = ri * 8 + angleDiff * 12;
            for (const other of domainLabelBoxes) {
              const overlap = labelOverlapArea(box, other);
              if (overlap > 0) score += 1e7 + overlap * 12;
            }
            for (const other of staticLabelObstacles) {
              const overlap = labelOverlapArea(box, other);
              if (overlap > 0) score += 1e8 + overlap * 20;
            }
            if (box.x0 < 8) score += 1e6 + (8 - box.x0) * 30;
            if (box.x1 > width - 8) score += 1e6 + (box.x1 - width + 8) * 30;
            if (box.y0 < 8) score += 1e6 + (8 - box.y0) * 30;
            if (box.y1 > height - 8) score += 1e6 + (box.y1 - height + 8) * 30;
            if (box.x0 < p.sx + 14 && box.x1 > p.sx - 14 && box.y0 < p.sy + 14 && box.y1 > p.sy - 14) {
              score += 18;
            }
            if (!best || score < best.score) best = { sx, sy, score };
          }
        }
        if (!best) continue;
        domainLabelPos.set(d.facet.id, {
          sx: best.sx,
          sy: best.sy,
          scale,
          depth: p.depth,
        });
        domainLabelBoxes.push({
          x0: best.sx - bw * 0.5,
          y0: best.sy - bh * 0.5,
          x1: best.sx + bw * 0.5,
          y1: best.sy + bh * 0.5,
        });
      }

      const shellRingProj = new Map<string, Array<Array<ReturnType<typeof projectPoint3D>>>>();
      for (const d of scene.domains) {
        const rings = shellRings3D.get(d.facet.id) ?? [];
        shellRingProj.set(
          d.facet.id,
          rings.map((ring) => ring.map((rp) => projectPoint3D(rp, cam, width, height))),
        );
      }

      const shellDim = (facetId: string) => {
        if (!hasFocus) return 1;
        return focusContext.peerDomainIds.has(facetId) ? 1.65 : 0.14;
      };

      const drawShellHalf = (
        d: (typeof scene.domains)[number],
        p: ReturnType<typeof projectPoint3D>,
        wantFront: boolean,
      ) => {
        const rings = shellRingProj.get(d.facet.id);
        if (!rings) return;
        const dim = shellDim(d.facet.id);
        const baseAlpha = wantFront ? 0.19 : 0.095;
        const ringWeights = [1, 0.72, 0.54];
        for (let ri = 0; ri < rings.length; ri += 1) {
          const ring = rings[ri];
          ctx.beginPath();
          let drew = false;
          for (let i = 0; i < ring.length; i += 1) {
            const rp0 = ring[i];
            const rp1 = ring[(i + 1) % ring.length];
            if (!rp0.visible || !rp1.visible) continue;
            if ((rp0.depth < p.depth) !== wantFront) continue;
            ctx.moveTo(rp0.sx, rp0.sy);
            ctx.lineTo(rp1.sx, rp1.sy);
            drew = true;
          }
          if (!drew) continue;
          ctx.strokeStyle = hexA(d.facet.color, baseAlpha * (ringWeights[ri] ?? 0.6) * dim);
          ctx.lineWidth = Math.max(0.62, (wantFront ? 1.18 : 0.95) * p.scale);
          ctx.stroke();
        }
      };

      const shellOrder = [...scene.domains].sort(
        (a, b) => (domainProj.get(b.facet.id)?.depth ?? 0) - (domainProj.get(a.facet.id)?.depth ?? 0),
      );

      for (const d of shellOrder) {
        const p = domainProj.get(d.facet.id);
        if (!p?.visible) continue;
        const dim = shellDim(d.facet.id);
        const shellPx = d.shellRadius * p.scale;
        if (shellPx < 10) continue;

        // 壳内星云填充：成员概念浸泡在领域空间里，而不是悬在空壳外
        const fill = ctx.createRadialGradient(
          p.sx,
          p.sy - shellPx * 0.08,
          shellPx * 0.06,
          p.sx,
          p.sy,
          shellPx,
        );
        fill.addColorStop(0, hexA(d.facet.color, 0.075 * dim));
        fill.addColorStop(0.55, hexA(d.facet.color, 0.03 * dim));
        fill.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = fill;
        ctx.beginPath();
        ctx.arc(p.sx, p.sy, shellPx, 0, Math.PI * 2);
        ctx.fill();

        drawShellHalf(d, p, false);

        // 领域标签与核心之间的微弱引力丝
        const pLabel = domainLabelPos.get(d.facet.id);
        if (pLabel && shellPx > 26) {
          ctx.save();
          ctx.beginPath();
          ctx.setLineDash([2, 5]);
          ctx.moveTo(pLabel.sx, pLabel.sy);
          ctx.lineTo(p.sx, p.sy);
          ctx.strokeStyle = hexA(d.facet.color, 0.26 * dim);
          ctx.lineWidth = 0.75;
          ctx.stroke();
          ctx.restore();
        }

        // 嵌套支柱子壳（支柱拥有 ≥2 个子概念时才出现）
        const showNest = hasFocus ? focusContext.peerDomainIds.has(d.facet.id) : cam.zoom >= 1.02;
        if (showNest) {
          for (const nest of d.pillarNests) {
            const nestRings = [
              sampleOrbitRing3D(nest.pos, nest.radius, d.tiltX, d.tiltZ, 28),
              sampleOrbitRing3D(nest.pos, nest.radius, Math.PI * 0.5, d.tiltZ + 0.5, 28),
            ];
            for (let ri = 0; ri < nestRings.length; ri += 1) {
              const proj = nestRings[ri].map((np) => projectPoint3D(np, cam, width, height));
              ctx.beginPath();
              let started = false;
              for (const np of proj) {
                if (!np.visible) continue;
                if (!started) {
                  ctx.moveTo(np.sx, np.sy);
                  started = true;
                } else {
                  ctx.lineTo(np.sx, np.sy);
                }
              }
              if (!started) continue;
              ctx.closePath();
              ctx.strokeStyle = hexA(d.facet.color, (ri === 0 ? 0.26 : 0.17) * dim);
              ctx.lineWidth = Math.max(0.6, 0.8 * p.scale);
              ctx.stroke();
            }
          }
        }
      }

      // 3) 交叉领域表达：不画任何连线，改用「双域交叉场 + 重叠壳透镜」呈现交叉关系
      const pairScreen = (a: string, b: string) => {
        const pa = domainProj.get(a);
        const pb = domainProj.get(b);
        const da = scene.domainMap.get(a);
        const db = scene.domainMap.get(b);
        if (!pa?.visible || !pb?.visible || !da || !db) return null;
        return { pa, pb, ra: da.shellRadius * pa.scale, rb: db.shellRadius * pb.scale };
      };

      // 3a) 所有真实重叠的领域壳：在交叠区点亮双色透镜，让「交叉」成为几何事实
      for (const pair of crossDomain.pairs) {
        const geo = pairScreen(pair.a, pair.b);
        if (!geo) continue;
        const dist = Math.hypot(geo.pb.sx - geo.pa.sx, geo.pb.sy - geo.pa.sy);
        if (dist <= 1 || dist >= geo.ra + geo.rb) continue;
        const isActive = activeCrossPair?.key === pair.key;
        const lensAlpha = isActive ? 0.3 : hasFocus ? 0.05 : 0.11;
        ctx.save();
        ctx.beginPath();
        ctx.arc(geo.pa.sx, geo.pa.sy, geo.ra, 0, Math.PI * 2);
        ctx.clip();
        ctx.beginPath();
        ctx.arc(geo.pb.sx, geo.pb.sy, geo.rb, 0, Math.PI * 2);
        ctx.clip();
        const lensGrad = ctx.createLinearGradient(geo.pa.sx, geo.pa.sy, geo.pb.sx, geo.pb.sy);
        lensGrad.addColorStop(0, hexA(pair.colorA, lensAlpha));
        lensGrad.addColorStop(1, hexA(pair.colorB, lensAlpha));
        ctx.fillStyle = lensGrad;
        ctx.fillRect(0, 0, width, height);
        ctx.restore();
      }

      // 3b) 聚焦/悬停的领域对：双域之间铺一张交叉场，把共享概念包进同一片光域
      if (activeCrossPair) {
        const geo = pairScreen(activeCrossPair.a, activeCrossPair.b);
        if (geo) {
          const cx = (geo.pa.sx + geo.pb.sx) * 0.5;
          const cy = (geo.pa.sy + geo.pb.sy) * 0.5;
          const ang = Math.atan2(geo.pb.sy - geo.pa.sy, geo.pb.sx - geo.pa.sx);
          const halfSpan = Math.hypot(geo.pb.sx - geo.pa.sx, geo.pb.sy - geo.pa.sy) * 0.5 +
            Math.max(geo.ra, geo.rb) * 0.74;
          const thick = Math.max(geo.ra, geo.rb) * 0.94;
          ctx.save();
          ctx.translate(cx, cy);
          ctx.rotate(ang);
          const field = ctx.createRadialGradient(0, 0, 4, 0, 0, Math.max(8, halfSpan));
          field.addColorStop(0, hexA(activeCrossPair.colorA, 0.15));
          field.addColorStop(0.52, hexA(activeCrossPair.colorB, 0.1));
          field.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = field;
          ctx.beginPath();
          ctx.ellipse(0, 0, halfSpan, thick, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.setLineDash([5, 6]);
          ctx.lineDashOffset = -t * 12;
          ctx.strokeStyle = hexA(activeCrossPair.colorA, 0.42);
          ctx.lineWidth = 1.4;
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.strokeStyle = hexA(activeCrossPair.colorB, 0.34);
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.ellipse(0, 0, halfSpan * 0.72, thick * 0.72, 0, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();

          // 3c) 交叉核心：中点双色晶体 + 呼吸环 + 连向共享概念的归属辐条
          const shared = activeCrossPair.ids
            .map((id) => conceptProj.get(id))
            .filter((cp): cp is NonNullable<typeof cp> => Boolean(cp?.visible));
          const breathe = 0.5 + 0.5 * Math.sin(t * 2.4);
          const coreR = Math.max(4.4, Math.min(7.4, Math.max(geo.ra, geo.rb) * 0.05));
          for (const cp of shared) {
            ctx.save();
            ctx.strokeStyle = hexA('#fbbf24', 0.2 + breathe * 0.16);
            ctx.lineWidth = 1;
            ctx.setLineDash([3, 5]);
            ctx.lineDashOffset = -t * 16;
            ctx.beginPath();
            ctx.moveTo(cx, cy);
            ctx.lineTo(cp.sx, cp.sy);
            ctx.stroke();
            ctx.restore();
          }
          ctx.save();
          ctx.translate(cx, cy);
          ctx.strokeStyle = hexA('#fde68a', 0.24 + breathe * 0.24);
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.arc(0, 0, coreR * (1.85 + breathe * 0.45), 0, Math.PI * 2);
          ctx.stroke();
          ctx.rotate(Math.PI / 4);
          const coreGrad = ctx.createLinearGradient(-coreR, -coreR, coreR, coreR);
          coreGrad.addColorStop(0, hexA(activeCrossPair.colorA, 0.95));
          coreGrad.addColorStop(1, hexA(activeCrossPair.colorB, 0.95));
          ctx.fillStyle = coreGrad;
          ctx.strokeStyle = 'rgba(254, 243, 199, 0.92)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.rect(-coreR * 0.72, -coreR * 0.72, coreR * 1.44, coreR * 1.44);
          ctx.fill();
          ctx.stroke();
          ctx.restore();
          // 共享概念数徽标
          ctx.save();
          ctx.font = `600 ${Math.max(10, Math.min(13, 11 * Math.max(geo.pa.scale, geo.pb.scale)))}px ui-sans-serif, system-ui, sans-serif`;
          ctx.textAlign = 'left';
          ctx.textBaseline = 'middle';
          const badge = `◆${activeCrossPair.ids.length}`;
          const bw = ctx.measureText(badge).width;
          const bh = 16;
          const bx = cx + coreR * 1.7;
          const by = cy - coreR * 1.7;
          const br = 8;
          ctx.beginPath();
          ctx.moveTo(bx + br, by - bh / 2);
          ctx.arcTo(bx + bw + 8, by - bh / 2, bx + bw + 8, by + bh / 2, br);
          ctx.arcTo(bx + bw + 8, by + bh / 2, bx, by + bh / 2, br);
          ctx.arcTo(bx, by + bh / 2, bx, by - bh / 2, br);
          ctx.arcTo(bx, by - bh / 2, bx + bw + 8, by - bh / 2, br);
          ctx.closePath();
          ctx.fillStyle = 'rgba(24, 20, 8, 0.74)';
          ctx.strokeStyle = hexA('#fbbf24', 0.55);
          ctx.lineWidth = 1;
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = '#fde68a';
          ctx.fillText(badge, bx + 4, by);
          ctx.restore();
        }
      }

      // 4) 画家算法汇总绘制 3D 实体：领域核 + 概念星点 + 八面体桥梁晶体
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

            // 多域归属环：每一段弧 = 一个宿主领域，几段就是跨几个领域
            if (c.isBridge) {
              const hosts = [...new Set(c.node.facets)]
                .map((fid) => facetById.get(fid))
                .filter((f): f is NonNullable<typeof f> => Boolean(f));
              if (hosts.length > 0) {
                const ringR = Math.max(9, 10.5 * p.scale);
                const seg = (Math.PI * 2) / hosts.length;
                const gap = Math.min(0.16, seg * 0.16);
                const spin = t * 0.35 + (c.node.id.length % 5) * 0.3;
                ctx.lineWidth = Math.max(1.6, 2.1 * p.scale);
                for (let hi = 0; hi < hosts.length; hi += 1) {
                  const start = spin + hi * seg + gap * 0.5;
                  ctx.strokeStyle = hexA(hosts[hi].color, 0.9);
                  ctx.beginPath();
                  ctx.arc(p.sx, p.sy, ringR, start, start + seg - gap);
                  ctx.stroke();
                }
              }
            }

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

      // 4.5) 壳前半球：覆盖在成员星点之上，形成真正的空间包裹
      for (const d of shellOrder) {
        const p = domainProj.get(d.facet.id);
        if (!p?.visible) continue;
        drawShellHalf(d, p, true);
      }

      ctx.restore();

      // 5) 屏幕碰撞避让 + 同步 DOM 标签 + 未展标签的概念退化为可点击星点
      const domainObstacles: LabelObstacle[] = [];
      const domainHitTargets: HitTestTarget[] = [];
      const conceptHitTargets: HitTestTarget[] = [];

      for (const d of scene.domains) {
        const el = domainLabelRefs.current.get(d.facet.id);
        const p = domainLabelPos.get(d.facet.id);
        const coreP = domainProj.get(d.facet.id);
        if (!el || !coreP) continue;
        if (!p) {
          el.style.opacity = '0';
          el.style.pointerEvents = 'none';
          continue;
        }
        if (p.sx < -120 || p.sx > width + 120 || p.sy < -80 || p.sy > height + 80) {
          el.style.opacity = '0';
          el.style.pointerEvents = 'none';
          continue;
        }
        const s = p.scale;
        const depthOpacity = Math.max(0.92, Math.min(1, 1.52 - coreP.depth / 2600));
        const isDomHighlight = focusContext.peerDomainIds.has(d.facet.id);
        const finalOpacity = hasFocus ? (isDomHighlight ? 1 : activeDomainId ? 0.14 : 0.22) : depthOpacity;
        el.style.transform = `translate3d(${p.sx.toFixed(1)}px, ${p.sy.toFixed(1)}px, 0) translate(-50%, -50%) scale(${s.toFixed(3)})`;
        el.style.zIndex = String(Math.max(1, Math.round(2400 - coreP.depth)));
        el.style.opacity = String(finalOpacity.toFixed(3));
        el.style.pointerEvents = 'auto';

        const est = estimateLabelDimensions(d.facet.label, false);
        domainObstacles.push({ sx: p.sx, sy: p.sy, w: (est.w + 32) * s, h: 28 * s });
        domainHitTargets.push({
          id: d.facet.id,
          sx: coreP.sx,
          sy: coreP.sy,
          depth: coreP.depth,
          hitRadius: Math.max(18, Math.min(150, d.shellRadius * coreP.scale * 0.62)),
        });
      }

      const labelCandidates: LabelCandidate[] = [];
      const conceptMeta = new Map<
        string,
        { isMatch: boolean; isFocus: boolean; p: ReturnType<typeof projectPoint3D>; forceVisible: boolean }
      >();

      for (const c of scene.concepts) {
        const p = conceptProj.get(c.node.id);
        if (!p || !p.visible || p.sx <= 12 || p.sx >= width - 12 || p.sy <= 14 || p.sy >= height - 14) {
          continue;
        }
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
        const isPairBridge = Boolean(
          activeCrossPair && activeCrossPair.ids.includes(c.node.id),
        );
        const shouldShowInSmart =
          c.isBridge ||
          c.hasCrossEdge ||
          isFocus ||
          isPairBridge ||
          (Boolean(normalizedQuery) && isMatch) ||
          cam.zoom >= 1.25;

        const forceVisible =
          c.node.id === activeFocusId ||
          c.node.id === activeMatchId ||
          isPairBridge ||
          (Boolean(normalizedQuery) && isMatch && matchedConcepts.length <= 16) ||
          focusContext.peerIds.has(c.node.id);

        conceptMeta.set(c.node.id, { isMatch, isFocus: isFocus || isPairBridge, p, forceVisible });
        conceptHitTargets.push({
          id: c.node.id,
          sx: p.sx,
          sy: p.sy,
          depth: p.depth,
          hitRadius: c.isBridge ? 11 : 9,
        });

        if (labelMode === 'smart' && !shouldShowInSmart) continue;
        if (normalizedQuery && !isMatch && !focusContext.peerIds.has(c.node.id)) continue;

        const { w, h } = estimateLabelDimensions(c.node.label, c.isBridge);
        const s = Math.max(0.92, Math.min(1.14, p.scale * 0.98));
        labelCandidates.push({
          id: c.node.id,
          sx: p.sx,
          sy: p.sy,
          w: w * s,
          h: h * s,
          priority:
            (c.isBridge ? 600 : 0) +
            (c.hasCrossEdge ? 240 : 0) +
            c.rankScore * 2 -
            p.depth * 0.08,
          forceVisible,
        });
      }

      const visibleLabelIds = computeVisibleConceptLabels(
        labelCandidates,
        width,
        height,
        64,
        domainObstacles,
      );

      // 5.5) 为被碰撞避让隐藏标签的概念在 Canvas 上绘制高可读微星点。
      // 上千个微点按「颜色 + 透明度 + 半径」分组，每组只 fill 一次，
      // 避免逐点 beginPath/fill 在软件光栅下产生大量绘制调用。
      ctx.save();
      ctx.scale(dpr, dpr);
      const dotGroups = new Map<
        string,
        { color: string; alpha: number; r: number; pts: Array<[number, number]> }
      >();
      for (const c of scene.concepts) {
        const meta = conceptMeta.get(c.node.id);
        if (!meta) continue;
        if (visibleLabelIds.has(c.node.id)) continue;
        const { p, isMatch, isFocus } = meta;
        const alpha =
          (!isMatch ? 0.14 : 0.78) *
          (hasFocus ? (isFocus ? 0.95 : 0.18) : 1);
        const dotR = (c.isBridge ? 3.2 : 2.1) * Math.max(0.75, Math.min(1.35, p.scale));
        const r = Math.round(dotR * 2) / 2;
        const a = Math.round(alpha * 20) / 20;
        const color = c.isBridge ? '#fbbf24' : c.color;
        const key = `${color}|${a}|${r}`;
        let group = dotGroups.get(key);
        if (!group) {
          group = { color, alpha: a, r, pts: [] };
          dotGroups.set(key, group);
        }
        group.pts.push([p.sx, p.sy]);
      }
      for (const group of dotGroups.values()) {
        ctx.fillStyle = hexA(group.color, group.alpha);
        ctx.beginPath();
        for (const [x, y] of group.pts) {
          ctx.moveTo(x + group.r, y);
          ctx.arc(x, y, group.r, 0, Math.PI * 2);
        }
        ctx.fill();
      }
      ctx.restore();

      lastHitTargetsRef.current = { domains: domainHitTargets, concepts: conceptHitTargets };

      for (const c of scene.concepts) {
        const el = conceptLabelRefs.current.get(c.node.id);
        const meta = conceptMeta.get(c.node.id);
        if (!el) continue;
        if (!meta || !visibleLabelIds.has(c.node.id)) {
          // 隐藏标签直接移出布局/合成树：上千个 opacity:0 的绝对定位标签
          // 仍会参与样式与合成，是旋转时的主要固定开销。
          if (el.style.display !== 'none') {
            el.style.display = 'none';
            el.style.opacity = '0';
            el.style.pointerEvents = 'none';
          }
          continue;
        }
        if (el.style.display === 'none') el.style.display = '';
        const { p, isMatch, isFocus } = meta;
        const s = Math.max(0.92, Math.min(1.14, p.scale * 0.98));
        const depthOpacity = Math.max(0.9, Math.min(1, 1.5 - p.depth / 2500));
        const finalOpacity =
          (!isMatch ? 0.14 : depthOpacity) *
          (hasFocus ? (isFocus ? 1 : activeDomainId && labelMode === 'smart' ? 0 : 0.18) : 1);

        const transform = `translate3d(${p.sx.toFixed(1)}px, ${p.sy.toFixed(1)}px, 0) translate(-50%, -50%) scale(${s.toFixed(3)})`;
        if (el.style.transform !== transform) el.style.transform = transform;
        const zIndex = String(
          Math.max(
            1,
            Math.round(
              2100 -
                p.depth +
                (c.isBridge ? 120 : 0) +
                (isFocus ? 350 : 0) +
                (c.node.id === activeMatchId ? 420 : 0),
            ),
          ),
        );
        if (el.style.zIndex !== zIndex) el.style.zIndex = zIndex;
        const opacity = String(finalOpacity.toFixed(3));
        if (el.style.opacity !== opacity) el.style.opacity = opacity;
        const pointerEvents = finalOpacity > 0.15 ? 'auto' : 'none';
        if (el.style.pointerEvents !== pointerEvents) el.style.pointerEvents = pointerEvents;
      }

      // 只有相机/自动旋转等真正会改变画面的动画才持续出帧；
      // 悬停/聚焦只重绘一帧（由依赖变化触发），不再让高亮状态常驻 60fps。
      const needsNext = isAnimating;
      stage.dataset.renderState = needsNext ? 'active' : 'idle';
      if (needsNext) {
        rafId = requestAnimationFrame(renderFrame);
      }
    };

    const hasFocusState = Boolean(
      activeFocusId || hoveredDomainId || activeDomainId || focusedPair || hoveredPair,
    );
    let focusTimer = 0;
    const scheduleRender = (immediate = false) => {
      if (disposed || rafId || focusTimer) return;
      const cameraBusy =
        autoRotate ||
        dragRef.current.active ||
        Boolean(targetCamRef.current) ||
        Math.abs(velRef.current.vyaw) > 0.0001 ||
        Math.abs(velRef.current.vpitch) > 0.0001;
      // 悬停/聚焦：等指针停稳 90ms 再整帧重绘。
      // 鼠标扫过一排标签时每次 hover 都重绘整幕是最大交互开销，这里直接合并掉。
      if (!immediate && hasFocusState && !cameraBusy) {
        focusTimer = window.setTimeout(() => {
          focusTimer = 0;
          if (!disposed && !rafId) rafId = requestAnimationFrame(renderFrame);
        }, 90);
        return;
      }
      rafId = requestAnimationFrame(renderFrame);
    };
    scheduleRenderRef.current = scheduleRender;

    const ro = typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(() => {
          // 舞台或左右面板尺寸变化时重新量取景框；
          // 左侧导航的 200ms 收展动画也靠这里逐帧跟随，最终停在准确位置。
          cameraInsetsRef.current = null;
          scheduleRender(true);
        })
      : null;
    if (ro) {
      if (stageRef.current) ro.observe(stageRef.current);
      if (dockRef.current) ro.observe(dockRef.current);
      if (rightStackRef.current) ro.observe(rightStackRef.current);
    }

    scheduleRender();
    return () => {
      disposed = true;
      if (rafId) cancelAnimationFrame(rafId);
      if (focusTimer) window.clearTimeout(focusTimer);
      ro?.disconnect();
    };
  }, [
    scene,
    sceneFitPoints,
    getCameraInsets,
    shellRings3D,
    autoRotate,
    labelMode,
    activeFocusId,
    activeMatchId,
    matchedConcepts.length,
    hoveredNodeId,
    hoveredDomainId,
    activeDomainId,
    focusContext,
    normalizedQuery,
    syncZoomBadge,
    crossDomain,
    activeCrossPair,
    facetById,
  ]);

  // 鼠标拖拽旋转/平移 + Canvas 星点拾取 + 滚轮缩放
  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button, aside, input')) return;
    cameraUserAdjustedRef.current = true;
    setAutoRotate(false);
    targetCamRef.current = null;
    const isPan = e.button === 2 || e.button === 1 || e.shiftKey;
    dragRef.current = {
      active: true,
      mode: isPan ? 'pan' : 'orbit',
      startX: e.clientX,
      startY: e.clientY,
      lastX: e.clientX,
      lastY: e.clientY,
      moved: false,
    };
    velRef.current = { vyaw: 0, vpitch: 0 };
    e.currentTarget.setPointerCapture(e.pointerId);
    scheduleRenderRef.current(true);
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (drag.active) {
      const dx = e.clientX - drag.lastX;
      const dy = e.clientY - drag.lastY;
      if (Math.abs(e.clientX - drag.startX) > 3 || Math.abs(e.clientY - drag.startY) > 3) {
        drag.moved = true;
      }
      drag.lastX = e.clientX;
      drag.lastY = e.clientY;

      if (drag.mode === 'orbit') {
        const dyaw = dx * 0.0065;
        const dpitch = dy * 0.0055;
        camRef.current.yaw += dyaw;
        camRef.current.pitch = Math.max(
          CAMERA_PITCH_MIN,
          Math.min(CAMERA_PITCH_MAX, camRef.current.pitch + dpitch),
        );
        velRef.current = { vyaw: dyaw * 0.75, vpitch: dpitch * 0.75 };
      } else {
        camRef.current.panX += dx;
        camRef.current.panY += dy;
      }
      scheduleRenderRef.current();
      return;
    }

    const stage = stageRef.current;
    if (!stage) return;
    if ((e.target as HTMLElement).closest('button, aside, input, .galaxy-3d-domain-label')) {
      stage.style.cursor = '';
      return;
    }
    const rect = stage.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const hit = hitTestGalaxy3D(
      mx,
      my,
      lastHitTargetsRef.current.domains,
      lastHitTargetsRef.current.concepts,
    );
    stage.style.cursor = hit ? 'pointer' : '';
    if (hit?.kind === 'concept') {
      if (hoveredNodeId !== hit.id) setHoveredNodeId(hit.id);
      if (hoveredDomainId !== null) setHoveredDomainId(null);
    } else if (hit?.kind === 'domain') {
      if (hoveredDomainId !== hit.id) setHoveredDomainId(hit.id);
      if (hoveredNodeId !== null) setHoveredNodeId(null);
    } else {
      if (hoveredNodeId !== null) setHoveredNodeId(null);
      if (hoveredDomainId !== null) setHoveredDomainId(null);
    }
  };

  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const wasActive = dragRef.current.active;
    const wasMoved = dragRef.current.moved;
    if (wasActive) {
      dragRef.current.active = false;
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
    }

    if (wasActive && !wasMoved && e.button === 0) {
      const stage = stageRef.current;
      if (!stage) return;
      const rect = stage.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      const hit = hitTestGalaxy3D(
        mx,
        my,
        lastHitTargetsRef.current.domains,
        lastHitTargetsRef.current.concepts,
      );
      if (hit?.kind === 'concept') {
        handleSelectNode(hit.id);
      } else if (hit?.kind === 'domain') {
        focusDomain(hit.id);
      } else {
        clearSelection();
      }
    }
  };

  const onWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    const stage = stageRef.current;
    if (!stage) return;
    cameraUserAdjustedRef.current = true;
    setAutoRotate(false);
    targetCamRef.current = null;
    const rect = stage.getBoundingClientRect();
    const cursorX = e.clientX - rect.left;
    const cursorY = e.clientY - rect.top;
    const factor = e.deltaY > 0 ? 0.91 : 1.09;
    const next = zoomCameraAtPoint(
      camRef.current,
      factor,
      cursorX,
      cursorY,
      stage.clientWidth,
      stage.clientHeight,
      MIN_ZOOM,
      MAX_ZOOM,
    );
    camRef.current = next;
    syncZoomBadge(next.zoom);
    scheduleRenderRef.current(true);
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
      const target = e.target as HTMLElement | null;
      const isInput =
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        Boolean(target?.isContentEditable);

      if (e.key === '/' && !isInput) {
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
        return;
      }

      if (e.key === 'Escape') {
        if (document.fullscreenElement) {
          document.exitFullscreen().catch(() => {});
        } else if (target === searchInputRef.current && searchQuery) {
          setSearchQuery('');
        } else {
          clearSelection();
        }
      }
    };
    document.addEventListener('fullscreenchange', onFsChange);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      window.removeEventListener('keydown', onKey);
    };
  }, [clearSelection, searchQuery]);

  const normalizedDockQuery = dockQuery.trim().toLowerCase();
  const filteredDomains = useMemo(() => {
    if (!normalizedDockQuery) return scene.domains;
    return scene.domains.filter((d) =>
      d.facet.label.toLowerCase().includes(normalizedDockQuery),
    );
  }, [scene.domains, normalizedDockQuery]);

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
          <b>知识本体 · 3D 星系模型</b>
          <div className="galaxy-stats">
            <span className="galaxy-stat-pill">领域 {graph.facets.length}</span>
            <span className="galaxy-stat-pill">概念 {totalConcepts}（不重复）</span>
            <span className="galaxy-stat-pill is-cyan">交叉领域 {crossDomain.pairs.length} 对</span>
            <span className="galaxy-stat-pill is-amber">3D 晶体桥梁 {bridgeCount}</span>
          </div>
        </div>

        <div className="galaxy-actions">
          <label className="galaxy-search" aria-label="搜索概念">
            <Search size={12} className="galaxy-search-icon" />
            <input
              ref={searchInputRef}
              type="text"
              className="galaxy-search-input"
              placeholder="搜索概念 (/ 聚焦, Enter 跳转)..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && matchedConcepts.length > 0) {
                  e.preventDefault();
                  stepSearchMatch(e.shiftKey ? -1 : 1);
                }
              }}
            />
            {normalizedQuery && (
              <span className="galaxy-search-count" title="匹配数量">
                {matchedConcepts.length > 0
                  ? `${matchCursor + 1}/${matchedConcepts.length}`
                  : '0'}
              </span>
            )}
            {normalizedQuery && matchedConcepts.length > 1 && (
              <>
                <button
                  type="button"
                  className="galaxy-search-nav"
                  onClick={() => stepSearchMatch(-1)}
                  title="上一个匹配 (Shift+Enter)"
                >
                  <ChevronLeft size={12} />
                </button>
                <button
                  type="button"
                  className="galaxy-search-nav"
                  onClick={() => stepSearchMatch(1)}
                  title="下一个匹配 (Enter)"
                >
                  <ChevronRight size={12} />
                </button>
              </>
            )}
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
            title="全量防重叠：自动隐藏重叠标签；简洁全景：只显示领域与关键桥梁"
          >
            <Eye size={13} />
            <span>{labelMode === 'all' ? '全量防重叠' : '简洁全景'}</span>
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
          {scene.domains.map((d) => {
            const partners = crossDomain.domainPartners.get(d.facet.id);
            return (
            <div
              key={d.facet.id}
              ref={(el) => {
                if (el) domainLabelRefs.current.set(d.facet.id, el);
                else domainLabelRefs.current.delete(d.facet.id);
              }}
              className={`galaxy-3d-domain-label${d.isHub ? ' is-hub' : ''}${focusContext.peerDomainIds.has(d.facet.id) ? ' is-highlight' : ''}${partners?.size ? ' is-crossing' : ''}`}
              style={{ '--facet-color': d.facet.color } as React.CSSProperties}
              onMouseEnter={() => setHoveredDomainId(d.facet.id)}
              onMouseLeave={() => setHoveredDomainId(null)}
              onClick={() => focusDomain(d.facet.id)}
              title={partners?.size ? `点击聚焦；与 ${partners.size} 个领域交叉` : '点击聚焦放大该领域'}
            >
              <span className="galaxy-domain-dot" style={{ background: d.facet.color }} />
              <b>{d.facet.label}</b>
              {Boolean(partners?.size) && (
                <span className="galaxy-3d-cross-badge" title="交叉的伙伴领域数">
                  ⇄{partners!.size}
                </span>
              )}
              <span className="galaxy-3d-count">{d.totalCount}</span>
            </div>
            );
          })}

          {scene.concepts.map((c) => (
            <ConceptLabel
              key={c.node.id}
              concept={c}
              selected={selectedNodeId === c.node.id}
              peer={focusContext.peerIds.has(c.node.id)}
              facetById={facetById}
              registerRef={registerConceptLabel}
              onHover={handleHoverConcept}
              onLeave={handleLeaveConcept}
              onSelect={handleSelectNode}
            />
          ))}
        </div>

        {/* 左侧星座雷达导航：一键 3D 滑翔聚焦 */}
        <aside
          ref={dockRef}
          className={`galaxy-3d-dock${dockCollapsed ? ' is-collapsed' : ''}`}
        >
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
            <>
              <div className="galaxy-3d-dock-filter">
                <input
                  type="text"
                  placeholder="筛选星域..."
                  value={dockQuery}
                  onChange={(e) => setDockQuery(e.target.value)}
                />
              </div>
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
                {filteredDomains.map((d) => (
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
            </>
          )}
        </aside>

        <div className="galaxy-3d-right-stack" ref={rightStackRef}>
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
              <button
                type="button"
                className="galaxy-3d-inspector-action"
                onClick={() => handleSelectNode(activeFocusConcept.node.id, true)}
                title="飞向并居中聚焦"
              >
                <Crosshair size={12} />
              </button>
              <button
                type="button"
                className="galaxy-3d-inspector-action"
                onClick={clearSelection}
                title="取消选中 (Esc)"
              >
                <X size={12} />
              </button>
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

        <aside className="galaxy-3d-cross-panel">
          <div className="galaxy-3d-cross-head">
            <span className="galaxy-3d-cross-title">交叉领域</span>
            <span className="galaxy-3d-cross-sub">
              {crossDomain.pairs.length} 对 · {bridgeCount} 个桥梁概念
            </span>
            {focusedPair && (
              <button
                type="button"
                className="galaxy-3d-cross-clear"
                onClick={() => focusCrossPair(focusedPair.a, focusedPair.b)}
                title="取消交叉聚焦"
              >
                <X size={11} />
              </button>
            )}
          </div>
          <div className="galaxy-3d-cross-list">
            {crossDomain.pairs.map((pair) => {
              const isActive =
                focusedPair?.a === pair.a && focusedPair?.b === pair.b;
              const isHot = !isActive && activeCrossPair?.key === pair.key;
              return (
                <button
                  key={pair.key}
                  type="button"
                  className={`galaxy-3d-cross-row${isActive ? ' is-active' : ''}${isHot ? ' is-hot' : ''}`}
                  onMouseEnter={() => setHoveredPair({ a: pair.a, b: pair.b })}
                  onMouseLeave={() => setHoveredPair(null)}
                  onClick={() => focusCrossPair(pair.a, pair.b)}
                  title={`点击聚焦 ${pair.labelA} × ${pair.labelB} 的交叉区`}
                >
                  <span className="galaxy-3d-cross-names">
                    <i style={{ background: pair.colorA }} />
                    <b>{pair.labelA}</b>
                    <em>×</em>
                    <i style={{ background: pair.colorB }} />
                    <b>{pair.labelB}</b>
                    <span className="galaxy-3d-cross-count">◆{pair.ids.length}</span>
                  </span>
                  <span className="galaxy-3d-cross-concepts">
                    {pair.labels.slice(0, 4).join(' · ')}
                    {pair.labels.length > 4 ? ` 等 ${pair.labels.length} 个` : ''}
                  </span>
                </button>
              );
            })}
          </div>
        </aside>
        </div>

        <div className="galaxy-3d-bottom-bar">
          <div className="galaxy-3d-hud">
            <span>左键拖拽：旋转</span>
            <span>滚轮：光标缩放</span>
            <span className="galaxy-3d-hud-extra">右键 / Shift+拖拽：平移</span>
            <span className="galaxy-3d-hud-extra">点空白：取消选中</span>
            <span className="galaxy-3d-legend">
              <i className="is-lens" /> 交叉领域
            </span>
            <span className="galaxy-3d-legend">
              <i className="is-amber" /> 桥梁晶体
            </span>
            <span className="galaxy-3d-legend">
              <i className="is-ring" /> 多域归属环
            </span>
            <span className="galaxy-3d-legend">
              <i className="is-shell" /> 领域引力壳
            </span>
          </div>

          <div className="galaxy-3d-controls">
            <button type="button" onClick={() => zoomBy(0.8)} title="缩小">
              <Minus size={13} />
            </button>
            <span className="galaxy-3d-zoom">{zoomPct}%</span>
            <button type="button" onClick={() => zoomBy(1.25)} title="放大">
              <Plus size={13} />
            </button>
            <span className="galaxy-3d-ctrl-sep" />
            <button type="button" onClick={() => setViewPreset('top')} title="3D 俯视图">
              <Compass size={12} />
              <span>俯视</span>
            </button>
            <button type="button" onClick={() => setViewPreset('front')} title="3D 平视切片">
              <span>平视</span>
            </button>
            <button type="button" onClick={() => setViewPreset('iso')} title="重置 3D 视角">
              <RotateCcw size={12} />
              <span>重置</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
