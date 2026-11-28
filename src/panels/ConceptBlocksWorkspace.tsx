import { memo, useState, useRef, useEffect, useLayoutEffect, useMemo, useCallback } from 'react';
import {
  Boxes,
  Plus,
  Trash2,
  Maximize2,
  Minimize2,
  RotateCcw,
  Search,
  ArrowRight,
  ExternalLink,
  ChevronDown,
  Layers,
  Sparkles,
  Unlink,
  ZoomIn,
  ZoomOut,
  FolderPlus,
  FolderMinus,
  ScanEye,
  Spline,
  Eye,
  EyeOff,
  Network,
  GitBranch,
  Pencil,
  Table2,
  Check,
  X,
  Waypoints,
} from 'lucide-react';
import { useGraphStore } from '../store/useGraph';
import {
  buildConceptBlocksSave,
  compactFacetLayout,
  estimateBlockWidth,
  facetBandRects,
  governanceSnapshot,
  governorIdsOf,
  wireClassOf,
  WIRE_CLASS_META,
  type WireClass,
  isDescendantOrSelf,
  loadConceptBlocksSaveFromStorage,
  setGovernance,
  setGovernanceIdentity,
  type BlockConnection,
  type BlockItem,
  type FacetIdentity,
} from '../knowledge/conceptBlocks';
import {
  loadConceptBlocks,
  saveConceptBlocks,
} from '../knowledge/conceptBlocksPersistence';

import {
  PYTHON_CORE_ONTOLOGY_BLOCKS,
  PYTHON_CORE_ONTOLOGY_CONNECTIONS,
} from './pythonOntologyData';

// 动态获取积木卡片宽度（优先读取已挂载 DOM 的真实宽度，使端口严丝合缝贴合文字长度；
// 无 DOM 时回落到纯估算，实现与迁移语义都在 knowledge/conceptBlocks.ts）
function getBlockWidth(block: BlockItem, isContainer: boolean = false): number {
  if (typeof document !== 'undefined') {
    const el = document.getElementById(`block-${block.id}`);
    if (el && el.offsetWidth > 0) {
      return el.offsetWidth;
    }
  }
  return estimateBlockWidth(block, isContainer);
}

/* ────────────────────────────────────────────────────────────────────
 * 画布上的积木卡片与连线都拆成 memo 子组件。
 *
 * 为什么：拖拽时每一帧都会 `setBlocks` 换一个新数组，主组件整棵重渲染。
 * 之前 151 张卡 + 172 条线全部重新 reconcile（实测 ~19ms/帧，48fps）。
 * 拆出来以后，只有被拖的那张卡和连着它的线 props 会变，React 直接跳过其余。
 *
 * 稳定性靠两点：
 *   1. handlers 是 useMemo([]) 出来的稳定对象，内部经 ref 转发到最新闭包；
 *   2. 卡片用自定义比较器（nested 数组按 id/label/color 逐项比，不看数组身份）。
 * ──────────────────────────────────────────────────────────────────── */

const EMPTY_NESTED_BLOCKS: BlockItem[] = [];
const EMPTY_GOV_FACETS: Array<FacetIdentity & { name: string }> = [];

interface BlockCardHandlers {
  startDrag: (event: React.MouseEvent, blockId: string) => void;
  startConnect: (event: React.MouseEvent, blockId: string, port: 'in' | 'out') => void;
  toggleConnectMode: (event: React.MouseEvent, blockId: string) => void;
  toggleIsolatedView: (event: React.MouseEvent, blockId: string) => void;
  toggleContainerSlot: (event: React.MouseEvent, blockId: string) => void;
  startRename: (event: React.MouseEvent, block: BlockItem) => void;
  commitRename: () => void;
  cancelRename: () => void;
  setEditingLabel: (value: string) => void;
  startDragNested: (event: React.MouseEvent, childId: string, parentId: string) => void;
  detachNested: (event: React.MouseEvent, childId: string, parentId: string) => void;
  deleteBlock: (event: React.MouseEvent, blockId: string) => void;
  openNodeDetail: (block: BlockItem) => void;
  toggleGovPanel: (event: React.MouseEvent, blockId: string) => void;
  hoverEnter: (blockId: string) => void;
  hoverLeave: (blockId: string) => void;
}

interface ConceptBlockCardProps {
  block: BlockItem;
  nested: BlockItem[];
  width: number;
  isContainerSlot: boolean;
  isCategoryCard: boolean;
  isDragging: boolean;
  isDropTarget: boolean;
  isConnectTarget: boolean;
  isConnectSource: boolean;
  isIsolatedFocus: boolean;
  isEditing: boolean;
  editingLabel: string;
  /** 各领域下的身份（体征）：领域名 + 该面上的身份标签。 */
  govFacets: Array<FacetIdentity & { name: string }>;
  isUngoverned: boolean;
  isGovPanelOpen: boolean;
  handlers: BlockCardHandlers;
}

function areBlockCardPropsEqual(
  prev: ConceptBlockCardProps,
  next: ConceptBlockCardProps,
): boolean {
  if (prev.block !== next.block) return false;
  if (prev.width !== next.width) return false;
  if (prev.isContainerSlot !== next.isContainerSlot) return false;
  if (prev.isCategoryCard !== next.isCategoryCard) return false;
  if (prev.isDragging !== next.isDragging) return false;
  if (prev.isDropTarget !== next.isDropTarget) return false;
  if (prev.isConnectTarget !== next.isConnectTarget) return false;
  if (prev.isConnectSource !== next.isConnectSource) return false;
  if (prev.isIsolatedFocus !== next.isIsolatedFocus) return false;
  if (prev.isEditing !== next.isEditing) return false;
  if (prev.editingLabel !== next.editingLabel) return false;
  if (prev.isUngoverned !== next.isUngoverned) return false;
  if (prev.isGovPanelOpen !== next.isGovPanelOpen) return false;
  if (prev.govFacets.map((f) => `${f.governorId}:${f.identity}`).join('\u0001') !== next.govFacets.map((f) => `${f.governorId}:${f.identity}`).join('\u0001')) return false;
  if (prev.handlers !== next.handlers) return false;
  const a = prev.nested;
  const b = next.nested;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i].id !== b[i].id || a[i].label !== b[i].label || a[i].color !== b[i].color) {
      return false;
    }
  }
  return true;
}

const ConceptBlockCard = memo(function ConceptBlockCard({
  block,
  nested,
  width,
  isContainerSlot,
  isCategoryCard,
  isDragging,
  isDropTarget,
  isConnectTarget,
  isConnectSource,
  isIsolatedFocus,
  isEditing,
  editingLabel,
  govFacets,
  isUngoverned,
  isGovPanelOpen,
  handlers,
}: ConceptBlockCardProps) {
  return (
    <div
      id={`block-${block.id}`}
      className={`concept-block-card${isContainerSlot ? ' is-container' : ''}${
        isCategoryCard ? ' is-category-card' : ''
      }${
        isDragging ? ' is-dragging' : ''
      }${
        isConnectTarget ? ' is-connect-target' : ''
      }${
        isConnectSource ? ' is-connect-source' : ''
      }${
        isIsolatedFocus ? ' is-isolated-focus' : ''
      }${
        isUngoverned ? ' is-ungoverned' : ''
      }`}
      style={{
        left: block.x,
        top: block.y,
        ['--block-accent' as string]: block.color,
      }}
      onMouseDown={(e) => handlers.startDrag(e, block.id)}
      onMouseEnter={() => handlers.hoverEnter(block.id)}
      onMouseLeave={() => handlers.hoverLeave(block.id)}
    >
      {/* 积木顶部凸出卡榫 */}
      <div className="block-puzzle-tab" style={{ background: block.color }} />

      {/* 积木左侧端口 */}
      <div
        className={`block-port block-port-in${isConnectTarget ? ' is-hovered' : ''}`}
        onMouseDown={(e) => handlers.startConnect(e, block.id, 'in')}
        title="连线端口（点击或按住拖拽连线）"
      />

      {/* 积木右侧端口 */}
      <div
        className={`block-port block-port-out${isConnectTarget ? ' is-hovered' : ''}`}
        onMouseDown={(e) => handlers.startConnect(e, block.id, 'out')}
        title="连线端口（点击或按住拖拽连线）"
      />

      {/* 积木头部（只保留名字） */}
      <div
        className="block-header"
        style={{
          borderBottomLeftRadius: isContainerSlot ? 0 : 8,
          borderBottomRightRadius: isContainerSlot ? 0 : 8,
        }}
      >
        <div className="block-header-left">
          {isContainerSlot ? <Layers size={14} /> : <Boxes size={14} />}
          {isEditing ? (
            <input
              className="block-label-input"
              value={editingLabel}
              autoFocus
              onFocus={(e) => e.currentTarget.select()}
              onChange={(e) => handlers.setEditingLabel(e.target.value)}
              onMouseDown={(e) => e.stopPropagation()}
              onDoubleClick={(e) => e.stopPropagation()}
              onBlur={handlers.commitRename}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handlers.commitRename();
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  handlers.cancelRename();
                }
              }}
            />
          ) : (
            <span
              className="block-label"
              title={`${block.label}（双击改名）`}
              onDoubleClick={(e) => handlers.startRename(e, block)}
            >
              {block.label}
            </span>
          )}
          {govFacets.length > 0 && (
            <span className="block-gov-chips" title={`管辖：${govFacets.map((f) => `${f.name} · ${f.identity}`).join('  |  ')}`}>
              {govFacets.map((f) => (
                <i key={f.governorId} className="block-gov-chip" title={`${f.name} · ${f.identity}`}>{f.identity}</i>
              ))}
            </span>
          )}
        </div>
        <div className="block-header-actions">
          {/* 开启连线按钮 */}
          <button
            type="button"
            className={`block-btn-icon${isConnectSource ? ' is-active' : ''}`}
            onClick={(e) => handlers.toggleConnectMode(e, block.id)}
            title={isConnectSource ? '取消连线' : '连线到其他积木（点击后选择目标积木）'}
          >
            <ArrowRight size={12} />
          </button>
          {/* 单独积木视图按钮：全屏聚焦此积木及其所有连线 */}
          <button
            type="button"
            className={`block-btn-icon block-btn-isolate${isIsolatedFocus ? ' is-active' : ''}`}
            onClick={(e) => handlers.toggleIsolatedView(e, block.id)}
            title={isIsolatedFocus ? '退出单独视图 (Esc)' : '单独积木视图（全屏聚焦此积木及其直接与间接连线）'}
          >
            <ScanEye size={12} />
          </button>
          {/* 开启/收起容器槽按钮：每个积木都可以当容器槽 */}
          <button
            type="button"
            className={`block-btn-icon${isContainerSlot ? ' is-active' : ''}`}
            onClick={(e) => handlers.toggleContainerSlot(e, block.id)}
            title={isContainerSlot ? '收起容器槽' : '开启容器槽（每个积木都可以当容器槽）'}
          >
            {isContainerSlot ? <FolderMinus size={12} /> : <FolderPlus size={12} />}
          </button>
          <button
            type="button"
            className="block-btn-icon"
            onClick={(e) => handlers.startRename(e, block)}
            title="重命名积木（只改画布名，节点库里的名字不变）"
          >
            <Pencil size={12} />
          </button>
          <button
            type="button"
            className="block-btn-icon"
            onClick={(e) => {
              e.stopPropagation();
              handlers.openNodeDetail(block);
            }}
            title="在右侧解释卡查看详情"
          >
            <ExternalLink size={12} />
          </button>
          <button
            type="button"
            className={`block-btn-icon${isGovPanelOpen ? ' is-active' : ''}`}
            onClick={(e) => handlers.toggleGovPanel(e, block.id)}
            title="管辖面板：勾选/摘除管辖此概念的领域（分面）"
          >
            <Network size={12} />
          </button>
          <button
            type="button"
            className="block-btn-icon"
            onClick={(e) => handlers.deleteBlock(e, block.id)}
            title="删除此积木"
          >
            <Trash2 size={12} />
          </button>
        </div>
      </div>

      {/* 容器槽（每个积木都可以当容器槽：有子项、手动开启或吸附悬停时展示） */}
      {isContainerSlot && (
        <div className="block-body">
          <div className={`block-nest-chamber${isDropTarget ? ' is-drop-active' : ''}`}>
            {nested.map((child) => (
              <div
                key={child.id}
                data-child-id={child.id}
                className="block-nested-item"
                style={{ borderLeftColor: child.color }}
                onMouseDown={(e) => handlers.startDragNested(e, child.id, block.id)}
                title="按住直接拖出容器，或点击右侧图标移出"
              >
                <div className="block-nested-item-label">
                  <Sparkles size={12} color={child.color} />
                  <span>{child.label}</span>
                </div>
                <button
                  type="button"
                  className="block-nested-detach-btn"
                  onClick={(e) => handlers.detachNested(e, child.id, block.id)}
                  title="将此概念移出容器，恢复为独立积木"
                >
                  <Unlink size={12} />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 积木底部凹槽 */}
      <div className="block-puzzle-socket" />
    </div>
  );
}, areBlockCardPropsEqual);

interface BlockWireHandlers {
  hover: (connId: string) => void;
  leave: (connId: string) => void;
  cycleLabel: (event: React.MouseEvent, connId: string) => void;
  deleteConn: (event: React.MouseEvent, connId: string) => void;
}

interface BlockWireRoute {
  pathD: string;
  midX: number;
  midY: number;
}

const ConceptBlockWire = memo(function ConceptBlockWire({
  conn,
  route,
  isHovered,
  showLabel,
  wireClass,
  handlers,
}: {
  conn: BlockConnection;
  route: BlockWireRoute;
  isHovered: boolean;
  showLabel: boolean;
  wireClass: WireClass;
  handlers: BlockWireHandlers;
}) {
  const wireWidth = isHovered ? 3.2 : 1.6;
  const haloWidth = isHovered ? 6 : 3;
  const haloOpacity = isHovered ? 0.75 : 0.18;

  return (
    <g
      data-conn-id={conn.id}
      className={`blocks-wire-group cls-${wireClass}${isHovered ? ' is-highlighted' : ''}`}
      onMouseEnter={() => handlers.hover(conn.id)}
      onMouseLeave={() => handlers.leave(conn.id)}
      onMouseOver={() => handlers.hover(conn.id)}
      onMouseOut={(e) => {
        const related = e.relatedTarget as HTMLElement | null;
        if (!related || !related.closest(`[data-conn-id="${conn.id}"]`)) {
          handlers.leave(conn.id);
        }
      }}
    >
      {/* 底层柔和阴影光环 */}
      <path
        d={route.pathD}
        className="blocks-wire-halo"
        stroke="#020617"
        strokeWidth={haloWidth}
        strokeLinecap="round"
        fill="none"
        opacity={haloOpacity}
      />
      {/* 亮色渐变主体连线 */}
      <path
        d={route.pathD}
        className={`blocks-wire cls-${wireClass}`}
        strokeWidth={wireWidth}
        strokeLinecap="round"
        fill="none"
        markerEnd={`url(#wire-arrow-${wireClass})`}
      />
      {/* 悬停微互动感应热区 (16px 透明粗线条，极大方便鼠标命中) */}
      <path
        d={route.pathD}
        stroke="transparent"
        strokeWidth="16"
        fill="none"
        style={{ pointerEvents: 'stroke', cursor: 'pointer' }}
      />
      {/* 连线关系标签微胶囊 */}
      {showLabel && (
        <g
          className={`blocks-wire-label-group${isHovered ? ' is-active' : ''}`}
          transform={`translate(${route.midX}, ${route.midY})`}
          onClick={(e) => handlers.cycleLabel(e, conn.id)}
        >
          <title>点击切换关系类型</title>
          <rect
            x={isHovered ? '-44' : '-36'}
            y="-10"
            width={isHovered ? '88' : '72'}
            height="20"
            rx="10"
            className="blocks-wire-label-rect"
          />
          <text
            x={isHovered ? '-7' : '0'}
            y="0"
            className="blocks-wire-label-text"
          >
            {conn.label.split(' ')[0]}
          </text>
          {isHovered && (
            <g
              className="blocks-wire-del-btn"
              transform="translate(30, 0)"
              onClick={(e) => handlers.deleteConn(e, conn.id)}
            >
              <title>断开此连线</title>
              <circle r="6" fill="#ef4444" opacity="0.9" />
              <line x1="-2.5" y1="-2.5" x2="2.5" y2="2.5" stroke="#fff" strokeWidth="1.2" />
              <line x1="2.5" y1="-2.5" x2="-2.5" y2="2.5" stroke="#fff" strokeWidth="1.2" />
            </g>
          )}
        </g>
      )}
    </g>
  );
});

const BLOCK_COLORS = [
  { name: '青 (记号/Token)', hex: '#06b6d4', bg: 'rgba(6, 182, 212, 0.2)' },
  { name: '蓝 (概念/类型)', hex: '#3b82f6', bg: 'rgba(59, 130, 246, 0.2)' },
  { name: '绿 (实体/结构)', hex: '#10b981', bg: 'rgba(16, 185, 129, 0.2)' },
  { name: '橙 (机制/作用域)', hex: '#f59e0b', bg: 'rgba(245, 158, 11, 0.2)' },
  { name: '紫 (模型/协议)', hex: '#8b5cf6', bg: 'rgba(139, 92, 246, 0.2)' },
  { name: '粉 (控制/语法)', hex: '#ec4899', bg: 'rgba(236, 72, 153, 0.2)' },
  { name: '红 (异常/错误)', hex: '#ef4444', bg: 'rgba(239, 68, 68, 0.2)' },
];

const RELATION_TYPES = ['contains (包含)', 'extends (继承/派生)', 'depends (依赖)', 'relates (关联)', 'implements (实现)', 'forms (构成)'];

// ── 默认积木放具体元概念，例如 def。类别名（关键字、内置类型、对象模型、函数与作用域）和连线不放。──
export const DEFAULT_PYTHON_BLOCKS: BlockItem[] = PYTHON_CORE_ONTOLOGY_BLOCKS;
export const DEFAULT_PYTHON_CONNECTIONS: BlockConnection[] = PYTHON_CORE_ONTOLOGY_CONNECTIONS;

export default function ConceptBlocksWorkspace() {
  const setSelectedNodeOnly = useGraphStore((s) => s.setSelectedNodeOnly);
  const openCard = useGraphStore((s) => s.openCard);
  const addNotification = useGraphStore((s) => s.addNotification);

  // 积木与连线状态。存档解析与旧档迁移在 knowledge/conceptBlocks.ts，
  // 这里只读一次（原来四个 useState 各自 JSON.parse 一遍同一份存档）。
  const [initialSave] = useState(() =>
    loadConceptBlocksSaveFromStorage(window.localStorage, {
      blocks: DEFAULT_PYTHON_BLOCKS,
      connections: DEFAULT_PYTHON_CONNECTIONS,
    }),
  );
  const [blocks, setBlocks] = useState<BlockItem[]>(initialSave.blocks);
  const [connections, setConnections] = useState<BlockConnection[]>(initialSave.connections);
  const blocksRef = useRef(blocks);
  blocksRef.current = blocks;
  const connectionsRef = useRef(connections);
  connectionsRef.current = connections;

  // ── 管辖（分面）：cat_*/domain_* → 成员的多对多 ──
  const governorBlocks = useMemo(
    () => blocks.filter((b) => b.id.startsWith('cat_') || b.id.startsWith('domain_')),
    [blocks],
  );
  const govSnap = useMemo(() => governanceSnapshot(blocks, connections), [blocks, connections]);
  // 运行时紧凑布局：首帧渲染后用实测 offsetWidth 重排（估宽模型只是首帧兜底）。
  // 签名 = 块 id 列表：拖块改坐标不触发，增删块/改连线才触发一次。
  const layoutSigRef = useRef('');
  const blocksRef2 = useRef(blocks);
  blocksRef2.current = blocks;
  const connsRef2 = useRef(connections);
  connsRef2.current = connections;
  const runtimeCompact = useCallback(() => {
    // 必须等服务端装载完成：否则会把首帧的默认画布保存出去，覆盖真源文件
    if (!serverLoadDoneRef.current) return;
    const bs = blocksRef2.current;
    const cs = connsRef2.current;
    const sig = bs.map((b) => b.id).join(',') + '|' + cs.map((c) => c.id).join(',');
    if (layoutSigRef.current === sig) return;
    layoutSigRef.current = sig;
    const measured = new Map<string, number>();
    for (const b of bs) {
      const el = document.getElementById(`block-${b.id}`);
      if (el && el.offsetWidth > 0) measured.set(b.id, el.offsetWidth);
    }
    const pos = compactFacetLayout(bs, cs, measured);
    setBlocks((prev) => prev.map((b) => {
      const p = pos.get(b.id);
      return p ? { ...b, x: Math.round(p.x), y: Math.round(p.y) } : b;
    }));
  }, [setBlocks]);
  useEffect(() => {
    const timer = window.setTimeout(runtimeCompact, 80);
    return () => window.clearTimeout(timer);
  }, [blocks, connections, runtimeCompact]);

  const govFacetsByBlock = useMemo(() => {
    const labels = new Map(governorBlocks.map((b) => [b.id, b.label]));
    const out = new Map<string, Array<FacetIdentity & { name: string }>>();
    for (const [blockId, facets] of govSnap.byBlock) {
      out.set(blockId, facets.map((f) => ({ ...f, name: labels.get(f.governorId) ?? f.governorId })));
    }
    return out;
  }, [govSnap, governorBlocks]);
  const setFacetIdentity = useCallback((governorId: string, blockId: string, identity: string) => {
    setConnections((prev) => setGovernanceIdentity(prev, governorId, blockId, identity));
  }, []);
  const [govPanelBlockId, setGovPanelBlockId] = useState<string | null>(null);
  const [isMatrixOpen, setIsMatrixOpen] = useState(false);
  const toggleGovernance = useCallback((governorId: string, blockId: string, on: boolean) => {
    setConnections((prev) => setGovernance(prev, blocksRef.current, governorId, blockId, on));
  }, []);
  const govPanelBlock = govPanelBlockId ? blocks.find((b) => b.id === govPanelBlockId) ?? null : null;

  const blockById = useMemo(() => {
    const map = new Map<string, BlockItem>();
    for (const block of blocks) map.set(block.id, block);
    return map;
  }, [blocks]);

  // 视口平移与缩放状态
  const [pan, setPan] = useState<{ x: number; y: number }>(initialSave.pan);
  const [zoom, setZoom] = useState<number>(initialSave.zoom);

  const panRef = useRef(pan);
  const zoomRef = useRef(zoom);
  const canvasRef = useRef<HTMLDivElement>(null);
  const worldRef = useRef<HTMLDivElement>(null);
  const zoomLabelRef = useRef<HTMLButtonElement>(null);
  const hoverBlockRef = useRef<string | null>(null);
  const paintHoverRef = useRef<(blockId: string | null) => void>(() => {});
  const dragRafRef = useRef(0);
  const pendingDragRef = useRef<{ id: string; x: number; y: number } | null>(null);

  const [isPanning, setIsPanning] = useState(false);
  const isPanningRef = useRef(false);
  const panStartRef = useRef({ x: 0, y: 0 });
  const initialPanRef = useRef({ x: 60, y: 40 });

  const applyLiveViewport = useCallback((nextPan: { x: number; y: number }, nextZoom: number) => {
    panRef.current = nextPan;
    zoomRef.current = nextZoom;
    const world = worldRef.current;
    if (world) {
      world.style.transform = `translate(${nextPan.x}px, ${nextPan.y}px) scale(${nextZoom})`;
    }
    const viewport = canvasRef.current;
    if (viewport) {
      viewport.style.backgroundPosition = `${nextPan.x}px ${nextPan.y}px`;
      viewport.style.backgroundSize = `${24 * nextZoom}px ${24 * nextZoom}px`;
    }
    if (zoomLabelRef.current) {
      zoomLabelRef.current.textContent = `${Math.round(nextZoom * 100)}%`;
    }
  }, []);

  const commitViewport = useCallback((nextPan: { x: number; y: number }, nextZoom: number) => {
    applyLiveViewport(nextPan, nextZoom);
    setPan((prev) => (prev.x === nextPan.x && prev.y === nextPan.y ? prev : nextPan));
    setZoom((prev) => (prev === nextZoom ? prev : nextZoom));
  }, [applyLiveViewport]);

  // 渲染后把视口拉回 ref。平移过程中不 setState，别的状态更新不能把画面拽回旧坐标。
  useLayoutEffect(() => {
    applyLiveViewport(panRef.current, zoomRef.current);
    paintHoverRef.current(hoverBlockRef.current);
  });

  // 持久化保存。平移/缩放在手势结束才写入 state，这里再防抖，避免每一帧序列化整张积木图。
  // 真源是 data/concept-blocks.json（经 /api/data 原子写）；写失败或外部修改冲突时
  // saveConceptBlocks 会把载荷落到 localStorage 应急。只读部署 / 服务端文件形状坏时退回纯 localStorage。
  // 载荷统一经 buildConceptBlocksSave 构造（始终带 defaultsVersion）。
  const serverWritableRef = useRef(true);
  const serverLoadDoneRef = useRef(false);
  const saveFailureNotifiedRef = useRef(false);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      // 装载未完成前不发首写：避免挂载瞬间的本地快照抢在服务端装载前面覆盖真源文件
      if (!serverLoadDoneRef.current) return;
      const save = buildConceptBlocksSave({
        blocks,
        connections,
        pan: panRef.current,
        zoom: zoomRef.current,
      });
      void saveConceptBlocks(save, serverWritableRef.current).then((result) => {
        if (result === 'ok') {
          saveFailureNotifiedRef.current = false;
          return;
        }
        // 连续失败只报一次，别让每次防抖保存都弹通知
        if (!saveFailureNotifiedRef.current) {
          saveFailureNotifiedRef.current = true;
          addNotification(
            result === 'conflict'
              ? '积木画布文件刚被外部修改，本次改动已暂存到浏览器本地；请刷新页面载入最新文件后再继续编辑'
              : '积木画布写入 data/concept-blocks.json 失败，本次改动已暂存到浏览器本地',
            'warning',
          );
        }
      });
    }, 400);
    return () => window.clearTimeout(timer);
  }, [blocks, connections, pan, zoom]);

  // 服务端装载：data/concept-blocks.json 是真源。挂载时先用 localStorage 快照即时渲染
  // （避免默认画布闪屏），服务端结果回来后再对齐：
  //   200 → 用服务端存档（迁移语义同 P2 抽取的 migrateConceptBlocksSave）；
  //   404 → 把本地存档（或默认画布）一次性上传立为真源；
  //   失败/形状坏 → 保持本地行为并禁止回写（serverWritableRef）。
  // 加载期间用户已拖动积木（引用变了）就不覆盖，避免吃掉编辑。
  useEffect(() => {
    let cancelled = false;
    const snapshotBlocks = blocksRef.current;
    const snapshotConnections = connectionsRef.current;
    void loadConceptBlocks({
      blocks: DEFAULT_PYTHON_BLOCKS,
      connections: DEFAULT_PYTHON_CONNECTIONS,
    }).then((result) => {
      if (cancelled) return;
      serverWritableRef.current = result.serverWritable;
      serverLoadDoneRef.current = true;
      if (result.warning) console.warn('[concept-blocks]', result.warning);
      if (result.importPayload) {
        void saveConceptBlocks(result.importPayload, true).then((saved) => {
          if (saved !== 'ok') {
            console.warn('[concept-blocks] 一次性导入存档失败，画布继续用浏览器本地数据');
          }
        });
        return;
      }
      if (result.source !== 'server') return;
      if (blocksRef.current !== snapshotBlocks || connectionsRef.current !== snapshotConnections) return;
      setBlocks(result.save.blocks);
      setConnections(result.save.connections);
      commitViewport(result.save.pan, result.save.zoom);
    });
    return () => {
      cancelled = true;
    };
    // commitViewport 是稳定 useCallback；装载只发生一次
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 画布与拖拽交互状态
  const workspaceRef = useRef<HTMLDivElement>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [draggingBlockId, setDraggingBlockId] = useState<string | null>(null);
  const draggingBlockIdRef = useRef<string | null>(null);
  const dragOffsetRef = useRef({ x: 0, y: 0 });
  const [hoveredContainerId, setHoveredContainerId] = useState<string | null>(null);
  const hoveredContainerIdRef = useRef<string | null>(null);

  // 连线视觉优化与智能降噪状态
  const [wireStyle, setWireStyle] = useState<'bezier' | 'rounded-step'>('rounded-step');
  const [wireDensityMode, setWireDensityMode] = useState<'all' | 'hierarchy' | 'focus'>('focus');
  // 管辖线开关：管辖关系已由徽标承载，默认不画线（数据不动，纯表现层）
  const [showGovWires, setShowGovWires] = useState(false);
  const [showAllLabels, setShowAllLabels] = useState(false);
  const [hoveredConnId, setHoveredConnId] = useState<string | null>(null);

  // 单独积木全屏视图状态
  const [isolatedBlockId, setIsolatedBlockId] = useState<string | null>(null);
  const isolatedBlockIdRef = useRef<string | null>(null);
  isolatedBlockIdRef.current = isolatedBlockId;
  const prevViewRef = useRef<{ pan: { x: number; y: number }; zoom: number; wasFullscreen: boolean } | null>(null);

  // 退出单独积木视图
  const handleExitIsolatedView = useCallback(() => {
    setIsolatedBlockId(null);
    isolatedBlockIdRef.current = null;
    if (prevViewRef.current) {
      const { pan: savedPan, zoom: savedZoom, wasFullscreen } = prevViewRef.current;
      setPan(savedPan);
      setZoom(savedZoom);
      panRef.current = savedPan;
      zoomRef.current = savedZoom;

      if (!wasFullscreen) {
        if (document.fullscreenElement) {
          document.exitFullscreen().catch(() => {});
        }
        setIsFullscreen(false);
      }
      prevViewRef.current = null;
    }
    addNotification('已退出单独积木视图，恢复完整画布', 'info');
  }, [addNotification]);

  const handleExitIsolatedViewRef = useRef(handleExitIsolatedView);
  handleExitIsolatedViewRef.current = handleExitIsolatedView;

  // 全屏切换（支持 CSS 占领全屏与浏览器 Fullscreen API 联动）
  const toggleFullscreen = useCallback(() => {
    setIsFullscreen((prev) => {
      const next = !prev;
      if (next) {
        if (workspaceRef.current?.requestFullscreen && !document.fullscreenElement) {
          workspaceRef.current.requestFullscreen().catch(() => {});
        }
        addNotification('已进入全屏积木视图，可按 Esc 退出', 'info');
      } else {
        if (isolatedBlockIdRef.current) {
          handleExitIsolatedViewRef.current();
        }
        if (document.fullscreenElement) {
          document.exitFullscreen().catch(() => {});
        }
        addNotification('已退出全屏视图', 'info');
      }
      return next;
    });
  }, [addNotification]);

  // 全屏变更与按键监听
  useEffect(() => {
    const handleFullscreenChange = () => {
      if (!document.fullscreenElement && isFullscreen) {
        setIsFullscreen(false);
        if (isolatedBlockIdRef.current) {
          handleExitIsolatedViewRef.current();
        }
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (connectingSourceIdRef.current) {
          connectingSourceIdRef.current = null;
          setConnectingSourceId(null);
          setWireMousePos(null);
          hoveredPortTargetIdRef.current = null;
          setHoveredPortTargetId(null);
          connectStartPosRef.current = null;
          addNotification('已取消连线', 'info');
          return;
        }
        if (isolatedBlockIdRef.current) {
          handleExitIsolatedViewRef.current();
          return;
        }
        if (isFullscreen) {
          if (document.fullscreenElement) {
            document.exitFullscreen().catch(() => {});
          }
          setIsFullscreen(false);
        }
      }
    };
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isFullscreen, addNotification]);

  // 连线交互状态（支持长按拖拽连线与单击直连双模式）
  const [connectingSourceId, setConnectingSourceId] = useState<string | null>(null);
  const connectingSourceIdRef = useRef<string | null>(null);
  const connectingPortTypeRef = useRef<'out' | 'in'>('out');
  const connectStartPosRef = useRef<{ x: number; y: number } | null>(null);
  const [wireMousePos, setWireMousePos] = useState<{ x: number; y: number } | null>(null);
  const [hoveredPortTargetId, setHoveredPortTargetId] = useState<string | null>(null);
  const hoveredPortTargetIdRef = useRef<string | null>(null);

  // 搜索节点添加积木
  const [searchQuery, setSearchQuery] = useState('');
  const [isSearchOpen, setIsSearchOpen] = useState(false);

  // 积木改名：只改画布上的 block.label，nodeId 和节点库名字都不动
  const [editingBlockId, setEditingBlockId] = useState<string | null>(null);
  const [editingLabel, setEditingLabel] = useState('');
  const renameCancelRef = useRef(false);
  const renameActiveRef = useRef(false);

  // 节点池搜索候选（支持 +、-、+=、. 以及中文输入法句号 。，精准匹配优先排在最前）
  const searchResults = useMemo(() => {
    if (!searchQuery.trim()) return [];
    const rawQ = searchQuery.trim().toLowerCase();
    const q = rawQ === '。' ? '.' : rawQ;
    const exactMatches: { id: string; label: string; desc: string }[] = [];
    const prefixMatches: { id: string; label: string; desc: string }[] = [];
    const fuzzyMatches: { id: string; label: string; desc: string }[] = [];

    // 优先匹配内置核心常用体系，保证零延迟且即搜即得
    for (const b of DEFAULT_PYTHON_BLOCKS) {
      const l = b.label.toLowerCase();
      const item = {
        id: b.nodeId || b.id,
        label: b.label,
        desc: b.desc || '',
      };
      if (l === q || b.label === q || (q === '.' && (b.label === '.' || b.label === '。'))) {
        if (!exactMatches.some((m) => m.label === b.label)) {
          exactMatches.push(item);
        }
      } else if (l.startsWith(q)) {
        if (prefixMatches.length < 15 && !prefixMatches.some((m) => m.label === b.label)) {
          prefixMatches.push(item);
        }
      }
    }

    const nodePool = useGraphStore.getState().nodePool;
    for (const [id, node] of Object.entries(nodePool)) {
      const l = node.label.toLowerCase();
      const item = {
        id,
        label: node.label,
        desc: node.card?.rootContent?.split('\n')[0] || node.tags?.join(', ') || '',
      };
      if (l === q || node.label === q || (q === '.' && (node.label === '.' || node.label === '。'))) {
        if (!exactMatches.some((m) => m.id === id || m.label === node.label)) {
          exactMatches.push(item);
        }
      } else if (l.startsWith(q) || id.toLowerCase().startsWith(q)) {
        if (prefixMatches.length < 15 && !prefixMatches.some((m) => m.id === id)) {
          prefixMatches.push(item);
        }
      } else if (l.includes(q) || id.toLowerCase().includes(q)) {
        if (fuzzyMatches.length < 15 && !fuzzyMatches.some((m) => m.id === id)) {
          fuzzyMatches.push(item);
        }
      }
    }
    return [...exactMatches, ...prefixMatches, ...fuzzyMatches].slice(0, 25);
  }, [searchQuery]);

  // 计算单独积木视图下的关联集合 (当前积木 + 与其直接或间接连通的完整子图连通分量)
  const isolatedConnectedIds = useMemo(() => {
    if (!isolatedBlockId) return null;

    // 构建无向邻接表 (包含连线以及容器父子关联)
    const adj = new Map<string, string[]>();
    for (const c of connections) {
      if (!adj.has(c.sourceBlockId)) adj.set(c.sourceBlockId, []);
      if (!adj.has(c.targetBlockId)) adj.set(c.targetBlockId, []);
      adj.get(c.sourceBlockId)!.push(c.targetBlockId);
      adj.get(c.targetBlockId)!.push(c.sourceBlockId);
    }
    for (const b of blocks) {
      if (b.parentId) {
        if (!adj.has(b.id)) adj.set(b.id, []);
        if (!adj.has(b.parentId)) adj.set(b.parentId, []);
        adj.get(b.id)!.push(b.parentId);
        adj.get(b.parentId)!.push(b.id);
      }
    }

    // BFS 遍历所有直接与间接连通的节点
    const visited = new Set<string>();
    const queue = [isolatedBlockId];
    visited.add(isolatedBlockId);

    while (queue.length > 0) {
      const curr = queue.shift()!;
      const neighbors = adj.get(curr) || [];
      for (const n of neighbors) {
        if (!visited.has(n)) {
          visited.add(n);
          queue.push(n);
        }
      }
    }

    return visited;
  }, [isolatedBlockId, connections, blocks]);

  // 获取顶层可见积木 (未嵌套在容器内部的独立积木，在单独视图下仅保留聚焦积木及直连/间接连通邻居)
  const topLevelBlocks = useMemo(() => {
    const list = blocks.filter((b) => !b.parentId);
    if (!isolatedConnectedIds) return list;
    return list.filter((b) => {
      if (isolatedConnectedIds.has(b.id)) return true;
      if (b.childrenIds && b.childrenIds.some((cid) => isolatedConnectedIds.has(cid))) return true;
      return false;
    });
  }, [blocks, isolatedConnectedIds]);

  // 嵌套子项按父容器分组一次算好：原实现每张卡各 filter 一遍全表（O(n^2)/帧）。
  const nestedByParent = useMemo(() => {
    const map = new Map<string, BlockItem[]>();
    for (const block of blocks) {
      if (!block.parentId) continue;
      const list = map.get(block.parentId);
      if (list) list.push(block);
      else map.set(block.parentId, [block]);
    }
    return map;
  }, [blocks]);

  // 获取当前可见连线 (在单独视图下保留所有属于该连通分量的直接与间接连线，支持大纲架构模式过滤)
  const governorIds = useMemo(
    () => new Set(blocks.filter((b) => b.id.startsWith('cat_') || b.id.startsWith('domain_')).map((b) => b.id)),
    [blocks],
  );
  const visibleConnections = useMemo(() => {
    const blockIds = new Set(blocks.map((b) => b.id));
    // 管辖边 = 管辖者 → 成员（governor→governor 是跨面关系线，保留）。
    // 默认不画：管辖信息由卡片徽标承载，线通道只留给体系关系。
    let valid = connections.filter(
      (conn) =>
        blockIds.has(conn.sourceBlockId) &&
        blockIds.has(conn.targetBlockId) &&
        (showGovWires ||
          !(
            governorIds.has(conn.sourceBlockId) &&
            !governorIds.has(conn.targetBlockId)
          )),
    );
    if (isolatedConnectedIds) {
      return valid.filter(
        (conn) =>
          isolatedConnectedIds.has(conn.sourceBlockId) &&
          isolatedConnectedIds.has(conn.targetBlockId),
      );
    }
    if (wireDensityMode === 'hierarchy') {
      // 架构主干模式：仅显示顶级分类 (cat_...) 与各章节子组间的骨架连线
      valid = valid.filter(
        (conn) =>
          conn.sourceBlockId.startsWith('cat_') ||
          conn.sourceBlockId.startsWith('container_') ||
          conn.targetBlockId.startsWith('container_') ||
          (conn.sourceBlockId.includes('_sub_') && conn.targetBlockId.includes('_sub_')),
      );
    }
    return valid;
  }, [connections, blocks, isolatedConnectedIds, wireDensityMode, showGovWires, governorIds]);

  // 面带背板：由成员真实位置围出的分组容器（替代手写分区漆）
  const bandRects = useMemo(() => {
    const positions = new Map(blocks.map((b) => [b.id, { x: b.x, y: b.y }]));
    return facetBandRects(blocks, connections, positions);
  }, [blocks, connections]);

  // 连线语义分类：每条线一个类别（继承/组成/机制/求值/关联）
  const wireClassByConn = useMemo(() => {
    const map = new Map<string, WireClass>();
    for (const c of visibleConnections) map.set(c.id, wireClassOf(c.label));
    return map;
  }, [visibleConnections]);

  // 悬停只改连线和邻卡的 class，不再为每张卡的 mouseenter 重渲染整张图。
  const hoverIndex = useMemo(() => {
    const connsByBlock = new Map<string, string[]>();
    const neighborsByBlock = new Map<string, string[]>();
    const add = (blockId: string, connId: string, otherId: string) => {
      const conns = connsByBlock.get(blockId);
      if (conns) conns.push(connId);
      else connsByBlock.set(blockId, [connId]);
      const neighbors = neighborsByBlock.get(blockId);
      if (neighbors) neighbors.push(otherId);
      else neighborsByBlock.set(blockId, [otherId]);
    };
    for (const conn of visibleConnections) {
      add(conn.sourceBlockId, conn.id, conn.targetBlockId);
      add(conn.targetBlockId, conn.id, conn.sourceBlockId);
    }
    return { connsByBlock, neighborsByBlock };
  }, [visibleConnections]);

  paintHoverRef.current = (blockId: string | null) => {
    hoverBlockRef.current = blockId;
    const world = worldRef.current;
    if (!world) return;
    const hotIds = blockId ? hoverIndex.connsByBlock.get(blockId) : undefined;
    const hot = hotIds ? new Set(hotIds) : null;
    world.querySelectorAll<SVGGElement>('.blocks-wire-group[data-conn-id]').forEach((group) => {
      const id = group.getAttribute('data-conn-id');
      const on = hot !== null && id !== null && hot.has(id);
      group.classList.toggle('is-hover-hot', on);
      group.classList.toggle('is-hover-dim', hot !== null && !on);
    });
    world.querySelectorAll('.is-connected-to-hover').forEach((el) => {
      el.classList.remove('is-connected-to-hover');
    });
    world.querySelectorAll('.is-card-hovered').forEach((el) => {
      el.classList.remove('is-card-hovered');
    });
    if (!blockId) return;
    const selfCard = world.querySelector(`#block-${CSS.escape(blockId)}`);
    selfCard?.classList.add('is-card-hovered');
    for (const neighborId of hoverIndex.neighborsByBlock.get(blockId) ?? []) {
      const escaped = CSS.escape(neighborId);
      world.querySelector(`#block-${escaped}`)?.classList.add('is-connected-to-hover');
      world.querySelector(`[data-child-id="${escaped}"]`)?.classList.add('is-connected-to-hover');
    }
  };

  // 获取某容器内部的子积木列表
  const getNestedBlocks = useCallback(
    (containerId: string) => {
      return blocks.filter((b) => b.parentId === containerId);
    },
    [blocks],
  );

  // 建立新连线
  const handleCreateConnection = useCallback(
    (srcId: string, tgtId: string) => {
      if (!srcId || !tgtId || srcId === tgtId) return false;
      const exists = connections.some(
        (c) =>
          (c.sourceBlockId === srcId && c.targetBlockId === tgtId) ||
          (c.sourceBlockId === tgtId && c.targetBlockId === srcId),
      );
      if (exists) {
        addNotification('这两个概念积木之间已存在连线', 'info');
        return false;
      }
      const srcBlock = blocks.find((b) => b.id === srcId);
      const tgtBlock = blocks.find((b) => b.id === tgtId);
      const newConn: BlockConnection = {
        id: 'conn_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
        sourceBlockId: srcId,
        targetBlockId: tgtId,
        label: 'relates (关联)',
        color: srcBlock?.color || '#38bdf8',
      };
      setConnections((prev) => [...prev, newConn]);
      addNotification(`已建立连线：「${srcBlock?.label || '积木'}」→「${tgtBlock?.label || '积木'}」`, 'success');
      return true;
    },
    [blocks, connections, addNotification],
  );

  // 点击空白画布开始平移拖拽 (左右滑动/上下平移)
  const handleCanvasMouseDown = (e: React.MouseEvent) => {
    // 若当前正在连线中，点击空白画布取消连线
    if (connectingSourceIdRef.current) {
      connectingSourceIdRef.current = null;
      setConnectingSourceId(null);
      setWireMousePos(null);
      hoveredPortTargetIdRef.current = null;
      setHoveredPortTargetId(null);
      connectStartPosRef.current = null;
      addNotification('已取消连线', 'info');
      return;
    }

    const target = e.target as HTMLElement;
    if (
      target.closest('.concept-block-card') ||
      target.closest('.blocks-toolbar') ||
      target.closest('.blocks-statusbar') ||
      target.closest('.blocks-canvas-controls') ||
      target.closest('button') ||
      target.closest('.block-port')
    ) {
      return;
    }
    if (e.button === 0 || e.button === 1) {
      isPanningRef.current = true;
      setIsPanning(true);
      panStartRef.current = { x: e.clientX, y: e.clientY };
      initialPanRef.current = { ...panRef.current };
    }
  };

  // 块拖拽开始 (若处于连线模式，点击积木直接完成连线)
  const handleStartDragBlock = (e: React.MouseEvent, blockId: string) => {
    if ((e.target as HTMLElement).closest('button') || (e.target as HTMLElement).closest('.block-port')) {
      return;
    }
    // 处于连线模式：点击任意目标积木直接完成连线！
    if (connectingSourceIdRef.current) {
      e.stopPropagation();
      const curSrc = connectingSourceIdRef.current;
      if (blockId !== curSrc) {
        handleCreateConnection(curSrc, blockId);
      }
      connectingSourceIdRef.current = null;
      setConnectingSourceId(null);
      setWireMousePos(null);
      hoveredPortTargetIdRef.current = null;
      setHoveredPortTargetId(null);
      connectStartPosRef.current = null;
      return;
    }

    e.stopPropagation();
    const block = blocks.find((b) => b.id === blockId);
    if (!block || !canvasRef.current) return;

    const canvasRect = canvasRef.current.getBoundingClientRect();
    const canvasX = (e.clientX - canvasRect.left - panRef.current.x) / zoomRef.current;
    const canvasY = (e.clientY - canvasRect.top - panRef.current.y) / zoomRef.current;

    dragOffsetRef.current = {
      x: canvasX - block.x,
      y: canvasY - block.y,
    };
    draggingBlockIdRef.current = blockId;
    setDraggingBlockId(blockId);
  };

  // 从容器内直接点击并拖拽子积木移出
  const handleStartDragNestedBlock = (
    e: React.MouseEvent,
    childId: string,
    parentId: string,
  ) => {
    if ((e.target as HTMLElement).closest('button')) return;
    // 处于连线模式：点击嵌套积木也能作为目标完成连线
    if (connectingSourceIdRef.current) {
      e.stopPropagation();
      const curSrc = connectingSourceIdRef.current;
      if (childId !== curSrc) {
        handleCreateConnection(curSrc, childId);
      }
      connectingSourceIdRef.current = null;
      setConnectingSourceId(null);
      setWireMousePos(null);
      hoveredPortTargetIdRef.current = null;
      setHoveredPortTargetId(null);
      connectStartPosRef.current = null;
      return;
    }

    e.stopPropagation();
    if (!canvasRef.current) return;
    const canvasRect = canvasRef.current.getBoundingClientRect();
    const canvasX = (e.clientX - canvasRect.left - panRef.current.x) / zoomRef.current;
    const canvasY = (e.clientY - canvasRect.top - panRef.current.y) / zoomRef.current;

    // 立即解除嵌套关系并放置到鼠标位置（恢复为独立平常紧凑积木）
    setBlocks((prev) =>
      prev.map((b) => {
        if (b.id === childId) {
          return {
            ...b,
            parentId: null,
            isContainer: false,
            x: Math.round(canvasX - 100),
            y: Math.round(canvasY - 20),
          };
        }
        if (b.id === parentId) {
          return {
            ...b,
            childrenIds: (b.childrenIds || []).filter((id) => id !== childId),
          };
        }
        return b;
      }),
    );

    dragOffsetRef.current = { x: 100, y: 20 };
    draggingBlockIdRef.current = childId;
    setDraggingBlockId(childId);
  };

  // 连线开始 (左右端口均支持按住拖拽连线与单击连线)
  const handleStartConnect = (
    e: React.MouseEvent,
    sourceBlockId: string,
    portType: 'out' | 'in' = 'out',
  ) => {
    e.stopPropagation();
    e.preventDefault();

    // 如果已处于连线状态：
    const curSrc = connectingSourceIdRef.current;
    if (curSrc) {
      if (curSrc === sourceBlockId) {
        // 点击自身端口取消连线
        connectingSourceIdRef.current = null;
        setConnectingSourceId(null);
        setWireMousePos(null);
        hoveredPortTargetIdRef.current = null;
        setHoveredPortTargetId(null);
        connectStartPosRef.current = null;
        addNotification('已取消连线', 'info');
        return;
      }
      // 点击其他积木的端口直接完成连线！
      handleCreateConnection(curSrc, sourceBlockId);
      connectingSourceIdRef.current = null;
      setConnectingSourceId(null);
      setWireMousePos(null);
      hoveredPortTargetIdRef.current = null;
      setHoveredPortTargetId(null);
      connectStartPosRef.current = null;
      return;
    }

    if (!canvasRef.current) return;
    const canvasRect = canvasRef.current.getBoundingClientRect();
    const canvasX = (e.clientX - canvasRect.left - panRef.current.x) / zoomRef.current;
    const canvasY = (e.clientY - canvasRect.top - panRef.current.y) / zoomRef.current;
    connectingSourceIdRef.current = sourceBlockId;
    connectingPortTypeRef.current = portType;
    connectStartPosRef.current = { x: e.clientX, y: e.clientY };
    setConnectingSourceId(sourceBlockId);
    setWireMousePos({ x: canvasX, y: canvasY });
    hoveredPortTargetIdRef.current = null;
    setHoveredPortTargetId(null);
  };

  // 切换指定积木的连线模式（头部连线快捷按钮）
  const handleToggleConnectMode = (e: React.MouseEvent, blockId: string) => {
    e.stopPropagation();
    if (connectingSourceIdRef.current === blockId) {
      connectingSourceIdRef.current = null;
      setConnectingSourceId(null);
      setWireMousePos(null);
      hoveredPortTargetIdRef.current = null;
      setHoveredPortTargetId(null);
      connectStartPosRef.current = null;
      addNotification('已取消连线', 'info');
    } else {
      const b = blocks.find((item) => item.id === blockId);
      connectingSourceIdRef.current = blockId;
      connectingPortTypeRef.current = 'out';
      connectStartPosRef.current = null; // 纯点击模式
      setConnectingSourceId(blockId);
      const start = getPortCoords(blockId, true);
      setWireMousePos({ x: start.x + 60, y: start.y });
      hoveredPortTargetIdRef.current = null;
      setHoveredPortTargetId(null);
      addNotification(`已选定「${b?.label || '积木'}」：请点击目标积木完成连线，或点击空白处取消`, 'info');
    }
  };

  // 切换指定积木的单独全屏视图（全屏聚焦当前积木及其所有连线）
  const handleToggleIsolatedView = useCallback(
    (e: React.MouseEvent, blockId: string) => {
      e.stopPropagation();
      if (isolatedBlockIdRef.current === blockId) {
        handleExitIsolatedView();
        return;
      }

      // 记录进入单独视图前的视口位置与全屏状态
      if (!isolatedBlockIdRef.current) {
        prevViewRef.current = {
          pan: { ...panRef.current },
          zoom: zoomRef.current,
          wasFullscreen: isFullscreen,
        };
      }

      setIsolatedBlockId(blockId);
      isolatedBlockIdRef.current = blockId;

      // 自动开启全屏模式
      if (!isFullscreen) {
        setIsFullscreen(true);
        if (workspaceRef.current?.requestFullscreen && !document.fullscreenElement) {
          workspaceRef.current.requestFullscreen().catch(() => {});
        }
      }

      // 寻找当前积木与其直接或间接连通的完整连通分量子图，自动计算几何中心并居中自适应缩放
      const targetBlock = blocks.find((b) => b.id === blockId);
      const adj = new Map<string, string[]>();
      for (const c of connections) {
        if (!adj.has(c.sourceBlockId)) adj.set(c.sourceBlockId, []);
        if (!adj.has(c.targetBlockId)) adj.set(c.targetBlockId, []);
        adj.get(c.sourceBlockId)!.push(c.targetBlockId);
        adj.get(c.targetBlockId)!.push(c.sourceBlockId);
      }
      for (const b of blocks) {
        if (b.parentId) {
          if (!adj.has(b.id)) adj.set(b.id, []);
          if (!adj.has(b.parentId)) adj.set(b.parentId, []);
          adj.get(b.id)!.push(b.parentId);
          adj.get(b.parentId)!.push(b.id);
        }
      }

      const clusterIds = new Set<string>();
      const queue = [blockId];
      clusterIds.add(blockId);
      while (queue.length > 0) {
        const curr = queue.shift()!;
        for (const n of adj.get(curr) || []) {
          if (!clusterIds.has(n)) {
            clusterIds.add(n);
            queue.push(n);
          }
        }
      }

      const clusterBlocks = blocks.filter((b) => clusterIds.has(b.id));
      if (clusterBlocks.length > 0) {
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        clusterBlocks.forEach((b) => {
          minX = Math.min(minX, b.x);
          minY = Math.min(minY, b.y);
          const w = getBlockWidth(b);
          const h = b.isContainer || (b.childrenIds && b.childrenIds.length > 0)
            ? Math.max(120, 50 + (b.childrenIds?.length || 0) * 44)
            : 44;
          maxX = Math.max(maxX, b.x + w);
          maxY = Math.max(maxY, b.y + h);
        });

        const pad = 120;
        const bboxW = Math.max(400, maxX - minX + pad * 2);
        const bboxH = Math.max(300, maxY - minY + pad * 2);

        const vpW = window.innerWidth || 1200;
        const vpH = window.innerHeight || 800;

        const scaleX = vpW / bboxW;
        const scaleY = vpH / bboxH;
        const targetZoom = Math.min(1.3, Math.max(0.45, Number(Math.min(scaleX, scaleY).toFixed(2))));
        const centerBx = (minX + maxX) / 2;
        const centerBy = (minY + maxY) / 2;

        const nextPan = {
          x: Math.round(vpW / 2 - centerBx * targetZoom),
          y: Math.round(vpH / 2 - centerBy * targetZoom),
        };

        setZoom(targetZoom);
        setPan(nextPan);
        panRef.current = nextPan;
        zoomRef.current = targetZoom;
      }

      addNotification(`已进入「${targetBlock?.label || '积木'}」单独全屏视图（按 Esc 退出）`, 'success');
    },
    [isFullscreen, blocks, connections, handleExitIsolatedView, addNotification],
  );

  // 全局鼠标移动与抬起监听
  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      const blocks = blocksRef.current;
      if (!canvasRef.current) return;

      // 1. 处理画布平移 (左右滑动/自由拖拽)
      if (isPanningRef.current) {
        const dx = e.clientX - panStartRef.current.x;
        const dy = e.clientY - panStartRef.current.y;
        applyLiveViewport({
          x: Math.round(initialPanRef.current.x + dx),
          y: Math.round(initialPanRef.current.y + dy),
        }, zoomRef.current);
        return;
      }

      const canvasRect = canvasRef.current.getBoundingClientRect();
      const canvasX = (e.clientX - canvasRect.left - panRef.current.x) / zoomRef.current;
      const canvasY = (e.clientY - canvasRect.top - panRef.current.y) / zoomRef.current;

      // 2. 处理正在拖拽积木（无死角限制，可自由拖曳至视口内外任意位置）
      const curDragId = draggingBlockIdRef.current;
      if (curDragId) {
        const nextX = Math.round(canvasX - dragOffsetRef.current.x);
        const nextY = Math.round(canvasY - dragOffsetRef.current.y);

        pendingDragRef.current = { id: curDragId, x: nextX, y: nextY };
        if (dragRafRef.current === 0) {
          dragRafRef.current = requestAnimationFrame(() => {
            dragRafRef.current = 0;
            const pending = pendingDragRef.current;
            if (!pending) return;
            setBlocks((prev) => {
              const current = prev.find((b) => b.id === pending.id);
              if (!current || (current.x === pending.x && current.y === pending.y)) return prev;
              return prev.map((b) => (b.id === pending.id ? { ...b, x: pending.x, y: pending.y } : b));
            });
          });
        }

        // 检测是否悬停在任意积木上方（每个积木都可以当容器槽）
        const draggingBlock = blocks.find((b) => b.id === curDragId);
        if (draggingBlock) {
          const hovered = blocks.find((b) => {
            if (b.id === curDragId || b.parentId) return false;
            if (isDescendantOrSelf(blocks, curDragId, b.id)) return false;

            const childCount = (b.childrenIds || []).length;
            const isCurrentlyOpen = Boolean(b.isContainer || childCount > 0);
            const containerWidth = getBlockWidth(b, isCurrentlyOpen);
            const containerHeight = isCurrentlyOpen
              ? Math.max(120, 50 + childCount * 44)
              : 42;

            return (
              nextX >= b.x - 30 &&
              nextX <= b.x + containerWidth + 30 &&
              nextY >= b.y - 15 &&
              nextY <= b.y + containerHeight + 30
            );
          });
          setHoveredContainerId(hovered ? hovered.id : null);
          hoveredContainerIdRef.current = hovered ? hovered.id : null;
        } else {
          setHoveredContainerId(null);
          hoveredContainerIdRef.current = null;
        }
      }

      // 3. 处理正在拉连线（实时检测光标下的目标积木）
      const curConnSrc = connectingSourceIdRef.current;
      if (curConnSrc) {
        setWireMousePos({ x: canvasX, y: canvasY });

        // 动态多维检测目标积木
        let targetId: string | null = null;

        // A. 原生 DOM 元素检测
        const el = document.elementFromPoint(e.clientX, e.clientY);
        if (el) {
          const cardEl = el.closest('.concept-block-card');
          if (cardEl && cardEl.id && cardEl.id.startsWith('block-')) {
            const id = cardEl.id.replace('block-', '');
            if (id !== curConnSrc) {
              targetId = id;
            }
          }
          if (!targetId) {
            const nestedEl = el.closest('.block-nested-item');
            if (nestedEl) {
              const childId = (nestedEl as HTMLElement).dataset.childId;
              if (childId && childId !== curConnSrc) {
                targetId = childId;
              }
            }
          }
        }

        // B. 几何坐标碰撞兜底 (带 24px 宽容热区)
        if (!targetId) {
          const candidate = blocks.find((b) => {
            if (b.id === curConnSrc || b.parentId) return false;
            const childCount = (b.childrenIds || []).length;
            const isCurrentlyOpen = Boolean(b.isContainer || childCount > 0);
            const w = getBlockWidth(b, isCurrentlyOpen);
            const h = isCurrentlyOpen ? Math.max(120, 50 + childCount * 44) : 44;
            return (
              canvasX >= b.x - 24 &&
              canvasX <= b.x + w + 24 &&
              canvasY >= b.y - 20 &&
              canvasY <= b.y + h + 20
            );
          });
          if (candidate) {
            targetId = candidate.id;
          }
        }

        if (targetId !== hoveredPortTargetIdRef.current) {
          hoveredPortTargetIdRef.current = targetId;
          setHoveredPortTargetId(targetId);
        }
      }
    };

    const handleMouseUp = (e: MouseEvent) => {
      const blocks = blocksRef.current;
      if (isPanningRef.current) {
        isPanningRef.current = false;
        setIsPanning(false);
        commitViewport(panRef.current, zoomRef.current);
      }

      // 积木释放落位
      const curDragId = draggingBlockIdRef.current;
      if (curDragId) {
        const targetContainerId = hoveredContainerIdRef.current;
        if (targetContainerId) {
          // 嵌套进容器积木！
          setBlocks((prev) =>
            prev.map((b) => {
              if (b.id === curDragId) {
                 return { ...b, parentId: targetContainerId };
              }
              if (b.id === targetContainerId) {
                const curChildren = b.childrenIds || [];
                return {
                  ...b,
                  childrenIds: curChildren.includes(curDragId)
                    ? curChildren
                    : [...curChildren, curDragId],
                };
              }
              return b;
            }),
          );
          addNotification('已将概念吸附嵌套进积木容器', 'success');
        }
        draggingBlockIdRef.current = null;
        setDraggingBlockId(null);
        hoveredContainerIdRef.current = null;
        setHoveredContainerId(null);
      }

      // 连线释放
      const curConnSrc = connectingSourceIdRef.current;
      if (curConnSrc) {
        // 如果是点击启动的连线模式（光标位移极小），保持连线模式等待点击目标积木
        const isClick = connectStartPosRef.current && (
          Math.hypot(e.clientX - connectStartPosRef.current.x, e.clientY - connectStartPosRef.current.y) < 6
        );

        if (isClick) {
          const srcBlock = blocks.find(b => b.id === curConnSrc);
          addNotification(`已开启「${srcBlock?.label || '积木'}」连线：请点击目标积木完成连线，或点击空白处取消`, 'info');
          return;
        }

        // 拖拽释放落位连线：
        let targetId = hoveredPortTargetIdRef.current;
        if (!targetId) {
          const el = document.elementFromPoint(e.clientX, e.clientY);
          const cardEl = el?.closest('.concept-block-card');
          if (cardEl && cardEl.id && cardEl.id.startsWith('block-')) {
            const id = cardEl.id.replace('block-', '');
            if (id !== curConnSrc) targetId = id;
          }
        }
        if (!targetId && canvasRef.current) {
          const canvasRect = canvasRef.current.getBoundingClientRect();
          const canvasX = (e.clientX - canvasRect.left - panRef.current.x) / zoomRef.current;
          const canvasY = (e.clientY - canvasRect.top - panRef.current.y) / zoomRef.current;
          const candidate = blocks.find((b) => {
            if (b.id === curConnSrc || b.parentId) return false;
            const childCount = (b.childrenIds || []).length;
            const isCurrentlyOpen = Boolean(b.isContainer || childCount > 0);
            const w = getBlockWidth(b, isCurrentlyOpen);
            const h = isCurrentlyOpen ? Math.max(120, 50 + childCount * 44) : 44;
            return (
              canvasX >= b.x - 30 &&
              canvasX <= b.x + w + 30 &&
              canvasY >= b.y - 25 &&
              canvasY <= b.y + h + 25
            );
          });
          if (candidate) targetId = candidate.id;
        }

        if (targetId && targetId !== curConnSrc) {
          handleCreateConnection(curConnSrc, targetId);
        }

        connectingSourceIdRef.current = null;
        setConnectingSourceId(null);
        setWireMousePos(null);
        hoveredPortTargetIdRef.current = null;
        setHoveredPortTargetId(null);
        connectStartPosRef.current = null;
      }
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
      if (dragRafRef.current !== 0) {
        cancelAnimationFrame(dragRafRef.current);
        dragRafRef.current = 0;
      }
    };
  }, [
    addNotification,
    applyLiveViewport,
    commitViewport,
    handleCreateConnection,
  ]);

  // 滚轮与触摸板双指滑动。只改图层变换，手势停下来再写回 state。
  useEffect(() => {
    const viewportEl = canvasRef.current;
    if (!viewportEl) return;

    let commitTimer = 0;
    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      const panNow = panRef.current;
      const zoomNow = zoomRef.current;
      if (e.ctrlKey || e.metaKey) {
        const rect = viewportEl.getBoundingClientRect();
        const mouseX = e.clientX - rect.left;
        const mouseY = e.clientY - rect.top;
        const factor = e.deltaY < 0 ? 1.08 : 0.92;
        const nextZoom = Math.min(2.5, Math.max(0.25, Number((zoomNow * factor).toFixed(3))));
        if (nextZoom === zoomNow) return;
        const canvasX = (mouseX - panNow.x) / zoomNow;
        const canvasY = (mouseY - panNow.y) / zoomNow;
        applyLiveViewport({
          x: Math.round(mouseX - canvasX * nextZoom),
          y: Math.round(mouseY - canvasY * nextZoom),
        }, nextZoom);
      } else {
        const dx = e.shiftKey ? e.deltaY : e.deltaX;
        const dy = e.shiftKey ? 0 : e.deltaY;
        applyLiveViewport({
          x: Math.round(panNow.x - dx),
          y: Math.round(panNow.y - dy),
        }, zoomNow);
      }
      window.clearTimeout(commitTimer);
      commitTimer = window.setTimeout(() => {
        commitViewport(panRef.current, zoomRef.current);
      }, 120);
    };

    viewportEl.addEventListener('wheel', handleWheel, { passive: false });
    return () => {
      viewportEl.removeEventListener('wheel', handleWheel);
      window.clearTimeout(commitTimer);
    };
  }, [applyLiveViewport, commitViewport]);

  // 切换任意积木的容器槽开启/收起状态（每个积木都可以当容器槽）
  const handleToggleContainerSlot = (e: React.MouseEvent, blockId: string) => {
    e.stopPropagation();
    setBlocks((prev) =>
      prev.map((b) => {
        if (b.id === blockId) {
          const isCurrentlyOpen = Boolean(b.isContainer || (b.childrenIds && b.childrenIds.length > 0));
          return {
            ...b,
            isContainer: !isCurrentlyOpen,
          };
        }
        return b;
      }),
    );
  };

  // 从容器中移出子积木
  const handleDetachNestedBlock = (e: React.MouseEvent, childId: string, parentId: string) => {
    e.stopPropagation();
    const parent = blocks.find((b) => b.id === parentId);
    setBlocks((prev) =>
      prev.map((b) => {
        if (b.id === childId) {
          return {
            ...b,
            parentId: null,
            isContainer: false,
            x: (parent?.x ?? 100) + 380,
            y: (parent?.y ?? 100) + Math.random() * 60,
          };
        }
        if (b.id === parentId) {
          return {
            ...b,
            childrenIds: (b.childrenIds || []).filter((id) => id !== childId),
          };
        }
        return b;
      }),
    );
    addNotification('已将概念积木移出容器槽', 'info');
  };

  // 开始改积木名（只改画布显示名，nodeId 与节点库名字保持原样）
  const handleStartRenameBlock = (e: React.MouseEvent, block: BlockItem) => {
    e.stopPropagation();
    renameCancelRef.current = false;
    renameActiveRef.current = true;
    setEditingBlockId(block.id);
    setEditingLabel(block.label);
  };

  // 提交改名；Esc 取消后 blur 不再重复提交
  const handleCommitRenameBlock = () => {
    if (renameCancelRef.current) {
      renameCancelRef.current = false;
      renameActiveRef.current = false;
      return;
    }
    if (!renameActiveRef.current) return;
    renameActiveRef.current = false;
    const id = editingBlockId;
    if (!id) return;
    const label = editingLabel.trim();
    if (label && label !== blocks.find((b) => b.id === id)?.label) {
      setBlocks((prev) => prev.map((b) => (b.id === id ? { ...b, label } : b)));
      addNotification(`积木已改名为「${label}」`, 'success');
    }
    setEditingBlockId(null);
    setEditingLabel('');
  };

  const handleCancelRenameBlock = () => {
    renameCancelRef.current = true;
    renameActiveRef.current = false;
    setEditingBlockId(null);
    setEditingLabel('');
  };

  // 添加新概念积木
  const handleAddConceptBlock = (node: { id: string; label: string; desc: string }) => {
    const newBlock: BlockItem = {
      id: 'block_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
      nodeId: node.id,
      label: node.label,
      desc: node.desc,
      kind: 'concept',
      color: BLOCK_COLORS[blocks.length % BLOCK_COLORS.length].hex,
      x: 120 + (blocks.length % 5) * 60,
      y: 120 + (blocks.length % 5) * 40,
      isContainer: false,
    };
    setBlocks((prev) => [...prev, newBlock]);
    setSearchQuery('');
    setIsSearchOpen(false);
    addNotification(`已添加概念积木「${node.label}」`, 'success');
  };

  // 新建空白容器积木
  const handleCreateContainerBlock = () => {
    const newContainer: BlockItem = {
      id: 'container_' + Date.now(),
      nodeId: 'k_container_' + Date.now(),
      label: '新建概念组容器',
      desc: '可将其他概念积木拖入此槽内进行归属嵌套',
      kind: 'container',
      color: '#8b5cf6',
      x: 200,
      y: 200,
      isContainer: true,
      childrenIds: [],
    };
    setBlocks((prev) => [...prev, newContainer]);
    addNotification('已创建容器积木，拖拽积木接近即可嵌套', 'info');
  };

  // 删除积木
  const handleDeleteBlock = (e: React.MouseEvent, blockId: string) => {
    e.stopPropagation();
    if (isolatedBlockIdRef.current === blockId) {
      handleExitIsolatedView();
    }
    setBlocks((prev) => {
      // 递归解除父子关联
      const target = prev.find((b) => b.id === blockId);
      const childIds = target?.childrenIds || [];
      return prev
        .filter((b) => b.id !== blockId)
        .map((b) => (childIds.includes(b.id) ? { ...b, parentId: null } : b));
    });
    // 删除相关连线
    setConnections((prev) =>
      prev.filter((c) => c.sourceBlockId !== blockId && c.targetBlockId !== blockId),
    );
    addNotification('已删除积木', 'info');
  };

  // 循环切换连线关系标签
  const handleCycleConnLabel = (e: React.MouseEvent, connId: string) => {
    e.stopPropagation();
    setConnections((prev) =>
      prev.map((c) => {
        if (c.id !== connId) return c;
        const curIdx = RELATION_TYPES.findIndex((r) => r.startsWith(c.label.split(' ')[0]));
        const nextIdx = (curIdx + 1) % RELATION_TYPES.length;
        return { ...c, label: RELATION_TYPES[nextIdx] };
      }),
    );
  };

  // 删除连线
  const handleDeleteConn = (e: React.MouseEvent, connId: string) => {
    e.stopPropagation();
    setConnections((prev) => prev.filter((c) => c.id !== connId));
    addNotification('已断开积木连线', 'info');
  };

  // 恢复默认示例积木（全套 Python 核心本体节点库）
  const handleResetToPreset = () => {
    if (isolatedBlockIdRef.current) {
      setIsolatedBlockId(null);
      isolatedBlockIdRef.current = null;
      prevViewRef.current = null;
    }
    setBlocks(DEFAULT_PYTHON_BLOCKS);
    setConnections(DEFAULT_PYTHON_CONNECTIONS);
    commitViewport({ x: 40, y: 30 }, 0.75);
    // 立即落盘一次（不等防抖）：重置是明确动作，马上把默认画布立为真源
    void saveConceptBlocks(
      buildConceptBlocksSave({
        blocks: DEFAULT_PYTHON_BLOCKS,
        connections: DEFAULT_PYTHON_CONNECTIONS,
        pan: { x: 40, y: 30 },
        zoom: 0.75,
      }),
      serverWritableRef.current,
    );
    addNotification('已重置为元概念，没有连线', 'success');
  };

  // 计算贝塞尔连线路径
  const getPortCoords = useCallback(
    (blockId: string, isSource: boolean) => {
      const block = blockById.get(blockId);
      if (!block) return { x: 0, y: 0 };
      // 如果是被嵌套的子积木，基于父容器估算坐标
      if (block.parentId) {
        const parent = blockById.get(block.parentId);
        if (parent) {
          const nested = getNestedBlocks(parent.id);
          const idx = nested.findIndex((b) => b.id === blockId);
          const isParentOpen = Boolean(
            parent.isContainer ||
            (parent.childrenIds && parent.childrenIds.length > 0) ||
            hoveredContainerId === parent.id
          );
          const parentWidth = getBlockWidth(parent, isParentOpen);
          return {
            x: isSource ? parent.x + parentWidth : parent.x,
            y: parent.y + 70 + Math.max(0, idx) * 44,
          };
        }
      }
      const isContainerNow = Boolean(
        block.isContainer ||
        (block.childrenIds && block.childrenIds.length > 0) ||
        hoveredContainerId === block.id
      );
      const width = getBlockWidth(block, isContainerNow);
      return {
        x: isSource ? block.x + width : block.x,
        y: block.y + 20,
      };
    },
    [blockById, getNestedBlocks, hoveredContainerId],
  );

  // 计算每个积木端点的连线微偏移（防止多条连线在同一个端口死粘成一块粗黑斑）
  const connIndexMap = useMemo(() => {
    const srcCount = new Map<string, number>();
    const tgtCount = new Map<string, number>();
    const srcTotal = new Map<string, number>();
    const tgtTotal = new Map<string, number>();

    for (const c of visibleConnections) {
      srcTotal.set(c.sourceBlockId, (srcTotal.get(c.sourceBlockId) || 0) + 1);
      tgtTotal.set(c.targetBlockId, (tgtTotal.get(c.targetBlockId) || 0) + 1);
    }

    const result = new Map<string, { srcIdx: number; srcTot: number; tgtIdx: number; tgtTot: number }>();
    for (const c of visibleConnections) {
      const sIdx = srcCount.get(c.sourceBlockId) || 0;
      srcCount.set(c.sourceBlockId, sIdx + 1);
      const tIdx = tgtCount.get(c.targetBlockId) || 0;
      tgtCount.set(c.targetBlockId, tIdx + 1);
      result.set(c.id, {
        srcIdx: sIdx,
        srcTot: srcTotal.get(c.sourceBlockId) || 1,
        tgtIdx: tIdx,
        tgtTot: tgtTotal.get(c.targetBlockId) || 1,
      });
    }
    return result;
  }, [visibleConnections]);

  // 高级自适应智能连线路由计算（双向端口避让、阶梯/贝塞尔平滑走线、无缝对接、严格防穿刺与微距走廊）
  const getSmartWireRoute = useCallback(
    (connId: string, sourceBlockId: string, targetBlockId: string) => {
      const srcBlock = blockById.get(sourceBlockId);
      const tgtBlock = blockById.get(targetBlockId);
      if (!srcBlock || !tgtBlock) return null;

      // 计算源块几何坐标
      let srcX = srcBlock.x;
      let srcY = srcBlock.y + 20;
      let srcW = getBlockWidth(srcBlock);

      if (srcBlock.parentId) {
        const parent = blockById.get(srcBlock.parentId);
        if (parent) {
          const nested = getNestedBlocks(parent.id);
          const idx = nested.findIndex((b) => b.id === srcBlock.id);
          srcX = parent.x;
          srcW = getBlockWidth(parent);
          srcY = parent.y + 70 + Math.max(0, idx) * 44;
        }
      }

      // 计算目标块几何坐标
      let tgtX = tgtBlock.x;
      let tgtY = tgtBlock.y + 20;
      let tgtW = getBlockWidth(tgtBlock);

      if (tgtBlock.parentId) {
        const parent = blockById.get(tgtBlock.parentId);
        if (parent) {
          const nested = getNestedBlocks(parent.id);
          const idx = nested.findIndex((b) => b.id === tgtBlock.id);
          tgtX = parent.x;
          tgtW = getBlockWidth(parent);
          tgtY = parent.y + 70 + Math.max(0, idx) * 44;
        }
      }

      // 端点微聚束分散 offset (防止同端口多线粘合)
      const offsets = connIndexMap.get(connId);
      const srcYOffset = offsets && offsets.srcTot > 1
        ? ((offsets.srcIdx - (offsets.srcTot - 1) / 2) / Math.max(1, offsets.srcTot - 1)) * Math.min(10, (offsets.srcTot - 1) * 2.2)
        : 0;
      const tgtYOffset = offsets && offsets.tgtTot > 1
        ? ((offsets.tgtIdx - (offsets.tgtTot - 1) / 2) / Math.max(1, offsets.tgtTot - 1)) * Math.min(10, (offsets.tgtTot - 1) * 2.2)
        : 0;

      srcY += srcYOffset;
      tgtY += tgtYOffset;

      const srcLeft = srcX;
      const srcRight = srcX + srcW;
      const tgtLeft = tgtX;
      const tgtRight = tgtX + tgtW;

      // 判断相对方位与列归属
      const isSameColumn = Math.abs(srcX - tgtX) <= 60;
      const isTargetRight = tgtLeft >= srcRight - 15;
      const isTargetLeft = tgtRight <= srcLeft + 15;

      let start: { x: number; y: number };
      let end: { x: number; y: number };
      let startSide: 'left' | 'right';
      let endSide: 'left' | 'right';

      if (isSameColumn) {
        // 同列垂直上下级关系：根据列对的开阔侧选择外侧，严格限制走线走廊宽度(12px~22px)，绝不侵入邻列！
        // 模 500 的余数：~80 属于左子列（左侧开阔），~300 属于右子列（右侧开阔）
        const colMod = ((srcX % 500) + 500) % 500;
        const preferLeft = colMod < 200;

        if (preferLeft) {
          start = { x: srcLeft, y: srcY };
          end = { x: tgtLeft, y: tgtY };
          startSide = 'left';
          endSide = 'left';
        } else {
          start = { x: srcRight, y: srcY };
          end = { x: tgtRight, y: tgtY };
          startSide = 'right';
          endSide = 'right';
        }
      } else if (isTargetLeft) {
        start = { x: srcLeft, y: srcY };
        end = { x: tgtRight, y: tgtY };
        startSide = 'left';
        endSide = 'right';
      } else if (isTargetRight) {
        start = { x: srcRight, y: srcY };
        end = { x: tgtLeft, y: tgtY };
        startSide = 'right';
        endSide = 'left';
      } else {
        // 错位或部分重叠：以几何中心判断流向
        const srcCenter = srcX + srcW / 2;
        const tgtCenter = tgtX + tgtW / 2;
        if (tgtCenter >= srcCenter) {
          start = { x: srcRight, y: srcY };
          end = { x: tgtRight, y: tgtY };
          startSide = 'right';
          endSide = 'right';
        } else {
          start = { x: srcLeft, y: srcY };
          end = { x: tgtLeft, y: tgtY };
          startSide = 'left';
          endSide = 'left';
        }
      }

      let pathD = '';
      let midX = (start.x + end.x) / 2;
      let midY = (start.y + end.y) / 2;

      const laneIdx = (offsets?.srcIdx || 0) + (offsets?.tgtIdx || 0);

      if (startSide === endSide) {
        // ── 同侧导轨走线（严格微距走廊 12px ~ 24px，避免大幅度鼓包与穿刺邻列）──
        const corridorWidth = 12 + (laneIdx % 4) * 3.5;
        const sign = startSide === 'right' ? 1 : -1;
        const gutterX = Math.round(start.x + sign * corridorWidth);
        const sgnY = end.y >= start.y ? 1 : -1;
        const r = Math.min(6, Math.abs(end.y - start.y) / 2, corridorWidth);

        if (wireStyle === 'rounded-step') {
          // 直角圆弧科技导轨
          pathD = `M ${start.x} ${start.y} L ${gutterX - sign * r} ${start.y} Q ${gutterX} ${start.y} ${gutterX} ${start.y + sgnY * r} L ${gutterX} ${end.y - sgnY * r} Q ${gutterX} ${end.y} ${gutterX - sign * r} ${end.y} L ${end.x} ${end.y}`;
        } else {
          // 平滑微弧导轨 (保持紧凑，不向外大幅度鼓包)
          const c1y = start.y + (end.y - start.y) * 0.15;
          const c2y = end.y - (end.y - start.y) * 0.15;
          pathD = `M ${start.x} ${start.y} C ${gutterX} ${start.y}, ${gutterX} ${c1y}, ${gutterX} ${midY} S ${gutterX} ${c2y}, ${end.x} ${end.y}`;
        }
        midX = gutterX;
        midY = (start.y + end.y) / 2;
      } else {
        // ── 异侧跨列连接（单调平滑，dx 上限控制，彻底根除倒勾和 S 扭结）──
        const distH = Math.abs(end.x - start.x);
        const distV = Math.abs(end.y - start.y);

        // 控制点水平投射距离严格限制在 distH * 0.48 以内，保证单调推进，绝不回退
        const maxDx = Math.max(12, distH * 0.48);
        const naturalDx = distH * 0.42 + Math.min(30, distV * 0.06);
        const dx = Math.min(maxDx, Math.max(12, naturalDx));

        const c1x = startSide === 'right' ? start.x + dx : start.x - dx;
        const c2x = endSide === 'left' ? end.x - dx : end.x + dx;

        if (wireStyle === 'rounded-step') {
          const stepX = Math.round((start.x + end.x) / 2);
          const r = Math.min(8, Math.abs(end.y - start.y) / 2, Math.abs(stepX - start.x) / 2);
          const sgnY = end.y >= start.y ? 1 : -1;
          pathD = `M ${start.x} ${start.y} L ${stepX - r} ${start.y} Q ${stepX} ${start.y} ${stepX} ${start.y + sgnY * r} L ${stepX} ${end.y - sgnY * r} Q ${stepX} ${end.y} ${stepX + r} ${end.y} L ${end.x} ${end.y}`;
          midX = stepX;
          midY = (start.y + end.y) / 2;
        } else {
          pathD = `M ${start.x} ${start.y} C ${c1x} ${start.y}, ${c2x} ${end.y}, ${end.x} ${end.y}`;
          midX = (start.x + end.x) / 2;
          midY = (start.y + end.y) / 2;
        }
      }

      return { pathD, midX, midY, start, end, startSide, endSide, srcBlock, tgtBlock };
    },
    [blockById, connIndexMap, getNestedBlocks, wireStyle]
  );

  // 拖拽期间只有被拖积木的坐标在变：不连它的连线直接复用上一帧的路由，
  // 避免每帧把 172 条贝塞尔重算一遍。松手（draggingBlockId -> null）时全部重算。
  const lastWireRoutesRef = useRef(new Map<string, NonNullable<ReturnType<typeof getSmartWireRoute>>>());
  const [layoutTick, setLayoutTick] = useState(0);
  useEffect(() => {
    lastWireRoutesRef.current.clear();
    setLayoutTick((t) => t + 1);
  }, [blocks]);

  const wireRoutes = useMemo(() => {
    void layoutTick;
    const routes = new Map<string, NonNullable<ReturnType<typeof getSmartWireRoute>>>();
    const previous = lastWireRoutesRef.current;
    const dragging = draggingBlockId;
    for (const conn of visibleConnections) {
      const touchesDragged = dragging !== null
        && (conn.sourceBlockId === dragging || conn.targetBlockId === dragging);
      const cached = dragging !== null && !touchesDragged ? previous.get(conn.id) : undefined;
      if (cached) {
        routes.set(conn.id, cached);
        continue;
      }
      const route = getSmartWireRoute(conn.id, conn.sourceBlockId, conn.targetBlockId);
      if (route) routes.set(conn.id, route);
    }
    lastWireRoutesRef.current = routes;
    return routes;
  }, [visibleConnections, getSmartWireRoute, draggingBlockId, layoutTick]);

  // ── 稳定回调：memo 子组件的 props 不能每帧换身份 ─────────────────────
  // 具体实现每次渲染都写进 ref，子组件拿到的是永不变化的转发函数。
  const cardHandlersRef = useRef<BlockCardHandlers | null>(null);
  cardHandlersRef.current = {
    startDrag: handleStartDragBlock,
    startConnect: handleStartConnect,
    toggleConnectMode: handleToggleConnectMode,
    toggleIsolatedView: handleToggleIsolatedView,
    toggleContainerSlot: handleToggleContainerSlot,
    startRename: handleStartRenameBlock,
    commitRename: handleCommitRenameBlock,
    cancelRename: handleCancelRenameBlock,
    setEditingLabel,
    startDragNested: handleStartDragNestedBlock,
    detachNested: handleDetachNestedBlock,
    deleteBlock: handleDeleteBlock,
    openNodeDetail: (block) => {
      if (block.nodeId && useGraphStore.getState().nodePool[block.nodeId]) {
        setSelectedNodeOnly(block.nodeId);
        openCard(block.nodeId);
        addNotification(`已选中概念「${block.label}」，可查看右侧解释卡`, 'info');
      } else {
        addNotification(`概念「${block.label}」`, 'info');
      }
    },
    toggleGovPanel: (event, blockId) => {
      event.stopPropagation();
      setGovPanelBlockId((prev) => (prev === blockId ? null : blockId));
    },
    hoverEnter: (blockId) => paintHoverRef.current(blockId),
    hoverLeave: (blockId) => {
      if (hoverBlockRef.current === blockId) paintHoverRef.current(null);
    },
  };
  const cardHandlers = useMemo<BlockCardHandlers>(() => ({
    startDrag: (event, blockId) => cardHandlersRef.current!.startDrag(event, blockId),
    startConnect: (event, blockId, port) => cardHandlersRef.current!.startConnect(event, blockId, port),
    toggleConnectMode: (event, blockId) => cardHandlersRef.current!.toggleConnectMode(event, blockId),
    toggleIsolatedView: (event, blockId) => cardHandlersRef.current!.toggleIsolatedView(event, blockId),
    toggleContainerSlot: (event, blockId) => cardHandlersRef.current!.toggleContainerSlot(event, blockId),
    startRename: (event, block) => cardHandlersRef.current!.startRename(event, block),
    commitRename: () => cardHandlersRef.current!.commitRename(),
    cancelRename: () => cardHandlersRef.current!.cancelRename(),
    setEditingLabel: (value) => cardHandlersRef.current!.setEditingLabel(value),
    startDragNested: (event, childId, parentId) => cardHandlersRef.current!.startDragNested(event, childId, parentId),
    detachNested: (event, childId, parentId) => cardHandlersRef.current!.detachNested(event, childId, parentId),
    deleteBlock: (event, blockId) => cardHandlersRef.current!.deleteBlock(event, blockId),
    openNodeDetail: (block) => cardHandlersRef.current!.openNodeDetail(block),
    toggleGovPanel: (event, blockId) => cardHandlersRef.current!.toggleGovPanel(event, blockId),
    hoverEnter: (blockId) => cardHandlersRef.current!.hoverEnter(blockId),
    hoverLeave: (blockId) => cardHandlersRef.current!.hoverLeave(blockId),
  }), []);

  const wireHandlersRef = useRef<BlockWireHandlers | null>(null);
  wireHandlersRef.current = {
    hover: (connId) => setHoveredConnId(connId),
    leave: (connId) => setHoveredConnId((prev) => (prev === connId ? null : prev)),
    cycleLabel: handleCycleConnLabel,
    deleteConn: handleDeleteConn,
  };
  const wireHandlers = useMemo<BlockWireHandlers>(() => ({
    hover: (connId) => wireHandlersRef.current!.hover(connId),
    leave: (connId) => wireHandlersRef.current!.leave(connId),
    cycleLabel: (event, connId) => wireHandlersRef.current!.cycleLabel(event, connId),
    deleteConn: (event, connId) => wireHandlersRef.current!.deleteConn(event, connId),
  }), []);

  // 缩放操作助手
  const zoomAtCenter = (factor: number) => {
    if (!canvasRef.current) return;
    const rect = canvasRef.current.getBoundingClientRect();
    const cx = rect.width / 2;
    const cy = rect.height / 2;
    const prev = zoomRef.current;
    const next = Math.min(2.5, Math.max(0.25, Number((prev * factor).toFixed(2))));
    const canvasX = (cx - panRef.current.x) / prev;
    const canvasY = (cy - panRef.current.y) / prev;
    commitViewport({
      x: Math.round(cx - canvasX * next),
      y: Math.round(cy - canvasY * next),
    }, next);
  };

  const handleZoomIn = () => {
    zoomAtCenter(1.2);
  };

  const handleZoomOut = () => {
    zoomAtCenter(1 / 1.2);
  };

  const handleResetZoom = () => {
    if (!canvasRef.current) {
      commitViewport(panRef.current, 1);
      return;
    }
    const rect = canvasRef.current.getBoundingClientRect();
    const cx = rect.width / 2;
    const cy = rect.height / 2;
    const prev = zoomRef.current;
    const canvasX = (cx - panRef.current.x) / prev;
    const canvasY = (cy - panRef.current.y) / prev;
    commitViewport({
      x: Math.round(cx - canvasX),
      y: Math.round(cy - canvasY),
    }, 1);
  };

  const handleFitView = () => {
    if (!canvasRef.current) return;
    if (topLevelBlocks.length === 0) {
      commitViewport({ x: 60, y: 40 }, 1);
      return;
    }
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    topLevelBlocks.forEach((b) => {
      minX = Math.min(minX, b.x);
      minY = Math.min(minY, b.y);
      const isContainerNow = Boolean(
        b.isContainer ||
        (b.childrenIds && b.childrenIds.length > 0)
      );
      maxX = Math.max(maxX, b.x + getBlockWidth(b, isContainerNow));
      const childH = isContainerNow ? Math.max(160, 60 + (b.childrenIds?.length || 0) * 44) : 40;
      maxY = Math.max(maxY, b.y + childH);
    });
    const padding = 60;
    const bboxW = maxX - minX + padding * 2;
    const bboxH = maxY - minY + padding * 2;
    const rect = canvasRef.current.getBoundingClientRect();
    const scaleX = rect.width / bboxW;
    const scaleY = rect.height / bboxH;
    const targetZoom = Math.min(1.2, Math.max(0.35, Number(Math.min(scaleX, scaleY).toFixed(2))));
    const centerBx = (minX + maxX) / 2;
    const centerBy = (minY + maxY) / 2;
    commitViewport({
      x: Math.round(rect.width / 2 - centerBx * targetZoom),
      y: Math.round(rect.height / 2 - centerBy * targetZoom),
    }, targetZoom);
  };

  return (
    <div
      className={`concept-blocks-workspace${isFullscreen ? ' is-fullscreen' : ''}`}
      id="concept-blocks-workspace"
      ref={workspaceRef}
    >
      {/* ── 顶部操作栏 ── */}
      <header className="blocks-toolbar">
        <div className="blocks-toolbar-left">
          <div className="blocks-title">
            <Boxes size={18} color="#38bdf8" />
            <span>概念积木画布</span>
            <span className="blocks-title-badge">元概念</span>
          </div>

          {/* 搜索并添加节点库中的概念 */}
          <div className="blocks-search-box">
            <Search size={14} className="blocks-search-icon" />
            <input
              type="text"
              className="blocks-search-input"
              placeholder="搜索概念加入积木..."
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setIsSearchOpen(true);
              }}
              onFocus={() => setIsSearchOpen(true)}
            />
            {isSearchOpen && searchResults.length > 0 && (
              <div className="blocks-search-dropdown">
                {searchResults.map((res) => (
                  <div
                    key={res.id}
                    className="blocks-search-item"
                    onClick={() => handleAddConceptBlock(res)}
                  >
                    <span style={{ fontWeight: 500 }}>{res.label}</span>
                    <span className="blocks-search-item-badge">{res.id}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="blocks-toolbar-right">
          <span
            className={`blocks-ungoverned-chip${govSnap.ungoverned.length > 0 ? ' has-gap' : ''}`}
            title="没有任何领域管辖的概念（分面覆盖缺口），点开管辖矩阵处理"
          >
            无主 {govSnap.ungoverned.length}
          </span>
          <button
            type="button"
            className="btn btn-sm"
            style={{ display: 'flex', alignItems: 'center', gap: 6 }}
            onClick={() => setIsMatrixOpen((v) => !v)}
            title="管辖矩阵：东西 × 领域的多对多全景，点单元格勾/摘管辖"
          >
            <Table2 size={14} />
            <span>管辖矩阵</span>
          </button>
          <button
            type="button"
            className="btn btn-sm btn-primary"
            style={{ display: 'flex', alignItems: 'center', gap: 6 }}
            onClick={handleCreateContainerBlock}
            title="创建一个可容纳嵌套其他积木的容器块"
          >
            <Layers size={14} />
            <span>新建容器积木</span>
          </button>

          <button
            type="button"
            className="btn btn-sm"
            style={{ display: 'flex', alignItems: 'center', gap: 6 }}
            onClick={handleResetToPreset}
            title="重置为具体元概念，例如 def。不放类别名，没有连线"
          >
            <RotateCcw size={14} />
            <span>重置范例</span>
          </button>

          {/* 占领全屏 / 退出全屏功能按钮 */}
          <button
            type="button"
            id="btn-toggle-blocks-fullscreen"
            className={`btn btn-sm ${isFullscreen ? 'btn-primary' : ''}`}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              background: isFullscreen ? '#0284c7' : undefined,
              borderColor: isFullscreen ? '#38bdf8' : undefined,
            }}
            onClick={toggleFullscreen}
            title={isFullscreen ? '退出全屏 (Esc)' : '占领全屏（沉浸式全屏构建）'}
          >
            {isFullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
            <span>{isFullscreen ? '退出全屏' : '占领全屏'}</span>
          </button>
        </div>
      </header>

      {/* ── 主画布区域 ── */}
      <div
        className={`blocks-canvas-viewport${isPanning ? ' is-panning' : ''}`}
        ref={canvasRef}
        onMouseDown={handleCanvasMouseDown}
        style={{
          backgroundPosition: `${pan.x}px ${pan.y}px`,
          backgroundSize: `${24 * zoom}px ${24 * zoom}px`,
        }}
      >
        {/* ── 单独积木视图顶部浮动 HUD ── */}
        {isolatedBlockId && (() => {
          const currentIsolatedBlock = blocks.find((b) => b.id === isolatedBlockId);
          const relatedConceptCount = (isolatedConnectedIds?.size || 1) - 1;
          const connCount = visibleConnections.length;
          return (
            <div className="blocks-isolated-banner">
              <div className="blocks-isolated-info">
                <span className="blocks-isolated-badge">
                  <ScanEye size={13} />
                  单独积木连通视图
                </span>
                <span className="blocks-isolated-name">
                  聚焦核心: <b>{currentIsolatedBlock?.label || isolatedBlockId}</b>
                </span>
                <span className="blocks-isolated-count">
                  连通链路: <b>{relatedConceptCount}</b> 个概念 (含间接连线) · <b>{connCount}</b> 条连线
                </span>
              </div>
              <button
                type="button"
                id="btn-exit-isolated-view"
                className="blocks-isolated-exit-btn"
                onClick={handleExitIsolatedView}
                title="退出单独积木视图，恢复完整画布 (Esc)"
              >
                <Minimize2 size={13} />
                <span>退出单独视图 (Esc)</span>
              </button>
            </div>
          );
        })()}

        <div
          ref={worldRef}
          className={`blocks-canvas-content${wireDensityMode === 'focus' ? ' is-wire-focus' : ''}${isolatedBlockId ? ' is-isolated' : ''}`}
          style={{
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
          }}
        >
          {/* 分区底板已拆除：领域是管辖视角不是地盘，分面信息由徽标/管辖面板/管辖矩阵承载 */}

          {/* ── 面带背板层（由成员真实位置计算，交叉块站在带间缝隙上） ── */}
          {!isolatedBlockId && (
            <div className="blocks-band-layer" aria-hidden="true">
              {bandRects.map((r) => (
                <div
                  key={r.facetId}
                  className="blocks-band-box"
                  style={{
                    left: r.x, top: r.y, width: r.w, height: r.h,
                    ['--band-color' as string]: r.color,
                  }}
                >
                  <span className="blocks-band-label">{r.label}<em>{r.members}</em></span>
                </div>
              ))}
            </div>
          )}

          {/* ── SVG 连线层 ── */}
          <svg
            className="blocks-svg-layer"
            width="10000"
            height="10000"
            style={{
              position: 'absolute',
              top: 0,
              left: 0,
              width: 10000,
              height: 10000,
              overflow: 'visible',
              pointerEvents: 'none',
              zIndex: 6,
            }}
          >
            <defs>
              {/* 连线末端高精箭头定义 */}
              {/* 五类语义箭头（按类别着色） */}
              {Object.entries(WIRE_CLASS_META).map(([cls, meta]) => (
                <marker
                  key={`wire-arrow-${cls}`}
                  id={`wire-arrow-${cls}`}
                  viewBox="0 0 10 10"
                  refX="7"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto"
                >
                  <path d="M 0 2 L 7 5 L 0 8 z" fill={meta.color} />
                </marker>
              ))}
              <marker
                id="wire-arrow-drag"
                viewBox="0 0 10 10"
                refX="7"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto"
              >
                <path d="M 0 2 L 7 5 L 0 8 z" fill="#38bdf8" />
              </marker>
            </defs>

            {/* 已建立的积木连线 (高级自适应平滑走线 · 渐变质感 · 智能悬停降噪聚焦) */}
            {visibleConnections.map((conn) => {
              const route = wireRoutes.get(conn.id);
              if (!route) return null;
              const isConnHovered = hoveredConnId === conn.id;
              return (
                <ConceptBlockWire
                  key={conn.id}
                  conn={conn}
                  route={route}
                  isHovered={isConnHovered}
                  showLabel={showAllLabels || isConnHovered}
                  wireClass={wireClassByConn.get(conn.id) ?? 'relate'}
                  handlers={wireHandlers}
                />
              );
            })}

            {/* 正在拉拽出的实时连线 */}
            {connectingSourceId && wireMousePos && (() => {
              const isOut = connectingPortTypeRef.current === 'out';
              const srcBlock = blockById.get(connectingSourceId);
              const start = getPortCoords(connectingSourceId, isOut);
              const dx = Math.max(40, Math.min(180, Math.abs(wireMousePos.x - start.x) * 0.45 + Math.abs(wireMousePos.y - start.y) * 0.12));
              const sign = isOut ? 1 : -1;
              const dragPathD = `M ${start.x} ${start.y} C ${start.x + dx * sign} ${start.y}, ${wireMousePos.x - dx * sign} ${wireMousePos.y}, ${wireMousePos.x} ${wireMousePos.y}`;
              return (
                <g className="blocks-wire-dragging-group">
                  <path
                    d={dragPathD}
                    className="blocks-wire-halo"
                    stroke="#020617"
                    strokeWidth="5"
                    strokeLinecap="round"
                    fill="none"
                    opacity="0.7"
                  />
                  <path
                    d={dragPathD}
                    className="blocks-wire-dragging"
                    stroke={srcBlock?.color || "#38bdf8"}
                    strokeWidth="3"
                    strokeLinecap="round"
                    fill="none"
                    markerEnd="url(#wire-arrow-drag)"
                  />
                </g>
              );
            })()}
          </svg>

          {/* ── 积木实体卡片 ── */}
          {topLevelBlocks.map((block) => {
            const nested = nestedByParent.get(block.id) ?? EMPTY_NESTED_BLOCKS;
            const isHoveredAsDropTarget = hoveredContainerId === block.id;
            const isContainerSlot = Boolean(
              block.isContainer ||
              nested.length > 0 ||
              isHoveredAsDropTarget
            );
            const isCategoryCard = block.id.startsWith('cat_') || block.id.startsWith('domain_');
            const isEditing = editingBlockId === block.id;
            return (
              <ConceptBlockCard
                key={block.id}
                block={block}
                nested={nested}
                width={getBlockWidth(block, isContainerSlot)}
                isContainerSlot={isContainerSlot}
                isCategoryCard={isCategoryCard}
                isDragging={draggingBlockId === block.id}
                isDropTarget={isHoveredAsDropTarget}
                isConnectTarget={hoveredPortTargetId === block.id}
                isConnectSource={connectingSourceId === block.id}
                isIsolatedFocus={isolatedBlockId === block.id}
                isEditing={isEditing}
                editingLabel={isEditing ? editingLabel : ''}
                govFacets={govFacetsByBlock.get(block.id) ?? EMPTY_GOV_FACETS}
                isUngoverned={govSnap.ungoverned.includes(block.id)}
                isGovPanelOpen={govPanelBlockId === block.id}
                handlers={cardHandlers}
              />
            );
          })}
        </div>

        {/* ── 视口缩放与对齐浮动控制条 ── */}
        <div className="blocks-canvas-controls">
          <button
            type="button"
            className="canvas-ctrl-btn"
            onClick={handleZoomIn}
            title="放大 (Ctrl + 滚轮向上)"
          >
            <ZoomIn size={15} />
          </button>
          <button
            type="button"
            ref={zoomLabelRef}
            className="canvas-ctrl-btn canvas-ctrl-label"
            onClick={handleResetZoom}
            title="点击重置为 100% 缩放"
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            type="button"
            className="canvas-ctrl-btn"
            onClick={handleZoomOut}
            title="缩小 (Ctrl + 滚轮向下)"
          >
            <ZoomOut size={15} />
          </button>
          <div className="canvas-ctrl-divider" />
          <button
            type="button"
            className="canvas-ctrl-btn"
            onClick={handleFitView}
            title="适应全部积木 / 居中视野"
          >
            <Maximize2 size={15} />
          </button>
          <div className="canvas-ctrl-divider" />
          <button
            type="button"
            id="btn-toggle-gov-wires"
            className={`canvas-ctrl-btn${showGovWires ? ' is-active' : ''}`}
            onClick={() => setShowGovWires((v) => !v)}
            title={showGovWires ? '管辖线：显示中（点击隐藏，管辖由徽标承载）' : '管辖线：隐藏（管辖由徽标承载，点击显示连线）'}
            style={{ color: showGovWires ? '#f59e0b' : undefined }}
          >
            <Waypoints size={15} />
          </button>
          <button
            type="button"
            id="btn-toggle-wire-style"
            className={`canvas-ctrl-btn${wireStyle === 'rounded-step' ? ' is-active' : ''}`}
            onClick={() => setWireStyle((s) => (s === 'bezier' ? 'rounded-step' : 'bezier'))}
            title={wireStyle === 'bezier' ? "连线风格：智能平滑流线（点击切换为科技正交导轨）" : "连线风格：科技正交导轨（点击切换为智能平滑流线）"}
            style={{ color: wireStyle === 'rounded-step' ? '#38bdf8' : undefined }}
          >
            <Spline size={15} />
          </button>
          <button
            type="button"
            id="btn-toggle-wire-density"
            className={`canvas-ctrl-btn${wireDensityMode !== 'all' ? ' is-active' : ''}`}
            onClick={() => {
              setWireDensityMode((m) => {
                const next = m === 'all' ? 'hierarchy' : m === 'hierarchy' ? 'focus' : 'all';
                const label = next === 'all' ? '全景网络' : next === 'hierarchy' ? '架构主干' : '悬停聚焦';
                addNotification(`已切换连线密度模式：「${label}」`, 'info');
                return next;
              });
            }}
            title={
              wireDensityMode === 'all'
                ? "连线密度：全景网络（点击切换为：架构主干）"
                : wireDensityMode === 'hierarchy'
                ? "连线密度：架构主干（点击切换为：悬停聚焦）"
                : "连线密度：悬停聚焦（点击切换为：全景网络）"
            }
            style={{ color: wireDensityMode !== 'all' ? '#38bdf8' : undefined }}
          >
            {wireDensityMode === 'all' ? <Network size={15} /> : wireDensityMode === 'hierarchy' ? <GitBranch size={15} /> : <ScanEye size={15} />}
          </button>
          <button
            type="button"
            id="btn-toggle-wire-labels"
            className={`canvas-ctrl-btn${showAllLabels ? ' is-active' : ''}`}
            onClick={() => setShowAllLabels((v) => !v)}
            title={showAllLabels ? "关系标签：全部常驻显示（点击切换为智能悬停显示）" : "关系标签：智能悬停聚焦（点击切换为全部常驻显示）"}
            style={{ color: showAllLabels ? '#38bdf8' : undefined }}
          >
            {showAllLabels ? <Eye size={15} /> : <EyeOff size={15} />}
          </button>
          <div className="canvas-ctrl-divider" />
          <button
            type="button"
            className="canvas-ctrl-btn"
            onClick={toggleFullscreen}
            title={isFullscreen ? '退出全屏 (Esc)' : '占领全屏'}
            style={{ color: isFullscreen ? '#38bdf8' : undefined }}
          >
            {isFullscreen ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
          </button>
        </div>
      </div>

      {/* ── 管辖面板（分面勾选）── */}
      {govPanelBlock && (
        <div className="block-gov-panel" onClick={(e) => e.stopPropagation()}>
          <div className="block-gov-panel-head">
            <b>{govPanelBlock.label}</b>
            {govSnap.byBlock.get(govPanelBlock.id)?.length ? (
              <span className="block-gov-panel-count">被 {govSnap.byBlock.get(govPanelBlock.id)!.length} 个领域管辖</span>
            ) : (
              <span className="block-gov-panel-count is-gap">无主（尚无领域管辖）</span>
            )}
            <button type="button" className="block-btn-icon" onClick={() => setGovPanelBlockId(null)} title="关闭">
              <X size={12} />
            </button>
          </div>
          <div className="block-gov-panel-list">
            {governorBlocks.map((g) => {
              const facet = (govSnap.byBlock.get(govPanelBlock.id) ?? []).find((f) => f.governorId === g.id);
              const checked = facet != null;
              return (
                <div
                  key={g.id}
                  className={`block-gov-row${checked ? ' is-checked' : ''}`}
                >
                  <button
                    type="button"
                    className="block-gov-row-toggle"
                    onClick={() => toggleGovernance(g.id, govPanelBlock.id, !checked)}
                    title={checked ? `摘除「${g.label}」的管辖` : `挂到「${g.label}」名下`}
                  >
                    <i className="block-gov-dot" style={{ background: g.color }} />
                    <span>{g.label}</span>
                    {checked ? <Check size={13} /> : <Plus size={13} />}
                  </button>
                  {checked && (
                    <input
                      className="block-gov-identity-input"
                      defaultValue={facet!.identity}
                      key={`${g.id}:${facet!.identity}`}
                      title={`${g.label} 名下，这个东西是什么（体征）`}
                      onClick={(e) => e.stopPropagation()}
                      onMouseDown={(e) => e.stopPropagation()}
                      onKeyDown={(e) => e.stopPropagation()}
                      onBlur={(e) => {
                        const next = e.currentTarget.value.trim();
                        if (next && next !== facet!.identity) setFacetIdentity(g.id, govPanelBlock.id, next);
                      }}
                    />
                  )}
                </div>
              );
            })}
          </div>
          <div className="block-gov-panel-note">管辖 = 分面视角：同一概念可同时被多个领域管辖，勾选即在画布建立「领域 → 概念」连线</div>
        </div>
      )}

      {/* ── 管辖矩阵（东西 × 领域）── */}
      {isMatrixOpen && (
        <div className="blocks-matrix-overlay" onClick={() => setIsMatrixOpen(false)}>
          <div className="blocks-matrix" onClick={(e) => e.stopPropagation()}>
            <div className="blocks-matrix-head">
              <b>管辖矩阵</b>
              <span className="blocks-matrix-sub">
                {govSnap.ungoverned.length} 个无主概念 · 每个东西可被多个领域管辖（分面） · 点单元格勾/摘
              </span>
              <button type="button" className="block-btn-icon" onClick={() => setIsMatrixOpen(false)} title="关闭">
                <X size={14} />
              </button>
            </div>
            <div className="blocks-matrix-scroll">
              <table className="blocks-matrix-table">
                <thead>
                  <tr>
                    <th className="is-sticky-col">概念</th>
                    {governorBlocks.map((g) => (
                      <th key={g.id} title={`${g.label} · 管辖 ${govSnap.perGovernor.get(g.id) ?? 0}`}>
                        <i className="block-gov-dot" style={{ background: g.color }} />
                        {g.label}
                        <em>{govSnap.perGovernor.get(g.id) ?? 0}</em>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {blocks.filter((b) => !governorIdsOf(blocks).has(b.id)).map((b) => {
                    const govs = govSnap.byBlock.get(b.id) ?? [];
                    return (
                      <tr key={b.id} className={govs.length === 0 ? 'is-ungoverned' : ''}>
                        <td className="is-sticky-col">{b.label}</td>
                        {governorBlocks.map((g) => {
                          const checked = govs.some((f) => f.governorId === g.id);
                          return (
                            <td key={g.id}>
                              <button
                                type="button"
                                className={`blocks-matrix-cell${checked ? ' is-checked' : ''}`}
                                onClick={() => toggleGovernance(g.id, b.id, !checked)}
                                title={checked
                                  ? `${g.label} · ${govSnap.byBlock.get(b.id)?.find((f) => f.governorId === g.id)?.identity ?? ''}（点此摘除）`
                                  : `挂到「${g.label}」名下`}
                              >
                                {checked ? <Check size={12} /> : <Plus size={12} />}
                              </button>
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ── 连线图例（语义分类） ── */}
      <div className="blocks-wire-legend" aria-hidden="true">
        <span className="blocks-wire-legend-title">连线</span>
        {Object.entries(WIRE_CLASS_META).map(([cls, meta]) => (
          <span key={cls} className="blocks-wire-legend-chip">
            <i className="blocks-wire-legend-swatch" style={{ borderTopColor: meta.color, borderTopStyle: meta.dash ? 'dashed' : 'solid' }} />
            {meta.legend}
          </span>
        ))}
      </div>

      {/* ── 底部交互提示 ── */}
      <footer className="blocks-statusbar">
        {isolatedBlockId ? (
          <span style={{ color: '#38bdf8', fontWeight: 600 }}>
            🔍 单独积木全屏连通视图中：展示当前积木及其直接与间接连通的完整概念网络，按 Esc 键或点击上方按钮可退出
          </span>
        ) : connectingSourceId ? (
          <span style={{ color: '#38bdf8', fontWeight: 600 }}>
            ⚡ 正在连线中：移动并释放到目标积木、或直接点击目标积木完成连线，按 Esc / 点击空白处取消
          </span>
        ) : (
          <>
            <span>连线: <b>{wireStyle === 'bezier' ? '智能双向流线' : '科技正交导轨'} · {wireDensityMode === 'all' ? '全景微透' : wireDensityMode === 'hierarchy' ? '架构主干' : '悬停聚焦'}</b></span>
            <span>·</span>
            <span>悬停卡片: <b>自动高亮关联链路并降噪</b></span>
            <span>·</span>
            <span>默认画布: <b>元概念，无连线</b></span>
            <span>·</span>
            <span>每个积木均可为 <b>容器槽</b></span>
            <span>·</span>
            <span>连线: <b>拖拽端口或点击箭头图标</b></span>
            <span>·</span>
            <span>平移画布 <b>左右滑动</b></span>
            <span>·</span>
            <span>滚轮 <b>放大缩小</b></span>
            <span>·</span>
            <span>拖入槽位 <b>层级嵌套</b></span>
          </>
        )}
      </footer>
    </div>
  );
}
