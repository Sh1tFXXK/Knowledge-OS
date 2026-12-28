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
  createGalaxyWebGLRenderer,
  galaxyColorRgb,
  type GalaxyWebGLRenderer,
} from '../knowledge/galaxyWebGL';
import {
  buildGalaxyScene3D,
  computeOctahedronFaces,
  fitCameraToPoints3D,
  hexA,
  hitTestGalaxy3D,
  projectPoint3D,
  sampleOrbitRing3D,
  zoomCameraAtPoint,
  type Camera3D,
  type CameraFitInsets,
  type Concept3D,
  type Domain3D,
  type HitTestTarget,
  type Vec3,
} from '../knowledge/galaxy3d';
import { loadConceptBlocks } from '../knowledge/conceptBlocksPersistence';
import { subscribeDataFileChanges } from '../knowledge/dataFileSync';
import { findTreeNodeById } from '../knowledge/treeUtils';
import type { TreeNode } from '../types';
import {
  PYTHON_CORE_ONTOLOGY_BLOCKS,
  PYTHON_CORE_ONTOLOGY_CONNECTIONS,
} from './pythonOntologyData';

const MIN_ZOOM = 0.35;
const MAX_ZOOM = 3.2;

/**
 * 桥梁光晕按颜色缓存成离屏精灵。
 * 跨领域治理后桥梁节点数量大幅增加，逐帧 createRadialGradient（数百次）
 * 会直接拖垮 Canvas 帧率；缓存后每帧只做一次 drawImage。
 */
const BRIDGE_HALO_SPRITES = new Map<string, HTMLCanvasElement>();

function getBridgeHaloSprite(color: string): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const cached = BRIDGE_HALO_SPRITES.get(color);
  if (cached) return cached;
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const g = canvas.getContext('2d');
  if (!g) return null;
  const gradient = g.createRadialGradient(32, 32, 1, 32, 32, 32);
  gradient.addColorStop(0, hexA(color, 1));
  gradient.addColorStop(0.45, hexA(color, 0.55));
  gradient.addColorStop(1, hexA(color, 0));
  g.fillStyle = gradient;
  g.fillRect(0, 0, 64, 64);
  BRIDGE_HALO_SPRITES.set(color, canvas);
  return canvas;
}

/**
 * 视觉重心随层级递减：顶层领域（20–22px）> 类别领域（13.5–17px）> 概念节点（9.6–12px）。
 * 所有 DOM 标签字号与 Canvas 碰撞盒共用同一套计算，避免层级字号改变后标签互相压叠。
 */
function domainLabelFontSize(
  d: Pick<Domain3D, 'visualLevel'>,
  atlasFocus = false,
): number {
  if (atlasFocus) return d.visualLevel === 'root-domain' ? 17 : 15;
  return 14;
}

/** 领域标签占位估算：按当前渲染字号和圆点/内边距估算。 */
function estimateDomainLabelBox(
  d: Pick<Domain3D, 'facet' | 'visualWeight' | 'visualLevel'>,
  atlasFocus = false,
): { w: number; h: number } {
  const fontSize = domainLabelFontSize(d, atlasFocus);
  let textUnits = 0;
  for (const ch of d.facet.label) {
    const code = ch.charCodeAt(0);
    textUnits += code > 255 ? 1 : ch === ' ' ? 0.32 : 0.6;
  }
  if (atlasFocus) {
    return {
      w: Math.ceil(textUnits * fontSize + 6 + 4 + 16),
      h: Math.ceil(fontSize * 1.15 + 5),
    };
  }
  return {
    w: Math.ceil(textUnits * fontSize + 20),
    h: Math.ceil(fontSize * 1.15 + 4),
  };
}

function conceptLabelFontSize(
  c: Pick<Concept3D, 'visualWeight'>,
  atlasFocus = false,
): number {
  const t = Math.max(0, Math.min(1, (c.visualWeight - 0.16) / 0.39));
  return atlasFocus ? 12.5 + t * 1.4 : 12.5;
}

/** 概念标签占位估算：按当前字号与紧凑/图集样式估算。 */
function estimateConceptLabelBox(
  label: string,
  isBridge: boolean,
  fontSize: number,
  atlasFocus = false,
): { w: number; h: number } {
  let units = 0;
  for (let i = 0; i < label.length; i += 1) {
    const code = label.charCodeAt(i);
    units += code > 255 ? 1 : label[i] === ' ' ? 0.32 : 0.6;
  }
  if (atlasFocus) {
    return {
      w: Math.ceil(units * fontSize + 10 + 2 + (isBridge ? 12 : 0) + 2),
      h: Math.ceil(fontSize * 1.15 + 4),
    };
  }
  return {
    w: Math.max(40, Math.ceil(units * fontSize + 20 + (isBridge ? 16 : 0))),
    h: Math.ceil(fontSize * 1.3 + 2),
  };
}

const DEFAULT_CAMERA: Camera3D = {
  yaw: 0.52,
  pitch: 0.72,
  zoom: 0.5,
  panX: 0,
  panY: 0,
  fov: 880,
};

// 着重领域的三维树视图使用固定机位：保证树形层级清晰，同时保留可旋转的真实景深。
const ATLAS_VIEW_YAW = 0.26;
const ATLAS_VIEW_PITCH = 0.3;
const ATLAS_VIEW_ZOOM = 0.86;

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
  perspectiveKey,
  registerRef,
  onHover,
  onLeave,
  onSelect,
  atlasFocus,
}: {
  concept: Concept3D;
  selected: boolean;
  peer: boolean;
  atlasFocus: boolean;
  facetById: ReadonlyMap<string, { color: string; label: string }>;
  perspectiveKey: string;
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
  const perspectiveFacetIds = new Set(perspectiveKey ? perspectiveKey.split(',') : []);
  const bridgeHostLabels = c.isBridge
    ? [...new Set(c.node.facets)]
        .filter((fid) => !perspectiveFacetIds.has(fid))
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
      className={`galaxy-3d-node-label${c.isBridge ? ' is-bridge' : ''}${c.hasCrossEdge ? ' is-linked' : ''}${c.isPillar ? ' is-pillar' : ''}${c.visualLevel === 'leaf' ? ' is-leaf' : ''}${c.effectWeight >= 0.16 ? ' is-core' : ''}${selected || peer ? ' is-selected' : ''}`}
      style={{ '--facet-color': c.color, '--galaxy-fx': c.effectWeight.toFixed(3), fontSize: `${conceptLabelFontSize(c, atlasFocus).toFixed(1)}px` } as React.CSSProperties}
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
    </button>
  );
});

/** 目录树视角：最近一个绑定领域 facet 的祖先（含自身）就是当前视角领域。 */
function findTreePerspectiveFacetId(
  treeData: TreeNode,
  nodeId: string | null,
  facetByNodeRef: ReadonlyMap<string, string>,
): string | null {
  if (!nodeId) return null;
  const path: TreeNode[] = [];
  const find = (node: TreeNode): boolean => {
    path.push(node);
    if (node.id === nodeId) return true;
    for (const child of node.children ?? []) {
      if (find(child)) return true;
    }
    path.pop();
    return false;
  };
  if (!find(treeData)) return null;
  for (let i = path.length - 1; i >= 0; i -= 1) {
    const ref = path[i].nodeRef;
    if (!ref) continue;
    const facetId = facetByNodeRef.get(ref);
    if (facetId) return facetId;
  }
  return null;
}

export default function GalaxyView() {
  const nodePool = useGraphStore((s) => s.nodePool);
  const knowledgeEdges = useGraphStore((s) => s.knowledgeEdges);
  const storeSelectedNodeId = useGraphStore((s) => s.selectedNodeId);
  const selectedTreeNodeId = useGraphStore((s) => s.selectedTreeNodeId);
  const treeData = useGraphStore((s) => s.treeData);
  const ensureNodeContent = useGraphStore((s) => s.ensureNodeContent);
  const addNotification = useGraphStore((s) => s.addNotification);
  const setSelectedNodeOnly = useGraphStore((s) => s.setSelectedNodeOnly);
  const openCard = useGraphStore((s) => s.openCard);

  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);
  const [hoveredDomainId, setHoveredDomainId] = useState<string | null>(null);
  const [activeDomainId, setActiveDomainId] = useState<string | null>(null);
  /** 目录树选中目录映射出的星系聚焦集合（父目录可能覆盖多个领域/概念）。 */
  const [treeFocus, setTreeFocus] = useState<{ facetIds: string[]; conceptIds: string[] } | null>(null);
  const [hoveredPair, setHoveredPair] = useState<{ a: string; b: string } | null>(null);
  const [focusedPair, setFocusedPair] = useState<{ a: string; b: string } | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [matchCursor, setMatchCursor] = useState(0);
  const [autoRotate, setAutoRotate] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [zoomPct, setZoomPct] = useState(Math.round(DEFAULT_CAMERA.zoom * 100));

  const wrapRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const glCanvasRef = useRef<HTMLCanvasElement>(null);
  const atlasCanvasRef = useRef<HTMLCanvasElement>(null);
  const glRendererRef = useRef<GalaxyWebGLRenderer | null>(null);
  const glDomainDataRef = useRef<Float32Array>(new Float32Array(0));
  const glConceptDataRef = useRef<Float32Array>(new Float32Array(0));
  const glPairDataRef = useRef<Float32Array>(new Float32Array(0));
  const glEdgeDataRef = useRef<Float32Array>(new Float32Array(0));
  const searchInputRef = useRef<HTMLInputElement>(null);
  const rightStackRef = useRef<HTMLDivElement>(null);
  const bottomBarRef = useRef<HTMLDivElement>(null);
  const domainLabelRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const conceptLabelRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const atlasConceptSizeRef = useRef<Map<string, { w: number; h: number }>>(new Map());
  const atlasDomainSizeRef = useRef<Map<string, { w: number; h: number }>>(new Map());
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

  // 目录树/领域焦点构成当前视角；视角里的领域不再作为“交叉出去”的目标重复展示。
  const treeFacetIdByNodeId = useMemo(() => {
    const map = new Map<string, string>();
    for (const f of graph.facets) {
      if (f.nodeId && !map.has(f.nodeId)) map.set(f.nodeId, f.id);
    }
    return map;
  }, [graph]);
  const treePerspectiveFacetId = useMemo(
    () => findTreePerspectiveFacetId(treeData, selectedTreeNodeId, treeFacetIdByNodeId),
    [treeData, selectedTreeNodeId, treeFacetIdByNodeId],
  );
  const perspectiveFacetIds = useMemo(() => {
    const ids = new Set<string>();
    if (activeDomainId) ids.add(activeDomainId);
    else if (treePerspectiveFacetId) ids.add(treePerspectiveFacetId);
    else if (hoveredDomainId) ids.add(hoveredDomainId);
    return ids;
  }, [activeDomainId, treePerspectiveFacetId, hoveredDomainId]);
  const perspectiveKey = useMemo(
    () => [...perspectiveFacetIds].sort().join(','),
    [perspectiveFacetIds],
  );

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

  // 星域导航由左侧全局目录树承担，舞台内只需避开右侧悬浮面板。
  const getCameraInsets = useCallback((): CameraFitInsets => {
    const stage = stageRef.current;
    if (!stage) return { left: 20, right: 354, top: 16, bottom: 64 };
    const rect = stage.getBoundingClientRect();
    const stackRect = rightStackRef.current?.getBoundingClientRect();
    const right = stackRect && stackRect.width > 0 && stackRect.height > 0
      ? Math.max(20, rect.right - stackRect.left + 14)
      : 28;
    return { left: 20, right, top: 16, bottom: 64 };
  }, []);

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

  // 目录树/领域聚焦共同决定哪些领域着重展示。
  const focusDomainIds = useMemo(() => {
    const ids = new Set<string>();
    if (activeDomainId) ids.add(activeDomainId);
    if (treeFocus) for (const id of treeFocus.facetIds) ids.add(id);
    return ids;
  }, [activeDomainId, treeFocus]);
  const atlasFocusActive = focusDomainIds.size > 0;

  // 当前聚焦节点的邻接节点与领域集合
  const focusContext = useMemo(() => {
    const peerIds = new Set<string>();
    const peerDomainIds = new Set<string>();
    if (treeFocus) {
      for (const id of treeFocus.conceptIds) peerIds.add(id);
      for (const id of treeFocus.facetIds) peerDomainIds.add(id);
    }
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
    for (const id of focusDomainIds) peerDomainIds.add(id);
    if (activeCrossPair) {
      peerDomainIds.add(activeCrossPair.a);
      peerDomainIds.add(activeCrossPair.b);
      for (const id of activeCrossPair.ids) peerIds.add(id);
    }
    return { peerIds, peerDomainIds };
  }, [activeFocusId, hoveredDomainId, focusDomainIds, treeFocus, activeCrossPair, scene, crossDomain]);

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

  const flyToAtlasNetwork = useCallback(
    (points: Vec3[]) => {
      const stage = stageRef.current;
      if (!stage) return;
      cameraUserAdjustedRef.current = true;
      velRef.current = { vyaw: 0, vpitch: 0 };
      const base: Camera3D = {
        ...camRef.current,
        yaw: ATLAS_VIEW_YAW,
        pitch: ATLAS_VIEW_PITCH,
        zoom: ATLAS_VIEW_ZOOM,
        panX: 0,
        panY: 0,
      };
      const insets = getCameraInsets();
      const pad = 30;
      const fitted = fitCameraToPoints3D(
        points.length > 0 ? points : [{ x: 0, y: 0, z: 0 }],
        base,
        stage.clientWidth,
        stage.clientHeight,
        {
          left: insets.left + pad,
          right: insets.right + pad,
          top: insets.top + pad,
          bottom: insets.bottom + pad,
        },
        0.12,
        3.2,
      );
      targetCamRef.current = fitted ?? base;
      scheduleRenderRef.current();
    },
    [getCameraInsets],
  );

  const facetFocusPoints = useCallback(
    (facetId: string): Vec3[] => {
      const points: Vec3[] = [];
      const d = scene.domainMap.get(facetId);
      if (d) points.push(d.pos);
      for (const c of scene.concepts) {
        if (c.facetId === facetId || c.node.facets.includes(facetId)) points.push(c.pos);
      }
      return points;
    },
    [scene],
  );

  const handleSelectNode = useCallback(
    (id: string, flyTo = false) => {
      const c = scene.conceptMap.get(id);
      if (!c) return;
      cameraUserAdjustedRef.current = true;
      setAutoRotate(false);
      setTreeFocus(null);
      setActiveDomainId(null);
      setSelectedNodeId(id);
      if (flyTo) {
        flyToWorldPos(c.pos, 1.56);
      }
      const facetNames = c.node.facets
        .filter((fid) => !perspectiveFacetIds.has(fid))
        .map((fid) => facetById.get(fid)?.label ?? fid);
      if (c.node.nodeId && nodePool[c.node.nodeId]) {
        setSelectedNodeOnly(c.node.nodeId);
        void ensureNodeContent(c.node.nodeId);
        openCard(c.node.nodeId);
        addNotification(`已选中「${c.node.label}」，右侧解释卡可查看详情`, 'info');
      } else {
        const facetSuffix = facetNames.length ? `（${facetNames.join(' × ')}）` : '';
        addNotification(`概念「${c.node.label}」${facetSuffix}`, 'info');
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
      perspectiveFacetIds,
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
    setTreeFocus(null);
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
    setTreeFocus(null);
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
      setTreeFocus(null);
      setFocusedPair(null);
      setActiveDomainId((prev) => {
        if (prev === facetId) {
          targetCamRef.current = fitSceneCamera(DEFAULT_CAMERA.yaw, DEFAULT_CAMERA.pitch)
            ?? { ...DEFAULT_CAMERA };
          scheduleRenderRef.current(true);
          return null;
        }
        flyToAtlasNetwork(facetFocusPoints(facetId));
        return facetId;
      });
    },
    [scene.domainMap, flyToAtlasNetwork, facetFocusPoints, fitSceneCamera],
  );

  // 交叉领域对聚焦：飞到两域中点，双域同亮，共享桥梁概念强制显名
  const focusCrossPair = useCallback(
    (a: string, b: string) => {
      cameraUserAdjustedRef.current = true;
      const next = focusedPair && focusedPair.a === a && focusedPair.b === b ? null : { a, b };
      setFocusedPair(next);
      setActiveDomainId(null);
      setTreeFocus(null);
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

  // 目录树选中 → 星系强调：概念直飞、领域聚焦、父目录归纳子树范围。
  const lastTreeFocusRef = useRef<string | null>(null);
  useEffect(() => {
    if (!selectedTreeNodeId) {
      lastTreeFocusRef.current = null;
      return;
    }
    if (lastTreeFocusRef.current === selectedTreeNodeId) return;
    lastTreeFocusRef.current = selectedTreeNodeId;
    const treeNode = findTreeNodeById(treeData, selectedTreeNodeId);
    if (!treeNode) return;
    const ref = treeNode.nodeRef ?? '';
    const directConceptId = ref ? blockIdByNodeId.get(ref) : undefined;
    const directFacetId = ref ? treeFacetIdByNodeId.get(ref) : undefined;

    const focusFacet = (facetId: string) => {
      const d = scene.domainMap.get(facetId);
      if (!d) return;
      cameraUserAdjustedRef.current = true;
      setAutoRotate(false);
      setTreeFocus(null);
      setFocusedPair(null);
      setSelectedNodeId(null);
      setActiveDomainId(facetId);
      flyToAtlasNetwork(facetFocusPoints(facetId));
    };

    if (directFacetId) {
      focusFacet(directFacetId);
      scheduleRenderRef.current(true);
      return;
    }
    if (directConceptId) {
      const c = scene.conceptMap.get(directConceptId);
      if (c) {
        cameraUserAdjustedRef.current = true;
        setAutoRotate(false);
        setActiveDomainId(null);
        setTreeFocus(null);
        setFocusedPair(null);
        setSelectedNodeId(directConceptId);
        flyToWorldPos(c.pos, 1.56);
        scheduleRenderRef.current(true);
        return;
      }
    }

    // 父目录/未直接对应单个概念的目录：汇总其子树覆盖的星系概念与领域。
    const subtreeRefs = new Set<string>();
    const stack = [treeNode];
    while (stack.length > 0) {
      const n = stack.pop()!;
      if (n.nodeRef) subtreeRefs.add(n.nodeRef);
      if (n.children) for (const child of n.children) stack.push(child);
    }
    const facetIds = new Set<string>();
    const conceptIds = new Set<string>();
    for (const d of scene.domains) {
      if (d.facet.nodeId && subtreeRefs.has(d.facet.nodeId)) facetIds.add(d.facet.id);
    }
    const hasDirectFacets = facetIds.size > 0;
    for (const c of scene.concepts) {
      if (c.node.nodeId && subtreeRefs.has(c.node.nodeId)) {
        conceptIds.add(c.node.id);
        // 父目录已直接管辖领域时只亮这些领域，不把概念的跨域宿主一起拉亮。
        if (!hasDirectFacets) for (const fid of c.node.facets) facetIds.add(fid);
      }
    }
    if (facetIds.size === 0 && conceptIds.size === 0) {
      setSelectedNodeId(null);
      setActiveDomainId(null);
      setTreeFocus(null);
      setFocusedPair(null);
      cameraUserAdjustedRef.current = true;
      targetCamRef.current = fitSceneCamera(DEFAULT_CAMERA.yaw, DEFAULT_CAMERA.pitch) ?? targetCamRef.current;
      scheduleRenderRef.current(true);
      return;
    }
    if (facetIds.size === 1 && conceptIds.size <= 1) {
      focusFacet([...facetIds][0]);
      scheduleRenderRef.current(true);
      return;
    }
    if (facetIds.size === 0 && conceptIds.size === 1) {
      const c = scene.conceptMap.get([...conceptIds][0]);
      if (c) {
        cameraUserAdjustedRef.current = true;
        setAutoRotate(false);
        setActiveDomainId(null);
        setTreeFocus(null);
        setSelectedNodeId(c.node.id);
        flyToWorldPos(c.pos, 1.56);
        scheduleRenderRef.current(true);
        return;
      }
    }

    let cx = 0;
    let cy = 0;
    let cz = 0;
    let count = 0;
    for (const fid of facetIds) {
      const d = scene.domainMap.get(fid);
      if (!d) continue;
      cx += d.pos.x;
      cy += d.pos.y;
      cz += d.pos.z;
      count += 1;
    }
    for (const cid of conceptIds) {
      const c = scene.conceptMap.get(cid);
      if (!c) continue;
      cx += c.pos.x;
      cy += c.pos.y;
      cz += c.pos.z;
      count += 1;
    }
    if (count === 0) return;
    cameraUserAdjustedRef.current = true;
    setAutoRotate(false);
    setActiveDomainId(null);
    setSelectedNodeId(null);
    setFocusedPair(null);
    setTreeFocus({ facetIds: [...facetIds], conceptIds: [...conceptIds] });
    const networkPoints: Vec3[] = [];
    for (const fid of facetIds) networkPoints.push(...facetFocusPoints(fid));
    for (const cid of conceptIds) {
      const c = scene.conceptMap.get(cid);
      if (c) networkPoints.push(c.pos);
    }
    flyToAtlasNetwork(
      networkPoints.length > 0 ? networkPoints : [{ x: cx / count, y: cy / count, z: cz / count }],
    );
    scheduleRenderRef.current(true);
  }, [
    selectedTreeNodeId,
    treeData,
    scene,
    blockIdByNodeId,
    treeFacetIdByNodeId,
    flyToWorldPos,
    flyToAtlasNetwork,
    facetFocusPoints,
    fitSceneCamera,
  ]);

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
          } else if (autoRotate && !hoveredNodeId && !hoveredDomainId && focusDomainIds.size === 0 && !treeFocus) {
            isAnimating = true;
            cam.yaw += 0.00075;
          }
        }
      } else {
        isAnimating = true;
      }
      syncZoomBadge(cam.zoom);

      const glRenderer = glRendererRef.current;
      const useGL = Boolean(glRenderer);

      if (!useGL) {
        ctx.save();
        ctx.scale(dpr, dpr);
        ctx.clearRect(0, 0, width, height);

        // 0) 视差深空星云光晕：整层烘焙成位图后按偏移量 blit。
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
        activeFocusId || hoveredDomainId || focusDomainIds.size > 0 || treeFocus || focusedPair || hoveredPair,
      );

      // 结构层：节点级关系线。曲线只收集一次；2D 在主画布节点之前绘制，
      // WebGL 交给 GPU 在概念星点之前绘制，确保连线不会盖住节点与领域壳。
      type StructureEdgeStyle = { alpha: number; width: number; dash: number[] };
      type StructureEdgeCurve = {
        ax: number;
        ay: number;
        cx: number;
        cy: number;
        bx: number;
        by: number;
        color: string;
        alpha: number;
        width: number;
        dash: number[];
        glow: boolean;
      };
      const structureEdgeCurves: StructureEdgeCurve[] = [];
      {
        const EDGE_STYLES: Record<(typeof scene.edges)[number]['kind'], StructureEdgeStyle> = {
          'intra-node': { alpha: 0.085, width: 0.62, dash: [] },
          'pillar-child': { alpha: 0.055, width: 0.5, dash: [2, 3] },
          'cross-node': { alpha: 0.17, width: 0.78, dash: [] },
          'knowledge': { alpha: 0.18, width: 0.75, dash: [] },
          'domain-link': { alpha: 0.12, width: 0.8, dash: [4, 4] },
          'bridge-domain': { alpha: 0.14, width: 0.64, dash: [2, 4] },
        };
        const endpointProjection = (id: string) => conceptProj.get(id) ?? domainProj.get(id);
        const focusNodeId = activeFocusId;
        for (const edge of scene.edges) {
          const pa = endpointProjection(edge.srcId);
          const pb = endpointProjection(edge.dstId);
          if (!pa?.visible || !pb?.visible) continue;

          const srcIsDomain = domainProj.has(edge.srcId);
          const dstIsDomain = domainProj.has(edge.dstId);
          const srcFacets = srcIsDomain
            ? [edge.srcId]
            : scene.conceptMap.get(edge.srcId)?.node.facets ?? [];
          const dstFacets = dstIsDomain
            ? [edge.dstId]
            : scene.conceptMap.get(edge.dstId)?.node.facets ?? [];

          let isFocusEdge = false;
          if (focusNodeId) {
            isFocusEdge = edge.srcId === focusNodeId || edge.dstId === focusNodeId;
          } else if (hasFocus) {
            isFocusEdge =
              focusContext.peerIds.has(edge.srcId) ||
              focusContext.peerIds.has(edge.dstId) ||
              srcFacets.some((fid) => focusContext.peerDomainIds.has(fid)) ||
              dstFacets.some((fid) => focusContext.peerDomainIds.has(fid));
          }

          // 宽泛的「桥梁 → 宿主领域」锚线只在聚焦该桥梁时显示；其余时候由节点级结构线承担关系。
          if (edge.kind === 'bridge-domain' && !isFocusEdge) continue;

          const baseStyle = EDGE_STYLES[edge.kind];
          let alpha = baseStyle.alpha;
          let strokeWidth = baseStyle.width;
          let glow = false;
          if (hasFocus) {
            if (isFocusEdge) {
              alpha = Math.min(0.82, Math.max(0.46, baseStyle.alpha * 3.4));
              strokeWidth = Math.max(1.05, baseStyle.width * 1.7);
              glow = Boolean(focusNodeId);
            } else {
              alpha *= 0.22;
            }
          }

          let cx = (pa.sx + pb.sx) * 0.5;
          let cy = (pa.sy + pb.sy) * 0.5;
          if (edge.bundleMid) {
            const mid = projectPoint3D(edge.bundleMid, cam, width, height);
            if (mid.visible) {
              cx = mid.sx;
              cy = mid.sy;
            }
          }

          structureEdgeCurves.push({
            ax: pa.sx,
            ay: pa.sy,
            cx,
            cy,
            bx: pb.sx,
            by: pb.sy,
            color: edge.color || '#94a3b8',
            alpha,
            width: strokeWidth,
            dash: baseStyle.dash,
            glow,
          });
        }
      }

      const drawStructureEdges2D = (target: CanvasRenderingContext2D) => {
        if (structureEdgeCurves.length === 0) return;
        target.save();
        target.lineCap = 'round';
        target.lineJoin = 'round';
        const batches = new Map<
          string,
          {
            color: string;
            alpha: number;
            width: number;
            dash: number[];
            glow: boolean;
            curves: StructureEdgeCurve[];
          }
        >();
        for (const curve of structureEdgeCurves) {
          const batchKey = `${curve.color}|${curve.alpha.toFixed(2)}|${curve.width.toFixed(2)}|${curve.dash.join(',')}|${curve.glow ? 1 : 0}`;
          let batch = batches.get(batchKey);
          if (!batch) {
            batch = {
              color: curve.color,
              alpha: curve.alpha,
              width: curve.width,
              dash: curve.dash,
              glow: curve.glow,
              curves: [],
            };
            batches.set(batchKey, batch);
          }
          batch.curves.push(curve);
        }
        const sorted = [...batches.values()].sort((a, b) => Number(a.glow) - Number(b.glow));
        for (const batch of sorted) {
          target.beginPath();
          for (const curve of batch.curves) {
            target.moveTo(curve.ax, curve.ay);
            target.quadraticCurveTo(curve.cx, curve.cy, curve.bx, curve.by);
          }
          target.strokeStyle = hexA(batch.color, batch.alpha);
          target.lineWidth = batch.width;
          if (batch.dash.length > 0) target.setLineDash(batch.dash);
          else target.setLineDash([]);
          if (batch.glow) {
            target.shadowColor = hexA(batch.color, 0.55);
            target.shadowBlur = 5;
          } else {
            target.shadowBlur = 0;
          }
          target.stroke();
        }
        target.restore();
      };

      // 2.5) 领域标签定位：
      // - 普通全景：领域标签跟随 3D 投影并避开右侧面板/底部工具条/其它领域标签；
      // - 着重显示领域（点击领域或目录树选中该领域）：把该领域全部概念与领域名排成可读的无重叠图集。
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
      const packedConceptPositions = new Map<string, { sx: number; sy: number }>();
      interface AtlasProjectedLike {
        sx: number;
        sy: number;
        depth: number;
        scale: number;
        visible: boolean;
      }
      let atlasDraw: {
        rootColor: string;
        rootWorld: Vec3;
        groups: Array<{
          key: string;
          title: string;
          color: string;
          needsTitle: boolean;
          tree: boolean;
          hasHead: boolean;
          center: Vec3;
          shellRadius: number;
          centerProj: AtlasProjectedLike;
        }>;
        nodes: Array<{
          key: string;
          kind: 'domain' | 'concept';
          id: string;
          label: string;
          color: string;
          isBridge: boolean;
          visualWeight: number;
          group: string;
          world: Vec3;
          proj: AtlasProjectedLike;
        }>;
      } | null = null;
      let atlasRootColor = '#38bdf8';
      let atlasHeadIds = new Set<string>();
      let atlasGroupColorById = new Map<string, string>();
      let atlasTitleDraw: Array<{
        groupKey: string;
        title: string;
        color: string;
        sx: number;
        sy: number;
        scale: number;
      }> = [];
      let atlasFitScale = 1;
      let atlasLabelBoxes = new Map<string, DomainLabelBox>();
      let atlasCategoryHeadIds = new Set<string>();
      let atlasStarDraw: {
        center: Vec3;
        rx: number;
        ry: number;
        rz: number;
        color: string;
        axisX: Vec3;
        axisY: Vec3;
        axisZ: Vec3;
        particles: Array<{
          lx: number;
          ly: number;
          lz: number;
          size: number;
          alpha: number;
          color: string;
        }>;
      } | null = null;
      let atlasRelationEdges: Array<{
        from: Vec3;
        to: Vec3;
        color: string;
        width: number;
        alpha: number;
        dashed: boolean;
        arrow: boolean;
        label?: string;
      }> = [];
      let atlasLegendDraw: {
        x0: number;
        y0: number;
        x1: number;
        y1: number;
      } | null = null;
      let atlasClusterDraw: Array<{ center: Vec3; radius: number; color: string }> = [];
      let atlasNeedsRemeasure = false;
      const staticLabelObstacles: DomainLabelBox[] = [];
      const stageRect = stageRef.current?.getBoundingClientRect();
      if (stageRect) {
        for (const el of [rightStackRef.current, bottomBarRef.current]) {
          if (!el) continue;
          const r = el.getBoundingClientRect();
          if (r.width <= 0 || r.height <= 0) continue;
          staticLabelObstacles.push({
            x0: r.left - stageRect.left - 8,
            y0: r.top - stageRect.top - 8,
            x1: r.right - stageRect.left + 8,
            y1: r.bottom - stageRect.top + 8,
          });
        }
      }

      if (atlasFocusActive) {
        type FocusAtlasItem = {
          key: string;
          kind: 'domain' | 'concept';
          id: string;
          w: number;
          h: number;
        };
        const focusDomains = scene.domains.filter((d) => focusDomainIds.has(d.facet.id));
        const focusConcepts = scene.concepts.filter(
          (c) =>
            focusDomainIds.has(c.facetId) ||
            c.node.facets.some((fid) => focusDomainIds.has(fid)),
        );
        const focusConceptById = new Map(focusConcepts.map((c) => [c.node.id, c]));
        if (focusDomains[0]) atlasRootColor = focusDomains[0].facet.color;

        const makeDomainItem = (d: (typeof scene.domains)[number]): FocusAtlasItem => {
          const fontSize = domainLabelFontSize(d, true);
          const cacheKey = `f|${d.facet.id}|${d.facet.label}|${fontSize.toFixed(1)}`;
          let box = atlasDomainSizeRef.current.get(cacheKey);
          if (!box) {
            const el = domainLabelRefs.current.get(d.facet.id);
            const mw = el?.offsetWidth ?? 0;
            const mh = el?.offsetHeight ?? 0;
            if (mw > 0 && mh > 0) {
              box = { w: mw, h: mh };
              atlasDomainSizeRef.current.set(cacheKey, box);
              atlasNeedsRemeasure = true;
            } else {
              box = estimateDomainLabelBox(d, true);
            }
          }
          return {
            key: `d:${d.facet.id}`,
            kind: 'domain',
            id: d.facet.id,
            w: box.w + 6,
            h: box.h + 4,
          };
        };
        const makeConceptItem = (c: (typeof scene.concepts)[number]): FocusAtlasItem => {
          const fontSize = conceptLabelFontSize(c, true);
          const labelText = `${c.isBridge ? '◆ ' : ''}${c.node.label}`;
          const cacheKey = `f|${c.node.id}|${labelText}|${fontSize.toFixed(1)}`;
          let box = atlasConceptSizeRef.current.get(cacheKey);
          if (!box) {
            const el = conceptLabelRefs.current.get(c.node.id);
            const mw = el?.offsetWidth ?? 0;
            const mh = el?.offsetHeight ?? 0;
            if (mw > 0 && mh > 0) {
              box = { w: mw, h: mh };
              atlasConceptSizeRef.current.set(cacheKey, box);
              atlasNeedsRemeasure = true;
            } else {
              box = estimateConceptLabelBox(labelText, c.isBridge, fontSize, true);
            }
          }
          return {
            key: `c:${c.node.id}`,
            kind: 'concept',
            id: c.node.id,
            w: box.w + 4,
            h: box.h + 3,
          };
        };

        const allItems: FocusAtlasItem[] = [
          ...focusDomains.map(makeDomainItem),
          ...focusConcepts.map(makeConceptItem),
        ];

        // 真实关系网络：概念保持星系里的真实三维坐标，结构由 knowledge-edges 的真实关系边形成。
        const focusKeyToId = new Map<string, string>();
        for (const c of focusConcepts) {
          focusKeyToId.set(c.node.id, c.node.id);
          if (c.node.nodeId) focusKeyToId.set(c.node.nodeId, c.node.id);
        }
        const relationPalette = [
          '#38bdf8',
          '#a78bfa',
          '#fbbf24',
          '#34d399',
          '#fb7185',
          '#60a5fa',
          '#fb923c',
          '#a3e635',
          '#f472b6',
          '#2dd4bf',
        ];
        const semanticColor = (type: string) => {
          if (type === 'uses' || type === '使用') return '#fbbf24';
          if (type === 'extends') return '#f472b6';
          if (type === 'implements') return '#a78bfa';
          if (type === 'transitions-to') return '#34d399';
          if (type === 'triggers') return '#f87171';
          if (type === 'produces') return '#38bdf8';
          if (type === 'guards') return '#2dd4bf';
          if (type === 'related-to') return '#94a3b8';
          if (type === 'contrasts-with' || type === '对比') return '#fb923c';
          let hash = 0;
          for (let i = 0; i < type.length; i += 1) hash = (hash * 31 + type.charCodeAt(i)) >>> 0;
          return relationPalette[hash % relationPalette.length];
        };
        // 先按真实归属关系得到概念的分类根，再把分类色分配给整个分支：
        // 同一分类的概念、归属虚线、分类节点共享同一种颜色，结构一眼可分。
        const hierarchyParentOf = new Map<string, string>();
        for (const e of knowledgeEdges) {
          let parentId: string | undefined;
          let childId: string | undefined;
          if (e.type === 'contains' || e.type === '包含') {
            parentId = focusKeyToId.get(e.source);
            childId = focusKeyToId.get(e.target);
          } else if (e.type === 'belongs-to' || e.type === '属于') {
            parentId = focusKeyToId.get(e.target);
            childId = focusKeyToId.get(e.source);
          }
          if (!parentId || !childId || parentId === childId) continue;
          if (!hierarchyParentOf.has(childId)) hierarchyParentOf.set(childId, parentId);
        }
        const categoryRootOf = (id: string) => {
          let current = id;
          const seen = new Set<string>([current]);
          while (hierarchyParentOf.has(current)) {
            const next = hierarchyParentOf.get(current)!;
            if (seen.has(next)) break;
            seen.add(next);
            current = next;
          }
          return current;
        };
        const categoryPalette = [
          '#22d3ee',
          '#c084fc',
          '#fbbf24',
          '#34d399',
          '#fb7185',
          '#60a5fa',
          '#fb923c',
          '#a3e635',
          '#f472b6',
          '#2dd4bf',
          '#fde047',
          '#f87171',
          '#818cf8',
          '#4ade80',
          '#f0abfc',
          '#38bdf8',
          '#fdba74',
          '#86efac',
          '#fca5a5',
          '#5eead4',
          '#f9a8d4',
          '#bae6fd',
          '#fde68a',
          '#c4b5fd',
        ];
        const categoryRootByConcept = new Map<string, string>();
        const categoryColorByRoot = new Map<string, string>();
        const categoryColorById = new Map<string, string>();
        const categoryMembers = new Map<string, string[]>();
        const categoryCentroidByRoot = new Map<string, Vec3>();
        for (const c of focusConcepts) {
          const rootId = categoryRootOf(c.node.id);
          categoryRootByConcept.set(c.node.id, rootId);
          const members = categoryMembers.get(rootId) ?? [];
          members.push(c.node.id);
          categoryMembers.set(rootId, members);
        }
        const orderedCategoryRoots = [...categoryMembers.entries()]
          .sort((a, b) => {
            if (b[1].length !== a[1].length) return b[1].length - a[1].length;
            return a[0].localeCompare(b[0]);
          })
          .map(([rootId]) => rootId);
        let hubColorIndex = 0;
        orderedCategoryRoots.forEach((rootId) => {
          const memberIds = categoryMembers.get(rootId) ?? [];
          const isCategory = memberIds.length >= 2;
          const color = isCategory
            ? categoryPalette[hubColorIndex++ % categoryPalette.length]
            : '#94a3b8';
          categoryColorByRoot.set(rootId, color);
          let cx = 0;
          let cy = 0;
          let cz = 0;
          let count = 0;
          for (const mid of memberIds) {
            categoryColorById.set(mid, color);
            const concept = focusConceptById.get(mid);
            if (!concept) continue;
            cx += concept.pos.x;
            cy += concept.pos.y;
            cz += concept.pos.z;
            count += 1;
          }
          if (count > 0) {
            categoryCentroidByRoot.set(rootId, { x: cx / count, y: cy / count, z: cz / count });
          }
        });
        const relationEdgeSeen = new Set<string>();
        const relationParentIds = new Set<string>();
        const relationEdges: Array<{
          from: Vec3;
          to: Vec3;
          color: string;
          width: number;
          alpha: number;
          dashed: boolean;
          arrow: boolean;
          label?: string;
        }> = [];
        for (const e of knowledgeEdges) {
          const fromId = focusKeyToId.get(e.source);
          const toId = focusKeyToId.get(e.target);
          if (!fromId || !toId || fromId === toId) continue;
          const dedupeKey = `${fromId}::${toId}::${e.type}`;
          if (relationEdgeSeen.has(dedupeKey)) continue;
          relationEdgeSeen.add(dedupeKey);
          const fromC = focusConceptById.get(fromId);
          const toC = focusConceptById.get(toId);
          if (!fromC || !toC) continue;
          const isContains = e.type === 'contains' || e.type === '包含';
          const isBelongs = e.type === 'belongs-to' || e.type === '属于';
          const isHierarchy = isContains || isBelongs;
          if (isHierarchy) {
            const childId = isContains ? toId : fromId;
            const parentId = isContains ? fromId : toId;
            relationParentIds.add(parentId);
            relationEdges.push({
              from: fromC.pos,
              to: toC.pos,
              color: categoryColorById.get(childId) ?? semanticColor(e.type),
              width: 1.15,
              alpha: 0.62,
              dashed: true,
              arrow: false,
            });
          } else {
            relationEdges.push({
              from: fromC.pos,
              to: toC.pos,
              color: semanticColor(e.type),
              width: 1.9,
              alpha: 0.92,
              dashed: false,
              arrow: true,
              label: e.label || e.type,
            });
          }
        }
        atlasRelationEdges = relationEdges;
        atlasHeadIds = new Set(
          orderedCategoryRoots.filter((rootId) => (categoryMembers.get(rootId)?.length ?? 0) >= 2),
        );
        atlasGroupColorById = new Map();
        for (const c of focusConcepts) {
          atlasGroupColorById.set(c.node.id, categoryColorById.get(c.node.id) ?? c.color);
        }
        atlasCategoryHeadIds = new Set();
        atlasTitleDraw = [];
        const clusterDraws: Array<{ center: Vec3; radius: number; color: string }> = [];
        for (const [rootId, memberIds] of categoryMembers) {
          if (memberIds.length < 2) continue;
          let cx = 0;
          let cy = 0;
          let cz = 0;
          const pts: Vec3[] = [];
          for (const mid of memberIds) {
            const c = focusConceptById.get(mid);
            if (!c) continue;
            pts.push(c.pos);
            cx += c.pos.x;
            cy += c.pos.y;
            cz += c.pos.z;
          }
          if (pts.length < 2) continue;
          const center: Vec3 = { x: cx / pts.length, y: cy / pts.length, z: cz / pts.length };
          let radius = 0;
          for (const p of pts) {
            radius = Math.max(radius, Math.hypot(p.x - center.x, p.y - center.y, p.z - center.z));
          }
          clusterDraws.push({
            center,
            radius: Math.max(30, radius * 1.12 + 14),
            color: categoryColorById.get(rootId) ?? categoryColorByRoot.get(rootId) ?? '#94a3b8',
          });
        }
        atlasClusterDraw = clusterDraws;

        atlasLegendDraw = {
          x0: insets.left + 10,
          y0: insets.top + 10,
          x1: insets.left + 178,
          y1: insets.top + 98,
        };
        staticLabelObstacles.push({ ...atlasLegendDraw });

        // 星体包围真实概念云：星体中心取聚焦概念的真实三维包围盒中心。
        const focusPoints: Vec3[] = [
          ...focusConcepts.map((c) => c.pos),
          ...focusDomains.map((d) => d.pos),
        ];
        let minPX = Infinity;
        let minPY = Infinity;
        let minPZ = Infinity;
        let maxPX = -Infinity;
        let maxPY = -Infinity;
        let maxPZ = -Infinity;
        for (const p of focusPoints) {
          minPX = Math.min(minPX, p.x);
          minPY = Math.min(minPY, p.y);
          minPZ = Math.min(minPZ, p.z);
          maxPX = Math.max(maxPX, p.x);
          maxPY = Math.max(maxPY, p.y);
          maxPZ = Math.max(maxPZ, p.z);
        }
        const starCenter: Vec3 = Number.isFinite(minPX)
          ? {
              x: (minPX + maxPX) * 0.5,
              y: (minPY + maxPY) * 0.5,
              z: (minPZ + maxPZ) * 0.5,
            }
          : { x: 0, y: 0, z: 0 };
        let starRadius = 0;
        for (const p of focusPoints) {
          starRadius = Math.max(
            starRadius,
            Math.hypot(p.x - starCenter.x, p.y - starCenter.y, p.z - starCenter.z),
          );
        }
        starRadius = Math.max(46, starRadius * 1.16 + 24);
        let starSeed = (0x9e3779b9 ^ (focusDomains[0]?.facet.id.length ?? 7)) | 0;
        const starRand = () => {
          starSeed = (Math.imul(starSeed, 1664525) + 1013904223) | 0;
          return (starSeed >>> 0) / 4294967295;
        };
        const starPalette = ['#dbeafe', '#bfdbfe', '#93c5fd', '#e0e7ff', '#f8fafc', '#a5f3fc'];
        const starParticles: Array<{
          lx: number;
          ly: number;
          lz: number;
          size: number;
          alpha: number;
          color: string;
        }> = [];
        for (let pi = 0; pi < 230; pi += 1) {
          const theta = starRand() * Math.PI * 2;
          const phi = Math.acos(2 * starRand() - 1);
          const rr = Math.cbrt(starRand()) * 0.96;
          starParticles.push({
            lx: Math.sin(phi) * Math.cos(theta) * rr,
            ly: Math.cos(phi) * rr,
            lz: Math.sin(phi) * Math.sin(theta) * rr,
            size: 0.7 + starRand() * 1.45,
            alpha: 0.12 + starRand() * 0.28,
            color: starPalette[Math.floor(starRand() * starPalette.length)] ?? '#bfdbfe',
          });
        }
        atlasStarDraw = {
          center: starCenter,
          rx: starRadius,
          ry: starRadius,
          rz: starRadius,
          color: atlasRootColor,
          axisX: { x: 1, y: 0, z: 0 },
          axisY: { x: 0, y: 1, z: 0 },
          axisZ: { x: 0, y: 0, z: 1 },
          particles: starParticles,
        };

        // 交叉领域节点：把与当前领域共享概念的其它领域放在星体边缘，并用真实归属连线连回共享概念。
        const focusFacetSet = new Set(focusDomainIds);
        const partnerCounts = new Map<string, number>();
        for (const c of focusConcepts) {
          for (const fid of c.node.facets) {
            if (focusFacetSet.has(fid)) continue;
            if (!scene.domainMap.has(fid)) continue;
            partnerCounts.set(fid, (partnerCounts.get(fid) ?? 0) + 1);
          }
        }
        const partnerDomains = [...partnerCounts.keys()]
          .map((fid) => scene.domainMap.get(fid))
          .filter((d): d is NonNullable<typeof d> => Boolean(d));
        const baseProbeCam: Camera3D = {
          ...cam,
          yaw: ATLAS_VIEW_YAW,
          pitch: ATLAS_VIEW_PITCH,
          zoom: ATLAS_VIEW_ZOOM,
          panX: 0,
          panY: 0,
        };
        const starBaseP = projectPoint3D(starCenter, baseProbeCam, width, height);
        const partnerOrdered = partnerDomains
          .map((d) => {
            const pr = projectPoint3D(d.pos, baseProbeCam, width, height);
            let angle = Math.atan2(pr.sy - starBaseP.sy, pr.sx - starBaseP.sx);
            if (!pr.visible || !Number.isFinite(angle) || Math.hypot(pr.sx - starBaseP.sx, pr.sy - starBaseP.sy) < 8) {
              angle = 0;
            }
            return { d, angle };
          })
          .sort((a, b) => a.angle - b.angle);
        const crossWorldByFacet = new Map<
          string,
          { d: (typeof scene.domains)[number]; world: Vec3; color: string }
        >();
        const partnerInvCy = Math.cos(ATLAS_VIEW_YAW);
        const partnerInvSy = Math.sin(ATLAS_VIEW_YAW);
        const partnerInvCp = Math.cos(ATLAS_VIEW_PITCH);
        const partnerInvSp = Math.sin(ATLAS_VIEW_PITCH);
        partnerOrdered.forEach((entry, index) => {
          const angle =
            partnerOrdered.length === 1
              ? entry.angle
              : (partnerOrdered[0]?.angle ?? -Math.PI / 2) +
                (index / partnerOrdered.length) * Math.PI * 2;
          const ringRadius = starRadius * 0.84;
          const ox = Math.cos(angle) * ringRadius;
          const oy = Math.sin(angle) * ringRadius;
          const y1 = oy * partnerInvCp;
          const z1 = -oy * partnerInvSp;
          const wx = ox * partnerInvCy - z1 * partnerInvSy;
          const wz = ox * partnerInvSy + z1 * partnerInvCy;
          const world: Vec3 = {
            x: starCenter.x + wx,
            y: starCenter.y + y1,
            z: starCenter.z + wz,
          };
          crossWorldByFacet.set(entry.d.facet.id, {
            d: entry.d,
            world,
            color: entry.d.facet.color,
          });
          allItems.push(makeDomainItem(entry.d));
          for (const c of focusConcepts) {
            if (!c.node.facets.includes(entry.d.facet.id)) continue;
            relationEdges.push({
              from: c.pos,
              to: world,
              color: entry.d.facet.color,
              width: 0.7,
              alpha: 0.16,
              dashed: false,
              arrow: false,
            });
          }
        });
        atlasRelationEdges = relationEdges;

        const atlasNodes: Array<{
          key: string;
          kind: 'domain' | 'concept';
          id: string;
          label: string;
          color: string;
          isBridge: boolean;
          visualWeight: number;
          group: string;
          world: Vec3;
          proj: AtlasProjectedLike;
        }> = [];
        for (const d of focusDomains) {
          const p = domainProj.get(d.facet.id);
          if (!p) continue;
          atlasNodes.push({
            key: `d:${d.facet.id}`,
            kind: 'domain',
            id: d.facet.id,
            label: d.facet.label,
            color: d.facet.color,
            isBridge: false,
            visualWeight: d.visualWeight,
            group: 'root',
            world: d.pos,
            proj: p,
          });
        }
        for (const c of focusConcepts) {
          const p = conceptProj.get(c.node.id);
          if (!p) continue;
          atlasNodes.push({
            key: `c:${c.node.id}`,
            kind: 'concept',
            id: c.node.id,
            label: c.node.label,
            color: categoryColorById.get(c.node.id) ?? c.color,
            isBridge: c.isBridge,
            visualWeight: c.visualWeight,
            group: atlasHeadIds.has(c.node.id) ? 'head' : '',
            world: c.pos,
            proj: p,
          });
        }
        for (const partner of crossWorldByFacet.values()) {
          const p = projectPoint3D(partner.world, cam, width, height);
          if (!p.visible) continue;
          atlasNodes.push({
            key: `d:${partner.d.facet.id}`,
            kind: 'domain',
            id: partner.d.facet.id,
            label: partner.d.facet.label,
            color: partner.color,
            isBridge: false,
            visualWeight: partner.d.visualWeight,
            group: 'cross',
            world: partner.world,
            proj: p,
          });
        }
        atlasDraw = {
          rootColor: atlasRootColor,
          rootWorld: focusDomains[0]?.pos ?? starCenter,
          groups: [],
          nodes: atlasNodes,
        };
        const anchorByKey = new Map<string, AtlasProjectedLike>();
        for (const node of atlasNodes) anchorByKey.set(node.key, node.proj);

        const starCenterProj = projectPoint3D(starCenter, cam, width, height);
        const clusterCenterSx = starCenterProj.visible ? starCenterProj.sx : safeX;
        const clusterCenterSy = starCenterProj.visible ? starCenterProj.sy : safeY;
        const clusterScreenByRoot = new Map<string, { sx: number; sy: number }>();
        for (const [rootId, centroid] of categoryCentroidByRoot) {
          const cp = projectPoint3D(centroid, cam, width, height);
          if (cp.visible) clusterScreenByRoot.set(rootId, { sx: cp.sx, sy: cp.sy });
        }

        type LabelEntry = {
          item: FocusAtlasItem;
          key: string;
          id: string;
          kind: 'domain' | 'concept';
          bw: number;
          bh: number;
          desiredSx: number;
          desiredSy: number;
          anchorSx: number;
          anchorSy: number;
          priority: number;
        };
        const buildEntries = (fit: number): LabelEntry[] => {
          const entries: LabelEntry[] = [];
          for (const item of allItems) {
            const anchor = anchorByKey.get(item.key);
            if (!anchor || !anchor.visible) continue;
            let bw = item.w * fit;
            let bh = item.h * fit;
            const isHeadItem = item.kind === 'concept' && atlasHeadIds.has(item.id);
            if (isHeadItem) {
              const hc = focusConceptById.get(item.id);
              if (hc) {
                const labelText = `${hc.isBridge ? '◆ ' : ''}${hc.node.label}`;
                const est = estimateConceptLabelBox(labelText, hc.isBridge, 15, true);
                bw = (est.w + 9) * fit;
                bh = (est.h + 5) * fit;
              }
            }
            let desiredSx = anchor.sx;
            let desiredSy = anchor.sy;
            if (item.kind === 'domain') {
              desiredSy = anchor.sy - (bh * 0.5 + 14);
            } else {
              const rootId = categoryRootByConcept.get(item.id);
              const clusterScreen = rootId ? clusterScreenByRoot.get(rootId) : undefined;
              let baseX = clusterScreen?.sx ?? clusterCenterSx;
              let baseY = clusterScreen?.sy ?? clusterCenterSy;
              let dx = anchor.sx - baseX;
              let dy = anchor.sy - baseY;
              let len = Math.hypot(dx, dy);
              if (len < 4) {
                baseX = clusterCenterSx;
                baseY = clusterCenterSy;
                dx = anchor.sx - baseX;
                dy = anchor.sy - baseY;
                len = Math.hypot(dx, dy);
              }
              if (len < 4) {
                dx = 0;
                dy = -1;
              } else {
                dx /= len;
                dy /= len;
              }
              const halfExtent = Math.abs(dx) * (bw * 0.5) + Math.abs(dy) * (bh * 0.5);
              const offset = halfExtent + Math.max(3, 5 * fit);
              desiredSx = anchor.sx + dx * offset;
              desiredSy = anchor.sy + dy * offset;
            }
            const isHead = item.kind === 'concept' && atlasHeadIds.has(item.id);
            entries.push({
              item,
              key: item.key,
              id: item.id,
              kind: item.kind,
              bw,
              bh,
              desiredSx,
              desiredSy,
              anchorSx: anchor.sx,
              anchorSy: anchor.sy,
              priority: item.kind === 'domain' ? 0 : isHead ? 1 : 2,
            });
          }
          entries.sort((a, b) => a.priority - b.priority);
          return entries;
        };

        const placeAtFit = (fit: number): Map<string, { sx: number; sy: number }> | null => {
          const entries = buildEntries(fit);
          const positions = new Map<string, { sx: number; sy: number }>();
          const placedBoxes: DomainLabelBox[] = [];
          const cell = 48;
          const grid = new Map<string, number[]>();
          const cellKey = (cx: number, cy: number) => `${cx},${cy}`;
          const anchorGrid = new Map<string, Array<{ sx: number; sy: number; r: number }>>();
          for (const [anchorKey, anchor] of anchorByKey) {
            if (!anchor.visible) continue;
            const key = cellKey(Math.floor(anchor.sx / cell), Math.floor(anchor.sy / cell));
            let bucket = anchorGrid.get(key);
            if (!bucket) {
              bucket = [];
              anchorGrid.set(key, bucket);
            }
            const anchorRadius = anchorKey.startsWith('d:')
              ? 14
              : atlasHeadIds.has(anchorKey.slice(2))
                ? 9.5
                : 4.5;
            bucket.push({ sx: anchor.sx, sy: anchor.sy, r: anchorRadius });
          }
          const hitsNode = (x0: number, y0: number, x1: number, y1: number) => {
            const maxPad = 15;
            const minCx = Math.floor((x0 - maxPad) / cell);
            const maxCx = Math.floor((x1 + maxPad) / cell);
            const minCy = Math.floor((y0 - maxPad) / cell);
            const maxCy = Math.floor((y1 + maxPad) / cell);
            for (let cx = minCx; cx <= maxCx; cx += 1) {
              for (let cy = minCy; cy <= maxCy; cy += 1) {
                const bucket = anchorGrid.get(cellKey(cx, cy));
                if (!bucket) continue;
                for (const pt of bucket) {
                  if (
                    pt.sx >= x0 - pt.r &&
                    pt.sx <= x1 + pt.r &&
                    pt.sy >= y0 - pt.r &&
                    pt.sy <= y1 + pt.r
                  ) {
                    return true;
                  }
                }
              }
            }
            return false;
          };
          const hitsAny = (x0: number, y0: number, x1: number, y1: number) => {
            if (x0 < 4 || y0 < 4 || x1 > width - 4 || y1 > height - 4) return true;
            if (hitsNode(x0, y0, x1, y1)) return true;
            for (const o of staticLabelObstacles) {
              if (
                Math.min(x1, o.x1) - Math.max(x0, o.x0) > 0.5 &&
                Math.min(y1, o.y1) - Math.max(y0, o.y0) > 0.5
              ) {
                return true;
              }
            }
            const minCx = Math.floor((x0 - 2) / cell);
            const maxCx = Math.floor((x1 + 2) / cell);
            const minCy = Math.floor((y0 - 2) / cell);
            const maxCy = Math.floor((y1 + 2) / cell);
            for (let cx = minCx; cx <= maxCx; cx += 1) {
              for (let cy = minCy; cy <= maxCy; cy += 1) {
                const bucket = grid.get(cellKey(cx, cy));
                if (!bucket) continue;
                for (const bi of bucket) {
                  const b = placedBoxes[bi];
                  if (
                    Math.min(x1 + 1.5, b.x1) - Math.max(x0 - 1.5, b.x0) > 0.5 &&
                    Math.min(y1 + 1, b.y1) - Math.max(y0 - 1, b.y0) > 0.5
                  ) {
                    return true;
                  }
                }
              }
            }
            return false;
          };
          const commitBox = (box: DomainLabelBox) => {
            const idx = placedBoxes.length;
            placedBoxes.push(box);
            const minCx = Math.floor(box.x0 / cell);
            const maxCx = Math.floor(box.x1 / cell);
            const minCy = Math.floor(box.y0 / cell);
            const maxCy = Math.floor(box.y1 / cell);
            for (let cx = minCx; cx <= maxCx; cx += 1) {
              for (let cy = minCy; cy <= maxCy; cy += 1) {
                const k = cellKey(cx, cy);
                let bucket = grid.get(k);
                if (!bucket) {
                  bucket = [];
                  grid.set(k, bucket);
                }
                bucket.push(idx);
              }
            }
          };
          for (const entry of entries) {
            const w = entry.bw;
            const h = entry.bh;
            const desiredSx = Math.max(w * 0.5 + 6, Math.min(width - w * 0.5 - 6, entry.desiredSx));
            const desiredSy = Math.max(h * 0.5 + 6, Math.min(height - h * 0.5 - 6, entry.desiredSy));
            let found: { sx: number; sy: number; box: DomainLabelBox } | null = null;
            for (let ring = 0; ring <= 82 && !found; ring += 1) {
              const radius = ring === 0 ? 0 : 4 + ring * 6;
              const count = ring === 0 ? 1 : 14;
              let seed = 0;
              for (let ci = 0; ci < entry.key.length; ci += 1) seed = (seed * 31 + entry.key.charCodeAt(ci)) >>> 0;
              const phase = ((seed % 360) * Math.PI) / 180 + ring * 0.61;
              for (let ai = 0; ai < count; ai += 1) {
                const ang = phase + (ai / count) * Math.PI * 2;
                const sx = desiredSx + Math.cos(ang) * radius;
                const sy = desiredSy + Math.sin(ang) * radius;
                const x0 = sx - w * 0.5;
                const y0 = sy - h * 0.5;
                const x1 = sx + w * 0.5;
                const y1 = sy + h * 0.5;
                if (hitsAny(x0, y0, x1, y1)) continue;
                found = { sx, sy, box: { x0, y0, x1, y1 } };
                break;
              }
            }
            if (!found) return null;
            positions.set(entry.key, { sx: found.sx, sy: found.sy });
            commitBox(found.box);
          }
          return positions;
        };

        const totalLabelArea = allItems.reduce((sum, item) => sum + item.w * item.h, 0);
        const safeW = Math.max(120, width - insets.left - insets.right - 40);
        const safeH = Math.max(100, height - insets.top - insets.bottom - 40);
        const estimated = Math.sqrt((safeW * safeH * 0.48) / Math.max(1, totalLabelArea));
        let chosenFit = Number(Math.min(1.0, Math.max(0.36, estimated)).toFixed(2));
        let chosenPositions: Map<string, { sx: number; sy: number }> | null = null;
        for (let fit = chosenFit; fit >= 0.26; fit -= 0.04) {
          const rounded = Number(fit.toFixed(2));
          chosenFit = rounded;
          const result = placeAtFit(rounded);
          if (result) {
            chosenPositions = result;
            break;
          }
        }
        if (!chosenPositions) {
          chosenFit = 0.24;
          const fallback = buildEntries(chosenFit);
          chosenPositions = new Map();
          for (const entry of fallback) {
            chosenPositions.set(entry.key, {
              sx: Math.max(entry.bw * 0.5 + 4, Math.min(width - entry.bw * 0.5 - 4, entry.desiredSx)),
              sy: Math.max(entry.bh * 0.5 + 4, Math.min(height - entry.bh * 0.5 - 4, entry.desiredSy)),
            });
          }
        }
        atlasFitScale = chosenFit;
        atlasLabelBoxes = new Map();
        for (const entry of buildEntries(chosenFit)) {
          const pos = chosenPositions.get(entry.key);
          if (!pos) continue;
          atlasLabelBoxes.set(entry.id, {
            x0: pos.sx - entry.bw * 0.5,
            y0: pos.sy - entry.bh * 0.5,
            x1: pos.sx + entry.bw * 0.5,
            y1: pos.sy + entry.bh * 0.5,
          });
          if (entry.kind === 'domain') {
            const coreP = domainProj.get(entry.id);
            domainLabelPos.set(entry.id, {
              sx: pos.sx,
              sy: pos.sy,
              scale: atlasFitScale,
              depth: coreP?.depth ?? 0,
            });
          } else {
            packedConceptPositions.set(entry.id, pos);
          }
        }
      } else {
        // 普通全景：领域名在壳边缘做屏幕空间避让，仍以真实投影为锚点。
        const domainLabelBoxes: DomainLabelBox[] = [];
        const labelOverlapArea = (a: DomainLabelBox, b: DomainLabelBox) =>
          Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) *
          Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
        const labelDomainOrder = [...scene.domains].sort((a, b) => {
          const pa = domainProj.get(a.facet.id);
          const pb = domainProj.get(b.facet.id);
          const ha = focusContext.peerDomainIds.has(a.facet.id) ? 1 : 0;
          const hb = focusContext.peerDomainIds.has(b.facet.id) ? 1 : 0;
          if (ha !== hb) return hb - ha;
          if (a.visualWeight !== b.visualWeight) return b.visualWeight - a.visualWeight;
          if (a.totalCount !== b.totalCount) return b.totalCount - a.totalCount;
          return (pa?.depth ?? 0) - (pb?.depth ?? 0);
        });
        for (const d of labelDomainOrder) {
          const p = domainProj.get(d.facet.id);
          if (!p?.visible) continue;
          const est = estimateDomainLabelBox(d, false);
          const scale = Math.max(0.82, Math.min(1.1, 0.72 + p.scale * 0.28));
          const bw = (est.w + 10) * scale;
          const bh = (est.h + 5) * scale;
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
              const sx = Math.max(
                Math.min(width - 8, bw * 0.5 + 8),
                Math.min(width - bw * 0.5 - 8, p.sx + Math.cos(ang) * radii[ri]),
              );
              const sy = Math.max(
                Math.min(height - 8, bh * 0.5 + 8),
                Math.min(height - bh * 0.5 - 8, p.sy + Math.sin(ang) * radii[ri]),
              );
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
      }
      if (atlasNeedsRemeasure) scheduleRenderRef.current?.(true);

      if (!useGL) {
      // 连线先于领域壳与节点绘制，节点与壳永远压在结构线之上。
      drawStructureEdges2D(ctx);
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
        const weightBoost = 0.65 + d.visualWeight * 0.55;
        const baseAlpha = (wantFront ? 0.19 : 0.095) * weightBoost;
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
          ctx.lineWidth = Math.max(0.62, (wantFront ? 1.18 : 0.95) * p.scale * (0.75 + d.visualWeight * 0.45));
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
        const fillBoost = 0.65 + d.visualWeight * 0.55;
        fill.addColorStop(0, hexA(d.facet.color, 0.075 * dim * fillBoost));
        fill.addColorStop(0.55, hexA(d.facet.color, 0.03 * dim * fillBoost));
        fill.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = fill;
        ctx.beginPath();
        ctx.arc(p.sx, p.sy, shellPx, 0, Math.PI * 2);
        ctx.fill();

        drawShellHalf(d, p, false);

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

      // 3) 交叉领域表达：用「双域交叉场 + 重叠壳透镜」呈现领域级交叉；节点级结构连线在边缘叠层绘制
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
        const baseAng = Math.atan2(geo.pb.sy - geo.pa.sy, geo.pb.sx - geo.pa.sx);
        ctx.beginPath();
        if (dist <= Math.abs(geo.ra - geo.rb)) {
          const innerR = Math.min(geo.ra, geo.rb);
          const innerX = geo.ra <= geo.rb ? geo.pa.sx : geo.pb.sx;
          const innerY = geo.ra <= geo.rb ? geo.pa.sy : geo.pb.sy;
          ctx.arc(innerX, innerY, innerR, 0, Math.PI * 2);
        } else {
          const alphaA = Math.acos(
            Math.max(-1, Math.min(1, (dist * dist + geo.ra * geo.ra - geo.rb * geo.rb) / (2 * dist * geo.ra))),
          );
          const alphaB = Math.acos(
            Math.max(-1, Math.min(1, (dist * dist + geo.rb * geo.rb - geo.ra * geo.ra) / (2 * dist * geo.rb))),
          );
          ctx.arc(geo.pa.sx, geo.pa.sy, geo.ra, baseAng - alphaA, baseAng + alphaA);
          ctx.arc(geo.pb.sx, geo.pb.sy, geo.rb, baseAng + Math.PI + alphaB, baseAng + Math.PI - alphaB, true);
          ctx.closePath();
        }
        const lensGrad = ctx.createLinearGradient(geo.pa.sx, geo.pa.sy, geo.pb.sx, geo.pb.sy);
        lensGrad.addColorStop(0, hexA(pair.colorA, lensAlpha));
        lensGrad.addColorStop(1, hexA(pair.colorB, lensAlpha));
        ctx.fillStyle = lensGrad;
        ctx.fill();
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

      // 3.5) 领域层级特效：顶层领域有星芒、双层轨道环与轨道星屑；大类别领域保留较弱的单环；
      // 小领域与基本概念不叠加高强度特效，保持视觉重心向上集中。
      const drawDomainCrown = (
        d: (typeof scene.domains)[number],
        p: ReturnType<typeof projectPoint3D>,
        r: number,
      ) => {
        const fx = d.effectWeight;
        if (fx < 0.04) return;
        const color = d.facet.color;
        const fontSize = domainLabelFontSize(d);
        const pulse = 0.5 + 0.5 * Math.sin(t * (1.2 + fx * 1.6) + d.rankScore * 0.15);
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';

        // 0) 核心泛光：保持克制的局部光晕，不冲掉周围的标签与结构
        const bloomR = Math.max(16, r * (2.1 + fx * 3.4));
        const bloom = ctx.createRadialGradient(p.sx, p.sy, 0, p.sx, p.sy, bloomR);
        bloom.addColorStop(0, hexA('#ffffff', Math.min(0.52, (0.16 + pulse * 0.08) * (0.45 + fx * 0.55))));
        bloom.addColorStop(0.26, hexA('#ffffff', Math.min(0.36, 0.06 * fx + pulse * 0.04 * fx)));
        bloom.addColorStop(0.42, hexA(color, Math.min(0.48, 0.17 * fx + pulse * 0.08 * fx)));
        bloom.addColorStop(1, hexA(color, 0));
        ctx.fillStyle = bloom;
        ctx.beginPath();
        ctx.arc(p.sx, p.sy, bloomR, 0, Math.PI * 2);
        ctx.fill();

        // 0.8) 克制的横向镜头耀斑：只保留局部短光束，不横扫整张星图
        if (fx > 0.82) {
          const flare = (fx - 0.82) / 0.18;
          const flarePulse = 0.88 + pulse * 0.2;
          const drawFlareStreak = (angle: number, length: number, width: number, alpha: number) => {
            const dx = Math.cos(angle) * length;
            const dy = Math.sin(angle) * length;
            const fg = ctx.createLinearGradient(p.sx - dx, p.sy - dy, p.sx + dx, p.sy + dy);
            fg.addColorStop(0, hexA(color, 0));
            fg.addColorStop(0.32, hexA(color, alpha * 0.55));
            fg.addColorStop(0.47, hexA('#ffffff', alpha));
            fg.addColorStop(0.5, hexA('#ffffff', Math.min(1, alpha * 1.2)));
            fg.addColorStop(0.53, hexA('#ffffff', alpha));
            fg.addColorStop(0.68, hexA(color, alpha * 0.55));
            fg.addColorStop(1, hexA(color, 0));
            ctx.strokeStyle = fg;
            ctx.lineWidth = width;
            ctx.beginPath();
            ctx.moveTo(p.sx - dx, p.sy - dy);
            ctx.lineTo(p.sx + dx, p.sy + dy);
            ctx.stroke();
          };
          const flareLen = fontSize * (2.6 + flare * 2.6) * flarePulse;
          drawFlareStreak(0, flareLen, 1.1 + flare * 0.7, 0.16 + flare * 0.12);
          drawFlareStreak(Math.PI / 2, flareLen * 0.32, 0.9 + flare * 0.4, 0.1 + flare * 0.08);
        }

        // 1) 局部星芒：光芒收短收细，只围绕领域核心，避免覆盖相邻标签
        const rayCount = 5 + Math.floor(fx * 5);
        const rayLen = fontSize * (0.9 + fx * 2.8) * (0.92 + pulse * 0.16 * (0.4 + fx));
        for (let ri = 0; ri < rayCount; ri += 1) {
          const major = ri % 2 === 0;
          const angle = (ri / rayCount) * Math.PI * 2 + d.rankScore * 0.12 + t * 0.12 * (0.4 + fx * 0.5);
          const len = rayLen * (major ? 1 : 0.58);
          const dx = Math.cos(angle) * len;
          const dy = Math.sin(angle) * len * (major ? 1 : 0.78);
          const alpha = Math.min(0.68, (major ? 0.4 : 0.22) * (0.55 + fx * 0.45) * (major ? 0.9 + pulse * 0.18 : 1));
          const grad = ctx.createLinearGradient(p.sx - dx, p.sy - dy, p.sx + dx, p.sy + dy);
          grad.addColorStop(0, hexA(color, 0));
          grad.addColorStop(0.24, hexA(color, alpha * 0.5));
          grad.addColorStop(0.44, hexA('#ffffff', alpha));
          grad.addColorStop(0.5, hexA('#ffffff', Math.min(1, alpha * 1.25)));
          grad.addColorStop(0.56, hexA('#ffffff', alpha));
          grad.addColorStop(0.76, hexA(color, alpha * 0.5));
          grad.addColorStop(1, hexA(color, 0));
          ctx.strokeStyle = grad;
          ctx.lineWidth = (major ? 1.6 : 0.9) * (0.65 + fx * 0.55);
          ctx.beginPath();
          ctx.moveTo(p.sx - dx, p.sy - dy);
          ctx.lineTo(p.sx + dx, p.sy + dy);
          ctx.stroke();
        }

        // 2) 星冕轨道环：屏幕空间椭圆轨道（始终是干净的土星环，不会在侧视时变成竖条）
        const ringCount = fx > 0.3 ? 2 : 1;
        const innerRingPx = fontSize * (1.12 + fx * 0.68) * (0.96 + pulse * 0.04);
        const ringStep = fontSize * (0.44 + fx * 0.24);
        const ringParams: Array<{ rx: number; ry: number; rot: number }> = [];
        for (let k = 0; k < ringCount; k += 1) {
          const px = innerRingPx + k * ringStep;
          const rot = (k === 0 ? -0.26 : 0.3) + Math.sin(t * 0.22 + k * 1.4) * 0.05;
          const ry = px * (k === 0 ? 0.4 : 0.31);
          ringParams.push({ rx: px, ry, rot });
          ctx.beginPath();
          ctx.ellipse(p.sx, p.sy, px, ry, rot, 0, Math.PI * 2);
          ctx.setLineDash(k === 1 ? [3, 5] : []);
          ctx.strokeStyle = hexA(k === 0 ? '#ffffff' : color, Math.min(0.42, (0.2 + fx * 0.22) * (k === 0 ? 0.9 : 0.78)));
          ctx.lineWidth = (0.75 + fx * 0.45) * (k === 0 ? 1.05 : 0.85);
          ctx.stroke();
          // 绕环飞行的白色彗尾弧光
          const arcSpan = Math.PI * (0.32 + fx * 0.22);
          const arcStart = t * (0.55 + fx * 0.45) * (k === 0 ? 1 : -0.8) + k * 1.7;
          ctx.setLineDash([]);
          ctx.strokeStyle = hexA('#ffffff', Math.min(0.56, 0.24 + fx * 0.28));
          ctx.lineWidth = (1.05 + fx * 0.55) * (k === 0 ? 1.05 : 0.85);
          ctx.beginPath();
          ctx.ellipse(p.sx, p.sy, px, ry, rot, arcStart, arcStart + arcSpan);
          ctx.stroke();
        }
        ctx.setLineDash([]);

        // 3) 能量冲击波：由内向外扩散，fx 越高波数/亮度越大
        if (fx > 0.25) {
          const waveCount = fx > 0.8 ? 3 : fx > 0.45 ? 2 : 2;
          for (let wi = 0; wi < waveCount; wi += 1) {
            const phase = (t * 0.42 + wi / waveCount + d.rankScore * 0.07) % 1;
            const waveR = innerRingPx * (1.05 + phase * (0.95 + fx * 0.45));
            ctx.strokeStyle = hexA(color, Math.pow(1 - phase, 1.25) * fx * 0.28);
            ctx.lineWidth = 1 + fx * 0.35;
            ctx.beginPath();
            ctx.arc(p.sx, p.sy, waveR, 0, Math.PI * 2);
            ctx.stroke();
          }
        }

        // 3.5) 爆发喷射粒子：沿随机方向从核心向外炸开并拖尾，保持局部、细碎、不糊屏
        if (fx > 0.4) {
          const burstCount = Math.round((fx - 0.4) * 38);
          for (let bi = 0; bi < burstCount; bi += 1) {
            const seedA = Math.abs(Math.sin((bi + 1) * 12.9898 + d.rankScore * 3.17) * 43758.5453) % 1;
            const seedB = Math.abs(Math.sin((bi + 1) * 78.233 + d.rankScore * 1.73) * 24634.6345) % 1;
            const life = (t * (0.34 + seedA * 0.62) + seedB * 9.7) % 1;
            const fade = Math.pow(1 - life, 1.9);
            const angle = seedA * Math.PI * 2 + Math.sin(t * 0.5 + bi * 1.3) * 0.22;
            const dist = innerRingPx * (0.6 + life * (1.6 + fx * 1.7));
            const ex = p.sx + Math.cos(angle) * dist;
            const ey = p.sy + Math.sin(angle) * dist * 0.86;
            const trailLen = (3 + life * 13) * (0.6 + fx * 0.6);
            const tx = ex - Math.cos(angle) * trailLen;
            const ty = ey - Math.sin(angle) * trailLen * 0.86;
            const trail = ctx.createLinearGradient(tx, ty, ex, ey);
            trail.addColorStop(0, hexA(color, 0));
            trail.addColorStop(0.6, hexA(color, Math.min(0.72, fade * (0.24 + fx * 0.36))));
            trail.addColorStop(1, hexA('#ffffff', Math.min(0.8, fade * (0.32 + fx * 0.38))));
            ctx.strokeStyle = trail;
            ctx.lineWidth = (0.7 + fx * 1.1) * (0.55 + fade * 0.6);
            ctx.beginPath();
            ctx.moveTo(tx, ty);
            ctx.lineTo(ex, ey);
            ctx.stroke();
            const headR = (1.1 + fx * 1.9) * (0.5 + fade * 0.65);
            const head = ctx.createRadialGradient(ex, ey, 0, ex, ey, headR * 3.2);
            head.addColorStop(0, hexA('#ffffff', Math.min(0.82, fade * 0.72 * fx)));
            head.addColorStop(0.35, hexA(color, Math.min(0.62, fade * 0.48 * fx)));
            head.addColorStop(1, hexA(color, 0));
            ctx.fillStyle = head;
            ctx.beginPath();
            ctx.arc(ex, ey, headR * 3.2, 0, Math.PI * 2);
            ctx.fill();
          }
        }

        // 4) 轨道星屑与十字闪光：数量/尺寸/星芒长度随 fx 增长
        const sparkCount = Math.max(4, Math.round(4 + fx * 10));
        for (let si = 0; si < sparkCount; si += 1) {
          const ringIdx = si % Math.max(1, Math.min(ringCount, 2));
          const rp = ringParams[ringIdx] ?? ringParams[0];
          if (!rp) continue;
          const theta = si * 2.37 + t * (0.65 + fx * 0.55) * (ringIdx === 0 ? 1 : -0.82);
          const cosR = Math.cos(rp.rot);
          const sinR = Math.sin(rp.rot);
          const ex0 = Math.cos(theta) * rp.rx;
          const ey0 = Math.sin(theta) * rp.ry;
          const q = { sx: p.sx + ex0 * cosR - ey0 * sinR, sy: p.sy + ex0 * sinR + ey0 * cosR };
          const sparkRadius = 2.2 + fx * 3.4;
          const sparkGlow = ctx.createRadialGradient(q.sx, q.sy, 0, q.sx, q.sy, sparkRadius);
          sparkGlow.addColorStop(0, hexA('#ffffff', Math.min(0.72, 0.28 + fx * 0.32)));
          sparkGlow.addColorStop(0.3, hexA(color, Math.min(0.58, 0.16 + fx * 0.28)));
          sparkGlow.addColorStop(1, hexA(color, 0));
          ctx.fillStyle = sparkGlow;
          ctx.beginPath();
          ctx.arc(q.sx, q.sy, sparkRadius, 0, Math.PI * 2);
          ctx.fill();
          if (si % 2 === 0) {
            const starLen = sparkRadius * (1.1 + fx * 0.55);
            ctx.strokeStyle = hexA('#ffffff', Math.min(0.78, 0.26 + fx * 0.34));
            ctx.lineWidth = 0.9 + fx * 0.45;
            ctx.beginPath();
            ctx.moveTo(q.sx - starLen, q.sy);
            ctx.lineTo(q.sx + starLen, q.sy);
            ctx.moveTo(q.sx, q.sy - starLen);
            ctx.lineTo(q.sx, q.sy + starLen);
            ctx.stroke();
          }
        }
        ctx.restore();
      };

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
          const domWeight = d.visualWeight;
          const r = d.radius * p.scale * (0.62 + domWeight * 0.62);
          const isDomHighlight = focusContext.peerDomainIds.has(d.facet.id);
          const domAlpha = hasFocus ? (isDomHighlight ? 1 : 0.25) : 1;

          // 3D 体积星云光晕 + 双形态核心（星门棱镜灯塔 vs 陀螺仪行星太阳）
          ctx.save();
          ctx.globalAlpha = domAlpha;
          const fxBoost = 1 + d.effectWeight * 0.22;
          const nebulaR = r * (d.isHub ? 2.6 : 3.3) * (0.72 + domWeight * 0.5) * (1 + d.effectWeight * 0.18);
          const glow = ctx.createRadialGradient(p.sx, p.sy, r * 0.25, p.sx, p.sy, nebulaR);
          glow.addColorStop(0, hexA(d.facet.color, Math.min(0.8, (isDomHighlight ? 0.48 : 0.3) * (0.55 + domWeight * 0.65) * fxBoost)));
          glow.addColorStop(0.45, hexA(d.facet.color, Math.min(0.55, (isDomHighlight ? 0.18 : 0.08) * (0.55 + domWeight * 0.65) * fxBoost)));
          glow.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = glow;
          ctx.beginPath();
          ctx.arc(p.sx, p.sy, nebulaR, 0, Math.PI * 2);
          ctx.fill();

          drawDomainCrown(d, p, r);

          const sphereR = Math.max(4, r);
          if (d.archetype === 'beacon') {
            // 星门灯塔：旋转 3D 双锥晶体（主色调着色）
            const beaconFaces = computeOctahedronFaces(
              d.pos,
              d.radius * 1.15 * (0.72 + domWeight * 0.5),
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

          const conceptFx = c.effectWeight;
          const isCoreNode = conceptFx >= 0.16;
          if (c.isBridge || isFocus || isCoreNode) {
            ctx.save();
            ctx.globalAlpha = nodeAlpha;
            const haloR = (c.isBridge ? 10 : isFocus ? 18 : 6 + conceptFx * 34) * p.scale;
            const glowCol = c.isBridge ? '#fbbf24' : c.hasCrossEdge ? '#38bdf8' : c.color;
            const haloAlpha = isFocus ? 0.42 : c.isBridge ? 0.05 + conceptFx * 0.08 : conceptFx * 0.55;
            if (c.isBridge) {
              const sprite = getBridgeHaloSprite(glowCol);
              if (sprite && haloR > 0) {
                ctx.globalAlpha = nodeAlpha * haloAlpha;
                ctx.drawImage(sprite, p.sx - haloR, p.sy - haloR, haloR * 2, haloR * 2);
                ctx.globalAlpha = nodeAlpha;
              }
            } else {
              const gemGlow = ctx.createRadialGradient(p.sx, p.sy, 2, p.sx, p.sy, haloR);
              gemGlow.addColorStop(0, hexA(glowCol, haloAlpha));
              gemGlow.addColorStop(1, 'rgba(0,0,0,0)');
              ctx.fillStyle = gemGlow;
              ctx.beginPath();
              ctx.arc(p.sx, p.sy, haloR, 0, Math.PI * 2);
              ctx.fill();
            }

            // 枢纽概念只保留低亮度环境晕与细环，特效强度仍由 effectWeight 连续决定
            if (!isFocus && !c.isBridge) {
              ctx.strokeStyle = hexA(glowCol, Math.min(0.8, 0.15 + conceptFx * 1.1));
              ctx.lineWidth = 0.8 + conceptFx * 0.8;
              ctx.beginPath();
              ctx.arc(p.sx, p.sy, Math.max(4.5, haloR * 0.62), 0, Math.PI * 2);
              ctx.stroke();
            }

            // 多域归属环：每一段弧 = 一个宿主领域，几段就是跨几个领域
            if (c.isBridge) {
              const hostFacets = c.node.facets;
              const hostCount = hostFacets.length;
              if (hostCount > 0) {
                const ringR = Math.max(5.2, 5.8 * p.scale);
                const seg = (Math.PI * 2) / hostCount;
                const gap = Math.min(0.16, seg * 0.16);
                const spin = t * 0.35 + (c.node.id.length % 5) * 0.3;
                ctx.lineWidth = Math.max(0.8, 0.9 * p.scale);
                for (let hi = 0; hi < hostCount; hi += 1) {
                  const host = facetById.get(hostFacets[hi]);
                  if (!host) continue;
                  const start = spin + hi * seg + gap * 0.5;
                  ctx.strokeStyle = hexA(host.color, 0.42);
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
      }

      // 5) 屏幕碰撞避让 + 同步 DOM 标签 + 未展标签的概念退化为可点击星点
      const domainHitTargets: HitTestTarget[] = [];
      const conceptHitTargets: HitTestTarget[] = [];

      for (const d of scene.domains) {
        const el = domainLabelRefs.current.get(d.facet.id);
        const p = domainLabelPos.get(d.facet.id);
        const coreP = domainProj.get(d.facet.id);
        if (!el) continue;
        if (!p) {
          el.style.opacity = '0';
          el.style.pointerEvents = 'none';
          continue;
        }
        el.style.display = '';
        const s = p.scale;
        el.style.transform = `translate3d(${p.sx.toFixed(1)}px, ${p.sy.toFixed(1)}px, 0) translate(-50%, -50%) scale(${s.toFixed(3)})`;
        el.style.zIndex = String(Math.max(3000, Math.round(3180 - Math.min(180, (coreP?.depth ?? 0) * 0.04) + d.visualWeight * 100)));
        el.style.opacity = '1';
        el.style.pointerEvents = 'auto';

        if (coreP?.visible) {
          domainHitTargets.push({
            id: d.facet.id,
            sx: coreP.sx,
            sy: coreP.sy,
            depth: coreP.depth,
            hitRadius: Math.max(18, Math.min(150, d.shellRadius * coreP.scale * 0.62)),
          });
        }
      }

      const conceptMeta = new Map<
        string,
        { isMatch: boolean; isFocus: boolean; p: ReturnType<typeof projectPoint3D> }
      >();

      for (const c of scene.concepts) {
        const p = conceptProj.get(c.node.id);
        if (!p) continue;
        const isMatch = !normalizedQuery || c.node.label.toLowerCase().includes(normalizedQuery);
        const isInHoverDomain = Boolean(
          hoveredDomainId &&
            (c.facetId === hoveredDomainId || c.node.facets.includes(hoveredDomainId)),
        );
        const isInActiveDomain =
          focusDomainIds.size > 0 &&
          (focusDomainIds.has(c.facetId) || c.node.facets.some((fid) => focusDomainIds.has(fid)));
        const isFocus = focusContext.peerIds.has(c.node.id) || isInActiveDomain || isInHoverDomain;
        const isPairBridge = Boolean(
          activeCrossPair && activeCrossPair.ids.includes(c.node.id),
        );

        conceptMeta.set(c.node.id, { isMatch, isFocus: isFocus || isPairBridge, p });
        if (p.visible) {
          conceptHitTargets.push({
            id: c.node.id,
            sx: p.sx,
            sy: p.sy,
            depth: p.depth,
            hitRadius: c.isBridge ? 11 : 9,
          });
        }
      }

      // 每个节点都必须展示标签：不再因重叠/领域遮挡隐藏节点标签。
      const visibleLabelIds = new Set(conceptMeta.keys());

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
        if (atlasFocusActive) {
          const packedPos = packedConceptPositions.get(c.node.id);
          if (!packedPos) {
            if (el.style.display !== 'none') {
              el.style.display = 'none';
              el.style.opacity = '0';
              el.style.pointerEvents = 'none';
            }
            el.classList.remove('is-group-head');
            continue;
          }
          if (el.style.display === 'none') el.style.display = '';
          const isGroupHead = atlasHeadIds.has(c.node.id);
          if (el.classList.contains('is-group-head') !== isGroupHead) {
            el.classList.toggle('is-group-head', isGroupHead);
          }
          const groupColor = atlasGroupColorById.get(c.node.id);
          if (groupColor && el.style.getPropertyValue('--facet-color') !== groupColor) {
            el.style.setProperty('--facet-color', groupColor);
          }
          const transform = `translate3d(${packedPos.sx.toFixed(1)}px, ${packedPos.sy.toFixed(1)}px, 0) translate(-50%, -50%) scale(${atlasFitScale.toFixed(3)})`;
          if (el.style.transform !== transform) el.style.transform = transform;
          if (el.style.zIndex !== '2') el.style.zIndex = '2';
          if (el.style.opacity !== '1') el.style.opacity = '1';
          if (el.style.pointerEvents !== 'auto') el.style.pointerEvents = 'auto';
          continue;
        }
        if (el.style.display === 'none') el.style.display = '';
        if (el.classList.contains('is-group-head')) el.classList.remove('is-group-head');
        if (el.style.getPropertyValue('--facet-color') && el.style.getPropertyValue('--facet-color') !== c.color) {
          el.style.setProperty('--facet-color', c.color);
        }
        const { p, isMatch, isFocus } = meta;
        const s = Math.max(0.94, Math.min(1.08, p.scale * 0.98));
        const depthOpacity = Math.max(0.9, Math.min(1, 1.5 - p.depth / 2500));
        const weightOpacity = Math.min(1, 0.62 + c.visualWeight * 0.68);
        const finalOpacity =
          c.node.id === activeFocusId
            ? 1
            : (!isMatch ? 0.14 : depthOpacity * weightOpacity) *
              (hasFocus ? (isFocus ? 1 : 0.18) : 1);
        let labelX = p.sx;
        let labelY = p.sy;
        // 普通全景下标签不压在右侧面板/底部工具条下面，也不越出舞台边界。
        const baseDim = estimateConceptLabelBox(
          `${c.isBridge ? '◆ ' : ''}${c.node.label}`,
          c.isBridge,
          12.5,
          false,
        );
        const bw = baseDim.w * s + 10;
        const bh = baseDim.h * s + 4;
        for (const obstacle of staticLabelObstacles) {
          if (
            labelX + bw * 0.5 > obstacle.x0 &&
            labelX - bw * 0.5 < obstacle.x1 &&
            labelY + bh * 0.5 > obstacle.y0 &&
            labelY - bh * 0.5 < obstacle.y1
          ) {
            if (obstacle.x0 > width * 0.5) labelX = obstacle.x0 - bw * 0.5 - 6;
            else labelY = obstacle.y0 - bh * 0.5 - 6;
          }
        }
        labelX = Math.max(bw * 0.5 + 4, Math.min(width - bw * 0.5 - 4, labelX));
        labelY = Math.max(bh * 0.5 + 4, Math.min(height - bh * 0.5 - 4, labelY));
        const transform = `translate3d(${labelX.toFixed(1)}px, ${labelY.toFixed(1)}px, 0) translate(-50%, -50%) scale(${s.toFixed(3)})`;
        if (el.style.transform !== transform) el.style.transform = transform;
        const zIndex = String(
          Math.min(
            2999,
            Math.max(
              1,
              Math.round(
                2100 -
                  p.depth +
                  Math.round(c.visualWeight * 90) +
                  (c.isBridge ? 120 : 0) +
                  (isFocus ? 350 : 0) +
                  (c.node.id === activeMatchId ? 420 : 0),
              ),
            ),
          ),
        );
        if (el.style.zIndex !== zIndex) el.style.zIndex = zIndex;
        const opacity = String(finalOpacity.toFixed(3));
        if (el.style.opacity !== opacity) el.style.opacity = opacity;
        const pointerEvents = finalOpacity > 0.15 ? 'auto' : 'none';
        if (el.style.pointerEvents !== pointerEvents) el.style.pointerEvents = pointerEvents;
      }

      if (glRenderer) {
        // GPU 场景：把投影结果打包进可复用的 Float32Array，避免逐帧分配。
        const domainCapacity = scene.domains.length * 12;
        if (glDomainDataRef.current.length < domainCapacity) {
          glDomainDataRef.current = new Float32Array(domainCapacity);
        }
        const domainData = glDomainDataRef.current;
        let domainCount = 0;
        for (const d of scene.domains) {
          const p = domainProj.get(d.facet.id);
          if (!p?.visible) continue;
          const off = domainCount * 12;
          const [r, g, b] = galaxyColorRgb(d.facet.color);
          const isFocusDomain = focusContext.peerDomainIds.has(d.facet.id);
          const domainAlpha = hasFocus ? (isFocusDomain ? 1 : 0.12) : 1;
          const radius = Math.max(18, d.shellRadius * p.scale);
          domainData[off] = p.sx;
          domainData[off + 1] = p.sy;
          domainData[off + 2] = radius;
          domainData[off + 3] = d.rankScore * 0.7;
          domainData[off + 4] = r;
          domainData[off + 5] = g;
          domainData[off + 6] = b;
          domainData[off + 7] = domainAlpha;
          domainData[off + 8] = d.effectWeight;
          domainData[off + 9] = d.isHub ? 1 : 0;
          domainData[off + 10] = isFocusDomain ? 1 : 0;
          domainCount += 1;
        }

        const conceptCapacity = scene.concepts.length * 12;
        if (glConceptDataRef.current.length < conceptCapacity) {
          glConceptDataRef.current = new Float32Array(conceptCapacity);
        }
        const conceptData = glConceptDataRef.current;
        let conceptCount = 0;
        for (let ci = 0; ci < scene.concepts.length; ci += 1) {
          const c = scene.concepts[ci];
          const p = conceptProj.get(c.node.id);
          if (!p?.visible) continue;
          const off = conceptCount * 12;
          const isInHoverDomain = Boolean(
            hoveredDomainId &&
              (c.facetId === hoveredDomainId || c.node.facets.includes(hoveredDomainId)),
          );
          const isInActiveDomain =
            focusDomainIds.size > 0 &&
            (focusDomainIds.has(c.facetId) || c.node.facets.some((fid) => focusDomainIds.has(fid)));
          const isFocus =
            focusContext.peerIds.has(c.node.id) ||
            isInActiveDomain ||
            isInHoverDomain ||
            c.node.id === activeFocusId;
          const isMatch = !normalizedQuery || c.node.label.toLowerCase().includes(normalizedQuery);
          const alpha =
            (!isMatch ? 0.16 : 1) * (hasFocus ? (isFocus ? 1 : 0.2) : 1);
          const kind = c.isBridge ? 1 : c.effectWeight >= 0.16 ? 2 : 0;
          const scale = Math.max(0.7, Math.min(1.45, p.scale));
          const radius =
            (kind === 1 ? 14 + c.effectWeight * 8 : kind === 2 ? 12 + c.effectWeight * 14 : 6 + c.visualWeight * 4) *
            scale;
          const color = c.isBridge ? '#fbbf24' : c.color;
          const [r, g, b] = galaxyColorRgb(color);
          conceptData[off] = p.sx;
          conceptData[off + 1] = p.sy;
          conceptData[off + 2] = radius;
          conceptData[off + 3] = (ci % 13) * 0.47;
          conceptData[off + 4] = r;
          conceptData[off + 5] = g;
          conceptData[off + 6] = b;
          conceptData[off + 7] = alpha;
          conceptData[off + 8] = c.effectWeight;
          conceptData[off + 9] = kind;
          conceptData[off + 10] = isFocus ? 1 : 0;
          conceptCount += 1;
        }

        const pairCapacity = crossDomain.pairs.length * 6 * 12;
        if (glPairDataRef.current.length < pairCapacity) {
          glPairDataRef.current = new Float32Array(pairCapacity);
        }
        const pairData = glPairDataRef.current;
        let pairVertCount = 0;
        for (let pi = 0; pi < crossDomain.pairs.length; pi += 1) {
          const pair = crossDomain.pairs[pi];
          const pa = domainProj.get(pair.a);
          const pb = domainProj.get(pair.b);
          if (!pa?.visible || !pb?.visible) continue;
          const dx = pb.sx - pa.sx;
          const dy = pb.sy - pa.sy;
          const len = Math.hypot(dx, dy);
          if (len < 20) continue;
          const [ra, ga, ba] = galaxyColorRgb(pair.colorA);
          const [rb, gb, bb] = galaxyColorRgb(pair.colorB);
          const active = activeCrossPair?.key === pair.key;
          const strength = pair.ids.length;
          const alpha =
            active ? 0.62 : hasFocus ? 0.022 : Math.min(0.105, 0.016 + Math.sqrt(strength) * 0.014);
          const halfW = active ? 4.6 : 1.15 + Math.min(2.1, Math.sqrt(strength) * 0.34);
          const nx = (-dy / len) * halfW;
          const ny = (dx / len) * halfW;
          const phase = (pi % 11) * 0.57;
          const corners: Array<[number, number, number, number]> = [
            [pa.sx + nx, pa.sy + ny, 0, -1],
            [pa.sx - nx, pa.sy - ny, 0, 1],
            [pb.sx + nx, pb.sy + ny, 1, -1],
            [pb.sx - nx, pb.sy - ny, 1, 1],
          ];
          const order = [0, 1, 2, 2, 1, 3];
          for (const idx of order) {
            const [x, y, u, v] = corners[idx];
            const off = pairVertCount * 12;
            pairData[off] = x;
            pairData[off + 1] = y;
            pairData[off + 2] = u;
            pairData[off + 3] = v;
            pairData[off + 4] = ra;
            pairData[off + 5] = ga;
            pairData[off + 6] = ba;
            pairData[off + 7] = rb;
            pairData[off + 8] = gb;
            pairData[off + 9] = bb;
            pairData[off + 10] = alpha;
            pairData[off + 11] = phase;
            pairVertCount += 1;
          }
        }

        const EDGE_SEGMENTS = 6;
        const edgeCapacity = structureEdgeCurves.length * EDGE_SEGMENTS * 2 * 6;
        if (glEdgeDataRef.current.length < edgeCapacity) {
          glEdgeDataRef.current = new Float32Array(edgeCapacity);
        }
        const edgeData = glEdgeDataRef.current;
        let edgeVertCount = 0;
        for (const curve of structureEdgeCurves) {
          const [r, g, b] = galaxyColorRgb(curve.color);
          // WebGL 用加性混合 + Bloom，低透明度叠加后也会明显偏亮，按比例收敛回 2D 的观感。
          const edgeAlpha = curve.alpha * (curve.glow ? 0.9 : 0.5);
          let px = curve.ax;
          let py = curve.ay;
          for (let seg = 1; seg <= EDGE_SEGMENTS; seg += 1) {
            const tt = seg / EDGE_SEGMENTS;
            const mt = 1 - tt;
            const x =
              mt * mt * curve.ax + 2 * mt * tt * curve.cx + tt * tt * curve.bx;
            const y =
              mt * mt * curve.ay + 2 * mt * tt * curve.cy + tt * tt * curve.by;
            let off = edgeVertCount * 6;
            edgeData[off] = px;
            edgeData[off + 1] = py;
            edgeData[off + 2] = r;
            edgeData[off + 3] = g;
            edgeData[off + 4] = b;
            edgeData[off + 5] = edgeAlpha;
            edgeVertCount += 1;
            off = edgeVertCount * 6;
            edgeData[off] = x;
            edgeData[off + 1] = y;
            edgeData[off + 2] = r;
            edgeData[off + 3] = g;
            edgeData[off + 4] = b;
            edgeData[off + 5] = edgeAlpha;
            edgeVertCount += 1;
            px = x;
            py = y;
          }
        }

        glRenderer.render({
          width,
          height,
          dpr,
          time: t,
          shiftX: Math.sin(cam.yaw) * 140,
          shiftY: Math.sin(cam.pitch) * 80,
          domains: domainData,
          domainCount,
          concepts: conceptData,
          conceptCount,
          pairVerts: pairData,
          pairVertCount,
          edgeVerts: edgeData,
          edgeVertCount,
        });
      }

      // 着重领域：真实关系网络（概念保持星系里的真实三维坐标，结构由真实知识关系边形成），融入领域星体。
      const atlasCanvas = atlasCanvasRef.current;
      if (atlasCanvas) {
        const aCtx = atlasCanvas.getContext('2d');
        if (aCtx) {
          const aw = Math.max(1, Math.round(width * dpr));
          const ah = Math.max(1, Math.round(height * dpr));
          if (atlasCanvas.width !== aw || atlasCanvas.height !== ah) {
            atlasCanvas.width = aw;
            atlasCanvas.height = ah;
          }
          aCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
          aCtx.clearRect(0, 0, width, height);
          if (atlasFocusActive && atlasDraw) {
            const draw3D = atlasDraw;
            aCtx.save();
            // 压暗底层星系，让星体内部的层级网络保持干净清晰
            aCtx.fillStyle = 'rgba(2, 5, 12, 0.9)';
            aCtx.fillRect(0, 0, width, height);

            const projectVec = (point: Vec3) => projectPoint3D(point, cam, width, height);
            const star = atlasStarDraw;
            if (star) {
              const toWorld = (lx: number, ly: number, lz: number): Vec3 => ({
                x: star.center.x + star.axisX.x * lx + star.axisY.x * ly + star.axisZ.x * lz,
                y: star.center.y + star.axisX.y * lx + star.axisY.y * ly + star.axisZ.y * lz,
                z: star.center.z + star.axisX.z * lx + star.axisY.z * ly + star.axisZ.z * lz,
              });
              const centerP = projectVec(star.center);
              const edgePts = [
                projectVec({ x: star.center.x + star.axisX.x * star.rx, y: star.center.y + star.axisX.y * star.rx, z: star.center.z + star.axisX.z * star.rx }),
                projectVec({ x: star.center.x + star.axisY.x * star.ry, y: star.center.y + star.axisY.y * star.ry, z: star.center.z + star.axisY.z * star.ry }),
                projectVec({ x: star.center.x + star.axisZ.x * star.rz, y: star.center.y + star.axisZ.y * star.rz, z: star.center.z + star.axisZ.z * star.rz }),
              ];
              if (centerP.visible) {
                const bodyR = Math.max(
                  ...edgePts.map((ep) => Math.hypot(ep.sx - centerP.sx, ep.sy - centerP.sy)),
                  Math.min(star.rx, star.ry, star.rz) * centerP.scale,
                ) * 1.06;
                const bodyGlow = aCtx.createRadialGradient(
                  centerP.sx,
                  centerP.sy,
                  bodyR * 0.04,
                  centerP.sx,
                  centerP.sy,
                  bodyR,
                );
                bodyGlow.addColorStop(0, 'rgba(2, 5, 13, 0.97)');
                bodyGlow.addColorStop(0.5, 'rgba(4, 9, 21, 0.93)');
                bodyGlow.addColorStop(0.8, 'rgba(8, 16, 34, 0.78)');
                bodyGlow.addColorStop(0.93, 'rgba(59, 130, 246, 0.2)');
                bodyGlow.addColorStop(1, 'rgba(59, 130, 246, 0)');
                aCtx.fillStyle = bodyGlow;
                aCtx.beginPath();
                aCtx.arc(centerP.sx, centerP.sy, bodyR, 0, Math.PI * 2);
                aCtx.fill();

                const drawStarRing = (pts: Array<[number, number, number]>, alpha: number, width: number, dash: number[] = []) => {
                  aCtx.beginPath();
                  let started = false;
                  for (const [ux, uy, uz] of pts) {
                    const wp = toWorld(ux * star.rx, uy * star.ry, uz * star.rz);
                    const pr = projectVec(wp);
                    if (!pr.visible) {
                      started = false;
                      continue;
                    }
                    if (!started) {
                      aCtx.moveTo(pr.sx, pr.sy);
                      started = true;
                    } else {
                      aCtx.lineTo(pr.sx, pr.sy);
                    }
                  }
                  aCtx.strokeStyle = hexA('#93c5fd', alpha);
                  aCtx.lineWidth = width;
                  aCtx.setLineDash(dash);
                  aCtx.stroke();
                  aCtx.setLineDash([]);
                };

                for (const lat of [-0.62, 0, 0.62]) {
                  const ringPts: Array<[number, number, number]> = [];
                  const cosLat = Math.cos(lat);
                  const sinLat = Math.sin(lat);
                  for (let k = 0; k <= 64; k += 1) {
                    const lon = (k / 64) * Math.PI * 2;
                    ringPts.push([cosLat * Math.cos(lon), sinLat, cosLat * Math.sin(lon)]);
                  }
                  drawStarRing(ringPts, lat === 0 ? 0.2 : 0.11, lat === 0 ? 1.1 : 0.8);
                  if (lat === 0) drawStarRing(ringPts, 0.045, 4.5);
                }
                for (const lon of [0, Math.PI / 2]) {
                  const ringPts: Array<[number, number, number]> = [];
                  for (let k = 0; k <= 48; k += 1) {
                    const lat = -Math.PI / 2 + (k / 48) * Math.PI;
                    ringPts.push([Math.cos(lat) * Math.cos(lon), Math.sin(lat), Math.cos(lat) * Math.sin(lon)]);
                  }
                  drawStarRing(ringPts, 0.1, 0.75, [3, 5]);
                }
                for (const pt of star.particles) {
                  const wp = toWorld(pt.lx * star.rx, pt.ly * star.ry, pt.lz * star.rz);
                  const pr = projectVec(wp);
                  if (!pr.visible) continue;
                  aCtx.globalAlpha = pt.alpha;
                  aCtx.fillStyle = pt.color;
                  aCtx.beginPath();
                  aCtx.arc(pr.sx, pr.sy, Math.max(0.55, pt.size * pr.scale), 0, Math.PI * 2);
                  aCtx.fill();
                }
                aCtx.globalAlpha = 1;
              }
            }

            // 分类星云：同一分类的真实坐标聚成一团同色光晕，让结构分组一眼可辨
            for (const cluster of atlasClusterDraw) {
              const cp = projectVec(cluster.center);
              if (!cp.visible) continue;
              const cr = Math.max(22, cluster.radius * cp.scale * 1.12);
              const glow = aCtx.createRadialGradient(cp.sx, cp.sy, cr * 0.08, cp.sx, cp.sy, cr);
              glow.addColorStop(0, hexA(cluster.color, 0.22));
              glow.addColorStop(0.55, hexA(cluster.color, 0.1));
              glow.addColorStop(1, hexA(cluster.color, 0));
              aCtx.fillStyle = glow;
              aCtx.beginPath();
              aCtx.arc(cp.sx, cp.sy, cr, 0, Math.PI * 2);
              aCtx.fill();
              aCtx.strokeStyle = hexA(cluster.color, 0.16);
              aCtx.lineWidth = 0.8;
              aCtx.setLineDash([2, 7]);
              aCtx.beginPath();
              aCtx.arc(cp.sx, cp.sy, cr * 0.72, 0, Math.PI * 2);
              aCtx.stroke();
              aCtx.setLineDash([]);
            }

            // 真实知识关系边：交叉归属（点线）→ 归属层级（虚线）→ 语义关系（实线箭头）分层绘制
            const drawRelationEdge = (
              edge: (typeof atlasRelationEdges)[number],
              mode: 'membership' | 'hierarchy' | 'semantic',
            ) => {
              const pa = projectVec(edge.from);
              const pb = projectVec(edge.to);
              if (!pa.visible || !pb.visible) return;
              const dx = pb.sx - pa.sx;
              const dy = pb.sy - pa.sy;
              const len = Math.hypot(dx, dy);
              if (len < 1.5) return;
              aCtx.beginPath();
              aCtx.moveTo(pa.sx, pa.sy);
              aCtx.lineTo(pb.sx, pb.sy);
              if (mode === 'membership') {
                aCtx.strokeStyle = hexA(edge.color, 0.085);
                aCtx.lineWidth = 0.65;
                aCtx.setLineDash([1.5, 6]);
                aCtx.stroke();
                aCtx.setLineDash([]);
                return;
              }
              if (mode === 'hierarchy') {
                aCtx.strokeStyle = hexA(edge.color, 0.62);
                aCtx.lineWidth = 1.2;
                aCtx.setLineDash([5, 4]);
                aCtx.stroke();
                aCtx.setLineDash([]);
                return;
              }
              // 语义关系：先画柔光底，再画实线 + 箭头
              aCtx.strokeStyle = hexA(edge.color, 0.22);
              aCtx.lineWidth = 6.2;
              aCtx.setLineDash([]);
              aCtx.stroke();
              aCtx.beginPath();
              aCtx.moveTo(pa.sx, pa.sy);
              aCtx.lineTo(pb.sx, pb.sy);
              aCtx.strokeStyle = hexA(edge.color, 0.95);
              aCtx.lineWidth = 1.85;
              aCtx.stroke();
              const ux = dx / len;
              const uy = dy / len;
              const arrow = Math.min(11.5, len * 0.22);
              aCtx.beginPath();
              aCtx.moveTo(pb.sx, pb.sy);
              aCtx.lineTo(pb.sx - ux * arrow - uy * arrow * 0.48, pb.sy - uy * arrow + ux * arrow * 0.48);
              aCtx.moveTo(pb.sx, pb.sy);
              aCtx.lineTo(pb.sx - ux * arrow + uy * arrow * 0.48, pb.sy - uy * arrow - ux * arrow * 0.48);
              aCtx.strokeStyle = hexA(edge.color, 1);
              aCtx.lineWidth = 1.85;
              aCtx.stroke();
            };
            for (const edge of atlasRelationEdges) {
              if (!edge.arrow && !edge.dashed) drawRelationEdge(edge, 'membership');
            }
            for (const edge of atlasRelationEdges) {
              if (edge.dashed) drawRelationEdge(edge, 'hierarchy');
            }
            for (const edge of atlasRelationEdges) {
              if (edge.arrow) drawRelationEdge(edge, 'semantic');
            }

            const legend = atlasLegendDraw;
            if (legend) {
              aCtx.fillStyle = 'rgba(5, 10, 22, 0.84)';
              aCtx.strokeStyle = 'rgba(148, 163, 184, 0.28)';
              aCtx.lineWidth = 0.9;
              aCtx.beginPath();
              aCtx.roundRect(legend.x0, legend.y0, legend.x1 - legend.x0, legend.y1 - legend.y0, 8);
              aCtx.fill();
              aCtx.stroke();
              aCtx.font = '700 10.5px system-ui, -apple-system, "Segoe UI", sans-serif';
              aCtx.textAlign = 'left';
              aCtx.textBaseline = 'middle';
              aCtx.fillStyle = 'rgba(226, 232, 240, 0.95)';
              aCtx.fillText('结构图例', legend.x0 + 10, legend.y0 + 14);
              const rows: Array<[string, string, string]> = [
                ['semantic', '#fbbf24', '语义关系'],
                ['hierarchy', '#93c5fd', '归属层级'],
                ['membership', '#94a3b8', '交叉领域归属'],
                ['head', '#7dd3fc', '分类节点'],
              ];
              rows.forEach(([kind, color, label], i) => {
                const y = legend.y0 + 34 + i * 15;
                const lx0 = legend.x0 + 12;
                const lx1 = legend.x0 + 46;
                if (kind === 'head') {
                  aCtx.fillStyle = 'rgba(8, 14, 30, 0.9)';
                  aCtx.strokeStyle = hexA(color, 0.85);
                  aCtx.lineWidth = 1.1;
                  aCtx.beginPath();
                  aCtx.roundRect(lx0 + 8, y - 6, 18, 12, 4);
                  aCtx.fill();
                  aCtx.stroke();
                } else {
                  aCtx.beginPath();
                  aCtx.moveTo(lx0, y);
                  aCtx.lineTo(lx1, y);
                  aCtx.strokeStyle = hexA(color, kind === 'semantic' ? 0.95 : 0.75);
                  aCtx.lineWidth = kind === 'semantic' ? 1.7 : 1.2;
                  if (kind === 'hierarchy') aCtx.setLineDash([5, 3]);
                  else if (kind === 'membership') aCtx.setLineDash([1.5, 4]);
                  else aCtx.setLineDash([]);
                  aCtx.stroke();
                  aCtx.setLineDash([]);
                  if (kind === 'semantic') {
                    aCtx.beginPath();
                    aCtx.moveTo(lx1, y);
                    aCtx.lineTo(lx1 - 5, y - 3);
                    aCtx.moveTo(lx1, y);
                    aCtx.lineTo(lx1 - 5, y + 3);
                    aCtx.strokeStyle = hexA(color, 1);
                    aCtx.lineWidth = 1.4;
                    aCtx.stroke();
                  }
                }
                aCtx.font = '500 10px system-ui, -apple-system, "Segoe UI", sans-serif';
                aCtx.fillStyle = 'rgba(203, 213, 225, 0.95)';
                aCtx.fillText(label, legend.x0 + 56, y + 0.5);
              });
              aCtx.textBaseline = 'alphabetic';
            }

            // 标签贴着节点：短引线连回真实节点，画在节点与 DOM 标签之下
            for (const node of draw3D.nodes) {
              if (!node.proj.visible) continue;
              const labelPos =
                node.kind === 'domain'
                  ? domainLabelPos.get(node.id)
                  : packedConceptPositions.get(node.id);
              if (!labelPos) continue;
              const box = atlasLabelBoxes.get(node.id);
              const ex = box
                ? Math.max(box.x0, Math.min(box.x1, node.proj.sx))
                : labelPos.sx;
              const ey = box
                ? Math.max(box.y0, Math.min(box.y1, node.proj.sy))
                : labelPos.sy;
              if (Math.hypot(ex - node.proj.sx, ey - node.proj.sy) < 9.5) continue;
              aCtx.beginPath();
              aCtx.moveTo(node.proj.sx, node.proj.sy);
              aCtx.lineTo(ex, ey);
              aCtx.strokeStyle = hexA(node.color, 0.34);
              aCtx.lineWidth = 0.75;
              aCtx.setLineDash([]);
              aCtx.stroke();
            }

            // 所有节点按深度排序绘制
            const camDist = cam.fov / Math.max(0.25, cam.zoom);
            const sortedNodes = [...draw3D.nodes].sort((a, b) => {
              const ah = a.kind === 'concept' && atlasHeadIds.has(a.id) ? 1 : 0;
              const bh = b.kind === 'concept' && atlasHeadIds.has(b.id) ? 1 : 0;
              if (ah !== bh) return ah - bh;
              return b.proj.depth - a.proj.depth;
            });
            for (const node of sortedNodes) {
              const p = node.proj;
              if (!p.visible) continue;
              const near = Math.max(0, Math.min(1, 1.12 - (p.depth / camDist - 1) * 0.9));
              const alpha = 0.55 + near * 0.45;
              if (node.kind === 'domain') {
                const isCrossDomain = node.group === 'cross';
                const radius = isCrossDomain
                  ? Math.max(6, 7.5 * p.scale)
                  : Math.max(9, 11 * p.scale);
                const halo = aCtx.createRadialGradient(p.sx, p.sy, 2, p.sx, p.sy, radius * 3.2);
                halo.addColorStop(0, hexA(node.color, 0.75));
                halo.addColorStop(0.55, hexA(node.color, 0.28));
                halo.addColorStop(1, hexA(node.color, 0));
                aCtx.fillStyle = halo;
                aCtx.beginPath();
                aCtx.arc(p.sx, p.sy, radius * 3.2, 0, Math.PI * 2);
                aCtx.fill();
                const ball = aCtx.createRadialGradient(
                  p.sx - radius * 0.3,
                  p.sy - radius * 0.35,
                  1,
                  p.sx,
                  p.sy,
                  radius,
                );
                ball.addColorStop(0, '#ffffff');
                ball.addColorStop(0.3, node.color);
                ball.addColorStop(1, '#030712');
                aCtx.fillStyle = ball;
                aCtx.beginPath();
                aCtx.arc(p.sx, p.sy, radius, 0, Math.PI * 2);
                aCtx.fill();
                aCtx.strokeStyle = hexA(node.color, 0.9);
                aCtx.lineWidth = 1.2;
                aCtx.beginPath();
                aCtx.arc(p.sx, p.sy, radius * 1.15, 0, Math.PI * 2);
                aCtx.stroke();
                continue;
              }
              const isHead = atlasHeadIds.has(node.id);
              if (isHead) {
                const radius = Math.max(5.6, 7.4 * p.scale);
                const halo = aCtx.createRadialGradient(p.sx, p.sy, 1, p.sx, p.sy, radius * 3.4);
                halo.addColorStop(0, hexA(node.color, 0.72));
                halo.addColorStop(0.45, hexA(node.color, 0.26));
                halo.addColorStop(1, hexA(node.color, 0));
                aCtx.fillStyle = halo;
                aCtx.beginPath();
                aCtx.arc(p.sx, p.sy, radius * 3.4, 0, Math.PI * 2);
                aCtx.fill();
                aCtx.strokeStyle = hexA(node.color, 0.42);
                aCtx.lineWidth = 1;
                aCtx.setLineDash([2, 4]);
                aCtx.beginPath();
                aCtx.arc(p.sx, p.sy, radius * 2.1, 0, Math.PI * 2);
                aCtx.stroke();
                aCtx.setLineDash([]);
                const hub = aCtx.createRadialGradient(
                  p.sx - radius * 0.3,
                  p.sy - radius * 0.35,
                  0.5,
                  p.sx,
                  p.sy,
                  radius,
                );
                hub.addColorStop(0, '#ffffff');
                hub.addColorStop(0.42, node.color);
                hub.addColorStop(1, hexA(node.color, 0.85));
                aCtx.fillStyle = hub;
                aCtx.beginPath();
                aCtx.arc(p.sx, p.sy, radius, 0, Math.PI * 2);
                aCtx.fill();
                aCtx.strokeStyle = 'rgba(255,255,255,0.85)';
                aCtx.lineWidth = 0.9;
                aCtx.stroke();
                continue;
              }
              const radius = Math.max(1.8, 2.5 * p.scale);
              if (node.isBridge || node.visualWeight >= 0.16) {
                const halo = aCtx.createRadialGradient(p.sx, p.sy, 0.5, p.sx, p.sy, radius * 4);
                const glowColor = node.color;
                halo.addColorStop(0, hexA(glowColor, node.isBridge ? 0.4 : 0.28));
                halo.addColorStop(1, hexA(glowColor, 0));
                aCtx.fillStyle = halo;
                aCtx.beginPath();
                aCtx.arc(p.sx, p.sy, radius * 4, 0, Math.PI * 2);
                aCtx.fill();
              }
              aCtx.globalAlpha = alpha;
              aCtx.fillStyle = node.color;
              aCtx.beginPath();
              aCtx.arc(p.sx, p.sy, radius, 0, Math.PI * 2);
              aCtx.fill();
              if (node.isBridge) {
                aCtx.strokeStyle = 'rgba(251, 191, 36, 0.75)';
                aCtx.lineWidth = 0.7;
                aCtx.beginPath();
                aCtx.arc(p.sx, p.sy, radius * 1.9, 0, Math.PI * 2);
                aCtx.stroke();
              }
              aCtx.globalAlpha = 1;
            }
            aCtx.restore();
          }
        }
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
      activeFocusId || hoveredDomainId || focusDomainIds.size > 0 || treeFocus || focusedPair || hoveredPair,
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
          // 舞台或右侧面板尺寸变化时重新量取景框。
          cameraInsetsRef.current = null;
          scheduleRender(true);
        })
      : null;
    if (ro) {
      if (stageRef.current) ro.observe(stageRef.current);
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
    activeFocusId,
    activeMatchId,
    matchedConcepts.length,
    hoveredNodeId,
    hoveredDomainId,
    activeDomainId,
    treeFocus,
    focusDomainIds,
    focusContext,
    normalizedQuery,
    syncZoomBadge,
    crossDomain,
    activeCrossPair,
    facetById,
    knowledgeEdges,
    treeData,
  ]);

  // WebGL2 主渲染层初始化：高频概念星点、领域壳、交叉能量束与 Bloom 走 GPU。
  // 初始化失败时 glRendererRef 为空，渲染循环会自动回退到 Canvas 2D 旧管线。
  useEffect(() => {
    const glCanvas = glCanvasRef.current;
    const canvas2d = canvasRef.current;
    if (!glCanvas) return;
    const renderer = createGalaxyWebGLRenderer(glCanvas);
    glRendererRef.current = renderer;
    if (renderer) {
      if (canvas2d) canvas2d.style.display = 'none';
      scheduleRenderRef.current?.(true);
    } else {
      glCanvas.style.display = 'none';
    }
    return () => {
      renderer?.dispose();
      glRendererRef.current = null;
      if (canvas2d) canvas2d.style.display = '';
      glCanvas.style.display = '';
    };
  }, []);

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
        <canvas ref={glCanvasRef} className="galaxy-3d-gl-canvas" />
        <canvas ref={atlasCanvasRef} className="galaxy-3d-atlas-canvas" />

        <div className={`galaxy-3d-labels${atlasFocusActive ? ' is-atlas' : ''}`}>
          {scene.domains.map((d) => {
            const partners = crossDomain.domainPartners.get(d.facet.id);
            return (
            <div
              key={d.facet.id}
              ref={(el) => {
                if (el) domainLabelRefs.current.set(d.facet.id, el);
                else domainLabelRefs.current.delete(d.facet.id);
              }}
              className={`galaxy-3d-domain-label${d.isHub ? ' is-hub' : ''}${d.visualLevel === 'root-domain' ? ' is-root-domain' : ''}${d.visualLevel === 'domain' && d.effectWeight >= 0.22 ? ' is-major-domain' : ''}${focusContext.peerDomainIds.has(d.facet.id) ? ' is-highlight' : ''}${partners?.size ? ' is-crossing' : ''}`}
              style={{ '--facet-color': d.facet.color, '--galaxy-fx': d.effectWeight.toFixed(3), fontSize: `${domainLabelFontSize(d, atlasFocusActive).toFixed(1)}px` } as React.CSSProperties}
              onMouseEnter={() => setHoveredDomainId(d.facet.id)}
              onMouseLeave={() => setHoveredDomainId(null)}
              onClick={() => focusDomain(d.facet.id)}
              title={partners?.size ? `点击聚焦；与 ${partners.size} 个领域交叉` : '点击聚焦放大该领域'}
            >
              {d.visualLevel === 'root-domain' && <span className="galaxy-domain-fx" aria-hidden="true" />}
              <span className="galaxy-domain-dot" style={{ background: d.facet.color }} />
              <b>{d.facet.label}</b>
            </div>
            );
          })}

          {scene.concepts.map((c) => (
            <ConceptLabel
              key={c.node.id}
              concept={c}
              selected={selectedNodeId === c.node.id}
              peer={focusContext.peerIds.has(c.node.id)}
              atlasFocus={atlasFocusActive}
              facetById={facetById}
              perspectiveKey={perspectiveKey}
              registerRef={registerConceptLabel}
              onHover={handleHoverConcept}
              onLeave={handleLeaveConcept}
              onSelect={handleSelectNode}
            />
          ))}
        </div>

        <div className="galaxy-3d-right-stack" ref={rightStackRef}>
        {activeFocusConcept && (
          <aside className="galaxy-3d-inspector">
            <div className="galaxy-3d-inspector-head">
              <span
                className="galaxy-domain-dot"
                style={{ background: activeFocusConcept.color }}
              />
              <b>{activeFocusConcept.node.label}</b>
              {(() => {
                const labels = activeFocusConcept.node.facets
                  .filter((fid) => !perspectiveFacetIds.has(fid))
                  .map((fid) => facetById.get(fid)?.label ?? fid);
                return labels.length > 0 ? (
                  <span className="galaxy-3d-inspector-facets">
                    {labels.join(' × ')}
                  </span>
                ) : null;
              })()}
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
            {crossDomain.pairs
              .filter(
                (pair) =>
                  perspectiveFacetIds.size === 0 ||
                  perspectiveFacetIds.has(pair.a) ||
                  perspectiveFacetIds.has(pair.b),
              )
              .map((pair) => {
                const isActive =
                  focusedPair?.a === pair.a && focusedPair?.b === pair.b;
                const isHot = !isActive && activeCrossPair?.key === pair.key;
                const showA = !perspectiveFacetIds.has(pair.a);
                const showB = !perspectiveFacetIds.has(pair.b);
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
                      {showA && <i style={{ background: pair.colorA }} />}
                      {showA && <b>{pair.labelA}</b>}
                      {showA && showB && <em>×</em>}
                      {showB && <i style={{ background: pair.colorB }} />}
                      {showB && <b>{pair.labelB}</b>}
                    </span>
                    <span className="galaxy-3d-cross-concepts">
                      {pair.labels.slice(0, 4).join(' · ')}
                    </span>
                  </button>
                );
              })}
          </div>
        </aside>
        </div>

        <div className="galaxy-3d-bottom-bar" ref={bottomBarRef}>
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
