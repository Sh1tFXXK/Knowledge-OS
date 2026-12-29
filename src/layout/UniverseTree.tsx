import { useState, useMemo, useCallback, useEffect, useRef, memo, useSyncExternalStore, CSSProperties, ReactNode } from 'react';
import { useGraphStore } from '../store/useGraph';
import { useDebouncedValue } from '../components/useProgressiveRender';
import { QUESTION_DRAG_TYPE } from '../knowledge/questionLink';
import { subscribeHotkeyCommands } from '../knowledge/hotkeyCommands';

import { countTreeNodes, findTreeNodeById, findTreeParent } from '../knowledge/treeUtils';
import { packageAxisVariantFor } from '../knowledge/packageAxes';
import { nodePoolSortedByLabel } from '../knowledge/poolMeta';
import { buildGalaxyGraph } from '../knowledge/galaxy';
import { loadConceptBlocks } from '../knowledge/conceptBlocksPersistence';
import { subscribeDataFileChanges } from '../knowledge/dataFileSync';
import { PYTHON_CORE_ONTOLOGY_BLOCKS, PYTHON_CORE_ONTOLOGY_CONNECTIONS } from '../panels/pythonOntologyData';
import type { NodeIndexEntry, TreeNode } from '../types';

type AddKind = 'knowledge' | 'link';
type DirectoryTransferAction = 'move' | 'copy';
type DirectoryTransferDialogState = {
  action: DirectoryTransferAction;
  sourceIds: string[];
  sourceQuery: string;
  targetQuery: string;
  targetId: string;
};

interface TreeDirectoryOption {
  id: string;
  name: string;
  path: string;
  depth: number;
}

const TREE_NODE_DRAG_TYPE = 'application/x-knowledge-os-tree-node';
/** 拖拽悬停多久后才自动展开目标文件夹（毫秒）；过短易误开，过长难用 */
const DRAG_EXPAND_DWELL_MS = 650;

/** 是否为问题卡拖入（dataTransfer.types 在 dragover 阶段即可读） */
const isQuestionDrag = (e: React.DragEvent) =>
  e.dataTransfer.types.includes(QUESTION_DRAG_TYPE);

interface UniverseTreeProps {
  isCollapsed: boolean;
  onToggleCollapsed: () => void;
}

/* ---- Context Menu ---- */
function ContextMenu({
  x, y, onClose,
  onAdd, onRename, onDelete, onAddQuestion, onMove, onCopy,
  canDelete = true, canMove = true, canCopy = true,
}: {
  x: number; y: number;
  onClose: () => void;
  onAdd: () => void; onRename: () => void; onDelete: () => void;
  onMove: () => void;
  onCopy: () => void;
  onAddQuestion: () => void;
  canDelete?: boolean; canMove?: boolean; canCopy?: boolean;
}) {
  return (
    <div
      style={{
        position: 'fixed', left: x, top: y, zIndex: 10000,
        background: 'var(--bg-card, #141e3a)', border: '1px solid rgba(120,160,255,0.3)',
        borderRadius: 8, padding: '4px 0', minWidth: 140,
        boxShadow: '0 8px 30px rgba(0,0,0,0.5)', fontSize: 12,
      }}
      onClick={(e) => e.stopPropagation()}
    >
      <div style={{ padding: '6px 14px', cursor: 'pointer', color: '#dfe7f5' }}
        onClick={() => { onAdd(); onClose(); }}>
        ＋ 新建子节点
      </div>
      <div style={{ padding: '6px 14px', cursor: 'pointer', color: '#dfe7f5' }}
        onClick={() => { onAddQuestion(); onClose(); }}>
        ❓ 添加问题
      </div>
      <div style={{ padding: '6px 14px', cursor: 'pointer', color: '#dfe7f5' }}
        onClick={() => { onRename(); onClose(); }}>
        ✎ 重命名
      </div>
      {canMove && (
        <div style={{ padding: '6px 14px', cursor: 'pointer', color: '#dfe7f5' }}
          onClick={() => { onMove(); onClose(); }}>
          移动到...
        </div>
      )}
      {canCopy && (
        <div style={{ padding: '6px 14px', cursor: 'pointer', color: '#dfe7f5' }}
          onClick={() => { onCopy(); onClose(); }}>
          复制到...
        </div>
      )}
      {canDelete && (
        <div style={{ padding: '6px 14px', cursor: 'pointer', color: '#ef4444' }}
          onClick={() => { onDelete(); onClose(); }}>
          ✕ 删除
        </div>
      )}
    </div>
  );
}

/* ── 选中状态的细粒度订阅 ─────────────────────────────────────────────
 *
 * `selectedTreeIds` 每次选择都会变成一个新 Set。直接把它当 prop 传给每个
 * `TreeItem` 会让 6,000 行全部重渲染（实测选中一次 449ms）。但也不能简单让
 * memo 忽略它 —— 父节点一旦跳过渲染，就不会把新 Set 传给子树，深层节点永远
 * 收不到更新。
 *
 * 折中方案：把「是否选中」做成外部 store，每个节点自己订阅自己那一位。
 * 选择变化时只有选中态真的变了的节点重渲染，层级传播不再需要。
 */
interface TreeSelectionStore {
  isSelected: (treeId: string) => boolean;
  subscribe: (listener: () => void) => () => void;
  setSelected: (treeIds: Iterable<string>) => void;
}

function createTreeSelectionStore(initial: Iterable<string>): TreeSelectionStore {
  let selected = new Set(initial);
  const listeners = new Set<() => void>();
  return {
    isSelected: (treeId) => selected.has(treeId),
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    setSelected: (treeIds) => {
      const next = new Set(treeIds);
      if (next.size === selected.size) {
        let identical = true;
        for (const id of next) {
          if (!selected.has(id)) {
            identical = false;
            break;
          }
        }
        if (identical) return;
      }
      selected = next;
      for (const listener of listeners) listener();
    },
  };
}

/* ── 交叉概念集合 ─────────────────────────────────────────────────────
 *
 * 同一个知识点同时挂在 ≥2 个领域（星系里的桥梁，◆×N）时，目录树里换一个
 * 视觉形态：菱形图标 + ◆×N 角标，与星系保持一致。
 *
 * 数据真源仍是 concept-blocks.json；目录树只读它来标形态，不写入。
 * 与 selectionStore 同法：外部 store + 每个节点自订阅，避免整树重渲染。
 */
interface TreeCrossHost {
  id: string;
  label: string;
}

interface TreeCrossStore {
  has: (nodeRef: string) => boolean;
  hostsOf: (nodeRef: string) => TreeCrossHost[];
  /** 节点在树中作为领域根时对应的 facet；子级沿树继承这个视角，用来去掉重复的本领域标签。 */
  facetOfRef: (nodeRef: string) => string | null;
  subscribe: (listener: () => void) => () => void;
  set: (
    refs: Set<string>,
    hosts: Map<string, TreeCrossHost[]>,
    facetOfRef: Map<string, string>,
  ) => void;
}

const crossNodeStore: TreeCrossStore = (() => {
  let refs = new Set<string>();
  let hosts = new Map<string, TreeCrossHost[]>();
  let facetByRef = new Map<string, string>();
  const listeners = new Set<() => void>();
  return {
    has: (nodeRef) => refs.has(nodeRef),
    hostsOf: (nodeRef) => hosts.get(nodeRef) ?? [],
    facetOfRef: (nodeRef) => facetByRef.get(nodeRef) ?? null,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    set: (nextRefs, nextHosts, nextFacetByRef) => {
      refs = nextRefs;
      hosts = nextHosts;
      facetByRef = nextFacetByRef;
      for (const listener of listeners) listener();
    },
  };
})();

/* 继承关系（is-a）：knowledge-edges.json 里的 extends 边。
 * 目录树本来只表达「归属（part-of）」，类继承在树里和普通父子长得一模一样。
 * 这里把 extends 边单独存一份，给「子类行」加继承标记、给「父类下的子类组」
 * 换成蓝色继承轨，让层级一眼可读；数据真源仍是 knowledge-edges.json。 */
interface TreeExtendsStore {
  infoOf: (nodeRef: string) => { ref: string; label: string } | null;
  subclassCountOf: (nodeRef: string) => number;
  subscribe: (listener: () => void) => () => void;
  set: (pairs: Map<string, { ref: string; label: string }>) => void;
}

const extendsStore: TreeExtendsStore = (() => {
  let info = new Map<string, { ref: string; label: string }>();
  let subclassCount = new Map<string, number>();
  const listeners = new Set<() => void>();
  return {
    infoOf: (nodeRef) => info.get(nodeRef) ?? null,
    subclassCountOf: (nodeRef) => subclassCount.get(nodeRef) ?? 0,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    set: (next) => {
      info = next;
      const counts = new Map<string, number>();
      for (const { ref } of next.values()) counts.set(ref, (counts.get(ref) ?? 0) + 1);
      subclassCount = counts;
      for (const listener of listeners) listener();
    },
  };
})();

/* ---- Recursive Tree Item ---- */
const TreeItem = memo(({
  node,
  level = 0,
  selectionStore,
  cursorId,
  onRegisterToggle,
  onSelect,
  onToggleSelection,
  searchQuery,
  searchAncestorIds,
  revealAncestorIds,
  onAddChild,
  onRename,
  onDelete,
  onMove,
  onCopy,
  onAddQuestion,
  draggingTreeNodeId,
  dropTargetTreeNodeId,
  isQuestionDragActive,
  onDragStartNode,
  onDragEndNode,
  onDragOverNode,
  onDropNode,
  perspectiveFacetId = null,
}: {
  node: TreeNode;
  level?: number;
  selectionStore: TreeSelectionStore;
  /** 键盘光标行 id（↑↓ 移动的高亮，与「已选中」是两回事：不改数据、不切视图）；
   *  不在本子树的节点收到 null，因此 memo 不会整树重渲染 */
  cursorId: string | null;
  /** 把本行的展开/收起能力登记到父级，供方向键 →/← 调用（避免伪造 DOM 点击） */
  onRegisterToggle: (nodeId: string, toggle: (() => void) | null) => void;
  onSelect: (treeId: string, event?: React.MouseEvent<HTMLDivElement>) => void;
  onToggleSelection: (treeId: string) => void;
  searchQuery: string;
  /** 搜索命中项的**祖先路径** id 集合（只在搜索激活时非空）。
   *  ★ 为什么需要它：折叠态不挂载子树，而 `filteredTree` 只保留「命中项 + 其祖先」
   *  ⇒ 祖先若不展开，命中项一个都看不见。实测（10-03）搜 `net` 只挂出
   *  「知识宇宙 / 计算机科学」两行，用户报「搜索 net 没看到」。 */
  searchAncestorIds: ReadonlySet<string>;
  /** 星系/右栏联动跳转目标的**祖先路径** id 集合（选中联动激活时非空）。
   *  与 searchAncestorIds 同一套派生展开机制：折叠态不挂载子树，
   *  逐帧 toggle 的 revealTreeNode 每层要等下一层挂载（深层 3.6s），派生展开一帧到位。 */
  revealAncestorIds: ReadonlySet<string>;
  onAddChild: (parentId: string) => void;
  onRename: (nodeId: string) => void;
  onDelete: (nodeId: string, label: string) => void;
  onMove: (nodeId: string, label: string) => void;
  onCopy: (nodeId: string, label: string) => void;
  onAddQuestion: (treeNodeId: string, label: string) => void;
  draggingTreeNodeId: string | null;
  dropTargetTreeNodeId: string | null;
  /** 问题卡拖拽进行中（区分高亮样式；目录拖拽时为 false） */
  isQuestionDragActive: boolean;
  onDragStartNode: (nodeId: string) => void;
  onDragEndNode: () => void;
  onDragOverNode: (nodeId: string) => void;
  onDropNode: (nodeId: string, nextParentId: string) => void;
  /** 当前目录树的领域视角：祖先已经是某个领域时，交叉标签不再重复该领域。 */
  perspectiveFacetId?: string | null;
}) => {
  const isTreeRoot = level === 0;
  const [isOpen, setIsOpen] = useState(isTreeRoot);
  const [openedByDrag, setOpenedByDrag] = useState(false);
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number } | null>(null);
  const [editing, setEditing] = useState(false);
  const [editValue, setEditValue] = useState(node.name);
  const dragCloseTimerRef = useRef<number | null>(null);
  const dragExpandTimerRef = useRef<number | null>(null);
  const hasChildren = !!(node.children && node.children.length > 0);
  const isDomain = node.placement === 'domain';
  const poolId = node.nodeRef;
  // 选中态逐项自订阅：选择变化时仅旧/新两个选中项重渲染，而不是整棵 3000+ 节点的树
  const isSelected = useGraphStore((s) => (poolId ? s.selectedNodeId === poolId : false));
  // 交叉概念：同一个知识点挂在多个领域（与星系 ◆×N 一致）
  const isCross = useSyncExternalStore(
    crossNodeStore.subscribe,
    () => (poolId ? crossNodeStore.has(poolId) : false),
  );
  const crossHosts = isCross && poolId ? crossNodeStore.hostsOf(poolId) : [];
  const ownFacetId = useSyncExternalStore(
    crossNodeStore.subscribe,
    () => (poolId ? crossNodeStore.facetOfRef(poolId) : null),
  );
  const childPerspective = ownFacetId ?? perspectiveFacetId;
  // 视角下的宿主：当前目录已经处在某个领域之下时，该领域不算“交叉出去”的目标。
  const visibleCrossHosts = perspectiveFacetId
    ? crossHosts.filter((host) => host.id !== perspectiveFacetId)
    : crossHosts;
  // 继承关系：本节点是「子类」时，指向父类的信息（来自 knowledge-edges.json 的 extends 边）
  const extendsInfo = useSyncExternalStore(
    extendsStore.subscribe,
    () => (poolId ? extendsStore.infoOf(poolId) : null),
  );
  const subclassCount = useSyncExternalStore(
    extendsStore.subscribe,
    () => (poolId ? extendsStore.subclassCountOf(poolId) : 0),
  );
  // 类节点：参与继承关系（有父类或子类）的节点换「类」图标，和普通文件夹区分开
  const isClassNode = !!extendsInfo || subclassCount > 0;
  // 本节点的直接子级是否全部是它的子类（是 → 子级轨换成蓝色「继承」轨）
  const inheritsChildren = subclassCount > 0 && (node.children ?? []).length > 0
    && (node.children ?? []).every((kid) => {
      if (!kid.nodeRef) return true;
      return extendsStore.infoOf(kid.nodeRef)?.ref === poolId;
    });
  // 拖问题卡到本目录项：直接改问题归属（树节点 memo 内自订阅，避免整树感知问题数据）
  const moveQuestionToNode = useGraphStore((s) => s.moveQuestionToNode);
  const addNotification = useGraphStore((s) => s.addNotification);
  const isBulkSelected = useSyncExternalStore(
    selectionStore.subscribe,
    () => selectionStore.isSelected(node.id),
  );
  const isSearchMatch = !!(searchQuery && node.name.toLowerCase().includes(searchQuery.toLowerCase()));
  // ★ 搜索激活时，命中项的**祖先路径**强制展开（派生，不是 setState）：
  //   折叠态不挂载子树，祖先不展开则命中项在 DOM 里根本不存在 ⇒ 搜索「什么都看不到」。
  //   用派生而非 effect 的好处：清空搜索词后展开态**自动还原**，不会留下一片
  //   「搜索时顺手摊开、之后再也收不回去」的噪音节点。
  const searchForcedOpen = !!(searchQuery && searchAncestorIds.has(node.id));
  const revealForcedOpen = revealAncestorIds.has(node.id);
  const effectiveOpen = isOpen || searchForcedOpen || revealForcedOpen;
  const isDragging = draggingTreeNodeId === node.id;
  // 光标只可能落在本行或其后代：往下传时，若光标不在本子树就传 null，
  // 于是 memo 只会重渲染「根 → 光标」这条路径，而不是整棵树
  const isCursor = cursorId === node.id;
  const childCursorId = cursorId && !isCursor ? cursorId : null;
  // 问题卡拖入也算放置目标（根行除外：drop 会落到根节点指向的知识点，语义不合理）
  const isDropTarget = dropTargetTreeNodeId === node.id
    && draggingTreeNodeId !== node.id
    && !isTreeRoot;
  const dropTargetClass = isDropTarget
    ? (isQuestionDragActive ? 'drop-target-question' : 'drop-target')
    : '';
  const canDrag = level > 0 && !editing;
  const canBulkSelect = level > 0;

  const cancelDragExpand = () => {
    if (dragExpandTimerRef.current === null) return;
    window.clearTimeout(dragExpandTimerRef.current);
    dragExpandTimerRef.current = null;
  };

  useEffect(() => {
    // 任一拖拽（目录或问题卡）进行中都不收起；结束后统一收起悬停展开的目录
    if (draggingTreeNodeId || isQuestionDragActive) return;
    cancelDragExpand();
    if (dragCloseTimerRef.current !== null) {
      window.clearTimeout(dragCloseTimerRef.current);
      dragCloseTimerRef.current = null;
    }
    if (openedByDrag) {
      setIsOpen(false);
      setOpenedByDrag(false);
    }
  }, [draggingTreeNodeId, isQuestionDragActive, openedByDrag]);

  useEffect(() => () => {
    cancelDragExpand();
    if (dragCloseTimerRef.current !== null) window.clearTimeout(dragCloseTimerRef.current);
  }, []);

  // 方向键导航：把本行的展开/收起交给父级统一调度（根行常展开，不参与）
  const toggleOpenForKeyboard = useCallback(() => {
    if (!hasChildren || isTreeRoot) return;
    setIsOpen((value) => !value);
  }, [hasChildren, isTreeRoot]);

  useEffect(() => {
    if (!hasChildren || isTreeRoot) return;
    onRegisterToggle(node.id, toggleOpenForKeyboard);
    return () => onRegisterToggle(node.id, null);
  }, [hasChildren, isTreeRoot, node.id, onRegisterToggle, toggleOpenForKeyboard]);

  const openForDragFocus = () => {
    if (!hasChildren || isOpen || isTreeRoot) return;
    setIsOpen(true);
    setOpenedByDrag(true);
  };

  /** 停留足够久才展开；快速划过不展开 */
  const scheduleDragExpand = () => {
    if (!hasChildren || isOpen || isTreeRoot) return;
    if (dragExpandTimerRef.current !== null) return;
    dragExpandTimerRef.current = window.setTimeout(() => {
      dragExpandTimerRef.current = null;
      openForDragFocus();
    }, DRAG_EXPAND_DWELL_MS);
  };

  const cancelDragAutoClose = () => {
    if (dragCloseTimerRef.current === null) return;
    window.clearTimeout(dragCloseTimerRef.current);
    dragCloseTimerRef.current = null;
  };

  const scheduleDragAutoClose = () => {
    cancelDragExpand();
    if (!openedByDrag) return;
    cancelDragAutoClose();
    dragCloseTimerRef.current = window.setTimeout(() => {
      setIsOpen(false);
      setOpenedByDrag(false);
      dragCloseTimerRef.current = null;
    }, 120);
  };

  const handleContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setContextMenu({ x: e.clientX, y: e.clientY });
  };

  const handleRename = useCallback(() => {
    setEditing(true);
    setEditValue(node.name);
  }, [node.name]);

  const submitRename = () => {
    if (editValue.trim() && editValue.trim() !== node.name) {
      onRename(node.id);
      // Actual rename done via store
      useGraphStore.getState().renameTreeNode(node.id, editValue.trim());
    }
    setEditing(false);
  };

  const handleDragStart = (e: React.DragEvent<HTMLDivElement>) => {
    if (!canDrag) return;
    e.stopPropagation();
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData(TREE_NODE_DRAG_TYPE, node.id);
    e.dataTransfer.setData('text/plain', node.id);
    onDragStartNode(node.id);
  };

  const handleDragEnter = (e: React.DragEvent<HTMLDivElement>) => {
    if (draggingTreeNodeId === node.id) return;
    if (!draggingTreeNodeId && (isTreeRoot || !isQuestionDrag(e))) return;
    e.preventDefault();
    e.stopPropagation();
    cancelDragAutoClose();
    scheduleDragExpand();
    onDragOverNode(node.id);
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    if (draggingTreeNodeId === node.id) return;
    if (!draggingTreeNodeId && (isTreeRoot || !isQuestionDrag(e))) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'move';
    cancelDragAutoClose();
    scheduleDragExpand();
    onDragOverNode(node.id);
  };

  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    if (draggingTreeNodeId === node.id) return;
    if (!draggingTreeNodeId && !isQuestionDrag(e)) return;
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
    e.stopPropagation();
    scheduleDragAutoClose();
  };

  /** 问题卡拖入：仅改问题归属，不走目录移动逻辑（根行不是有效目标） */
  const handleQuestionDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const questionId = e.dataTransfer.getData(QUESTION_DRAG_TYPE);
    if (!questionId) return;
    if (isTreeRoot) {
      addNotification('请拖到具体的目录节点上', 'warning');
      return;
    }
    const targetLabel = moveQuestionToNode(questionId, node.id);
    addNotification(
      targetLabel
        ? `问题已移动到「${targetLabel}」`
        : '该目录没有关联知识点，无法移动问题',
      targetLabel ? 'success' : 'warning',
    );
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    cancelDragExpand();
    cancelDragAutoClose();
    setOpenedByDrag(false);

    if (e.dataTransfer.types.includes(QUESTION_DRAG_TYPE)) {
      handleQuestionDrop(e);
      return;
    }

    e.preventDefault();
    e.stopPropagation();
    const draggedId = e.dataTransfer.getData(TREE_NODE_DRAG_TYPE) || draggingTreeNodeId;
    if (draggedId) onDropNode(draggedId, node.id);
  };

  // ── 分类分组块 ──────────────────────────────────────────────────────────────
  // 子节点带 group 标签时（如 std 包的 time：「API 组成」+「子包」两条分类），
  // **连续同组**的孩子沿一条竖线向下排成一个分组块（紫=API 组成 / 灰=子包），
  // 全部层层嵌套在父行下方 —— 「子包」不再画到父行右侧的那条横轴上。
  // 纯展示结构，不进光标导航；折叠态不挂载子树的逻辑不变。

  const renderChild = (child: TreeNode) => (
    <TreeItem key={child.id} node={child} level={level + 1}
      selectionStore={selectionStore}
      cursorId={childCursorId}
      onRegisterToggle={onRegisterToggle}
      onSelect={onSelect}
      onToggleSelection={onToggleSelection}
      searchQuery={searchQuery} searchAncestorIds={searchAncestorIds} revealAncestorIds={revealAncestorIds} onAddChild={onAddChild}
      onAddQuestion={onAddQuestion}
      onRename={onRename} onDelete={onDelete} onMove={onMove} onCopy={onCopy}
      draggingTreeNodeId={draggingTreeNodeId}
      dropTargetTreeNodeId={dropTargetTreeNodeId}
      isQuestionDragActive={isQuestionDragActive}
      onDragStartNode={onDragStartNode}
      onDragEndNode={onDragEndNode}
      onDragOverNode={onDragOverNode}
      onDropNode={onDropNode}
      perspectiveFacetId={childPerspective} />
  );

  return (
    <div
      className="tree-node"
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {/* 行与其下方的分组块共用一层 head：分组块的竖线要对齐本行图标的中心 */}
      <div className="tree-node-head">
        <div
          className={[
            'tree-node-row',
            isSelected ? 'active' : '',
            isCursor ? 'is-cursor' : '',
            isCross ? 'is-cross' : '',
            isBulkSelected ? 'bulk-selected' : '',
            isSearchMatch ? 'search-match' : '',
            isDragging ? 'dragging' : '',
            dropTargetClass,
          ].filter(Boolean).join(' ')}
          data-tree-node-id={node.id}
          draggable={canDrag}
          style={{ '--depth': level } as CSSProperties}
          onClick={(event) => { onSelect(node.id, event); }}
          onContextMenu={handleContextMenu}
          onDragStart={handleDragStart}
          onDragEnd={onDragEndNode}
        >
          {canBulkSelect && (
            <input
              type="checkbox"
              className="tree-node-select"
              checked={isBulkSelected}
              aria-label={`选择 ${node.name}`}
              onChange={(e) => {
                e.stopPropagation();
                onToggleSelection(node.id);
              }}
              onClick={(e) => e.stopPropagation()}
            />
          )}
          <span
            className={[
              'tree-node-icon',
              isDomain
                ? 'tree-node-icon--domain'
                : isCross
                  ? 'tree-node-icon--cross'
                  : isClassNode
                    ? 'tree-node-icon--class'
                    : hasChildren
                      ? 'tree-node-icon--folder'
                      : 'tree-node-icon--file',
              !isDomain && hasChildren && effectiveOpen ? 'is-open' : '',
              isCross && hasChildren ? 'is-cross' : '',
            ].filter(Boolean).join(' ')}
            role={hasChildren && !isTreeRoot ? 'button' : 'img'}
            tabIndex={hasChildren && !isTreeRoot ? 0 : undefined}
            aria-label={
              isDomain
                ? '独立领域，只是放在这里'
                : hasChildren
                  ? (effectiveOpen ? 'Expanded folder' : 'Collapsed folder')
                  : 'File'
            }
            aria-expanded={hasChildren ? effectiveOpen : undefined}
            onClick={(e) => {
              if (!hasChildren || isTreeRoot) return;
              e.stopPropagation();
              setIsOpen(!isOpen);
            }}
            onKeyDown={(e) => {
              // 图标可 Tab 聚焦，Enter/Space 在这里也要跟"进入"一致：
              // 文件夹走展开（等价于 Enter 进入的第一段），文件交回行去走打开那条路径。
              if (e.key !== 'Enter' && e.key !== ' ') return;
              if (!hasChildren || isTreeRoot) return;
              e.preventDefault();
              e.stopPropagation();
              setIsOpen(!isOpen);
            }}
          />
          {isCross && (
            <span
              className="tree-node-cross-tag"
              title={visibleCrossHosts.length ? `交叉：${visibleCrossHosts.map((host) => host.label).join(' × ')}` : '交叉概念'}
            >
              ◆×{Math.max(crossHosts.length, 2)}
            </span>
          )}
          {extendsInfo && (
            <span
              className="tree-node-extends-mark"
              title={`继承自 ${extendsInfo.label}`}
              aria-label={`继承自 ${extendsInfo.label}`}
            >
              ↳
            </span>
          )}
          {editing ? (
            <input
              className="input"
              value={editValue}
              onChange={e => setEditValue(e.target.value)}
              onBlur={submitRename}
              onKeyDown={e => { if (e.key === 'Enter') submitRename(); if (e.key === 'Escape') setEditing(false); }}
              autoFocus
              style={{ flex: 1, fontSize: 11, padding: '1px 4px', height: 18 }}
              onClick={e => e.stopPropagation()}
            />
          ) : (
            <span className="tree-node-label" title={node.name}>
              {node.name}
            </span>
          )}
          {extendsInfo && (
            <span
              className="tree-node-extends-tag"
              title={`继承自 ${extendsInfo.label}`}
            >
              ↳ {extendsInfo.label}
            </span>
          )}
          {subclassCount > 0 && (
            <span
              className="tree-node-subclass-tag"
              title={`${subclassCount} 个直接子类`}
            >
              ▾{subclassCount}
            </span>
          )}
          {typeof node.count === 'number' && node.count > 0 && (
            <span className="tree-node-count">{node.count}</span>
          )}
        </div>
      </div>

      {hasChildren && effectiveOpen && (
        /* 折叠态不挂载子树。整棵树全量渲染 = 首屏多挂 3200+ 行（实测 17288 个 DOM 元素、
           而可见只有 5 行），折叠时这些行本来就被 display:none 藏住、也不可命中，
           改成展开时按需挂载：首屏渲染成本与「打开的层级数」成正比，而不是与树的总行数成正比。 */
        <div
          className={[
            'tree-node-children',
            (node.children ?? []).some((kid) => kid.placement === 'domain' || kid.group)
              ? ''
              : 'tree-node-children--railed',
            inheritsChildren ? 'tree-node-children--inherit' : '',
          ].filter(Boolean).join(' ')}
          style={{ '--depth': level } as CSSProperties}
        >
          {(() => {
            // 分组块：连续同组的孩子沿一条竖线向下排（「API 组成」「子包」一律如此，
            // 都嵌套在父行下方）。行内缩进由容器 margin 承担（竖线对齐父行图标中心），
            // 纯展示、不进光标导航。
            const items: ReactNode[] = [];
            const kids = node.children!;
            let i = 0;
            while (i < kids.length) {
              if (kids[i].placement === 'domain') {
                const placed: TreeNode[] = [];
                while (i < kids.length && kids[i].placement === 'domain') { placed.push(kids[i]); i += 1; }
                items.push(
                  <div
                    key={'domain:' + placed[0].id}
                    className="tree-domain-shelf"
                    style={{ '--depth': level + 1 } as CSSProperties}
                  >
                    <div className="tree-domain-shelf-label">领域</div>
                    {placed.map(renderChild)}
                  </div>,
                );
                continue;
              }
              const group = kids[i].group;
              if (!group) { items.push(renderChild(kids[i])); i += 1; continue; }
              const members: TreeNode[] = [];
              while (i < kids.length && kids[i].group === group) { members.push(kids[i]); i += 1; }
              items.push(
                <div
                  key={'axis-v:' + group + ':' + members[0].id}
                  className={'tree-axis-v tree-axis-v--' + packageAxisVariantFor(group)}
                  style={{ '--depth': level + 1 } as CSSProperties}
                >
                  <div className="tree-axis-v-label" aria-hidden="true">{group}</div>
                  {members.map(renderChild)}
                  <div className="tree-axis-v-tip" aria-hidden="true" />
                </div>,
              );
            }
            return items;
          })()}
        </div>
      )}

      {contextMenu && (
        <>
          <div style={{ position: 'fixed', inset: 0, zIndex: 9999 }} onClick={() => setContextMenu(null)} />
          <ContextMenu x={contextMenu.x} y={contextMenu.y}
            canDelete={level > 0}
            canMove={level > 0}
            canCopy={level > 0}
            onClose={() => setContextMenu(null)}
            onAdd={() => onAddChild(node.id)}
            onAddQuestion={() => onAddQuestion(node.id, node.name)}
            onRename={handleRename}
            onDelete={() => onDelete(node.id, node.name)}
            onMove={() => onMove(node.id, node.name)}
            onCopy={() => onCopy(node.id, node.name)}
          />
        </>
      )}
    </div>
  );
});

function normalizePoolSearch(value: string): string {
  return value.trim().toLocaleLowerCase().replace(/\s+/g, ' ');
}

function poolNodeScore(node: NodeIndexEntry, query: string): number {
  const label = normalizePoolSearch(node.label ?? '');
  const id = normalizePoolSearch(node.id);
  if (label === query || id === query) return 0;
  if (label.startsWith(query) || id.startsWith(query)) return 1;
  if (label.includes(query) || id.includes(query)) return 2;
  return Number.POSITIVE_INFINITY;
}

/** 「引用节点池」可搜索选择器：池有上万节点，原生 select 无法检索 */
const PoolKnowledgeSelect = memo(function PoolKnowledgeSelect({
  value,
  onChange,
}: {
  value: string;
  onChange: (id: string, label: string) => void;
}) {
  const [query, setQuery] = useState('');
  const nodePool = useGraphStore((s) => s.nodePool);
  const poolNodes = useMemo(() => nodePoolSortedByLabel(nodePool), [nodePool]);
  const debouncedQuery = useDebouncedValue(query);
  const selected = value ? nodePool[value] : undefined;

  const results = useMemo(() => {
    const normalizedQuery = normalizePoolSearch(debouncedQuery);
    if (!normalizedQuery) return [] as NodeIndexEntry[];
    return poolNodes
      .map((node) => ({ node, score: poolNodeScore(node, normalizedQuery) }))
      .filter((item) => Number.isFinite(item.score))
      .sort((left, right) => left.score - right.score
        || left.node.label.localeCompare(right.node.label, 'zh-CN')
        || left.node.id.localeCompare(right.node.id))
      .slice(0, 30)
      .map((item) => item.node);
  }, [debouncedQuery, poolNodes]);

  if (poolNodes.length === 0) {
    return (
      <div style={{ padding: 10, fontSize: 12, color: '#8a98ba', border: '1px solid rgba(120,160,255,0.16)', borderRadius: 8 }}>
        节点池为空，请先「新建知识」
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {selected && (
        <div style={{ fontSize: 12, color: '#c5d2ea' }}>
          已选：<strong style={{ color: '#dfe7f5' }}>{selected.label}</strong>
          <span style={{ color: '#8a98ba', marginLeft: 6 }}>({selected.id})</span>
        </div>
      )}
      <input
        className="input"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={`搜索节点库名称或 ID（共 ${poolNodes.length} 个）`}
        aria-label="搜索节点库"
      />
      <div
        style={{ maxHeight: 180, overflow: 'auto', border: '1px solid rgba(120,160,255,0.16)', borderRadius: 8 }}
        role="listbox"
        aria-label="节点库搜索结果"
      >
        {!normalizePoolSearch(debouncedQuery) ? (
          <div style={{ padding: 10, fontSize: 12, color: '#8a98ba' }}>输入关键词以搜索节点</div>
        ) : results.length === 0 ? (
          <div style={{ padding: 10, fontSize: 12, color: '#8a98ba' }}>没有匹配的节点</div>
        ) : results.map((node) => (
          <button
            key={node.id}
            type="button"
            className={`btn btn-sm${node.id === value ? ' btn-primary' : ''}`}
            style={{ width: '100%', justifyContent: 'flex-start', border: 0, borderRadius: 0 }}
            role="option"
            aria-selected={node.id === value}
            onClick={() => onChange(node.id, node.label)}
          >
            <span style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 2, minWidth: 0 }}>
              <strong style={{ fontSize: 12 }}>{node.label}</strong>
              <small style={{ fontSize: 10, opacity: 0.7 }}>{node.id}</small>
            </span>
          </button>
        ))}
      </div>
    </div>
  );
});

/* ---- Main Component ---- */export default function UniverseTree({ isCollapsed, onToggleCollapsed }: UniverseTreeProps) {
  const treeData = useGraphStore(s => s.treeData);
  const selectedTreeNodeId = useGraphStore(s => s.selectedTreeNodeId);
  const selectTreeEntry = useGraphStore(s => s.selectTreeEntry);
  const addNotification = useGraphStore(s => s.addNotification);
  const addQuestion = useGraphStore(s => s.addQuestion);
  const addTreeEntry = useGraphStore(s => s.addTreeEntry);
  const createKnowledgeAndLink = useGraphStore(s => s.createKnowledgeAndLink);
  const removeTreeNode = useGraphStore(s => s.removeTreeNode);
  const renameTreeNode = useGraphStore(s => s.renameTreeNode);
  const moveTreeNodes = useGraphStore(s => s.moveTreeNodes);
  const copyTreeNodes = useGraphStore(s => s.copyTreeNodes);
  const exportKnowledgeJson = useGraphStore(s => s.exportKnowledgeJson);
  const importKnowledgeJson = useGraphStore(s => s.importKnowledgeJson);
  const resetAllKnowledge = useGraphStore(s => s.resetAllKnowledge);
  const loadDemoData = useGraphStore(s => s.loadDemoData);

  const [search, setSearch] = useState('');
  const [showTreeTools, setShowTreeTools] = useState(false);
  const [showAddRoot, setShowAddRoot] = useState(false);
  const [newRootName, setNewRootName] = useState('');
  const [modal, setModal] = useState<{ type: 'add' | 'delete'; targetId: string; targetName: string } | null>(null);
  const [modalInput, setModalInput] = useState('');
  const [addKind, setAddKind] = useState<AddKind>('knowledge');
  const [linkKnowledgeId, setLinkKnowledgeId] = useState('');
  const [transferDialog, setTransferDialog] = useState<DirectoryTransferDialogState | null>(null);
  const [selectedTreeNodeIds, setSelectedTreeNodeIds] = useState<Set<string>>(() => new Set());
  const [draggingTreeNodeId, setDraggingTreeNodeId] = useState<string | null>(null);
  const [draggingTreeNodeIds, setDraggingTreeNodeIds] = useState<string[]>([]);
  const [dropTargetTreeNodeId, setDropTargetTreeNodeId] = useState<string | null>(null);
  const [isQuestionDragActive, setIsQuestionDragActive] = useState(false);
  const [cursorTreeNodeId, setCursorTreeNodeId] = useState<string | null>(null);
  /** nodeId → 展开/收起；由每一行通过 onRegisterToggle 登记，方向键 →/← 直接调用 */
  const toggleRegistryRef = useRef(new Map<string, () => void>());
  const treeContainerRef = useRef<HTMLDivElement>(null);
  const importInputRef = useRef<HTMLInputElement>(null);
  const directoryOptions = useMemo(() => collectDirectoryOptions(treeData), [treeData]);
  const treeNodeCount = useMemo(() => countTreeNodes(treeData), [treeData]);

  // 交叉概念形态：读 concept-blocks 真源，算出挂在 ≥2 个领域的 nodeRef。
  // 与星系共用 /api/data-events 同步通道，积木保存后目录树标记也会跟着更新。
  useEffect(() => {
    let cancelled = false;
    let reloadSeq = 0;
    const reload = () => {
      const seq = ++reloadSeq;
      void loadConceptBlocks({
        blocks: PYTHON_CORE_ONTOLOGY_BLOCKS,
        connections: PYTHON_CORE_ONTOLOGY_CONNECTIONS,
      }).then((result) => {
        if (cancelled || seq !== reloadSeq || result.source === 'defaults') return;
        const graph = buildGalaxyGraph(result.save.blocks, result.save.connections);
        const facetLabel = new Map(graph.facets.map((f) => [f.id, f.label]));
        const facetByRef = new Map<string, string>();
        for (const f of graph.facets) {
          if (f.nodeId && !facetByRef.has(f.nodeId)) facetByRef.set(f.nodeId, f.id);
        }
        const refs = new Set<string>();
        const hosts = new Map<string, TreeCrossHost[]>();
        for (const n of graph.nodes) {
          if (n.facets.length < 2) continue;
          // 树的 nodeRef 指向节点池 id；块 id 只是画布积木 id。
          if (!n.nodeId) continue;
          refs.add(n.nodeId);
          hosts.set(
            n.nodeId,
            n.facets.map((fid) => ({ id: fid, label: facetLabel.get(fid) ?? fid })),
          );
        }
        crossNodeStore.set(refs, hosts, facetByRef);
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

  // 继承标记：knowledge-edges.json 的 extends 边 → nodeRef 的「父类」索引。
  // 只读不写；节点池换 label 时标记随之更新，标签取父类当前显示名。
  const nodePool = useGraphStore(s => s.nodePool);
  const knowledgeEdges = useGraphStore(s => s.knowledgeEdges);
  useEffect(() => {
    const info = new Map<string, { ref: string; label: string }>();
    for (const edge of knowledgeEdges) {
      if (edge.type !== 'extends') continue;
      if (info.has(edge.source)) continue;
      const parent = nodePool[edge.target];
      info.set(edge.source, { ref: edge.target, label: parent?.label || edge.target });
    }
    extendsStore.set(info);
  }, [knowledgeEdges, nodePool]);

  const handleExport = () => {
    const json = exportKnowledgeJson();
    // 正文还没补齐时导出的是 null（store 那边会自己去补齐并提示），这里别拿它去建 Blob
    if (!json) return;
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `knowledge-os-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    addNotification('已导出 JSON', 'success');
  };

  const handleImportFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      const ok = importKnowledgeJson(String(reader.result ?? ''));
      addNotification(ok ? '导入成功' : 'JSON 格式无效', ok ? 'success' : 'error');
    };
    reader.readAsText(file);
  };

  // 搜索词防抖：全树过滤 + 3084 行重渲染开销大，输入停顿后才应用
  const debouncedSearch = useDebouncedValue(search);

  const filteredTree = useMemo(() => {
    if (!debouncedSearch.trim()) return treeData;
    const q = debouncedSearch.toLowerCase();
    const filterNode = (n: TreeNode): TreeNode | null => {
      const nameMatch = n.name.toLowerCase().includes(q);
      const filteredChildren = n.children
        ? (n.children.map(filterNode).filter(Boolean) as TreeNode[])
        : [];
      if (nameMatch || filteredChildren.length > 0) {
        return { ...n, children: filteredChildren.length > 0 ? filteredChildren : n.children };
      }
      return null;
    };
    return filterNode(treeData) || treeData;
  }, [debouncedSearch, treeData]);

  // ★ 搜索命中项的**祖先路径**（只收集严格祖先，不含命中项自己）。
  //   用途见 TreeItem 的 searchAncestorIds：折叠态不挂载子树，祖先不展开则命中项不可见。
  //   只展开祖先、不展开命中项本身 —— 否则命中一个包节点会连带摊开它整棵子树
  //   （net 实测 304 行），噪音盖过结果。
  const searchAncestorIds = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase();
    const out = new Set<string>();
    if (!q) return out;
    const walk = (n: TreeNode, path: string[]): void => {
      if (n.name.toLowerCase().includes(q)) for (const id of path) out.add(id);
      const next = path.length ? [...path, n.id] : [n.id];
      for (const c of n.children || []) walk(c, next);
    };
    walk(treeData, []);
    return out;
  }, [debouncedSearch, treeData]);

  // 祖先展开是「渲染后」才挂上命中行的 ⇒ 等一帧再把首个命中行滚进视野，
  // 否则用户仍然看不见（结果在可视区下方）。
  useEffect(() => {
    if (!debouncedSearch.trim()) return;
    const t = window.setTimeout(() => {
      const el = treeContainerRef.current?.querySelector('.tree-node-row.search-match');
      if (el) el.scrollIntoView({ block: 'center' });
    }, 260);
    return () => window.clearTimeout(t);
  }, [debouncedSearch, searchAncestorIds]);

  // ★ 星系/右栏联动跳转目标的**祖先路径**（严格祖先，不含目标自己）。
  //   与 searchAncestorIds 同一套「派生展开」：折叠态不挂载子树，
  //   revealTreeNode 的逐帧 toggle 每层要等下一层挂载（深层目标实测 3.6s），
  //   派生展开让整条祖先链一帧挂载，联动跳转即时可见。
  const revealAncestorIds = useMemo(() => {
    const out = new Set<string>();
    if (!selectedTreeNodeId) return out;
    const walk = (n: TreeNode, path: string[]): boolean => {
      if (n.id === selectedTreeNodeId) {
        for (const id of path) out.add(id);
        return true;
      }
      const next = path.length ? [...path, n.id] : [n.id];
      for (const c of n.children || []) {
        if (walk(c, next)) return true;
      }
      return false;
    };
    walk(treeData, []);
    return out;
  }, [selectedTreeNodeId, treeData]);

  const selectedTreeIds = useMemo(
    () => normalizeSelectedTreeIds(treeData, [...selectedTreeNodeIds]),
    [selectedTreeNodeIds, treeData],
  );
  // 选中态走外部 store 细粒度订阅（见文件上方 TreeSelectionStore 的说明）。
  const selectionStore = useMemo(() => createTreeSelectionStore(selectedTreeIds), []);
  useEffect(() => {
    selectionStore.setSelected(selectedTreeIds);
  }, [selectionStore, selectedTreeIds]);
  const selectedTreeCount = selectedTreeIds.length;

  useEffect(() => {
    setSelectedTreeNodeIds((current) => {
      const normalized = normalizeSelectedTreeIds(treeData, [...current]);
      return areSetsEqual(current, normalized) ? current : new Set(normalized);
    });
  }, [treeData]);

  const transferSourceIds = useMemo(
    () => transferDialog ? normalizeSelectedTreeIds(treeData, transferDialog.sourceIds) : [],
    [transferDialog, treeData],
  );
  const transferActionLabel = transferDialog?.action === 'copy' ? '复制' : '移动';

  const transferSourceOptions = useMemo(() => {
    if (!transferDialog) return [];
    return filterDirectoryOptions(
      directoryOptions.filter((option) => option.depth > 0),
      transferDialog.sourceQuery,
    ).slice(0, 60);
  }, [directoryOptions, transferDialog]);

  const transferTargetOptions = useMemo(() => {
    if (!transferDialog || transferSourceIds.length === 0) return [];
    return filterDirectoryOptions(
      directoryOptions.filter((option) =>
        !isInvalidDirectoryTransferTarget(
          treeData,
          transferDialog.action,
          transferSourceIds,
          option.id,
        ),
      ),
      transferDialog.targetQuery,
    ).slice(0, 80);
  }, [directoryOptions, transferDialog, transferSourceIds, treeData]);

  const selectedTransferSources = transferSourceIds
    .map((sourceId) => directoryOptions.find((option) => option.id === sourceId))
    .filter((option): option is TreeDirectoryOption => Boolean(option));
  const selectedTransferTarget = transferDialog?.targetId
    ? directoryOptions.find((option) => option.id === transferDialog.targetId) ?? null
    : null;

  const handleToggleTreeSelection = useCallback((treeId: string) => {
    setSelectedTreeNodeIds((current) => {
      const next = new Set(current);
      if (next.has(treeId)) next.delete(treeId);
      else next.add(treeId);
      return new Set(normalizeSelectedTreeIds(treeData, [...next]));
    });
  }, [treeData]);

  const handleSelect = useCallback((treeId: string, event?: React.MouseEvent<HTMLDivElement>) => {
    if (event?.metaKey || event?.ctrlKey) {
      event.preventDefault();
      handleToggleTreeSelection(treeId);
      return;
    }
    selectTreeEntry(treeId);
  }, [handleToggleTreeSelection, selectTreeEntry]);

  const clearTreeSelection = useCallback(() => {
    setSelectedTreeNodeIds(new Set());
  }, []);

  const handleAddChild = useCallback((parentId: string) => {
    const parent = findNodeName(treeData, parentId);
    setModal({ type: 'add', targetId: parentId, targetName: parent });
    setModalInput('');
    setAddKind('knowledge');
    setLinkKnowledgeId('');
  }, [treeData]);

  const handleAddQuestionToNode = useCallback((treeNodeId: string, label: string) => {
    const question = prompt(`为「${label}」添加问题：`);
    if (!question?.trim()) return;
    addQuestion(question.trim(), treeNodeId);
    addNotification(`问题已关联到「${label}」`, 'success');
  }, [addQuestion, addNotification]);

  const handleRename = useCallback((_nodeId: string) => { }, []);

  const handleDelete = useCallback((nodeId: string, label: string) => {
    setModal({ type: 'delete', targetId: nodeId, targetName: label });
  }, []);

  const handleCopy = useCallback((nodeId: string) => {
    setTransferDialog({
      action: 'copy',
      sourceIds: normalizeSelectedTreeIds(treeData, [nodeId]),
      sourceQuery: '',
      targetQuery: '',
      targetId: '',
    });
  }, [treeData]);

  const handleOpenTransferDialog = useCallback((
    action: DirectoryTransferAction,
    sourceIds: string[],
  ) => {
    setTransferDialog({
      action,
      sourceIds: normalizeSelectedTreeIds(treeData, sourceIds),
      sourceQuery: '',
      targetQuery: '',
      targetId: '',
    });
  }, [treeData]);

  const handleOpenMoveDialog = useCallback((sourceId = '') => {
    handleOpenTransferDialog('move', sourceId ? [sourceId] : []);
  }, [handleOpenTransferDialog]);

  const handleDragStartNode = useCallback((nodeId: string) => {
    setIsQuestionDragActive(false);
    setDraggingTreeNodeId(nodeId);
    setDraggingTreeNodeIds(selectedTreeIds.includes(nodeId) ? selectedTreeIds : [nodeId]);
    setDropTargetTreeNodeId(null);
  }, [selectedTreeIds]);

  const handleDragEndNode = useCallback(() => {
    setDraggingTreeNodeId(null);
    setDraggingTreeNodeIds([]);
    setDropTargetTreeNodeId(null);
  }, []);

  // 问题卡拖拽进行中：目录树容器侧监听（dragstart 无法在拖拽源组件外捕获）
  useEffect(() => {
    const handleDragStart = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes(QUESTION_DRAG_TYPE)) setIsQuestionDragActive(true);
    };
    const handleDragEnd = () => {
      setIsQuestionDragActive(false);
      setDropTargetTreeNodeId(null);
    };
    window.addEventListener('dragstart', handleDragStart);
    window.addEventListener('dragend', handleDragEnd);
    return () => {
      window.removeEventListener('dragstart', handleDragStart);
      window.removeEventListener('dragend', handleDragEnd);
    };
  }, []);

  const handleDropNode = useCallback((nodeId: string, nextParentId: string) => {
    const targetName = findNodeName(treeData, nextParentId);
    const sourceIds = normalizeSelectedTreeIds(
      treeData,
      draggingTreeNodeIds.length > 0 ? draggingTreeNodeIds : [nodeId],
    );
    const movedCount = isInvalidDirectoryTransferTarget(
      treeData,
      'move',
      sourceIds,
      nextParentId,
    ) ? 0 : moveTreeNodes(sourceIds, nextParentId);
    setDraggingTreeNodeId(null);
    setDraggingTreeNodeIds([]);
    setDropTargetTreeNodeId(null);

    if (movedCount > 0) {
      addNotification(`已移动 ${movedCount} 个目录到: ${targetName}`, 'success');
      return;
    }

    addNotification('无法移动到该目录位置', 'warning');
  }, [addNotification, draggingTreeNodeIds, moveTreeNodes, treeData]);

  const handleConfirmTransfer = useCallback(() => {
    if (!transferDialog?.targetId || transferSourceIds.length === 0) return;
    if (isInvalidDirectoryTransferTarget(
      treeData,
      transferDialog.action,
      transferSourceIds,
      transferDialog.targetId,
    )) {
      addNotification(`无法${transferActionLabel}到该目录位置`, 'warning');
      return;
    }

    const targetName = findNodeName(treeData, transferDialog.targetId);
    const changedCount = transferDialog.action === 'copy'
      ? copyTreeNodes(transferSourceIds, transferDialog.targetId)
      : moveTreeNodes(transferSourceIds, transferDialog.targetId);

    if (changedCount > 0) {
      addNotification(`已${transferActionLabel} ${changedCount} 个目录到: ${targetName}`, 'success');
      setTransferDialog(null);
      clearTreeSelection();
      return;
    }

    addNotification(`无法${transferActionLabel}到该目录位置`, 'warning');
  }, [
    addNotification,
    clearTreeSelection,
    copyTreeNodes,
    moveTreeNodes,
    transferActionLabel,
    transferDialog,
    transferSourceIds,
    treeData,
  ]);

  const handleDeleteSelected = useCallback(() => {
    if (selectedTreeIds.length === 0) return;
    const confirmed = window.confirm(`删除选中的 ${selectedTreeIds.length} 个目录及其所有子目录吗？此操作不可撤销。`);
    if (!confirmed) return;

    for (const sourceId of selectedTreeIds) removeTreeNode(sourceId);
    addNotification(`已删除 ${selectedTreeIds.length} 个目录`, 'warning');
    clearTreeSelection();
  }, [addNotification, clearTreeSelection, removeTreeNode, selectedTreeIds]);

  // ── 键盘导航（焦点在目录树时 ↑↓ 移动光标、→ 展开、← 收起/回父节点、Enter 选中）──
  //
  // 「可见行」直接从 DOM 读：树的展开态在每个 TreeItem 内部（行内 useState），
  // 父级拿不到；DOM 顺序就是视觉顺序。折叠态的子树现在根本不挂载（见 TreeItem 里的
  // `hasChildren && isOpen`），所以「DOM 里有的行」本身就是当前展开出来的全部行，
  // `offsetParent !== null` 这层过滤是给侧栏整体收起之类的情况兜底。
  // 这比把 3000+ 行的展开态提升到父级（每行两个 useState → 父级一次 set 引发全树重渲染）便宜得多。
  const visibleTreeRowIds = useCallback((): string[] => {
    const container = treeContainerRef.current;
    if (!container) return [];
    return Array.from(container.querySelectorAll<HTMLElement>('[data-tree-node-id]'))
      .filter((row) => row.offsetParent !== null)
      .map((row) => row.getAttribute('data-tree-node-id') ?? '')
      .filter(Boolean);
  }, []);

  const treeRowElement = useCallback((nodeId: string): HTMLElement | null => {
    const container = treeContainerRef.current;
    if (!container) return null;
    return container.querySelector<HTMLElement>(`[data-tree-node-id="${nodeId}"]`);
  }, []);

  /** 行的父子结构同样从 DOM 反推：`.tree-node` 逐层嵌套，父行是最近祖先 `.tree-node` 自己的行。
   *  行被 `.tree-node-head` 包一层（分组块的竖线要跟行对齐），所以两种位置都要认。 */
  const treeParentIdOf = useCallback((nodeId: string): string | null => {
    const row = treeRowElement(nodeId);
    const selfNode = row?.closest('.tree-node');
    const parentNode = selfNode?.parentElement?.closest('.tree-node');
    return parentNode
      ?.querySelector<HTMLElement>(
        ':scope > [data-tree-node-id], :scope > .tree-node-head > [data-tree-node-id]',
      )
      ?.getAttribute('data-tree-node-id') ?? null;
  }, [treeRowElement]);

  const treeChildrenBox = useCallback((nodeId: string): HTMLElement | null => {
    const row = treeRowElement(nodeId);
    return row?.closest('.tree-node')?.querySelector<HTMLElement>(':scope > .tree-node-children') ?? null;
  }, [treeRowElement]);

  /**
   * 「有没有子节点」和「是不是展开」现在都看 toggle 登记表，不再看 DOM：
   * 折叠态的子树根本没有挂载（见 TreeItem 里的按需挂载），DOM 里查不到子容器
   * 既可能是折叠也可能是叶子，只有登记了 toggle 的行才说明它有子节点。
   * - 有登记            → 可展开
   * - 有登记 + 子容器已挂载 → 已展开
   */
  const isTreeNodeExpandable = useCallback((nodeId: string): boolean => {
    return toggleRegistryRef.current.has(nodeId);
  }, []);

  const isTreeNodeExpanded = useCallback((nodeId: string): boolean => {
    return isTreeNodeExpandable(nodeId) && treeChildrenBox(nodeId) !== null;
  }, [isTreeNodeExpandable, treeChildrenBox]);

  const registerTreeToggle = useCallback((nodeId: string, toggle: (() => void) | null) => {
    const registry = toggleRegistryRef.current;
    if (toggle) registry.set(nodeId, toggle);
    else registry.delete(nodeId);
  }, []);

  const moveTreeCursor = useCallback((nextId: string | null) => {
    setCursorTreeNodeId(nextId);
    if (!nextId) return;
    // 光标移出视口时把它滚回来（块级最近滚动，不带动整页）
    requestAnimationFrame(() => {
      treeRowElement(nextId)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    });
  }, [treeRowElement]);

  /**
   * 目标行藏在「未挂载」的子树里时，把它的祖先链展开出来。
   * 祖先链从 treeData 算（DOM 里此时查不到那条路径），逐帧展开一层：
   * 展开一层，下一层才会挂载，登记表里才拿得到它的 toggle。
   * 返回 true 表示安排了异步展开（并会在展开完把光标落到目标行）。
   */
  const revealTreeNode = useCallback((nodeId: string): boolean => {
    if (treeRowElement(nodeId)) return false; // 已挂载：要么可见，要么就是叶子

    const chain: string[] = [];
    const walk = (current: TreeNode, trail: string[]): boolean => {
      const nextTrail = [...trail, current.id];
      if (current.id === nodeId) {
        chain.push(...trail);
        return true;
      }
      for (const child of current.children ?? []) {
        if (walk(child, nextTrail)) return true;
      }
      return false;
    };
    if (!walk(treeData, [])) return false;

    let step = 0;
    const expandNext = (retry = 0) => {
      if (step >= chain.length) {
        moveTreeCursor(nodeId);
        return;
      }
      const ancestorId = chain[step];
      const toggle = toggleRegistryRef.current.get(ancestorId);
      if (toggle) {
        step += 1;
        // 祖先可能已经被之前的联动展开过；再 toggle 会把它收起来。
        // 只补开折叠层，已展开的直接往下走。
        if (!isTreeNodeExpanded(ancestorId)) toggle();
        requestAnimationFrame(() => expandNext(0));
        return;
      }
      // 行挂载和 toggle 注册不在同一帧：注册表还没拿到时多等几帧，
      // 不要立刻跳过，否则深层目标会在中途停下。展开大子树后布局较重，
      // 60 帧（约 1 秒）比原来的 8 帧更能覆盖慢机器/大目录的情况。
      if (retry < 60) {
        requestAnimationFrame(() => expandNext(retry + 1));
        return;
      }
      step += 1;
      requestAnimationFrame(() => expandNext(0));
    };
    requestAnimationFrame(() => expandNext(0));
    return chain.length > 0;
  }, [moveTreeCursor, treeRowElement, treeData, isTreeNodeExpanded]);

  // 星系 / 其他视图选中知识点后，目录树跟随展开祖先链并滚到对应行。
  // 展开由 revealAncestorIds 派生（一帧挂载整条链）；这里只负责把目标行滚进视野。
  // 目标行此刻可能还没挂载（selectedTreeNodeId 与派生展开同一渲染周期生效），
  // 交给 rAF 等一帧；再不行才落到 revealTreeNode 的逐帧展开兜底。
  useEffect(() => {
    if (!selectedTreeNodeId || isCollapsed) return;
    let raf = 0;
    let tries = 0;
    const tryScroll = () => {
      const row = treeRowElement(selectedTreeNodeId);
      if (row) {
        row.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        return;
      }
      if (tries < 8) {
        tries += 1;
        raf = requestAnimationFrame(tryScroll);
        return;
      }
      revealTreeNode(selectedTreeNodeId);
    };
    raf = requestAnimationFrame(tryScroll);
    return () => cancelAnimationFrame(raf);
  }, [selectedTreeNodeId, isCollapsed, revealTreeNode, treeRowElement]);

  const handleTreeKeyDown = useCallback((event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const { key } = event;
    if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Enter'].includes(key)) return;

    const rows = visibleTreeRowIds();
    if (rows.length === 0) return;

    // 光标可能已失效（搜索过滤 / 展开后重排）：退化到「已选中行」，再退化到首行
    const activeId = treeContainerRef.current
      ?.querySelector<HTMLElement>('.tree-node-row.active')
      ?.getAttribute('data-tree-node-id') ?? null;
    const current = cursorTreeNodeId && rows.includes(cursorTreeNodeId)
      ? cursorTreeNodeId
      : (activeId && rows.includes(activeId) ? activeId : rows[0]);
    const index = rows.indexOf(current);

    // 方向键会滚页面/触发原生行为，这里一律拦下
    event.preventDefault();

    if (key === 'ArrowDown') {
      moveTreeCursor(rows[Math.min(index + 1, rows.length - 1)]);
      return;
    }
    if (key === 'ArrowUp') {
      moveTreeCursor(rows[Math.max(index - 1, 0)]);
      return;
    }
    if (key === 'Enter') {
      // Enter = 「进入」这一个动词，两种落点：
      //   文件夹 → 往下走一级：折叠态先展开（子节点要等下一帧才挂载得上），再把光标落到第一个子节点；
      //             已展开则直接落到第一个子节点。
      //   文件   → 打开：选中 + 打开解释卡（与点击该行同一条路径）。
      // 展开/收起仍然归 → / ← 和文件夹图标，Enter 不做"收起"，它只往下走 ——
      // 这样 "Enter 进入、← 回上一级" 是一对可预期的对称操作，重复按 Enter 就是逐层深入。
      moveTreeCursor(current);
      if (isTreeNodeExpandable(current)) {
        const enterFirstChild = () => {
          const nextRows = visibleTreeRowIds();
          const nextIndex = nextRows.indexOf(current);
          const firstChild = nextIndex >= 0 ? nextRows[nextIndex + 1] : undefined;
          if (firstChild && treeParentIdOf(firstChild) === current) moveTreeCursor(firstChild);
        };
        if (isTreeNodeExpanded(current)) {
          enterFirstChild();
          return;
        }
        toggleRegistryRef.current.get(current)?.();
        requestAnimationFrame(enterFirstChild);
        return;
      }
      treeRowElement(current)?.click();
      return;
    }

    // 有子节点看 toggle 登记表（折叠态子树未挂载，DOM 查不到不等于没有子节点）
    const expandable = isTreeNodeExpandable(current);
    if (key === 'ArrowRight') {
      if (expandable && !isTreeNodeExpanded(current)) {
        toggleRegistryRef.current.get(current)?.();
        return;
      }
      // 已展开 → 进到第一个子节点
      const firstChild = rows[index + 1];
      if (firstChild && treeParentIdOf(firstChild) === current) moveTreeCursor(firstChild);
      return;
    }

    // ArrowLeft：已展开先收起，已收起（或叶子）回父节点
    if (expandable && isTreeNodeExpanded(current)) {
      toggleRegistryRef.current.get(current)?.();
      return;
    }
    const parentId = treeParentIdOf(current);
    if (parentId) moveTreeCursor(parentId);
  }, [cursorTreeNodeId, isTreeNodeExpandable, isTreeNodeExpanded, moveTreeCursor, treeParentIdOf, treeRowElement, visibleTreeRowIds]);

  const handleTreePointerDown = useCallback((event: React.MouseEvent<HTMLDivElement>) => {
    const row = (event.target as HTMLElement).closest('[data-tree-node-id]');
    // 点哪行，光标就落在哪行，并把焦点收进树容器（否则方向键落在 body 上无效）
    setCursorTreeNodeId(row?.getAttribute('data-tree-node-id') ?? null);
    if (!event.defaultPrevented) treeContainerRef.current?.focus({ preventScroll: true });
  }, []);

  // 环形快捷菜单的目录树命令入口：一律复用上面这些既有交互路径（同一个模态框、
  // 同一套通知文案），快捷键不会走出一条与点击不同的分支。
  useEffect(() => subscribeHotkeyCommands((command) => {
    switch (command.id) {
      // 「聚焦目录树」：不针对某一行 —— 把键盘焦点交给树，光标落到当前选中行
      // （藏在未挂载的子树里就先按数据展开它的祖先链），没有选中就落到首行；
      // 之后 ↑↓ 选层、←→ 展开、Enter 选中
      case 'tree:focus': {
        const container = treeContainerRef.current;
        if (!container) break;
        const rows = visibleTreeRowIds();
        // 选中行可能压根没挂载（折叠子树里的深层节点），所以以 store 的选中 id 为准
        const selectedId = useGraphStore.getState().selectedTreeNodeId;
        const activeId = container
          .querySelector<HTMLElement>('.tree-node-row.active')
          ?.getAttribute('data-tree-node-id') ?? null;
        const mounted = (id: string | null | undefined): id is string =>
          !!id && rows.includes(id);
        const target = mounted(cursorTreeNodeId)
          ? cursorTreeNodeId
          : (mounted(activeId) ? activeId : (mounted(selectedId) ? selectedId : null));

        container.focus({ preventScroll: true });

        if (target) {
          moveTreeCursor(target);
          break;
        }
        // 没挂载的选中行：展开它的祖先链，落光标交给 revealTreeNode
        if (selectedId && revealTreeNode(selectedId)) break;
        moveTreeCursor(rows[0] ?? null);
        break;
      }
      case 'tree:new-child':
        handleAddChild(command.treeNodeId);
        break;
      case 'tree:add-question':
        handleAddQuestionToNode(command.treeNodeId, findNodeName(treeData, command.treeNodeId));
        break;
      case 'tree:rename': {
        const currentName = findNodeName(treeData, command.treeNodeId);
        const nextName = window.prompt(`重命名「${currentName}」：`, currentName);
        const trimmed = nextName?.trim();
        if (!trimmed || trimmed === currentName) break;
        renameTreeNode(command.treeNodeId, trimmed);
        addNotification(`已重命名: ${trimmed}`, 'success');
        break;
      }
      case 'tree:delete':
        // 与右键菜单一致：根目录不可删（它承载整棵树的身份）
        if (command.treeNodeId === treeData.id) {
          addNotification('根目录不可删除', 'warning');
          break;
        }
        handleDelete(command.treeNodeId, findNodeName(treeData, command.treeNodeId));
        break;
      default:
        break;
    }
  }), [addNotification, cursorTreeNodeId, handleAddChild, handleAddQuestionToNode, handleDelete, moveTreeCursor, renameTreeNode, revealTreeNode, treeData, visibleTreeRowIds]);

  const confirmModal = () => {
    if (!modal) return;
    if (modal.type === 'add' && modalInput.trim()) {
      const name = modalInput.trim();
      if (addKind === 'knowledge') {
        createKnowledgeAndLink(modal.targetId, name);
        addNotification(`已创建知识并引用: ${name}`, 'success');
      } else if (addKind === 'link' && linkKnowledgeId) {
        addTreeEntry(modal.targetId, name, linkKnowledgeId);
        addNotification(`已引用节点池: ${name}`, 'success');
      }
    } else if (modal.type === 'delete') {
      removeTreeNode(modal.targetId);
      addNotification(`已删除: ${modal.targetName}`, 'warning');
    }
    setModal(null);
    setModalInput('');
  };

  const submitRootNode = () => {
    if (newRootName.trim()) {
      createKnowledgeAndLink(treeData.id, newRootName.trim());
      addNotification(`已添加子节点: ${newRootName.trim()}`, 'success');
      setNewRootName('');
      setShowAddRoot(false);
    }
  };

  if (isCollapsed) {
    return (
      <button
        type="button"
        className="left-panel-collapsed-toggle"
        onClick={onToggleCollapsed}
        title="展开目录"
      >
        目
      </button>
    );
  }

  return (
    <>
      <div className="left-panel-header">
        <h3><span>🧬</span><span>节点树</span></h3>
        <span className="count">{treeNodeCount}</span>
        <button
          type="button"
          className="btn btn-sm tree-collapse-btn"
          onClick={onToggleCollapsed}
          title="收起目录"
        >
          ‹
        </button>
        <button
          type="button"
          className="btn btn-sm tree-tools-btn"
          onClick={() => setShowTreeTools((v) => !v)}
          title="工具"
        >
          ⋯
        </button>
      </div>

      {showTreeTools && (
        <div className="tree-tools-bar">
          <button type="button" className="btn btn-sm" onClick={() => setShowAddRoot(!showAddRoot)}>＋</button>
          <button type="button" className="btn btn-sm" onClick={() => {
            if (window.confirm('将用内置知识库覆盖当前内容，是否继续？')) loadDemoData();
          }}>重置库</button>
          <button type="button" className="btn btn-sm" onClick={handleExport}>导出</button>
          <button type="button" className="btn btn-sm" onClick={() => importInputRef.current?.click()}>导入</button>
          <button type="button" className="btn btn-sm" onClick={() => handleOpenTransferDialog('move', selectedTreeIds)}>移动目录</button>
          <button type="button" className="btn btn-sm" disabled={selectedTreeCount === 0} onClick={() => handleOpenTransferDialog('copy', selectedTreeIds)}>复制目录</button>
          <button type="button" className="btn btn-sm" style={{ color: '#ef4444' }} onClick={() => {
            if (window.confirm('清空全部数据？')) resetAllKnowledge();
          }}>清空</button>
          <input ref={importInputRef} type="file" accept=".json,application/json" hidden
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) handleImportFile(file);
              e.target.value = '';
            }} />
        </div>
      )}

      {selectedTreeCount > 0 && (
        <div className="tree-selection-bar">
          <span className="tree-selection-count">已选 {selectedTreeCount} 个目录</span>
          <button type="button" className="btn btn-sm" onClick={() => handleOpenTransferDialog('move', selectedTreeIds)}>移动</button>
          <button type="button" className="btn btn-sm" onClick={() => handleOpenTransferDialog('copy', selectedTreeIds)}>复制</button>
          <button type="button" className="btn btn-sm tree-selection-danger" onClick={handleDeleteSelected}>删除</button>
          <button type="button" className="btn btn-sm" onClick={clearTreeSelection}>清除</button>
        </div>
      )}

      {showAddRoot && (
        <div style={{ display: 'flex', gap: 4, padding: '4px 8px' }}>
          <input className="input" value={newRootName} onChange={e => setNewRootName(e.target.value)}
            placeholder="新节点名称..." style={{ flex: 1, fontSize: 11 }}
            onKeyDown={e => { if (e.key === 'Enter') submitRootNode(); if (e.key === 'Escape') setShowAddRoot(false); }} />
          <button className="btn btn-primary btn-sm" onClick={submitRootNode}>添加</button>
        </div>
      )}

      <div className="tree-search">
        <div className="tree-search-wrap">
          <span className="tree-search-icon">🔍</span>
          <input className="input" id="tree-search-input" value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="搜索宇宙中的任何知识..." style={{ paddingLeft: 28 }} />
        </div>
      </div>

      <div
        className="tree-container"
        id="tree-container"
        ref={treeContainerRef}
        tabIndex={0}
        aria-label="目录树（↑↓ 移动光标，←→ 展开收起，回车选中）"
        onKeyDown={handleTreeKeyDown}
        onPointerDown={handleTreePointerDown}
      >
        <TreeItem node={filteredTree} level={0}
          selectionStore={selectionStore}
          cursorId={cursorTreeNodeId}
          onRegisterToggle={registerTreeToggle}
          onSelect={handleSelect}
          onToggleSelection={handleToggleTreeSelection}
          searchQuery={debouncedSearch} searchAncestorIds={searchAncestorIds} revealAncestorIds={revealAncestorIds} onAddChild={handleAddChild}
          onAddQuestion={handleAddQuestionToNode}
          onRename={handleRename} onDelete={handleDelete}
          onMove={handleOpenMoveDialog}
          onCopy={handleCopy}
          draggingTreeNodeId={draggingTreeNodeId}
          dropTargetTreeNodeId={dropTargetTreeNodeId}
          isQuestionDragActive={isQuestionDragActive}
          onDragStartNode={handleDragStartNode}
          onDragEndNode={handleDragEndNode}
          onDragOverNode={setDropTargetTreeNodeId}
          onDropNode={handleDropNode} />
      </div>

      {transferDialog && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 11000, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(0,0,0,0.5)' }}
          onClick={() => setTransferDialog(null)}>
          <div style={{
            background: 'var(--bg-card, #141e3a)', border: '1px solid rgba(120,160,255,0.3)', borderRadius: 12,
            padding: 20, width: 520, maxWidth: 'calc(100vw - 32px)', boxShadow: '0 20px 60px rgba(0,0,0,0.5)'
          }} onClick={e => e.stopPropagation()}>
            <h3 style={{ fontSize: 14, fontWeight: 600, color: '#dfe7f5', marginBottom: 12 }}>
              {transferActionLabel}目录
            </h3>
            <div style={{ display: 'grid', gap: 14 }}>
              <div style={{ display: 'grid', gap: 6 }}>
                <label style={{ fontSize: 11, color: '#8a98ba' }}>源目录</label>
                {selectedTransferSources.length > 0 && (
                  <div style={{ display: 'grid', gap: 4, fontSize: 12, color: '#dfe7f5', lineHeight: 1.5 }}>
                    {selectedTransferSources.slice(0, 4).map((option) => (
                      <div key={option.id}>{option.path}</div>
                    ))}
                    {selectedTransferSources.length > 4 && (
                      <div style={{ color: '#8a98ba' }}>还有 {selectedTransferSources.length - 4} 个目录</div>
                    )}
                  </div>
                )}
                <input
                  className="input"
                  value={transferDialog.sourceQuery}
                  onChange={e => setTransferDialog((state) => state ? {
                    ...state,
                    sourceQuery: e.target.value,
                  } : state)}
                  placeholder={`搜索要${transferActionLabel}的目录`}
                  autoFocus={transferSourceIds.length === 0}
                />
                <div style={{ maxHeight: 132, overflow: 'auto', border: '1px solid rgba(120,160,255,0.16)', borderRadius: 8 }}>
                  {transferSourceOptions.length === 0 ? (
                    <div style={{ padding: 10, fontSize: 12, color: '#8a98ba' }}>无匹配目录</div>
                  ) : transferSourceOptions.map((option) => (
                    <button
                      key={option.id}
                      type="button"
                      className={`btn btn-sm${transferSourceIds.includes(option.id) ? ' btn-primary' : ''}`}
                      style={{ width: '100%', justifyContent: 'flex-start', border: 0, borderRadius: 0 }}
                      onClick={() => setTransferDialog((state) => {
                        if (!state) return state;
                        const nextSourceIds = state.sourceIds.includes(option.id)
                          ? state.sourceIds.filter((sourceId) => sourceId !== option.id)
                          : [...state.sourceIds, option.id];
                        return {
                          ...state,
                          sourceIds: normalizeSelectedTreeIds(treeData, nextSourceIds),
                          sourceQuery: option.name,
                          targetId: '',
                        };
                      })}
                    >
                      {option.path}
                    </button>
                  ))}
                </div>
              </div>

              <div style={{ display: 'grid', gap: 6 }}>
                <label style={{ fontSize: 11, color: '#8a98ba' }}>目标父目录</label>
                {selectedTransferTarget && (
                  <div style={{ fontSize: 12, color: '#dfe7f5', lineHeight: 1.5 }}>
                    {selectedTransferTarget.path}
                  </div>
                )}
                <input
                  className="input"
                  value={transferDialog.targetQuery}
                  onChange={e => setTransferDialog((state) => state ? {
                    ...state,
                    targetQuery: e.target.value,
                    targetId: '',
                  } : state)}
                  placeholder="搜索目标父目录"
                  disabled={transferSourceIds.length === 0}
                />
                <div style={{ maxHeight: 160, overflow: 'auto', border: '1px solid rgba(120,160,255,0.16)', borderRadius: 8 }}>
                  {transferSourceIds.length === 0 ? (
                    <div style={{ padding: 10, fontSize: 12, color: '#8a98ba' }}>先选择源目录</div>
                  ) : transferTargetOptions.length === 0 ? (
                    <div style={{ padding: 10, fontSize: 12, color: '#8a98ba' }}>无可用目标</div>
                  ) : transferTargetOptions.map((option) => (
                    <button
                      key={option.id}
                      type="button"
                      className={`btn btn-sm${transferDialog.targetId === option.id ? ' btn-primary' : ''}`}
                      style={{ width: '100%', justifyContent: 'flex-start', border: 0, borderRadius: 0 }}
                      onClick={() => setTransferDialog((state) => state ? {
                        ...state,
                        targetId: option.id,
                        targetQuery: option.name,
                      } : state)}
                    >
                      {option.path}
                    </button>
                  ))}
                </div>
              </div>

              <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                <button className="btn btn-sm" onClick={() => setTransferDialog(null)}>取消</button>
                <button
                  className="btn btn-primary btn-sm"
                  disabled={transferSourceIds.length === 0 || !transferDialog.targetId}
                  onClick={handleConfirmTransfer}
                >
                  确认{transferActionLabel}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Custom Modal */}
      {modal && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 11000, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(0,0,0,0.5)' }}
          onClick={() => { setModal(null); setModalInput(''); }}>
          <div style={{
            background: 'var(--bg-card, #141e3a)', border: '1px solid rgba(120,160,255,0.3)', borderRadius: 12,
            padding: 20, minWidth: 320, maxWidth: 420, boxShadow: '0 20px 60px rgba(0,0,0,0.5)'
          }} onClick={e => e.stopPropagation()}>
            <h3 style={{ fontSize: 14, fontWeight: 600, color: '#dfe7f5', marginBottom: 12 }}>
              {modal.type === 'add' ? `新建子节点 → ${modal.targetName}` : `删除确认`}
            </h3>
            {modal.type === 'add' ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {([
                    ['knowledge', '新建知识'],
                    ['link', '引用已有'],
                  ] as const).map(([kind, label]) => (
                    <button
                      key={kind}
                      type="button"
                      className={`btn btn-sm${addKind === kind ? ' btn-primary' : ''}`}
                      onClick={() => setAddKind(kind)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <input
                  className="input"
                  value={modalInput}
                  onChange={e => setModalInput(e.target.value)}
                  placeholder={addKind === 'link' ? '节点显示名称' : '名称'}
                  autoFocus
                  onKeyDown={e => {
                    if (e.key === 'Enter') confirmModal();
                    if (e.key === 'Escape') { setModal(null); setModalInput(''); }
                  }}
                />
                {addKind === 'link' && (
                  <PoolKnowledgeSelect
                    value={linkKnowledgeId}
                    onChange={(id, label) => {
                      setLinkKnowledgeId(id);
                      setModalInput(label);
                    }}
                  />
                )}
                <p style={{ fontSize: 11, color: '#8a98ba', margin: 0 }}>
                  {addKind === 'knowledge' && '在节点池创建一份知识，并在此路径添加引用。'}
                  {addKind === 'link' && '同一知识可被多条路径引用（多对多）。搜索后点选即可。'}
                </p>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button
                    className="btn btn-primary btn-sm"
                    onClick={confirmModal}
                    disabled={addKind === 'link' && !linkKnowledgeId}
                  >
                    确认
                  </button>
                  <button className="btn btn-sm" onClick={() => { setModal(null); setModalInput(''); }}>取消</button>
                </div>
              </div>
            ) : (<>
              <p style={{ fontSize: 12, color: '#8a98ba', marginBottom: 16 }}>
                确定删除 <strong style={{ color: '#ef4444' }}>{modal.targetName}</strong> 及其所有子节点吗？此操作不可撤销。
              </p>
              <div style={{ display: 'flex', gap: 8 }}>
                <button className="btn btn-sm" style={{ color: '#ef4444', borderColor: '#ef4444' }} onClick={confirmModal}>确认删除</button>
                <button className="btn btn-primary btn-sm" onClick={() => setModal(null)}>取消</button>
              </div>
            </>
            )}
          </div>
        </div>
      )}
    </>
  );
}

/* ---- Helpers ---- */
function findNodeName(root: TreeNode, id: string): string {
  if (root.id === id) return root.name;
  if (root.children) {
    for (const c of root.children) {
      const found = findNodeName(c, id);
      if (found) return found;
    }
  }
  return id;
}

function collectDirectoryOptions(root: TreeNode): TreeDirectoryOption[] {
  const options: TreeDirectoryOption[] = [];
  const walk = (node: TreeNode, trail: string[], depth: number) => {
    const path = [...trail, node.name];
    options.push({
      id: node.id,
      name: node.name,
      path: path.join(' / '),
      depth,
    });
    for (const child of node.children ?? []) walk(child, path, depth + 1);
  };
  walk(root, [], 0);
  return options;
}

function filterDirectoryOptions(
  options: TreeDirectoryOption[],
  query: string,
): TreeDirectoryOption[] {
  const q = query.trim().toLowerCase();
  if (!q) return options;
  return options.filter((option) =>
    option.name.toLowerCase().includes(q) || option.path.toLowerCase().includes(q),
  );
}

function normalizeSelectedTreeIds(root: TreeNode, ids: string[]): string[] {
  const selected = new Set(ids.filter((id) => id !== root.id));
  const normalized: string[] = [];

  const walk = (node: TreeNode, hasSelectedAncestor: boolean) => {
    const isSelected = selected.has(node.id);
    if (isSelected && !hasSelectedAncestor) normalized.push(node.id);
    for (const child of node.children ?? []) walk(child, hasSelectedAncestor || isSelected);
  };

  walk(root, false);
  return normalized;
}

function areSetsEqual(set: ReadonlySet<string>, values: string[]): boolean {
  if (set.size !== values.length) return false;
  return values.every((value) => set.has(value));
}

function isInvalidDirectoryTransferTarget(
  root: TreeNode,
  action: DirectoryTransferAction,
  sourceIds: string[],
  targetId: string,
): boolean {
  const normalizedSourceIds = normalizeSelectedTreeIds(root, sourceIds);
  if (!targetId || normalizedSourceIds.length === 0) return true;

  let hasEffectiveMove = action === 'copy';
  for (const sourceId of normalizedSourceIds) {
    if (sourceId === targetId) return true;
    const source = findTreeNodeById(root, sourceId);
    if (!source) return true;
    if (findTreeNodeById(source, targetId)) return true;

    const currentParent = findTreeParent(root, sourceId);
    if (action === 'move' && currentParent?.id !== targetId) {
      hasEffectiveMove = true;
    }
  }

  return !hasEffectiveMove;
}