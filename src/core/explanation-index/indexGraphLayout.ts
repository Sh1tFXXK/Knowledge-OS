import type { NodeIndexEntry } from '../../types';
import { explicitPagesForTab, type ExplanationIndexNode } from '../../knowledge/explanationIndex.ts';
import { findPage, findTab } from '../../knowledge/explanationTree.ts';
import {
  collectDirectContainmentRelations,
  CONTAINMENT_EDGE_TYPE,
} from '../../knowledge/containment.ts';
import type { TypeRelationGraph } from '../../knowledge/typeRelations.ts';
import {
  PACKAGE_AXIS_HORIZONTAL_GROUP,
  PACKAGE_AXIS_VERTICAL_LABEL,
  isPackageHorizontalAxisGroup,
} from '../../knowledge/packageAxes.ts';
import {
  TypeRelationKind,
  type ExplanationSelectionKind,
  type ExplanationIndexSelection,
  type KnowledgeEdge,
  type KnowledgeNode,
  type NodeExplanation,
} from '../../types.ts';

const ROOT_SELECTION_KIND = 'root' as ExplanationSelectionKind.Root;

const UnifiedIndexNodeKind = {
  Knowledge: 'knowledge',
} as const;

type UnifiedIndexNodeKind = typeof UnifiedIndexNodeKind[keyof typeof UnifiedIndexNodeKind];

export const UnifiedIndexMemberKind = {
  Tab: 'tab',
  Page: 'page',
} as const;

export type UnifiedIndexMemberKind =
  typeof UnifiedIndexMemberKind[keyof typeof UnifiedIndexMemberKind];

export const UnifiedIndexEdgeKind = {
  Projection: 'projection',
  Dependency: 'dependency',
  Association: 'association',
} as const;

export type UnifiedIndexEdgeKind = typeof UnifiedIndexEdgeKind[keyof typeof UnifiedIndexEdgeKind];

interface UnifiedIndexNodePosition {
  x: number;
  y: number;
}

interface UnifiedIndexNodeSize {
  width: number;
  height: number;
}

interface UnifiedIndexMember {
  id: string;
  kind: UnifiedIndexMemberKind;
  label: string;
  tags: readonly string[];
  depth: number;
  selection: ExplanationIndexSelection;
  content?: string;
}

/** 双轴形态里节点扮演的角色：横轴成员（子包）/ 纵轴成员（API 组成）、或本身是原点 */
export const UnifiedIndexAxisBand = {
  Horizontal: 'horizontal',
  Vertical: 'vertical',
  Origin: 'origin',
} as const;

export type UnifiedIndexAxisBand = typeof UnifiedIndexAxisBand[keyof typeof UnifiedIndexAxisBand];

/**
 * 坐标轴引导线的几何（画布绝对坐标）。仅在「包节点双轴形态」下产出：
 * 横轴从包本体右边缘向右延伸，纵轴从包本体下边缘向下延伸。
 */
export interface UnifiedIndexAxisGuide {
  id: string;
  nodeId: string;
  orientation: 'horizontal' | 'vertical';
  label: string;
  /** 分组名（原始标签），供样式变体使用 */
  group: string;
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface UnifiedIndexGraphNode {
  id: string;
  kind: UnifiedIndexNodeKind;
  label: string;
  content: string;
  position: UnifiedIndexNodePosition;
  size: UnifiedIndexNodeSize;
  knowledgeNodeId: string;
  members: readonly UnifiedIndexMember[];
  memberCount: number;
  hiddenMemberCount: number;
  tags: readonly string[];
  rootSelection: ExplanationIndexSelection;
  owner: boolean;
  relationRoot: boolean;
  logicalReference: boolean;
  containedChild: boolean;
  containerHost: boolean;
  collapsed: boolean;
  /** 双轴形态下的角色；普通节点为 null */
  axisBand: UnifiedIndexAxisBand | null;
}

export interface UnifiedIndexGraphEdge {
  id: string;
  sourceId: string;
  targetId: string;
  kind: TypeRelationKind | UnifiedIndexEdgeKind;
}

interface UnifiedIndexContainmentFrame {
  id: string;
  nodeId: string;
  knowledgeNodeId: string;
  left: number;
  top: number;
  width: number;
  height: number;
  depth: number;
}

export interface UnifiedIndexGraphLayout {
  nodes: readonly UnifiedIndexGraphNode[];
  edges: readonly UnifiedIndexGraphEdge[];
  containmentFrames: readonly UnifiedIndexContainmentFrame[];
  axisGuides: readonly UnifiedIndexAxisGuide[];
  width: number;
  height: number;
}

interface BuildUnifiedIndexGraphParams {
  ownerId: string;
  ownerLabel: string;
  index: ExplanationIndexNode;
  relationRootId: string;
  relationRootLabel: string;
  relationGraph: TypeRelationGraph;
  knowledgeEdges: readonly KnowledgeEdge[];
  containmentEdges?: readonly KnowledgeEdge[];
  excludedKnowledgeNodeIds?: ReadonlySet<string>;
  nodePool: Record<string, NodeIndexEntry>;
  collapsedNodeIds?: ReadonlySet<string>;
  targetAspectRatio?: number;
  /**
   * 「知识节点 id → 目录分组标签」。有值时，容器框会按包的双轴形态排布
   * （原点=包本体，横轴=子包，纵轴=其余分组）；缺省则维持原来的马赛克平铺。
   */
  knowledgeGroups?: ReadonlyMap<string, string>;
}

interface KnowledgeDraft {
  id: string;
  depth: number;
  label: string;
  content: string;
  knowledgeNodeId: string;
  members: readonly UnifiedIndexMember[];
  tags: readonly string[];
  rootSelection: ExplanationIndexSelection;
  owner: boolean;
  relationRoot: boolean;
  logicalReference: boolean;
  containedChild: boolean;
  /** 目录分组标签（来自宇宙树挂载点），双轴形态据此分轴 */
  group?: string;
}

interface SizedKnowledgeDraft extends KnowledgeDraft {
  visibleMembers: readonly UnifiedIndexMember[];
  hiddenMemberCount: number;
  collapsed: boolean;
  size: UnifiedIndexNodeSize;
}

const MIN_CLASS_WIDTH = 224;
const HEADER_HEIGHT = 64;
const MEMBER_HEADER_HEIGHT = 25;
const MEMBER_ROW_HEIGHT = 25;
const MEMBER_VERTICAL_PADDING = 8;
// Keep a large knowledge card readable without letting one member list push
// every sibling card below the fold. The header still reports the full count.
const MAX_VISIBLE_MEMBERS = 12;
/**
 * 包含子树画框的深度上限（`collectContainedSubtreeIds` 的 BFS 层数）。
 * 0 = 不限；2 足以覆盖「包 → 类别 → 元素」这类层级，再深的一律留在树上。
 * ⚠️ 这是**性能护栏**，不是数据裁剪：被限掉的节点仍在树里、仍可从宿主展开。
 */
const CONTAINED_SUBTREE_MAX_DEPTH = 2;
/**
 * 小子树（≤ CONTAINED_SUBTREE_SMALL_LIMIT 个节点）允许画到更深。
 * 典型场景：异常体系的类继承树 `异常体系 → BaseException → Exception → 子类`，
 * 固定 2 层会把子类全挡在框外，extends 箭头无处可画，继承关系在索引视图里等于消失。
 * 大子树仍按 2 层护栏走，避免画布被几千个节点撑爆。
 */
const CONTAINED_SUBTREE_SMALL_MAX_DEPTH = 6;
const CONTAINED_SUBTREE_SMALL_LIMIT = 160;
const NODE_GAP = 56;
const LEVEL_GAP = 76;
const OUTER_PADDING = 40;
/** 头部左侧折叠按钮预留 + 右侧操作按钮预留 */
const HEADER_HORIZONTAL_PADDING = 42 + 116;
/** 层内单条视觉行的最大内容宽度，超过则把该层均衡拆成多行 */
const MAX_ROW_WIDTH = 1480;
/** 同一层内相邻视觉行之间的垂直间距（小于层间距 LEVEL_GAP） */
const SUB_ROW_GAP = 44;
const MIN_CANVAS_WIDTH = 660;
const MIN_CANVAS_HEIGHT = 460;
const DEPENDENCY_EDGE_TYPES = new Set(['uses', 'depends-on', 'needs-for']);
const ASSOCIATION_EDGE_TYPES = new Set(['enables', 'leads-to', 'compares', 'relates-to']);
const MATRIX_PAD_X = 28;
const MATRIX_PAD_TOP = 18;
const MATRIX_PAD_BOTTOM = 26;
const MATRIX_CHILD_GAP = 28;
const MIN_MATRIX_INNER_WIDTH = 280;
const MAX_MATRIX_INNER_WIDTH = MAX_ROW_WIDTH;
const MOSAIC_CANVAS_WIDTH = 1480;
const MOSAIC_MIN_HEIGHT = 840;
const MOSAIC_AREA_EXPANSION = 1.35;
const MOSAIC_GROUP_PADDING = 14;
const MOSAIC_CELL_GAP = 12;
const MOSAIC_CONTAINER_HEADER_HEIGHT = 42;
const MIN_MOSAIC_ASPECT_RATIO = 0.35;
const MAX_MOSAIC_ASPECT_RATIO = 2.8;
const DEFAULT_MOSAIC_ASPECT_RATIO = MOSAIC_CANVAS_WIDTH / MOSAIC_MIN_HEIGHT;

/* ── 包节点双轴形态 ──
   容器框不再只是把成员平铺成马赛克，而是以包本体为原点画直角坐标系：
   横轴（`子包`）与包本体同一条水平线向右延伸，纵轴（`API 组成` 等）沿下方堆叠。 */
/** 原点框（包本体）的宽度区间——太窄放不下包名，太宽把横轴挤出画面 */
const AXIS_ORIGIN_MIN_WIDTH = 176;
const AXIS_ORIGIN_MAX_WIDTH = 340;
/** 原点右边缘 → 横轴第一个成员（中间要容下轴标签） */
const AXIS_H_GAP = 64;
/** 横轴带底边 → 纵轴区顶边 */
const AXIS_BAND_GAP = 24;
/** 纵轴竖线与轴标签占用的左侧通道宽度 */
const AXIS_RAIL_WIDTH = 40;
/** 竖线距通道左边缘的留白 */
const AXIS_RAIL_LINE_INSET = 10;
/* 双轴形态的最小可用空间：容得下 原点 + 横轴标签通道 + 一张最小宽度的成员卡，
   纵轴区至少还能摆下两张卡。放不下就退回马赛克平铺——小容器里硬画坐标轴
   只能画出一根挤扁的线，不如不画。 */
const AXIS_MIN_INNER_WIDTH = AXIS_ORIGIN_MIN_WIDTH + AXIS_H_GAP + MIN_CLASS_WIDTH;
const AXIS_MIN_INNER_HEIGHT = HEADER_HEIGHT + AXIS_BAND_GAP + HEADER_HEIGHT * 2;

interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface ContainmentPlacement {
  frame: Rect;
  placements: Map<string, Rect>;
}

interface PackedContainmentChild {
  child: ContainmentPlacement;
  left: number;
  top: number;
}

interface MosaicTreeNode {
  draft: SizedKnowledgeDraft;
  children: MosaicTreeNode[];
  ownWeight: number;
  weight: number;
}

interface WeightedMosaicItem<T> {
  value: T;
  weight: number;
}

function insetRect(rect: Rect, amount: number): Rect {
  const safeX = Math.min(amount, rect.width / 4);
  const safeY = Math.min(amount, rect.height / 4);
  return {
    left: rect.left + safeX,
    top: rect.top + safeY,
    width: Math.max(1, rect.width - safeX * 2),
    height: Math.max(1, rect.height - safeY * 2),
  };
}

function mosaicCanvasSize(
  totalWeight: number,
  targetAspectRatio: number | undefined,
): UnifiedIndexNodeSize {
  const requestedAspectRatio = Number.isFinite(targetAspectRatio)
    ? targetAspectRatio as number
    : DEFAULT_MOSAIC_ASPECT_RATIO;
  const aspectRatio = Math.min(
    MAX_MOSAIC_ASPECT_RATIO,
    Math.max(MIN_MOSAIC_ASPECT_RATIO, requestedAspectRatio),
  );
  const area = Math.max(
    MOSAIC_CANVAS_WIDTH * MOSAIC_MIN_HEIGHT,
    totalWeight * MOSAIC_AREA_EXPANSION,
  );
  let width = Math.sqrt(area * aspectRatio);
  let height = area / width;

  if (width < MIN_CANVAS_WIDTH) {
    width = MIN_CANVAS_WIDTH;
    height = Math.max(MIN_CANVAS_HEIGHT, area / width);
  }
  if (height < MIN_CANVAS_HEIGHT) {
    height = MIN_CANVAS_HEIGHT;
    width = Math.max(MIN_CANVAS_WIDTH, area / height);
  }

  return {
    width: Math.ceil(width),
    height: Math.ceil(height),
  };
}

function splitWeightedMosaic<T>(
  items: readonly WeightedMosaicItem<T>[],
  rect: Rect,
  onPlace: (item: T, rect: Rect) => void,
  axis: 'x' | 'y' = rect.width >= rect.height ? 'x' : 'y',
): void {
  if (items.length === 0) return;
  if (items.length === 1) {
    onPlace(items[0].value, rect);
    return;
  }

  const totalWeight = items.reduce((sum, item) => sum + item.weight, 0);
  let leftWeight = 0;
  let splitIndex = 1;
  let bestDifference = Number.POSITIVE_INFINITY;
  for (let index = 1; index < items.length; index += 1) {
    leftWeight += items[index - 1].weight;
    const difference = Math.abs(totalWeight / 2 - leftWeight);
    if (difference < bestDifference) {
      bestDifference = difference;
      splitIndex = index;
    }
  }

  const leftItems = items.slice(0, splitIndex);
  const rightItems = items.slice(splitIndex);
  const resolvedLeftWeight = leftItems.reduce((sum, item) => sum + item.weight, 0);
  const ratio = totalWeight > 0 ? resolvedLeftWeight / totalWeight : 0.5;

  if (axis === 'x') {
    const leftWidth = rect.width * ratio;
    splitWeightedMosaic(leftItems, { ...rect, width: leftWidth }, onPlace, 'y');
    splitWeightedMosaic(rightItems, {
      left: rect.left + leftWidth,
      top: rect.top,
      width: rect.width - leftWidth,
      height: rect.height,
    }, onPlace, 'y');
    return;
  }

  const topHeight = rect.height * ratio;
  splitWeightedMosaic(leftItems, { ...rect, height: topHeight }, onPlace, 'x');
  splitWeightedMosaic(rightItems, {
    left: rect.left,
    top: rect.top + topHeight,
    width: rect.width,
    height: rect.height - topHeight,
  }, onPlace, 'x');
}

function buildMosaicTree(
  graphId: string,
  sizedById: ReadonlyMap<string, SizedKnowledgeDraft>,
  childrenByGraphId: ReadonlyMap<string, readonly string[]>,
  path = new Set<string>(),
  assignedGraphIds = new Set<string>(),
): MosaicTreeNode | null {
  const draft = sizedById.get(graphId);
  if (!draft || path.has(graphId) || assignedGraphIds.has(graphId)) return null;

  assignedGraphIds.add(graphId);
  const nextPath = new Set(path);
  nextPath.add(graphId);
  const children = (childrenByGraphId.get(graphId) ?? [])
    .map((childId) => buildMosaicTree(
      childId,
      sizedById,
      childrenByGraphId,
      nextPath,
      assignedGraphIds,
    ))
    .filter((child): child is MosaicTreeNode => !!child);
  const ownWeight = Math.max(
    MIN_CLASS_WIDTH * HEADER_HEIGHT,
    draft.size.width * draft.size.height,
  );
  return {
    draft,
    children,
    ownWeight,
    weight: ownWeight + children.reduce((sum, child) => sum + child.weight, 0),
  };
}

/** 马赛克布局过程中需要连带给出的产物 */
interface MosaicLayoutContext {
  nodeRects: Map<string, Rect>;
  frames: UnifiedIndexContainmentFrame[];
  axisGuides: UnifiedIndexAxisGuide[];
  axisBands: Map<string, UnifiedIndexAxisBand>;
  containerNodeIds: Set<string>;
}

/**
 * 双轴形态：以包本体为原点，`子包` 沿横轴排开（与原点同一条水平线），
 * 其余分组（`API 组成` 等）沿纵轴在下方堆叠。轴用引导线 + 轴标签画出，
 * 让「哪些成员属于哪条轴」不用靠猜。
 */
function layoutAxisContainer(
  tree: MosaicTreeNode,
  rect: Rect,
  context: MosaicLayoutContext,
  depth: number,
  horizontal: readonly MosaicTreeNode[],
  vertical: readonly MosaicTreeNode[],
): void {
  const { nodeRects, frames, axisGuides, axisBands, containerNodeIds } = context;
  const frameRect = insetRect(rect, MOSAIC_CELL_GAP / 2);
  containerNodeIds.add(tree.draft.id);
  axisBands.set(tree.draft.id, UnifiedIndexAxisBand.Origin);
  frames.push({
    id: `containment:${tree.draft.id}`,
    nodeId: tree.draft.id,
    knowledgeNodeId: tree.draft.knowledgeNodeId,
    left: frameRect.left,
    top: frameRect.top,
    width: frameRect.width,
    height: frameRect.height,
    depth,
  });

  const inner = insetRect(frameRect, MOSAIC_GROUP_PADDING);
  const innerRight = inner.left + inner.width;
  const innerBottom = inner.top + inner.height;
  const railWidth = Math.min(AXIS_RAIL_WIDTH, Math.max(10, Math.round(inner.width * 0.06)));

  // 横轴带的高度：容得下最高的横轴成员，同时不超过容器的一半，避免把纵轴区压扁
  const bandHeight = Math.min(
    Math.max(HEADER_HEIGHT, ...horizontal.map((child) => child.draft.size.height)),
    Math.max(HEADER_HEIGHT, Math.round(inner.height * 0.42)),
  );

  // 原点：包本体按自然宽度收窄（原来撑满整宽，横轴就没有起点可挂）。
  // 上限还要给横轴首卡留出最小宽度，否则横轴成员会被挤到纵轴区去。
  const originCap = Math.max(
    AXIS_ORIGIN_MIN_WIDTH,
    Math.min(
      AXIS_ORIGIN_MAX_WIDTH,
      inner.width - railWidth - AXIS_H_GAP - MIN_CLASS_WIDTH,
    ),
  );
  const originWidth = Math.min(
    Math.max(AXIS_ORIGIN_MIN_WIDTH, Math.round(tree.draft.size.width)),
    originCap,
  );
  nodeRects.set(tree.draft.id, {
    left: inner.left,
    top: inner.top,
    width: originWidth,
    height: bandHeight,
  });

  // 横轴成员：从原点右边缘起，沿同一条水平线向右排；自然宽度按可用空间等比缩放
  const bandLeft = inner.left + originWidth + AXIS_H_GAP;
  const horizontalGap = MOSAIC_CELL_GAP;
  const naturalWidths = horizontal.map(
    (child) => Math.max(MIN_CLASS_WIDTH, Math.round(child.draft.size.width)),
  );
  const naturalTotal = naturalWidths.reduce((sum, width) => sum + width, 0)
    + horizontalGap * Math.max(0, horizontal.length - 1);
  const usableWidth = innerRight - bandLeft;
  const scale = naturalTotal > 0 ? Math.min(1, usableWidth / naturalTotal) : 1;
  const overflow: MosaicTreeNode[] = [];
  let cursor = bandLeft;
  horizontal.forEach((child, index) => {
    const width = Math.min(Math.max(MIN_CLASS_WIDTH, Math.round(naturalWidths[index] * scale)), 480);
    if (innerRight - cursor < MIN_CLASS_WIDTH) {
      overflow.push(child);
      return;
    }
    const fittedWidth = Math.min(width, innerRight - cursor);
    layoutMosaicTree(
      child,
      { left: cursor, top: inner.top, width: fittedWidth, height: bandHeight },
      context,
      depth + 1,
    );
    axisBands.set(child.draft.id, UnifiedIndexAxisBand.Horizontal);
    cursor += fittedWidth + horizontalGap;
  });

  // 横轴引导线：原点右边缘 → 横轴第一个成员（线止于成员左边缘，不压到卡片上）
  axisGuides.push({
    id: `axis:${tree.draft.id}:h`,
    nodeId: tree.draft.id,
    orientation: 'horizontal',
    label: PACKAGE_AXIS_HORIZONTAL_GROUP,
    group: PACKAGE_AXIS_HORIZONTAL_GROUP,
    left: inner.left + originWidth,
    top: inner.top + Math.round(bandHeight / 2),
    width: AXIS_H_GAP,
    height: 1,
  });

  // 纵轴区：竖线左侧留出通道，成员在通道右侧堆叠
  const bodyLeft = inner.left + railWidth;
  const bodyTop = inner.top + bandHeight + AXIS_BAND_GAP;
  const bodyRect: Rect = {
    left: bodyLeft,
    top: bodyTop,
    width: Math.max(1, innerRight - bodyLeft),
    height: Math.max(1, innerBottom - bodyTop),
  };
  const verticalLabel = vertical.find((child) => child.draft.group)?.draft.group
    ?? PACKAGE_AXIS_VERTICAL_LABEL;
  axisGuides.push({
    id: `axis:${tree.draft.id}:v`,
    nodeId: tree.draft.id,
    orientation: 'vertical',
    label: verticalLabel,
    group: verticalLabel,
    left: inner.left + Math.min(AXIS_RAIL_LINE_INSET, Math.max(0, railWidth - 6)),
    top: inner.top + bandHeight,
    width: 1,
    height: Math.max(1, innerBottom - (inner.top + bandHeight)),
  });

  const bodyChildren: MosaicTreeNode[] = [...vertical, ...overflow];
  if (bodyChildren.length === 0) return;
  const items: WeightedMosaicItem<MosaicTreeNode>[] = bodyChildren.map((child) => ({
    value: child,
    weight: child.weight,
  }));
  items.sort((left, right) => right.weight - left.weight);
  splitWeightedMosaic(items, bodyRect, (child, itemRect) => {
    layoutMosaicTree(child, itemRect, context, depth + 1);
    axisBands.set(child.draft.id, UnifiedIndexAxisBand.Vertical);
  });
}

/**
 * 单个容器框的成员排布。默认走马赛克平铺；当子成员带上了目录分组标签、
 * 且同时存在横轴（子包）与纵轴（其余）两组时，改走双轴形态。
 */
function layoutMosaicTree(
  tree: MosaicTreeNode,
  rect: Rect,
  context: MosaicLayoutContext,
  depth: number,
): void {
  if (tree.children.length === 0) {
    context.nodeRects.set(tree.draft.id, insetRect(rect, MOSAIC_CELL_GAP / 2));
    return;
  }

  const horizontal = tree.children.filter((child) => isPackageHorizontalAxisGroup(child.draft.group));
  const vertical = tree.children.filter((child) => !isPackageHorizontalAxisGroup(child.draft.group));
  if (horizontal.length > 0 && vertical.length > 0) {
    const axisInner = insetRect(insetRect(rect, MOSAIC_CELL_GAP / 2), MOSAIC_GROUP_PADDING);
    if (axisInner.width >= AXIS_MIN_INNER_WIDTH && axisInner.height >= AXIS_MIN_INNER_HEIGHT) {
      layoutAxisContainer(tree, rect, context, depth, horizontal, vertical);
      return;
    }
  }

  const { nodeRects, frames, containerNodeIds } = context;
  const frameRect = insetRect(rect, MOSAIC_CELL_GAP / 2);
  containerNodeIds.add(tree.draft.id);
  frames.push({
    id: `containment:${tree.draft.id}`,
    nodeId: tree.draft.id,
    knowledgeNodeId: tree.draft.knowledgeNodeId,
    left: frameRect.left,
    top: frameRect.top,
    width: frameRect.width,
    height: frameRect.height,
    depth,
  });
  const innerRect = insetRect(frameRect, MOSAIC_GROUP_PADDING);
  const headerHeight = Math.min(
    MOSAIC_CONTAINER_HEADER_HEIGHT,
    Math.max(1, innerRect.height - 1),
  );
  const headerGap = Math.min(
    MOSAIC_CELL_GAP,
    Math.max(0, innerRect.height - headerHeight - 1),
  );
  nodeRects.set(tree.draft.id, {
    left: innerRect.left,
    top: innerRect.top,
    width: innerRect.width,
    height: headerHeight,
  });
  const childrenRect = {
    left: innerRect.left,
    top: innerRect.top + headerHeight + headerGap,
    width: innerRect.width,
    height: Math.max(1, innerRect.height - headerHeight - headerGap),
  };
  const items: WeightedMosaicItem<MosaicTreeNode>[] = tree.children.map((child) => ({
    value: child,
    weight: child.weight,
  }));
  items.sort((left, right) => right.weight - left.weight);
  splitWeightedMosaic(items, childrenRect, (child, itemRect) => {
    layoutMosaicTree(child, itemRect, context, depth + 1);
  });
}

function containmentTargetInnerWidth(children: readonly ContainmentPlacement[]): number {
  if (children.length === 0) return MIN_MATRIX_INNER_WIDTH;

  const widths = children.map((child) => child.frame.width).sort((left, right) => left - right);
  const medianWidth = widths[Math.floor(widths.length / 2)] ?? MIN_CLASS_WIDTH;
  const widestWidth = widths[widths.length - 1] ?? MIN_CLASS_WIDTH;
  const desiredColumns = Math.max(1, Math.ceil(Math.sqrt(children.length)));
  const desiredWidth = desiredColumns * medianWidth
    + MATRIX_CHILD_GAP * Math.max(0, desiredColumns - 1);
  const heterogeneousWidth = widestWidth + medianWidth + MATRIX_CHILD_GAP;
  const cappedWidth = Math.min(
    MAX_MATRIX_INNER_WIDTH,
    Math.max(MIN_MATRIX_INNER_WIDTH, desiredWidth, heterogeneousWidth),
  );
  return Math.max(widestWidth, cappedWidth);
}

function containmentRectsOverlap(
  left: PackedContainmentChild,
  right: PackedContainmentChild,
): boolean {
  return !(
    left.left + left.child.frame.width + MATRIX_CHILD_GAP <= right.left
    || right.left + right.child.frame.width + MATRIX_CHILD_GAP <= left.left
    || left.top + left.child.frame.height + MATRIX_CHILD_GAP <= right.top
    || right.top + right.child.frame.height + MATRIX_CHILD_GAP <= left.top
  );
}

/**
 * Bottom-left rectangle packing for containment subtrees. Unlike shelf rows,
 * this lets later small boxes occupy the space below a short sibling while a
 * taller subtree continues beside them.
 */
function packContainmentChildren(
  children: readonly ContainmentPlacement[],
  targetWidth: number,
  occupied: readonly PackedContainmentChild[] = [],
): PackedContainmentChild[] {
  const packed: PackedContainmentChild[] = [...occupied];
  const reservedCount = packed.length;

  for (const child of children) {
    const candidateLefts = new Set<number>([0]);
    const candidateTops = new Set<number>([0]);
    for (const placed of packed) {
      candidateLefts.add(placed.left);
      candidateLefts.add(placed.left + placed.child.frame.width + MATRIX_CHILD_GAP);
      candidateTops.add(placed.top);
      candidateTops.add(placed.top + placed.child.frame.height + MATRIX_CHILD_GAP);
    }

    const candidates = [...candidateTops]
      .flatMap((top) => [...candidateLefts].map((left) => ({ left, top })))
      .filter(({ left }) => left + child.frame.width <= targetWidth + 0.5)
      .sort((left, right) => left.top - right.top || left.left - right.left);

    const position = candidates.find(({ left, top }) => {
      const candidate = { child, left, top };
      return packed.every((placed) => !containmentRectsOverlap(candidate, placed));
    }) ?? {
      left: 0,
      top: packed.reduce(
        (bottom, placed) => Math.max(
          bottom,
          placed.top + placed.child.frame.height + MATRIX_CHILD_GAP,
        ),
        0,
      ),
    };

    packed.push({ child, ...position });
  }

  return packed.slice(reservedCount);
}

function estimatedTextWidth(text: string): number {
  let width = 0;
  for (const character of Array.from(text.trim())) {
    if (/\s/.test(character)) width += 4;
    else if (/[\u2e80-\u9fff\uf900-\ufaff\u3040-\u30ff\uac00-\ud7af]/.test(character)) {
      width += 12;
    } else if (/[A-Z0-9]/.test(character)) width += 7.6;
    else width += 6.7;
  }
  return width;
}

function memberKindFor(node: ExplanationIndexNode): UnifiedIndexMemberKind {
  return 'pageId' in node.selection && node.selection.pageId !== null
    ? UnifiedIndexMemberKind.Page
    : UnifiedIndexMemberKind.Tab;
}

function tagsForSelection(
  explanation: NodeExplanation | undefined,
  selection: ExplanationIndexSelection,
): readonly string[] {
  if (!explanation || !('tabId' in selection)) return [];
  const tab = findTab(explanation.tabs, selection.tabId);
  if (!tab) return [];
  if (selection.pageId === null) return tab.tags ?? [];
  return findPage(explicitPagesForTab(explanation, tab), selection.pageId)?.tags ?? [];
}

function collectIndexMembers(
  index: ExplanationIndexNode,
  explanation?: NodeExplanation,
): UnifiedIndexMember[] {
  const members: UnifiedIndexMember[] = [];
  const visit = (nodes: readonly ExplanationIndexNode[], depth: number) => {
    for (const node of nodes) {
      const isDefinitionMember =
        node.label.trim() === '定义' ||
        ('tabId' in node.selection && node.selection.tabId === 'def');
      if (!isDefinitionMember) {
        members.push({
          id: node.id,
          kind: memberKindFor(node),
          label: node.label || '未命名',
          content: node.content ?? '',
          tags: tagsForSelection(explanation, node.selection),
          depth,
          selection: node.selection,
        });
      }
      visit(node.children, depth + 1);
    }
  };
  visit(index.children, 0);
  return members;
}

/**
 * 宿主框下要画出框的包含子树节点。
 *
 * ★★ 两个必须守住的性质：
 *
 * 1) **邻接表，不是逐节点全量扫边。** 早前实现对每个 BFS 节点调一次
 *    `collectDirectContainmentRelations(edges, current)`，而那个函数是
 *    `edges.flatMap(...)` —— 每调一次就把**全量 4,306 条边**过一遍，
 *    复杂度变成 O(可达节点数 × 边数) 且每次都分配一批 `{ edge }` 包装对象。
 *    全库 623 个 owner 各跑一次 ≈ 88.8 万次边检查 / 4.6 秒。
 *    改成先建 `source → targets` 邻接表，BFS 只走邻接：实测提速 22×，结果逐条一致。
 *
 * 2) **深度有上限。** 顶层子树（`demo_cs` 计算机科学）独占全树 18,283 节点中的
 *    18,262 个 —— 选中它时包含子树是 18,182 个节点。不设限时，一次点选会把
 *    94% 的全库灌进索引图跑布局与三套边路由，实测主线程堵死 3.5 秒。
 *    深层节点默认不生成框（仍挂在树里，可从宿主逐层展开）。
 */
function collectContainedSubtreeIds(
  ownerId: string,
  knowledgeEdges: readonly KnowledgeEdge[],
  maxDepth = CONTAINED_SUBTREE_MAX_DEPTH,
): readonly string[] {
  const childrenBySource = new Map<string, string[]>();
  for (const edge of knowledgeEdges) {
    if (edge.type !== CONTAINMENT_EDGE_TYPE) continue;
    const targets = childrenBySource.get(edge.source);
    if (targets) targets.push(edge.target);
    else childrenBySource.set(edge.source, [edge.target]);
  }
  if (childrenBySource.size === 0) return [];

  // 先量一下子树规模（到上限就停），再决定画到几层：
  // 小子树（异常体系这类继承树）画深，大子树维持 2 层护栏。
  const subtreeSize = countContainedSubtree(ownerId, childrenBySource, CONTAINED_SUBTREE_SMALL_LIMIT + 1);
  const effectiveMaxDepth = subtreeSize <= CONTAINED_SUBTREE_SMALL_LIMIT
    ? Math.max(maxDepth, CONTAINED_SUBTREE_SMALL_MAX_DEPTH)
    : maxDepth;

  const seen = new Set<string>([ownerId]);
  const result: string[] = [];
  // 用游标推进代替 queue.shift()：shift() 在长队列上是 O(n)，18k 节点会退化成 O(n²)。
  let frontier: string[] = [ownerId];
  let depth = 0;
  while (frontier.length > 0 && depth < effectiveMaxDepth) {
    const next: string[] = [];
    for (const current of frontier) {
      for (const target of childrenBySource.get(current) ?? []) {
        if (seen.has(target)) continue;
        seen.add(target);
        result.push(target);
        next.push(target);
      }
    }
    frontier = next;
    depth += 1;
  }
  return result;
}

/** 数包含子树的节点数（到 limit 即停，避免为判规模遍历整棵大树） */
function countContainedSubtree(
  ownerId: string,
  childrenBySource: Map<string, string[]>,
  limit: number,
): number {
  const seen = new Set<string>([ownerId]);
  let frontier: string[] = [ownerId];
  let count = 0;
  while (frontier.length > 0 && count < limit) {
    const next: string[] = [];
    for (const current of frontier) {
      for (const target of childrenBySource.get(current) ?? []) {
        if (seen.has(target)) continue;
        seen.add(target);
        count += 1;
        if (count >= limit) return count;
        next.push(target);
      }
    }
    frontier = next;
  }
  return count;
}

function containmentChildrenByGraphId(
  drafts: readonly KnowledgeDraft[],
  knowledgeEdges: readonly KnowledgeEdge[],
): Map<string, string[]> {
  const graphIdByKnowledgeId = new Map(
    drafts.map((draft) => [draft.knowledgeNodeId, draft.id]),
  );
  const children = new Map<string, string[]>();
  for (const edge of knowledgeEdges) {
    if (edge.type !== CONTAINMENT_EDGE_TYPE) continue;
    const sourceId = graphIdByKnowledgeId.get(edge.source);
    const targetId = graphIdByKnowledgeId.get(edge.target);
    if (!sourceId || !targetId || sourceId === targetId) continue;
    const list = children.get(sourceId) ?? [];
    list.push(targetId);
    children.set(sourceId, list);
  }
  return children;
}

function layoutContainmentNode(
  graphId: string,
  sizedById: Map<string, SizedKnowledgeDraft>,
  childrenByGraphId: Map<string, string[]>,
  visited = new Set<string>(),
): ContainmentPlacement {
  const draft = sizedById.get(graphId);
  const placements = new Map<string, Rect>();
  if (!draft || visited.has(graphId)) {
    return { frame: { left: 0, top: 0, width: 0, height: 0 }, placements };
  }

  const childIds = childrenByGraphId.get(graphId) ?? [];
  if (childIds.length === 0) {
    const frame = {
      left: 0,
      top: 0,
      width: draft.size.width,
      height: draft.size.height,
    };
    placements.set(graphId, frame);
    return { frame, placements };
  }

  const nextVisited = new Set(visited);
  nextVisited.add(graphId);
  const innerLeft = MATRIX_PAD_X;
  const children = childIds.map(
    (childId) => layoutContainmentNode(childId, sizedById, childrenByGraphId, nextVisited),
  );
  const targetInnerWidth = containmentTargetInnerWidth(children);
  const frameWidth = Math.max(
    draft.size.width + MATRIX_PAD_X * 2,
    targetInnerWidth + MATRIX_PAD_X * 2,
  );
  const nodeLeft = MATRIX_PAD_X;
  const nodeTop = MATRIX_PAD_TOP;
  placements.set(graphId, {
    left: nodeLeft,
    top: nodeTop,
    width: draft.size.width,
    height: draft.size.height,
  });
  const reservedParent: PackedContainmentChild = {
    child: {
      frame: { left: 0, top: 0, width: draft.size.width, height: draft.size.height },
      placements: new Map(),
    },
    left: 0,
    top: 0,
  };
  const packedChildren = packContainmentChildren(children, targetInnerWidth, [reservedParent]);
  let contentRight = innerLeft;
  let contentBottom = nodeTop + draft.size.height;

  for (const { child, left, top } of packedChildren) {
    const childLeft = innerLeft + left;
    const childTop = nodeTop + top;
    for (const [id, rect] of child.placements) {
      placements.set(id, {
        left: rect.left + childLeft,
        top: rect.top + childTop,
        width: rect.width,
        height: rect.height,
      });
    }
    contentRight = Math.max(contentRight, childLeft + child.frame.width);
    contentBottom = Math.max(contentBottom, childTop + child.frame.height);
  }

  const width = Math.max(frameWidth, contentRight + MATRIX_PAD_X);
  const frame = {
    left: 0,
    top: 0,
    width,
    height: contentBottom + MATRIX_PAD_BOTTOM,
  };
  return { frame, placements };
}

function typeRelationKindFor(edge: KnowledgeEdge): TypeRelationKind | null {
  switch (edge.type) {
    case TypeRelationKind.Implements:
      return TypeRelationKind.Implements;
    case TypeRelationKind.Extends:
      return TypeRelationKind.Extends;
    default:
      return null;
  }
}

function collectTypeEdgesForNodes(
  nodeIds: ReadonlySet<string>,
  knowledgeEdges: readonly KnowledgeEdge[],
): UnifiedIndexGraphEdge[] {
  const edges: UnifiedIndexGraphEdge[] = [];
  const edgeIds = new Set<string>();
  for (const edge of knowledgeEdges) {
    const kind = typeRelationKindFor(edge);
    if (!kind) continue;
    if (!nodeIds.has(edge.source) || !nodeIds.has(edge.target)) continue;
    if (edgeIds.has(edge.id)) continue;
    edgeIds.add(edge.id);
    edges.push({
      id: edge.id,
      sourceId: edge.source,
      targetId: edge.target,
      kind,
    });
  }
  return edges;
}

function logicalRelationKind(edge: KnowledgeEdge): UnifiedIndexEdgeKind | null {
  if (DEPENDENCY_EDGE_TYPES.has(edge.type)) return UnifiedIndexEdgeKind.Dependency;
  if (ASSOCIATION_EDGE_TYPES.has(edge.type)) return UnifiedIndexEdgeKind.Association;
  return null;
}

function graphIdForKnowledge(nodeId: string, ownerId: string, splitRoots: boolean): string {
  if (splitRoots && nodeId === ownerId) return `knowledge:${nodeId}:owner`;
  return `knowledge:${nodeId}`;
}

function definitionForKnowledge(node?: NodeIndexEntry): string {
  const root = String(node?.card?.rootContent ?? '').trim();
  if (root) return root;
  const definition = node?.card?.tabs?.find((tab) => tab.id === 'def')?.content;
  if (String(definition ?? '').trim()) return String(definition);
  return String(node?.card?.tabs?.find((tab) => String(tab.content ?? '').trim())?.content ?? '');
}

function draftForKnowledge(
  nodeId: string,
  depth: number,
  ownerId: string,
  ownerLabel: string,
  ownerIndex: ExplanationIndexNode,
  relationRootId: string,
  relationRootLabel: string,
  nodePool: Record<string, NodeIndexEntry>,
  splitRoots: boolean,
  logicalReference = false,
  containedChild = false,
): KnowledgeDraft {
  const knowledgeNode = nodePool[nodeId];
  const isOwner = nodeId === ownerId;
  return {
    id: graphIdForKnowledge(nodeId, ownerId, splitRoots),
    depth,
    label: isOwner
      ? ownerLabel
      : nodeId === relationRootId
        ? relationRootLabel
        : knowledgeNode?.label ?? nodeId,
     content: isOwner ? ownerIndex.content ?? '' : definitionForKnowledge(knowledgeNode),
    knowledgeNodeId: nodeId,
    members: isOwner ? collectIndexMembers(ownerIndex, knowledgeNode?.card) : [],
    tags: knowledgeNode?.tags ?? [],
    rootSelection: isOwner
      ? ownerIndex.selection
      : { kind: ROOT_SELECTION_KIND, nodeId },
    owner: isOwner,
    relationRoot: nodeId === relationRootId,
    logicalReference,
    containedChild,
  };
}

function sizeDraft(
  draft: KnowledgeDraft,
  collapsedNodeIds: ReadonlySet<string>,
): SizedKnowledgeDraft {
  const collapsed = collapsedNodeIds.has(draft.id);
  const visibleMembers = collapsed ? [] : draft.members.slice(0, MAX_VISIBLE_MEMBERS);
  const hiddenMemberCount = collapsed
    ? 0
    : Math.max(0, draft.members.length - visibleMembers.length);
  const widestMember = visibleMembers.reduce(
    (width, member) => Math.max(width, estimatedTextWidth(member.label) + member.depth * 14),
    0,
  );
  const width = Math.max(
    MIN_CLASS_WIDTH,
    Math.ceil(Math.max(
      estimatedTextWidth(draft.label) + HEADER_HORIZONTAL_PADDING,
      estimatedTextWidth(draft.tags.slice(0, 3).join('  ')) + 52,
      widestMember + 160,
    )),
  );
  const visibleRowCount = visibleMembers.length + (hiddenMemberCount > 0 ? 1 : 0);
  const memberHeight = collapsed || draft.members.length === 0
    ? 0
    : MEMBER_HEADER_HEIGHT + visibleRowCount * MEMBER_ROW_HEIGHT + MEMBER_VERTICAL_PADDING;
  return {
    ...draft,
    visibleMembers,
    hiddenMemberCount,
    collapsed,
    size: { width, height: HEADER_HEIGHT + memberHeight },
  };
}

/**
 * IDEA 类图风格：基于连接关系对每层节点做 barycenter 启发式排序，
 * 迭代双向 sweep 以减少跨层边的交叉数量。
 * 保留 owner 优先、logicalReference 靠后的分组约束。
 */
function minimizeLayerCrossings(
  layers: Map<number, SizedKnowledgeDraft[]>,
  edges: readonly UnifiedIndexGraphEdge[],
): void {
  const adjacency = new Map<string, Set<string>>();
  for (const edge of edges) {
    let sourceSet = adjacency.get(edge.sourceId);
    if (!sourceSet) {
      sourceSet = new Set();
      adjacency.set(edge.sourceId, sourceSet);
    }
    sourceSet.add(edge.targetId);
    let targetSet = adjacency.get(edge.targetId);
    if (!targetSet) {
      targetSet = new Set();
      adjacency.set(edge.targetId, targetSet);
    }
    targetSet.add(edge.sourceId);
  }

  const groupRank = (draft: SizedKnowledgeDraft): number => {
    if (draft.owner) return 0;
    if (draft.logicalReference) return 2;
    return 1;
  };

  const indexOfLayer = (layer: readonly SizedKnowledgeDraft[]) => (
    new Map(layer.map((draft, index) => [draft.id, index]))
  );

  const sortByBarycenter = (
    layer: SizedKnowledgeDraft[],
    refIndex: Map<string, number>,
  ) => {
    const barycenter = new Map<string, number>();
    layer.forEach((draft, index) => {
      const neighbors = adjacency.get(draft.id);
      if (!neighbors) {
        barycenter.set(draft.id, index);
        return;
      }
      let sum = 0;
      let count = 0;
      for (const neighborId of neighbors) {
        const position = refIndex.get(neighborId);
        if (position === undefined) continue;
        sum += position;
        count += 1;
      }
      barycenter.set(draft.id, count > 0 ? sum / count : index);
    });
    layer.sort((left, right) => {
      const groupDiff = groupRank(left) - groupRank(right);
      if (groupDiff !== 0) return groupDiff;
      const baryDiff = (barycenter.get(left.id) ?? 0) - (barycenter.get(right.id) ?? 0);
      if (baryDiff !== 0) return baryDiff;
      return left.label.localeCompare(right.label, 'zh-CN');
    });
  };

  const sortedDepths = [...layers.keys()].sort((left, right) => right - left);
  for (let iteration = 0; iteration < 6; iteration += 1) {
    for (let k = 1; k < sortedDepths.length; k += 1) {
      const refLayer = layers.get(sortedDepths[k - 1]);
      const layer = layers.get(sortedDepths[k]);
      if (!refLayer || !layer) continue;
      sortByBarycenter(layer, indexOfLayer(refLayer));
    }
    for (let k = sortedDepths.length - 2; k >= 0; k -= 1) {
      const refLayer = layers.get(sortedDepths[k + 1]);
      const layer = layers.get(sortedDepths[k]);
      if (!refLayer || !layer) continue;
      sortByBarycenter(layer, indexOfLayer(refLayer));
    }
  }
}

/**
 * 把一层的节点按当前顺序（barycenter 排序后）均衡拆成多条视觉行：
 * - 总宽不超过 MAX_ROW_WIDTH 时保持单行；
 * - 超宽时行数 = ceil(总宽 / MAX_ROW_WIDTH)，节点数按行数均匀分配
 *   （余数分摊到前几行），避免贪心塞满导致最后一行过窄、视觉失衡。
 */
function splitLayerIntoRows(layer: readonly SizedKnowledgeDraft[]): SizedKnowledgeDraft[][] {
  if (layer.length <= 1) return [layer as SizedKnowledgeDraft[]];
  const totalWidth = layer.reduce((width, node) => width + node.size.width, 0)
    + NODE_GAP * Math.max(0, layer.length - 1);
  if (totalWidth <= MAX_ROW_WIDTH) return [layer as SizedKnowledgeDraft[]];
  const rowCount = Math.min(layer.length, Math.ceil(totalWidth / MAX_ROW_WIDTH));
  const baseSize = Math.floor(layer.length / rowCount);
  let remainder = layer.length % rowCount;
  const rows: SizedKnowledgeDraft[][] = [];
  let cursor = 0;
  for (let rowIndex = 0; rowIndex < rowCount; rowIndex += 1) {
    const size = baseSize + (remainder > 0 ? 1 : 0);
    remainder = Math.max(0, remainder - 1);
    rows.push(layer.slice(cursor, cursor + size));
    cursor += size;
  }
  return rows.filter((row) => row.length > 0);
}

export function buildUnifiedIndexGraph({
  ownerId,
  ownerLabel,
  index,
  relationRootId,
  relationRootLabel,
  relationGraph,
  knowledgeEdges,
  containmentEdges,
  excludedKnowledgeNodeIds = new Set(),
  nodePool,
  collapsedNodeIds = new Set(),
  targetAspectRatio,
  knowledgeGroups,
}: BuildUnifiedIndexGraphParams): UnifiedIndexGraphLayout {
  const visibleKnowledgeEdges = knowledgeEdges.filter(
    (edge) => !excludedKnowledgeNodeIds.has(edge.source) && !excludedKnowledgeNodeIds.has(edge.target),
  );
  const physicalContainmentEdges = (containmentEdges ?? visibleKnowledgeEdges).filter(
    (edge) => !excludedKnowledgeNodeIds.has(edge.source) && !excludedKnowledgeNodeIds.has(edge.target),
  );
  const splitRoots = ownerId !== relationRootId;
  const drafts = new Map<string, KnowledgeDraft>();
  const relationDepths = new Map(
    relationGraph.nodes
      .filter((node) => !excludedKnowledgeNodeIds.has(node.nodeId))
      .map((node) => [node.nodeId, node.depth]),
  );
  if (!relationDepths.has(relationRootId)) relationDepths.set(relationRootId, 0);

  for (const [nodeId, depth] of relationDepths) {
    const draft = draftForKnowledge(
      nodeId,
      depth,
      ownerId,
      ownerLabel,
      index,
      relationRootId,
      relationRootLabel,
      nodePool,
      splitRoots,
    );
    drafts.set(draft.id, draft);
  }

  if (splitRoots) {
    const ownerDraft = draftForKnowledge(
      ownerId,
      0,
      ownerId,
      ownerLabel,
      index,
      relationRootId,
      relationRootLabel,
      nodePool,
      splitRoots,
    );
    drafts.set(ownerDraft.id, ownerDraft);
  }

  const ownerGraphId = graphIdForKnowledge(ownerId, ownerId, splitRoots);
  const containedChildIds = collectContainedSubtreeIds(ownerId, physicalContainmentEdges);
  for (const childId of containedChildIds) {
    const childGraphId = graphIdForKnowledge(childId, ownerId, splitRoots);
    if (!drafts.has(childGraphId)) {
      const childDraft = draftForKnowledge(
        childId,
        0,
        ownerId,
        ownerLabel,
        index,
        relationRootId,
        relationRootLabel,
        nodePool,
        splitRoots,
        false,
        true,
      );
      drafts.set(childDraft.id, childDraft);
    } else {
      const existing = drafts.get(childGraphId);
      if (existing) {
        drafts.set(childGraphId, { ...existing, containedChild: true });
      }
    }
  }

  const ownerDraft = drafts.get(ownerGraphId);
  if (ownerDraft && containedChildIds.length > 0 && !relationDepths.has(ownerId)) {
    drafts.set(ownerGraphId, { ...ownerDraft, depth: Math.max(ownerDraft.depth, 1) });
  }
  for (const childId of containedChildIds) {
    const childGraphId = graphIdForKnowledge(childId, ownerId, splitRoots);
    const childDraft = drafts.get(childGraphId);
    if (childDraft && !relationDepths.has(childId)) {
      drafts.set(childGraphId, { ...childDraft, depth: 0 });
    }
  }

  for (const edge of visibleKnowledgeEdges) {
    if (edge.source !== ownerId || edge.target === ownerId) continue;
    const kind = logicalRelationKind(edge);
    if (!kind) continue;
    const targetGraphId = graphIdForKnowledge(edge.target, ownerId, splitRoots);
    if (!drafts.has(targetGraphId)) {
      const draft = draftForKnowledge(
        edge.target,
        1,
        ownerId,
        ownerLabel,
        index,
        relationRootId,
        relationRootLabel,
        nodePool,
        splitRoots,
        true,
      );
      drafts.set(draft.id, draft);
    }
  }

  // 幽灵方框防线：绑定还在、本体已不在节点池里的引用（目录解绑残留、事件声明悬空）
  // 不再画框。宿主框例外——它由卡片自身撑起整张画布。
  for (const [draftId, draft] of drafts) {
    if (!draft.owner && !nodePool[draft.knowledgeNodeId]) drafts.delete(draftId);
  }

  // 目录分组标签（来自宇宙树挂载点）：双轴形态据此把成员分到横轴／纵轴
  if (knowledgeGroups && knowledgeGroups.size > 0) {
    for (const [draftId, draft] of [...drafts]) {
      const group = knowledgeGroups.get(draft.knowledgeNodeId);
      if (group) drafts.set(draftId, { ...draft, group });
    }
  }

  const knowledgeNodeIds = new Set(
    [...drafts.values()].map((draft) => draft.knowledgeNodeId),
  );
  const edges: UnifiedIndexGraphEdge[] = relationGraph.edges
    .filter(
      (edge) => !excludedKnowledgeNodeIds.has(edge.sourceId) && !excludedKnowledgeNodeIds.has(edge.targetId),
    )
    .map((edge) => ({
      id: edge.edgeId,
      sourceId: graphIdForKnowledge(edge.sourceId, ownerId, splitRoots),
      targetId: graphIdForKnowledge(edge.targetId, ownerId, splitRoots),
      kind: edge.kind,
    }));
  const edgeIds = new Set(edges.map((edge) => edge.id));
  for (const edge of collectTypeEdgesForNodes(knowledgeNodeIds, visibleKnowledgeEdges)) {
    if (edgeIds.has(edge.id)) continue;
    edgeIds.add(edge.id);
    edges.push({
      ...edge,
      sourceId: graphIdForKnowledge(edge.sourceId, ownerId, splitRoots),
      targetId: graphIdForKnowledge(edge.targetId, ownerId, splitRoots),
    });
  }

  for (const edge of visibleKnowledgeEdges) {
    if (edge.source !== ownerId || edge.target === ownerId) continue;
    const kind = logicalRelationKind(edge);
    if (!kind) continue;
    edges.push({
      id: edge.id,
      sourceId: ownerGraphId,
      targetId: graphIdForKnowledge(edge.target, ownerId, splitRoots),
      kind,
    });
  }

  if (splitRoots) {
    edges.push({
      id: `projection:${ownerId}:${relationRootId}`,
      sourceId: ownerGraphId,
      targetId: graphIdForKnowledge(relationRootId, ownerId, splitRoots),
      kind: UnifiedIndexEdgeKind.Projection,
    });
  }

  const sizedDrafts = [...drafts.values()].map((draft) => sizeDraft(draft, collapsedNodeIds));
  const sizedById = new Map(sizedDrafts.map((draft) => [draft.id, draft]));
  const childrenByGraphId = containmentChildrenByGraphId(
    [...drafts.values()],
    physicalContainmentEdges,
  );
  const childGraphIds = new Set(
    [...childrenByGraphId.values()].flatMap((childIds) => childIds),
  );
  let rootDrafts = sizedDrafts.filter((draft) => !childGraphIds.has(draft.id));
  if (rootDrafts.length === 0) rootDrafts = sizedDrafts;
  const assignedGraphIds = new Set<string>();
  const roots = [...rootDrafts]
    .sort((left, right) => {
      if (left.owner !== right.owner) return left.owner ? -1 : 1;
      return left.label.localeCompare(right.label, 'zh-CN');
    })
    .map((draft) => buildMosaicTree(
      draft.id,
      sizedById,
      childrenByGraphId,
      new Set(),
      assignedGraphIds,
    ))
    .filter((tree): tree is MosaicTreeNode => !!tree)
    .sort((left, right) => {
      if (left.draft.owner !== right.draft.owner) return left.draft.owner ? -1 : 1;
      return right.weight - left.weight;
    });
  const totalWeight = roots.reduce((sum, tree) => sum + tree.weight, 0);
  const { width, height } = mosaicCanvasSize(totalWeight, targetAspectRatio);
  const mosaicContext: MosaicLayoutContext = {
    nodeRects: new Map<string, Rect>(),
    frames: [],
    axisGuides: [],
    axisBands: new Map<string, UnifiedIndexAxisBand>(),
    containerNodeIds: new Set<string>(),
  };
  const containerNodeIds = mosaicContext.containerNodeIds;
  const rootItems = roots.map((tree) => ({ value: tree, weight: tree.weight }));
  splitWeightedMosaic(
    rootItems,
    { left: 0, top: 0, width, height },
    (tree, rect) => layoutMosaicTree(tree, rect, mosaicContext, 0),
  );
  const nodeRects = mosaicContext.nodeRects;
  const containmentFrames = mosaicContext.frames;
  const nodes: UnifiedIndexGraphNode[] = sizedDrafts.flatMap((draft) => {
    const rect = nodeRects.get(draft.id);
    if (!rect) return [];
    return [{
      id: draft.id,
      kind: UnifiedIndexNodeKind.Knowledge,
      label: draft.label,
       content: draft.content,
      position: {
        x: rect.left + rect.width / 2,
        y: rect.top + rect.height / 2,
      },
      size: { width: rect.width, height: rect.height },
      knowledgeNodeId: draft.knowledgeNodeId,
      members: draft.visibleMembers,
      memberCount: draft.members.length,
      hiddenMemberCount: draft.hiddenMemberCount,
      tags: draft.tags,
      rootSelection: draft.rootSelection,
      owner: draft.owner,
      relationRoot: draft.relationRoot,
      logicalReference: draft.logicalReference,
      containedChild: draft.containedChild,
      containerHost: containerNodeIds.has(draft.id),
      collapsed: draft.collapsed,
      axisBand: mosaicContext.axisBands.get(draft.id) ?? null,
    }];
  });

  const liveGraphIds = new Set(sizedDrafts.map((draft) => draft.id));
  return {
    nodes,
    edges: edges.filter((edge) => liveGraphIds.has(edge.sourceId) && liveGraphIds.has(edge.targetId)),
    containmentFrames,
    axisGuides: mosaicContext.axisGuides,
    width,
    height,
  };
}
