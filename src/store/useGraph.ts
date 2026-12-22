import { create } from 'zustand';
import type {
  GraphNode,
  GraphEdge,
  NotificationItem,
  ThemeType,
  Perspective,
  TreeNode,
  NodeExplanation,
  Question,
  QuestionAnswerStep,
  KnowledgeNode,
  KnowledgeEdge,
  ExplanationPage,
  ExplanationTab,
  ExplanationTable,
  TreeRefSupplement,
  Rule,
  ViewScope,
  ViewDataPack,
  AppView,
  ExplanationIndexSelection,
  ExplanationSelection,
  NodeIndexEntry,
} from '../types';
import { ExplanationSelectionKind, KnowledgeRelationKind, TypeRelationKind } from '../types';
import {
  createKnowledgeNode,
  createKnowledgeEdge,
  createTreeEntry,
  genId,
} from '../knowledge/defaults';
import { extractSubgraph } from '../knowledge/extractSubgraph';
import { assertFullPool, cardOf, cardOrEmpty, nodesMissingCard } from '../knowledge/poolIntegrity';
import {
  planIncompletePoolPersist,
  type IncompletePoolWrite,
} from '../knowledge/poolPersistPlan';
import {
  clearPersistedAppState,
  exportAppStateJson,
  parseImportedAppState,
} from '../knowledge/persist';
import {
  createEmptyAppState,
  APP_STATE_VERSION,
  type PersistedAppState,
} from '../knowledge/state';
import type { KnowledgeEvolutionEvent } from '../knowledge/timelineEvolution';
import type { VersionChain } from '../knowledge/versionChains';
import {
  appendTreeChild,
  cloneTree,
  cloneTreeWithNewIds,
  collectTreeNodes,
  collectTreeReferencesByNodeRef,
  detachKnowledgeBinding,
  findTreeParent,
  findTreeNodeById,
  moveTreeNodes as moveTreeNodesInTree,
  removeTreeChild,
  updateTreeNode,
} from '../knowledge/treeUtils';
import { resolvePoolIdFromTree, resolvePoolIdFromTreeNode } from '../knowledge/treeSelection';
import {
  createTreeBindingEdge,
  createTreeBindingEdgesForSubtree,
  createMovedTreeBindingEdges,
  removeTreeBindingEdgesForTreeIds,
} from '../knowledge/treeBinding';
import {
  pickQuestionForFocus,
  questionsForNode,
} from '../knowledge/questionLink';
import { normalizeQuestionAnswerSteps } from '../knowledge/answerComposer';
import { READ_ONLY_DEPLOYMENT } from '../knowledge/deploymentMode';
import {
  loadCompleteStateFromFiles,
  dirtyPersistedSlices,
  pickPersistedSlices,
  savePersistedSlices,
  sliceFile,
  sliceLabel,
  type LoadedAppState,
  type PersistedSliceKey,
  type PersistedSlices,
  type SliceFailure,
} from '../knowledge/filePersistence';
import {
  sliceKeyOfFile,
  reloadSlicesFromFiles,
  subscribeDataFileChanges,
} from '../knowledge/dataFileSync';
import { removeNodeRefsFromViewDimensions } from '../knowledge/projection';
import {
  planGalaxyTreeImport,
  type GalaxyTreeImportItem,
} from '../knowledge/galaxyTreeImport';
import type { LinkImportJob } from '../knowledge/linkImport';
import {
  hasDirectTypeRelation,
  typeRelationLabel,
  wouldIntroduceTypeRelationCycle,
} from '../knowledge/typeRelations';
import { saveLastSelectedEvent, clearTemporalPreferences } from '../knowledge/temporalPreferences';
import {
  CONTAINMENT_EDGE_LABEL,
  CONTAINMENT_EDGE_TYPE,
  hasDirectContainmentRelation,
  isManagedContainmentEdge,
  wouldIntroduceContainmentCycle,
} from '../knowledge/containment';
import {
  applyExplanationIndexOperation as mutateExplanationIndex,
  setExplanationIndexItemTags,
  type ExplanationIndexOperation,
} from '../knowledge/explanationIndexMutations';
import {
  areSupertagsEqual,
  normalizeSupertag,
  normalizeSupertags,
  supertagKey,
} from '../knowledge/supertags';

const initialApp = createEmptyAppState();

/** 索引优先首屏的「其余切片」底稿：全空状态，缺什么后面 idle 预取补什么 */
function emptyStateForIndexFirst(): PersistedAppState {
  return {
    version: APP_STATE_VERSION,
    treeData: initialApp.treeData,
    nodePool: {},
    knowledgeEdges: [],
    graph: initialApp.graph,
    questions: [],
    rules: [],
    perspectives: [],
    evolutionEvents: [],
    versionChains: [],
  } as unknown as PersistedAppState;
}
const DEFINITION_TAB_ID = 'def';

function pagesForTab(card: NodeExplanation, tab: NodeExplanation['tabs'][number]): ExplanationPage[] {
  if (tab.pages?.length) return tab.pages;
  return [];
}

function patchTabPages(
  card: NodeExplanation,
  tabId: string,
  pages: ExplanationPage[],
): Partial<Pick<NodeExplanation, 'tabs'>> {
  const tabs = mapTabRecursive(card.tabs, tabId, (tab) => ({
    ...tab,
    content: tab.content,
    pages: pages.length > 0 ? pages : undefined,
  }));
  return { tabs };
}

// ===================== 递归树遍历工具 =====================
// ExplanationTab 与 ExplanationPage 都支持无限递归（tabs[].tabs[] 与 pages[].pages[]）。
// 以下工具函数在树中按 ID 查找/变换/删除节点，路径用 ID 数组表示（从根到目标）。

/** 在 Tab 树中按 ID 查找 Tab 节点。 */
function findTabRecursive(tabs: ExplanationTab[], tabId: string): ExplanationTab | null {
  for (const tab of tabs) {
    if (tab.id === tabId) return tab;
    if (tab.tabs) {
      const found = findTabRecursive(tab.tabs, tabId);
      if (found) return found;
    }
  }
  return null;
}

/** 在 Tab 树中按 ID 查找路径（从根到目标，包含目标本身）。找不到返回 null。 */
function findTabPath(tabs: ExplanationTab[], tabId: string): ExplanationTab[] | null {
  for (const tab of tabs) {
    if (tab.id === tabId) return [tab];
    if (tab.tabs) {
      const subPath = findTabPath(tab.tabs, tabId);
      if (subPath) return [tab, ...subPath];
    }
  }
  return null;
}

/** 在 Tab 树中变换匹配 ID 的节点（返回新树，不修改原树）。 */
function mapTabRecursive(
  tabs: ExplanationTab[],
  tabId: string,
  fn: (tab: ExplanationTab) => ExplanationTab,
): ExplanationTab[] {
  return tabs.map((tab) => {
    if (tab.id === tabId) return fn(tab);
    if (tab.tabs) return { ...tab, tabs: mapTabRecursive(tab.tabs, tabId, fn) };
    return tab;
  });
}

/** 在 Tab 树中删除匹配 ID 的节点（返回新树）。 */
function removeTabRecursive(tabs: ExplanationTab[], tabId: string): ExplanationTab[] {
  return tabs
    .filter((tab) => tab.id !== tabId)
    .map((tab) => (tab.tabs ? { ...tab, tabs: removeTabRecursive(tab.tabs, tabId) } : tab));
}

/** 在 Page 树中按 ID 查找 Page 节点。 */
function findPageRecursive(pages: ExplanationPage[], pageId: string): ExplanationPage | null {
  for (const page of pages) {
    if (page.id === pageId) return page;
    if (page.pages) {
      const found = findPageRecursive(page.pages, pageId);
      if (found) return found;
    }
  }
  return null;
}

/** 在 Page 树中按 ID 查找路径（从根到目标，包含目标本身）。 */
function findPagePath(pages: ExplanationPage[], pageId: string): ExplanationPage[] | null {
  for (const page of pages) {
    if (page.id === pageId) return [page];
    if (page.pages) {
      const subPath = findPagePath(page.pages, pageId);
      if (subPath) return [page, ...subPath];
    }
  }
  return null;
}

/** 在 Page 树中变换匹配 ID 的节点（返回新树，不修改原树）。 */
function mapPageRecursive(
  pages: ExplanationPage[],
  pageId: string,
  fn: (page: ExplanationPage) => ExplanationPage,
): ExplanationPage[] {
  return pages.map((page) => {
    if (page.id === pageId) return fn(page);
    if (page.pages) return { ...page, pages: mapPageRecursive(page.pages, pageId, fn) };
    return page;
  });
}

/** 在 Page 树中删除匹配 ID 的节点（返回新树）。 */
function removePageRecursive(pages: ExplanationPage[], pageId: string): ExplanationPage[] {
  return pages
    .filter((page) => page.id !== pageId)
    .map((page) => (page.pages ? { ...page, pages: removePageRecursive(page.pages, pageId) } : page));
}

/** 给 Page 树的某个节点追加一个子页面（返回新树）。 */
function appendChildPage(
  pages: ExplanationPage[],
  parentPageId: string,
  child: ExplanationPage,
): ExplanationPage[] {
  return mapPageRecursive(pages, parentPageId, (page) => ({
    ...page,
    pages: [...(page.pages ?? []), child],
  }));
}

/** 给 Tab 树的某个节点追加一个子 Tab（返回新树）。 */
function appendChildTab(
  tabs: ExplanationTab[],
  parentTabId: string,
  child: ExplanationTab,
): ExplanationTab[] {
  return mapTabRecursive(tabs, parentTabId, (tab) => ({
    ...tab,
    tabs: [...(tab.tabs ?? []), child],
  }));
}

/** 数据文件加载诊断。 */
export interface DataLoadReport {
  loadedAt: number;
  /** 加载失败、已禁止回写的切片 */
  failures: SliceFailure[];
  /** 形状可容忍但需上报的问题 */
  warnings: string[];
  /** 文件不存在、按新文件处理的切片 */
  missing: SliceFailure[];
}

/** 外部修改与本地未保存编辑冲突的切片条目 */
export interface ExternalConflictItem {
  key: PersistedSliceKey;
  file: string;
  label: string;
  detectedAt: number;
}

interface GraphState {
  axioms: GraphNode[];
  mechanisms: GraphNode[];
  conclusions: GraphNode[];
  edges: GraphEdge[];
  selectedNodeId: string | null;
  selectedTreeNodeId: string | null;
  focusNodeId: string | null;
  activeExplanationSelection: ExplanationSelection | null;
  /** 右侧问题详情面板当前展示的问题 */
  selectedQuestionId: string | null;
  hoveredNodeId: string | null;

  treeData: TreeNode;
  /**
   * 节点池。**类型上正文（card）是可选的**：首屏只加载派生索引，正文按需补齐。
   * 直接读 `.card` 会被 tsc 点名，统一走 `cardOf` / `cardOrEmpty`（src/knowledge/poolIntegrity.ts）。
   * 落盘前必须先 `assertFullPool` —— 见 snapshotState。
   */
  nodePool: Record<string, NodeIndexEntry>;
  knowledgeEdges: KnowledgeEdge[];

  questions: Question[];
  rules: Rule[];
  perspectives: Perspective[];
  evolutionEvents: KnowledgeEvolutionEvent[];
  versionChains: VersionChain[];

  notifications: NotificationItem[];
  /**
   * 后台链接导入任务（含已完成的最近若干条）。
   * 由 `useLinkImportJobs` 轮询 `/api/import-link` 维护 —— 放进 store 是为了让
   * 弹窗与全局进度条读同一份状态：关掉弹窗导入继续，弹窗重开也能看到同一个任务。
   */
  linkImportJobs: LinkImportJob[];
  theme: ThemeType;
  currentPerspective: Perspective | null;
  activeView: AppView;
  selectedSupertag: string | null;
  activeEventId: string | null;
  followSelection: boolean;
  history: Array<{ action: string; data: unknown }>;

  /**
   * 最近一次数据文件加载的诊断结果。`failures` 里的切片处于"禁止回写"状态：
   * 加载没过校验，就绝不允许把当前内存态写回正式文件。
   */
  dataLoadReport: DataLoadReport | null;

  /** 外部修改与本地未保存编辑冲突、等待用户裁决的切片 */
  externalConflicts: ExternalConflictItem[];

  // ── 首屏索引化（正文按需）运行时状态 ──
  /** 正文的按需加载状态：loading / error。已就绪的节点不进表，用 card 是否存在判断。 */
  nodeContentStatus: Record<string, 'loading' | 'error'>;
  /** 正文缓存版本号：每次合并正文后自增，强制消费方（memo 选择器）重算。 */
  nodeContentVersion: number;
  /** 整池是否已补齐：落盘前必须为 true（snapshotState 里的 assertFullPool 会拦住）。 */
  nodePoolFullyLoaded: boolean;

  initialize: () => Promise<void>;
  /** 按需取单节点正文（GET /api/node?id=）；已就绪则直接返回，并发请求自动去重。 */
  ensureNodeContent: (nodeId: string) => Promise<void>;
  /** 把整池正文补齐（落盘前的硬前置）：少量走并发单节点请求，多了直接拉全量池补缺。 */
  ensureFullPool: () => Promise<void>;
  /** 重新从正式文件装载（加载失败后使用）；成功后解除禁止回写 */
  reloadFromFiles: () => Promise<void>;
  /** 冲突裁决：保留本地未保存编辑并立即落盘（有意覆盖外部改动） */
  keepLocalChange: (key: PersistedSliceKey) => void;
  /** 冲突裁决：丢弃本地未保存编辑，装载磁盘上的外部内容 */
  loadExternalChange: (key: PersistedSliceKey) => void;
  save: () => void;
  /** 仅打开右侧解释卡，不改变中心镜头焦点 */
  setSelectedNodeOnly: (id: string | null) => void;
  /** @alias setSelectedNodeOnly */
  openCard: (id: string | null) => void;
  /**
   * 选中知识节点并同步目录树定位，不切换当前视图。
   * 星系点击、后续的关系网络等入口共用这一条写入路径。
   */
  focusKnowledgeNode: (nodeId: string, source?: 'tree' | 'galaxy' | 'other') => void;
  /** 将星系知识点按所属领域挂到目录树；共享概念会在多个领域各留一条引用。返回新挂载数量。 */
  importGalaxyTreeNodes: (items: readonly GalaxyTreeImportItem[]) => number;
  setSelectedQuestion: (id: string | null) => void;
  setActiveExplanationSelection: (selection: ExplanationSelection | null) => void;
  applyExplanationIndexOperation: (
    selection: ExplanationIndexSelection,
    operation: ExplanationIndexOperation,
  ) => boolean;
  setExplanationIndexTags: (
    selection: ExplanationIndexSelection,
    tags: readonly string[],
  ) => boolean;
  selectTreeEntry: (treeNodeId: string) => void;
  getKnowledgeExplanation: () => NodeExplanation | null;

  addKnowledgeEdge: (
    source: string,
    target: string,
    type: string,
    label?: string,
    dimensions?: string[],
  ) => void;
  removeKnowledgeEdge: (id: string) => void;
  addTypeRelation: (
    source: string,
    target: string,
    kind: TypeRelationKind,
  ) => boolean;
  removeTypeRelation: (id: string) => boolean;
  addContainmentRelation: (source: string, target: string) => boolean;
  removeContainmentRelation: (id: string) => boolean;
  updateKnowledgeNodeMeta: (
    id: string,
    patch: Partial<Pick<KnowledgeNode, 'role' | 'dimensions' | 'tags' | 'kind' | 'mechanismSpec'>>,
  ) => void;
  updateKnowledgeEdgeRelationKind: (
    id: string,
    relationKind: KnowledgeEdge['relationKind'],
  ) => void;
  updateKnowledgeViewDimensions: (
    id: string,
    viewDimensions: NonNullable<KnowledgeNode['viewDimensions']>,
  ) => void;

  addNode: (node: GraphNode, zone: 'axiom' | 'mechanism' | 'conclusion') => void;
  removeNode: (id: string) => void;
  addEdge: (edge: GraphEdge) => void;
  removeEdge: (id: string) => void;

  addNotification: (message: string, type: NotificationItem['type']) => void;
  removeNotification: (id: string) => void;
  setLinkImportJobs: (jobs: LinkImportJob[]) => void;
  setActiveView: (view: AppView) => void;
  setActiveEvent: (id: string | null) => void;
  setFollowSelection: (follow: boolean) => void;
  openSupertag: (tag: string) => void;
  undo: () => void;

  toggleQuestion: (id: string) => void;
  addQuestion: (text: string, relatedNodeId?: string) => void;
  removeQuestion: (id: string) => void;
  updateQuestion: (id: string, text: string) => void;
  answerQuestion: (id: string, answer: string, answerSteps?: QuestionAnswerStep[]) => void;
  /** 把问题移动到指定目录项/知识点下（targetId 可为目录项 ID 或节点池 ID），返回目标名称 */
  moveQuestionToNode: (questionId: string, targetId: string) => string | null;

  /** 导出全量知识 JSON；正文尚未补齐时返回 null（内部会自行补齐并提示）。 */
  exportKnowledgeJson: () => string | null;
  importKnowledgeJson: (json: string) => boolean;
  resetAllKnowledge: () => void;
  loadDemoData: () => Promise<void>;

  /** 鑺傜偣姹狅細鏂板缓鐭ヨ瘑瀹炰綋 */
  addKnowledgeNode: (label: string, shared?: boolean) => string;
  updateKnowledgeCard: (
    knowledgeId: string,
    patch: Partial<Pick<NodeExplanation, 'title' | 'rootContent' | 'rootTable' | 'tabs' | 'notes'>>,
  ) => void;
  updateKnowledgeRootContent: (knowledgeId: string, content: string) => void;
  updateKnowledgeRootTable: (knowledgeId: string, table: ExplanationTable | undefined) => void;
  updateKnowledgeTab: (knowledgeId: string, tabId: string, content: string) => void;
  updateKnowledgeTabTable: (
    knowledgeId: string,
    tabId: string,
    table: ExplanationTable | undefined,
  ) => void;
  updateKnowledgeTabPage: (knowledgeId: string, tabId: string, pageId: string, content: string) => void;
  updateKnowledgeTabPageTable: (
    knowledgeId: string,
    tabId: string,
    pageId: string,
    table: ExplanationTable | undefined,
  ) => void;
  removeKnowledgeNode: (knowledgeId: string) => void;
  /** 删除知识节点并同步移除对应目录项（子目录上移保留） */
  removeKnowledgeNodeKeepTree: (knowledgeId: string) => void;
  listKnowledgeNodes: () => NodeIndexEntry[];

  /** 鐩綍锛氫粎瀵艰埅缁撴瀯 */
  addTreeEntry: (
    parentId: string,
    displayName: string,
    knowledgeId: string,
    supplement?: TreeRefSupplement,
  ) => void;
  /** 鏂板缓鐭ヨ瘑骞舵寕鍒扮洰褰?*/
  createKnowledgeAndLink: (parentId: string, label: string, shared?: boolean) => string;
  setTreeSupplement: (treeNodeId: string, supplement: TreeRefSupplement | undefined) => void;
  updatePathSupplementContent: (treeNodeId: string, content: string) => void;
  updatePathSupplementTable: (
    treeNodeId: string,
    tabId: string,
    table: ExplanationTable | undefined,
  ) => void;
  linkTreeToKnowledge: (treeNodeId: string, knowledgeId: string) => void;

  removeTreeNode: (nodeId: string) => void;
  moveTreeNode: (nodeId: string, nextParentId: string) => boolean;
  moveTreeNodes: (nodeIds: string[], nextParentId: string) => number;
  copyTreeNode: (nodeId: string, nextParentId: string) => boolean;
  copyTreeNodes: (nodeIds: string[], nextParentId: string) => number;
  renameTreeNode: (nodeId: string, newLabel: string) => void;
}

/** 正在进行的单节点正文请求：同 id 去重，避免一张卡被并发拉多次 */
const pendingContent = new Map<string, Promise<void>>();
/**
 * 从服务端填进内存的正文对象。
 * 引用还是这一张时，落盘计划把它当成「加载」而不是「用户改了卡」。
 */
const hydratedCards = new Map<string, NodeExplanation>();

/**
 * 首屏：node-index.json + tree-data.json（不拉 node-pool.json）。
 *
 * 索引是派生文件（scripts/rebuild-node-index.mjs 生成，1,262 KB vs 真源 11.2 MB），
 * 里面是每个节点的元数据 + tabCount/hasRoot，没有 card。切不到索引时返回 null，
 * 由 initialize() 退回全量加载 —— 首屏「一定有内容」优先于「首屏一定轻」。
 */
async function loadIndexFirstState(): Promise<LoadedAppState | null> {
  const [indexResult, treeResult] = await Promise.all([
    reloadSlicesFromFiles(['nodeIndex']),
    reloadSlicesFromFiles(['treeData']),
  ]);
  const failures = [...indexResult.failures, ...treeResult.failures];
  if (!indexResult.patches.nodePool || !treeResult.patches.treeData) return null;

  // 索引条目本身带 tabCount/hasRoot（结构元数据，不需要正文就能用），只清掉 card：
  // 避免索引里万一混进正文时被当成"已加载"，也保证 ensureNodeContent 一定会去取真源。
  const index: Record<string, NodeIndexEntry> = {};
  for (const [id, entry] of Object.entries(indexResult.patches.nodePool)) {
    index[id] = { ...(entry as NodeIndexEntry), card: undefined };
  }

  return {
    state: {
      ...(emptyStateForIndexFirst() as PersistedAppState),
      ...indexResult.patches,
      ...treeResult.patches,
      nodePool: index,
    } as PersistedAppState,
    failures: toSliceFailures(failures),
    warnings: [...indexResult.warnings, ...treeResult.warnings],
    missing: [],
  };
}

function toSliceFailures(
  failures: ReadonlyArray<{ key: PersistedSliceKey; reason: string }>,
): SliceFailure[] {
  return failures.map((failure) => ({
    key: failure.key,
    file: sliceFile(failure.key),
    label: sliceLabel(failure.key),
    reason: failure.reason,
  }));
}

/** 首屏之后 idle 预取剩余切片（边 / 问题 / 事件 / 版本链），失败不阻塞首屏 */
async function loadDeferredSlices(
  set: SetGraphState,
  get: () => GraphState,
  lastSaved: Record<string, unknown> | null,
  applyLoaded: (loaded: LoadedAppState) => void,
): Promise<void> {
  const loaded = await reloadSlicesFromFiles(['knowledgeEdges', 'questions', 'evolutionEvents', 'versionChains']);
  if (lastSaved) {
    for (const key of loaded.loadedKeys) lastSaved[key] = true;
  }
  set(loaded.patches as Partial<GraphState>);
  // 与首屏的报告合并：延迟切片失败也要进「禁止回写」表，不能只弹个提示
  const state = get();
  if (state.dataLoadReport) {
    applyLoaded({
      state: emptyStateForIndexFirst(),
      failures: [...state.dataLoadReport.failures, ...toSliceFailures(loaded.failures)],
      warnings: [...state.dataLoadReport.warnings, ...loaded.warnings],
      missing: [],
    });
  }
}

/**
 * 从服务端拉一次全量池，**只把内存里缺的 card 补进去**。
 * 已存在的条目（可能已被用户改脏）一个字节都不覆盖 —— 这是"绝不开卡"的关键。
 */
async function hydrateFullPoolFromServer(set: SetGraphState, get: () => GraphState): Promise<void> {
  const res = await fetch('/api/data?file=node-pool.json', { cache: 'no-store' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const full = (await res.json()) as Record<string, KnowledgeNode>;
  set((state) => {
    const next = { ...state.nodePool };
    let filled = 0;
    for (const [id, node] of Object.entries(full)) {
      const current = next[id];
      if (current?.card) continue; // 已有正文（可能已改）→ 绝不覆盖
      hydratedCards.set(id, node.card);
      if (!current) {
        next[id] = { ...node, card: node.card } as NodeIndexEntry;
        filled += 1;
        continue;
      }
      next[id] = { ...current, card: node.card };
      filled += 1;
    }
    return { nodePool: next, nodeContentVersion: state.nodeContentVersion + 1 };
  });
  const stillMissing = nodesMissingCard(get().nodePool);
  set({ nodePoolFullyLoaded: stillMissing.length === 0 });
}

/**
 * 不完整池的写路径：POST /api/pool-batch。
 *
 * 服务端用已经预热的节点池做字段合并，一次写盘。浏览器只上传变动的节点，
 * 不把其余约两万张卡拉进页面。整池 PUT 仍只留给「池已经完整」的导出快照。
 */
async function saveNodeBatch(batch: IncompletePoolWrite): Promise<void> {
  const res = await fetch('/api/pool-batch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      creates: batch.creates,
      deletes: batch.deletes,
      patches: batch.patches,
    }),
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error ?? `HTTP ${res.status}`);
  }
}

function persistedView(state: PersistedSlices): PersistedSlices {
  return {
    treeData: state.treeData,
    nodePool: state.nodePool,
    knowledgeEdges: state.knowledgeEdges,
    questions: state.questions,
    evolutionEvents: state.evolutionEvents,
    versionChains: state.versionChains,
  };
}
/**
 * 落盘用的节点：剥掉索引专属的派生字段（tabCount / hasRoot）。
 *
 * 首屏索引化之后，内存里的池条目是从 node-index.json 来的，带着这两个冗余字段。
 * 整池回写若原样序列化，它们就会被灌进真源 node-pool.json —— 卡没丢，但文件多出
 * 两个本不属于它的派生字段，此后每次真源比对都会"看起来全都不一样"。写回真源要还原
 * 成它自己的形状，只有 card 是真源自己的字段。
 */
function toPersistedPoolNode(node: NodeIndexEntry): KnowledgeNode {
  const { tabCount: _tabCount, hasRoot: _hasRoot, ...rest } = node;
  return rest as KnowledgeNode;
}

function snapshotState(state: GraphState): PersistedAppState {
  // 红线：整池 PUT 之前必须证明每个节点都带正文，否则会把「只有索引」的池写回、抹掉其余节点。
  // 首屏索引化之后这道门禁才真正开始咬人（此前池总是完整的）。
  assertFullPool(state.nodePool);
  const persistedPool: Record<string, KnowledgeNode> = {};
  for (const [id, node] of Object.entries(state.nodePool)) persistedPool[id] = toPersistedPoolNode(node);
  return {
    version: APP_STATE_VERSION,
    treeData: state.treeData,
    nodePool: persistedPool,
    knowledgeEdges: state.knowledgeEdges,
    graph: {
      axioms: state.axioms,
      mechanisms: state.mechanisms,
      conclusions: state.conclusions,
      edges: state.edges,
    },
    questions: state.questions,
    rules: state.rules,
    perspectives: state.perspectives,
    evolutionEvents: state.evolutionEvents,
    versionChains: state.versionChains,
  };
}

type SetGraphState = (
  partial:
    | Partial<GraphState>
    | ((state: GraphState) => Partial<GraphState>),
) => void;

function applyPersisted(set: SetGraphState, data: PersistedAppState) {
  hydratedCards.clear();
  set({
    // 整池是否"每张卡都在"由数据本身推导，不靠外部标志：
    // 索引优先装载进来的是无 card 的索引条目，这里必须落到 false，
    // 否则 flushPersist / snapshotState 会以为池是完整的，按整池回写把其余几千张卡抹掉。
    nodePoolFullyLoaded: nodesMissingCard(data.nodePool).length === 0,
    treeData: data.treeData,
    nodePool: data.nodePool,
    knowledgeEdges: data.knowledgeEdges,
    axioms: data.graph.axioms,
    mechanisms: data.graph.mechanisms,
    conclusions: data.graph.conclusions,
    edges: data.graph.edges,
    questions: data.questions,
    rules: data.rules,
    perspectives: data.perspectives,
    evolutionEvents: data.evolutionEvents,
    versionChains: data.versionChains,
    selectedNodeId: null,
    selectedTreeNodeId: null,
    selectedQuestionId: null,
    activeExplanationSelection: null,
    activeEventId: null,
    followSelection: true,
  });
}

function appendUniqueKnowledgeEdge(
  edges: KnowledgeEdge[],
  edge: KnowledgeEdge | null,
): KnowledgeEdge[] {
  if (!edge) return edges;
  return [...edges.filter((item) => item.id !== edge.id), edge];
}

function tagsForRenamedKnowledgeNode(
  node: NodeIndexEntry,
  nextLabel: string,
): string[] | undefined {
  if (nextLabel === node.label) return node.tags;

  const existingTags = node.tags ?? [];
  const oldTitleWasDefaultTag = existingTags.length > 0
    && supertagKey(existingTags[0]) === supertagKey(node.label);
  return normalizeSupertags([
    nextLabel,
    ...(oldTitleWasDefaultTag ? existingTags.slice(1) : existingTags),
  ]);
}

export const useGraphStore = create<GraphState>((set, get) => {
  // ===== 持久化管道 =====
  // 数据在装载（normalize/migrate）与变更（各 action）路径上均已规范化，保存时无需再整体克隆。
  // 通过切片引用对比只回写真正变化的数据文件；突发编辑（如打字）合并为一次写入；
  // 写入经串行队列排队，避免两次保存乱序覆盖数据文件。
  const PERSIST_DEBOUNCE_MS = 500;
  // 保存失败后的自动重试：服务端已扛过短占用（EPERM/EBUSY），这里扛长占用（同步盘/导入脚本），
  // 15s 间隔、最多 5 次，成功或用户下次编辑时重置。避免"保存失败"后必须再改一下才能落盘。
  const PERSIST_RETRY_DELAY_MS = 15_000;
  const PERSIST_RETRY_MAX = 5;
  let saveTimer: ReturnType<typeof setTimeout> | null = null;
  let saveRetryTimer: ReturnType<typeof setTimeout> | null = null;
  let saveRetryCount = 0;
  let lastSavedSlices: Partial<PersistedSlices> | null = null;
  let writeChain: Promise<void> = Promise.resolve();
  // 已排队/在途的切片写入数：外部变更同步用它判断"本地还有未落盘的编辑"
  let inflightWrites = 0;

  // 加载没过校验的切片：禁止回写。
  // 这是"加载失败 → 内存里是空状态 → 回写把正式文件清空"这条破坏性链路的唯一闸门。
  const blockedSlices = new Set<PersistedSliceKey>();

  /** 保存失败后排定一次延迟重试；重试耗尽则静默放弃（下次编辑仍会触发 persist）。 */
  const schedulePersistRetry = () => {
    if (saveRetryTimer !== null) clearTimeout(saveRetryTimer);
    if (saveRetryCount >= PERSIST_RETRY_MAX) return;
    saveRetryCount += 1;
    saveRetryTimer = setTimeout(flushPersist, PERSIST_RETRY_DELAY_MS);
  };

  const adoptNodePoolBaselineIfIdle = () => {
    if (saveTimer !== null || saveRetryTimer !== null || inflightWrites > 0) return;
    if (!lastSavedSlices) return;
    lastSavedSlices.nodePool = get().nodePool;
  };

  const enqueuePersist = (
    slices: PersistedSlices,
    fileKeys: readonly PersistedSliceKey[],
    nodeBatch: IncompletePoolWrite | null,
    nodePoolSnapshot: PersistedSlices['nodePool'] | null,
  ) => {
    const batch = nodeBatch
      && (nodeBatch.creates.length > 0 || nodeBatch.deletes.length > 0 || nodeBatch.patches.length > 0)
      ? nodeBatch
      : null;
    if (fileKeys.length === 0 && !batch) {
      if (nodePoolSnapshot && lastSavedSlices) lastSavedSlices.nodePool = nodePoolSnapshot;
      return;
    }
    if (!lastSavedSlices) lastSavedSlices = {};
    const baseline = lastSavedSlices as Record<PersistedSliceKey, unknown>;
    for (const key of fileKeys) baseline[key] = slices[key];
    const fileCount = fileKeys.length;
    const batchWeight = batch ? 1 : 0;
    inflightWrites += fileCount + batchWeight;
    writeChain = writeChain
      .then(async () => {
        const failedKeys = fileCount > 0 ? await savePersistedSlices(slices, fileKeys) : [];
        let batchFailed = false;
        if (batch) {
          try {
            await saveNodeBatch(batch);
          } catch (error) {
            batchFailed = true;
            console.error('Failed to persist node batch', error);
          }
        }
        return { failedKeys, batchFailed };
      })
      .then(({ failedKeys, batchFailed }) => {
        inflightWrites = Math.max(0, inflightWrites - fileCount - batchWeight);
        if (!batchFailed && nodePoolSnapshot && lastSavedSlices) {
          lastSavedSlices.nodePool = nodePoolSnapshot;
        }
        if (failedKeys.length === 0 && !batchFailed) {
          saveRetryCount = 0;
          return;
        }
        for (const key of failedKeys) delete lastSavedSlices![key];
        get().addNotification('数据文件保存失败，请检查磁盘或文件占用状态', 'error');
        schedulePersistRetry();
      })
      .catch((error) => {
        inflightWrites = Math.max(0, inflightWrites - fileCount - batchWeight);
        console.error('Failed to persist application data files', error);
        get().addNotification('数据文件保存失败，请检查磁盘或文件占用状态', 'error');
        schedulePersistRetry();
      });
  };

  const flushPersist = () => {
    if (saveTimer !== null) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
    if (saveRetryTimer !== null) {
      clearTimeout(saveRetryTimer);
      saveRetryTimer = null;
    }
    // 只读部署（静态托管）：没有 PUT 处理器，排 PUT 只会拿到 404/405 并弹
    // 「保存失败，请检查磁盘」。这里直接不排写——内存编辑照常，落盘一律不试。
    if (READ_ONLY_DEPLOYMENT) return;
    // 不在这里补齐整池。首屏是「索引 + 少数按需正文」，为了保存去拉 node-pool.json
    // 会把约两万张卡常驻在浏览器里。节点变动走 /api/pool-batch；其余切片按引用对比写自己的文件。
    const state = get();
    const slices = persistedView(state);
    const dirty = dirtyPersistedSlices(slices, lastSavedSlices)
      .filter((key) => !blockedSlices.has(key));
    if (dirty.length === 0) return;

    const fileKeys = dirty.filter((key) => key !== 'nodePool');
    if (!dirty.includes('nodePool')) {
      enqueuePersist(slices, fileKeys, null, null);
      return;
    }

    const plan = planIncompletePoolPersist(
      state.nodePool,
      lastSavedSlices?.nodePool,
      hydratedCards,
    );
    if (plan.blockedIds.length > 0) {
      get().addNotification('有节点没有正文，未写入节点池，以避免用空卡覆盖正式内容', 'warning');
    }
    if (plan.kind === 'clean') {
      if (!lastSavedSlices) lastSavedSlices = {};
      lastSavedSlices.nodePool = state.nodePool;
      enqueuePersist(slices, fileKeys, null, null);
      return;
    }
    enqueuePersist(slices, fileKeys, plan, state.nodePool);
  };

  const persist = () => {
    if (saveTimer !== null) clearTimeout(saveTimer);
    // 用户主动编辑了：放弃退避节奏，按正常防抖走，重试计数归零
    if (saveRetryTimer !== null) {
      clearTimeout(saveRetryTimer);
      saveRetryTimer = null;
    }
    saveRetryCount = 0;
    saveTimer = setTimeout(flushPersist, PERSIST_DEBOUNCE_MS);
  };

  /** 把加载诊断写进 store，并把失败切片登记为"禁止回写"。 */
  const applyLoadReport = (loaded: LoadedAppState) => {
    blockedSlices.clear();
    for (const failure of loaded.failures) blockedSlices.add(failure.key);

    set({
      dataLoadReport: {
        loadedAt: Date.now(),
        failures: loaded.failures,
        warnings: loaded.warnings,
        missing: loaded.missing,
      },
    });

    for (const failure of loaded.failures) {
      get().addNotification(
        `${failure.label}（${failure.file}）加载失败，已保留原状态并禁止自动保存该文件：${failure.reason}`,
        'error',
      );
    }
    for (const warning of loaded.warnings) {
      get().addNotification(warning, 'warning');
    }
  };

  // ===== 外部修改实时同步（data/*.json 被编辑器/脚本改动 → 自动装载）=====
  // 本地无未落盘编辑：自动并入外部内容（只替换目标切片，保留选中状态）。
  // 本地还有未落盘编辑：不抢写，登记冲突交由用户裁决，任何一边都不静默丢。
  let externalSyncStarted = false;

  const hasPendingLocalEdit = (): boolean => {
    if (saveTimer !== null || inflightWrites > 0) return true;
    if (!lastSavedSlices) return false;
    // 不调用 snapshotState：池不完整时 assertFullPool 会同步抛错。
    // 缺正文本身也不是未落盘编辑，否则首屏之后每一次外部文件变化都会被当成冲突。
    const state = get();
    const dirty = dirtyPersistedSlices(persistedView(state), lastSavedSlices);
    if (dirty.length === 0) return false;
    if (dirty.some((key) => key !== 'nodePool')) return true;
    const plan = planIncompletePoolPersist(state.nodePool, lastSavedSlices.nodePool, hydratedCards);
    return plan.kind === 'write' || plan.blockedIds.length > 0;
  };

  /** 把外部修改的切片并入 store：只替换目标切片，不重置用户当前选中状态。 */
  const applyExternalPatches = (
    patches: Partial<PersistedAppState>,
    loadedKeys: readonly PersistedSliceKey[],
  ) => {
    set(() => {
      const next: Record<string, unknown> = {};
      for (const key of loadedKeys) next[key] = patches[key];
      return next as Partial<GraphState>;
    });
    // 装载基线以外部内容为准，本端后续保存才不会把旧内容又盖回去；外部内容过校验即解除禁写
    if (!lastSavedSlices) lastSavedSlices = {};
    const baseline = lastSavedSlices as Record<PersistedSliceKey, unknown>;
    const current = get() as unknown as Record<string, unknown>;
    for (const key of loadedKeys) {
      baseline[key] = current[key];
      blockedSlices.delete(key);
    }
  };

  // 编辑器一次保存常触发多次 watch 事件 → SSE 连发：按切片 150ms 合并，避免重复 GET 与重复通知
  const externalReloadTimers = new Map<PersistedSliceKey, ReturnType<typeof setTimeout>>();

  const handleExternalFileChange = (filename: string) => {
    const key = sliceKeyOfFile(filename);
    if (!key) return; // 未登记的文件不参与（versions-v1.2 起 version-chains.json 已入切片）
    if (key === 'nodeIndex') return; // 派生索引：外部重建后由 ensureNodeContent 按需取，无需冲突裁决
    if (blockedSlices.has(key)) return; // 已禁写切片维持现状，避免来回横跳
    if (get().externalConflicts.some((item) => item.key === key)) return; // 冲突待裁决，等用户

    const existing = externalReloadTimers.get(key);
    if (existing) clearTimeout(existing);
    externalReloadTimers.set(key, setTimeout(() => {
      externalReloadTimers.delete(key);
      if (hasPendingLocalEdit()) {
        if (!get().externalConflicts.some((item) => item.key === key)) {
          const item: ExternalConflictItem = {
            key,
            file: filename,
            label: sliceLabel(key),
            detectedAt: Date.now(),
          };
          set((state) => ({ externalConflicts: [...state.externalConflicts, item] }));
          get().addNotification(
            `${sliceLabel(key)} 在外部被修改，且本地有未保存的编辑，请在横幅中选择保留哪一边`,
            'warning',
          );
        }
        return;
      }
      void (async () => {
        const reloaded = await reloadSlicesFromFiles([key]);
        for (const failure of reloaded.failures) {
          blockedSlices.add(failure.key);
          get().addNotification(
            `外部修改的 ${sliceLabel(failure.key)} 校验失败，已保留原状态并禁止回写：${failure.reason}`,
            'error',
          );
        }
        if (reloaded.loadedKeys.length > 0) {
          applyExternalPatches(reloaded.patches, reloaded.loadedKeys as PersistedSliceKey[]);
          get().addNotification(`${sliceLabel(key)} 已从磁盘重新装载（外部修改）`, 'info');
        }
        for (const warning of reloaded.warnings) get().addNotification(warning, 'warning');
      })();
    }, 150));
  };

  const startExternalFileSync = () => {
    if (externalSyncStarted) return;
    externalSyncStarted = true;
    subscribeDataFileChanges((message) => handleExternalFileChange(message.file));
  };

  // StrictMode 双调用 App 的挂载 effect 会让 initialize() 跑两次；
  // 第二次 applyPersisted 会把用户刚选中的节点重置掉。这里做幂等：
  // 进行中或已完成的初始化直接复用，失败则允许重试。
  let initializePromise: Promise<void> | null = null;

  return {
    axioms: initialApp.graph.axioms,
    mechanisms: initialApp.graph.mechanisms,
    conclusions: initialApp.graph.conclusions,
    edges: initialApp.graph.edges,
    selectedNodeId: null,
    selectedTreeNodeId: null,
    focusNodeId: null,
    selectedQuestionId: null,
    activeExplanationSelection: null,
    hoveredNodeId: null,
    treeData: initialApp.treeData,
    nodePool: initialApp.nodePool,
    knowledgeEdges: initialApp.knowledgeEdges,
    questions: initialApp.questions,
    rules: initialApp.rules,
    perspectives: initialApp.perspectives,
    evolutionEvents: initialApp.evolutionEvents,
    versionChains: initialApp.versionChains,
    notifications: [],
    linkImportJobs: [],
    theme: 'dark',
    currentPerspective: null,
    activeView: 'universe',
    selectedSupertag: null,
    activeEventId: null,
    followSelection: true,
    history: [],
    dataLoadReport: null,
    externalConflicts: [],
    nodeContentStatus: {},
    nodeContentVersion: 0,
    nodePoolFullyLoaded: true,

    /**
     * 首屏索引优先：`initialize()` 不再拉 11.2 MB 的 node-pool.json，只拉派生的
     * node-index.json（约 1.2 MB）+ 目录树；正文（card）由 ensureNodeContent 按需取。
     * 切不到索引时（文件缺失 / 旧数据）自动退回全量池，保证首屏一定有内容。
     */
    initialize: async () => {
      if (initializePromise) return initializePromise;
      initializePromise = (async () => {
        const indexFirst = await loadIndexFirstState();
        if (indexFirst) {
          applyPersisted(set, indexFirst.state);
          const baseline = pickPersistedSlices(indexFirst.state);
          for (const failure of indexFirst.failures) delete baseline[failure.key];
          lastSavedSlices = baseline;
          applyLoadReport(indexFirst);
          // 其余切片（边 / 问题 / 事件 / 版本链）idle 预取，不阻塞首屏
          void loadDeferredSlices(set, get, lastSavedSlices, applyLoadReport);
          get().addNotification('Knowledge loaded from local files', 'info');
          startExternalFileSync();
          return;
        }
        const loaded = await loadCompleteStateFromFiles();
        applyPersisted(set, loaded.state);
        // 记录装载基线：首次小幅编辑只回写对应的一个数据文件，而不是全量六文件。
        // 加载失败的切片绝不进基线——否则第一次编辑就会把空状态写回正式文件。
        const baseline = pickPersistedSlices(loaded.state);
        for (const failure of loaded.failures) delete baseline[failure.key];
        lastSavedSlices = baseline;
        applyLoadReport(loaded);
        if (loaded.failures.length === 0) {
          get().addNotification('Knowledge loaded from local files', 'info');
        }
        startExternalFileSync();
      })();
      try {
        return await initializePromise;
      } catch (error) {
        initializePromise = null;
        throw error;
      }
    },

    /**
     * 按需取单节点正文。三条路径：
     *  1. 内存里已有 card → 直接返回（幂等，组件里可以随便调）
     *  2. GET /api/node?id=（可写环境；节点级 ETag 天然支持将来做乐观并发）
     *  3. 只读部署没有该路由 → 一次性全量拉 node-pool.json 填进内存（并置 nodePoolFullyLoaded）
     * 并发同 id 请求自动去重；**只写 card，不碰其它字段**，绝不动用户已改的脏节点。
     */
    ensureNodeContent: async (nodeId: string) => {
      if (!nodeId) return;
      const existing = get().nodePool[nodeId];
      if (existing?.card) return;
      if (pendingContent.has(nodeId)) return pendingContent.get(nodeId);
      set((state) => ({ nodeContentStatus: { ...state.nodeContentStatus, [nodeId]: 'loading' } }));
      const task = (async () => {
        try {
          if (READ_ONLY_DEPLOYMENT) {
            await hydrateFullPoolFromServer(set, get);
            adoptNodePoolBaselineIfIdle();
          } else {
            const res = await fetch(`/api/node?id=${encodeURIComponent(nodeId)}`);
            if (res.status === 404) {
              set((state) => ({ nodeContentStatus: { ...state.nodeContentStatus, [nodeId]: 'error' } }));
              return;
            }
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const node = (await res.json()) as KnowledgeNode;
            hydratedCards.set(nodeId, node.card);
            set((state) => {
              const current = state.nodePool[nodeId];
              const { nodeContentStatus, [nodeId]: _drop, ...restStatus } = state.nodeContentStatus;
              // 池里没有这个 id（典型场景：真源刚新增节点，而派生索引 node-index.json 还没重建）
              // 时**不能静默丢弃正文** —— 那会让新节点表现为「点开永远空白」。
              // 直接把整条节点补进池：完整 KnowledgeNode 天然可赋给 NodeIndexEntry（见 types.ts）。
              const tabCount = Array.isArray(node.card?.tabs) ? node.card.tabs.length : 0;
              const hasRoot = typeof node.card?.rootContent === 'string' && node.card.rootContent.length > 0;
              if (!current) {
                return {
                  nodePool: {
                    ...state.nodePool,
                    [nodeId]: { ...node, tabCount, hasRoot } as NodeIndexEntry,
                  },
                  nodeContentStatus: restStatus,
                  nodeContentVersion: state.nodeContentVersion + 1,
                };
              }
              // node-index.json 是派生文件：若外部脚本只改了真源 node-pool.json 而没重建索引，
              // 索引里的 label / tags / locked 等元数据会过期。取到完整节点时以真源为准同步元数据，
              // 但保留本地尚未落盘的元数据编辑（与 lastSavedSlices 基线不一致时只补 card）。
              const baseline = lastSavedSlices?.nodePool?.[nodeId];
              const hasLocalMetadataEdit = Boolean(
                baseline
                && current !== baseline
                && JSON.stringify(current) !== JSON.stringify(baseline),
              );
              const nextEntry: NodeIndexEntry = hasLocalMetadataEdit
                ? { ...current, card: node.card }
                : { ...node, tabCount, hasRoot } as NodeIndexEntry;
              return {
                nodePool: { ...state.nodePool, [nodeId]: nextEntry },
                nodeContentStatus: restStatus,
                nodeContentVersion: state.nodeContentVersion + 1,
              };
            });
            adoptNodePoolBaselineIfIdle();
          }
        } catch (error) {
          set((state) => ({ nodeContentStatus: { ...state.nodeContentStatus, [nodeId]: 'error' } }));
          if (error instanceof Error) get().addNotification(`正文加载失败：${nodeId}`, 'warning');
        } finally {
          pendingContent.delete(nodeId);
        }
      })();
      pendingContent.set(nodeId, task);
      return task;
    },

    /**
     * 整池正文补齐 —— **整池回写的硬前置**。
     * 缺 0 个：直接返回；缺 ≤ 30：并发单节点取（避免为了补 3 张卡拉 11 MB）；
     * 缺 > 30：直接拉一次全量池，但**只把缺失的 card 补进去**，内存里已存在的
     * （可能已被用户改过的）节点一个字节都不覆盖。
     */
    ensureFullPool: async () => {
      const missing = nodesMissingCard(get().nodePool);
      if (missing.length === 0) {
        if (!get().nodePoolFullyLoaded) set({ nodePoolFullyLoaded: true });
        return;
      }
      if (missing.length <= 30) {
        await Promise.all(missing.map((id) => get().ensureNodeContent(id)));
      } else {
        await hydrateFullPoolFromServer(set, get);
        adoptNodePoolBaselineIfIdle();
      }
      const stillMissing = nodesMissingCard(get().nodePool);
      set({ nodePoolFullyLoaded: stillMissing.length === 0 });
    },

    reloadFromFiles: async () => {
      const loaded = await loadCompleteStateFromFiles();
      applyPersisted(set, loaded.state);
      const baseline = pickPersistedSlices(loaded.state);
      for (const failure of loaded.failures) delete baseline[failure.key];
      lastSavedSlices = baseline;
      applyLoadReport(loaded);
      if (loaded.failures.length === 0) {
        get().addNotification('已重新从本地文件装载数据', 'success');
      }
      startExternalFileSync();
    },

    keepLocalChange: (key) => {
      void (async () => {
        // 先 GET 一次刷新服务端的 mtime 冲突基线，否则紧随其后的 PUT 会被 409 拦下。
        // 这是用户明确选择"用本地覆盖外部"的裁决动作，不是旧内存态的盲目回写。
        // 只读部署下 save() 不会排写，这次 GET 只作为读数基线（也不会有 409 冲突：
        // 外部变更订阅在只读部署里是关闭的）。
        await fetch(`/api/data?file=${sliceFile(key)}`, { cache: 'no-store' }).catch(() => {});
        get().save();
      })();
      set((state) => ({ externalConflicts: state.externalConflicts.filter((item) => item.key !== key) }));
    },

    loadExternalChange: (key) => {
      void (async () => {
        const reloaded = await reloadSlicesFromFiles([key]);
        for (const failure of reloaded.failures) {
          blockedSlices.add(failure.key);
          get().addNotification(
            `外部修改的 ${sliceLabel(failure.key)} 校验失败，已保留原状态并禁止回写：${failure.reason}`,
            'error',
          );
        }
        if (reloaded.loadedKeys.length > 0) applyExternalPatches(reloaded.patches, reloaded.loadedKeys as PersistedSliceKey[]);
        set((state) => ({ externalConflicts: state.externalConflicts.filter((item) => item.key !== key) }));
        for (const warning of reloaded.warnings) get().addNotification(warning, 'warning');
      })();
    },

    save: () => {
      // 只读部署：PUT 没有落点，不能弹「已保存」这种谎报
      if (READ_ONLY_DEPLOYMENT) {
        get().addNotification('只读部署：编辑不会落盘。改数据请提交到仓库，由部署自动更新。', 'warning');
        return;
      }
      persist();
      get().addNotification('已保存到本地文件', 'success');
    },

    setSelectedNodeOnly: (id) =>
      set((state) => ({
        selectedNodeId: id,
        activeExplanationSelection:
          state.selectedNodeId === id ? state.activeExplanationSelection : null,
      })),

    openCard: (id) => {
      if (id === null) {
        set({ selectedNodeId: null, activeExplanationSelection: null });
        return;
      }
      // Update focusNodeId so RelationNetwork and questions follow the opened card,
      // but leave selectedTreeNodeId (left-panel cursor) untouched.
      const state = get();
      const view = extractSubgraph(state.nodePool, state.knowledgeEdges, {
        focus: id,
        scope: 'neighbor',
        dimension: state.currentPerspective?.id ?? 'all',
      });
      const axioms: GraphNode[] = [];
      const mechanisms: GraphNode[] = [];
      const conclusions: GraphNode[] = [];
      const edges: GraphEdge[] = view.edges.map((e) => ({
        id: e.id, source: e.source, target: e.target, type: e.type, label: e.label,
      }));
      for (const n of view.nodes) {
        const gn: GraphNode = {
          id: n.id, label: n.label, x: 0, y: 0,
          color: n.role === 'axiom' ? '#ff6b6b' : n.role === 'subsystem' ? '#8b5cf6' : '#58B2DC',
          size: n.id === id ? 14 : 9, zone: (n.role === 'axiom' ? 'axiom' : n.role === 'conclusion' ? 'conclusion' : 'mechanism') as GraphNode['zone'],
          phase: 0, glow: n.id === id,
        };
        if (n.role === 'axiom') axioms.push(gn);
        else if (n.role === 'conclusion') conclusions.push(gn);
        else mechanisms.push(gn);
      }
      set({
        selectedNodeId: id,
        focusNodeId: id,
        axioms, mechanisms, conclusions, edges,
        selectedQuestionId: pickQuestionForFocus(state.questions, id),
        activeExplanationSelection:
          state.selectedNodeId === id ? state.activeExplanationSelection : null,
      });
    },

    focusKnowledgeNode: (nodeId, source = 'other') => {
      const state = get();
      const node = state.nodePool[nodeId];
      if (!node) return;

      // 一个知识节点可能在目录里被多处挂载：优先保持当前行，否则落到第一条。
      const references = collectTreeReferencesByNodeRef(state.treeData, nodeId);
      const preferred =
        references.find((reference) => reference.treeNodeId === state.selectedTreeNodeId) ??
        references[0] ??
        null;

      get().openCard(nodeId);
      set({ selectedTreeNodeId: preferred?.treeNodeId ?? null });

      if (!preferred && source === 'galaxy') {
        get().addNotification(`「${node.label}」尚未挂载到目录树`, 'info');
      }
    },

    importGalaxyTreeNodes: (items) => {
      const state = get();
      const validItems = items.filter((item) => Boolean(state.nodePool[item.nodeId]));
      const plan = planGalaxyTreeImport(state.treeData, validItems, () => genId('tree'));
      if (!plan.changed) return 0;
      set({ treeData: plan.tree });
      persist();
      return plan.importedNodeIds.length;
    },

    setSelectedQuestion: (id) => set({ selectedQuestionId: id }),

    setActiveExplanationSelection: (selection) =>
      set({ activeExplanationSelection: selection }),

    applyExplanationIndexOperation: (selection, operation) => {
      const state = get();
      const existing = state.nodePool[selection.nodeId];
      if (!existing || existing.locked) return false;
      const result = mutateExplanationIndex(cardOrEmpty(existing), selection, operation, genId);
      if (!result.changed) return false;

      const nodePool = {
        ...state.nodePool,
        [existing.id]: {
          ...existing,
          label: result.explanation.title,
          tags: tagsForRenamedKnowledgeNode(existing, result.explanation.title),
          card: result.explanation,
        },
      };
      set({
        nodePool,
        activeExplanationSelection: result.selection,
      });
      persist();
      return true;
    },

    setExplanationIndexTags: (selection, values) => {
      const state = get();
      const existing = state.nodePool[selection.nodeId];
      if (!existing || existing.locked) return false;
      const tags = normalizeSupertags(values);

      if (selection.kind === ExplanationSelectionKind.Root) {
        if (areSupertagsEqual(existing.tags ?? [], tags)) return false;
        set({
          nodePool: {
            ...state.nodePool,
            [existing.id]: {
              ...existing,
              tags: tags.length > 0 ? tags : undefined,
            },
          },
        });
        persist();
        return true;
      }

      const card = setExplanationIndexItemTags(cardOrEmpty(existing), selection, tags);
      if (card === cardOrEmpty(existing)) return false;
      set({
        nodePool: {
          ...state.nodePool,
          [existing.id]: { ...existing, card },
        },
      });
      persist();
      return true;
    },

    selectTreeEntry: (treeNodeId) => {
      const state = get();
      const treeNode = findTreeNodeById(state.treeData, treeNodeId);
      if (!treeNode?.nodeRef) return;
      const nodeId = treeNode.nodeRef;
      const focusNodeId = nodeId;

      // 鎻愬彇瀛愬浘鏁版嵁骞跺～鍏?graph
      const view = extractSubgraph(state.nodePool, state.knowledgeEdges, {
        focus: nodeId,
        scope: 'neighbor',
        dimension: state.currentPerspective?.id ?? 'all',
      });

      const axioms: GraphNode[] = [];
      const mechanisms: GraphNode[] = [];
      const conclusions: GraphNode[] = [];
      const edges: GraphEdge[] = view.edges.map(e => ({
        id: e.id,
        source: e.source,
        target: e.target,
        type: e.type || 'related',
        label: e.label || '',
      }));

      view.nodes.forEach(n => {
        const gNode: GraphNode = {
          id: n.id,
          label: n.label,
          x: n.layoutHint?.x ?? (0.2 + Math.random() * 0.6),
          y: n.layoutHint?.y ?? (0.3 + Math.random() * 0.4),
          color: n.layoutHint?.color ?? '#8b5cf6',
          size: n.layoutHint?.size ?? 22,
          zone: (n.role as any) || 'mechanism',
          phase: Math.random() * Math.PI * 2,
          glow: true,
        };
        if (n.role === 'axiom') axioms.push(gNode);
        else if (n.role === 'conclusion') conclusions.push(gNode);
        else mechanisms.push(gNode);
      });

      set({
        // 星系里点目录树是「就地联动」，不应该把用户踢回索引视图。
        activeView:
          state.activeView === 'mechanism' || state.activeView === 'galaxy'
            ? state.activeView
            : 'index',
        selectedTreeNodeId: treeNodeId,
        selectedNodeId: nodeId,
        focusNodeId: focusNodeId,
        selectedQuestionId: pickQuestionForFocus(state.questions, focusNodeId),
        activeExplanationSelection: null,
        axioms,
        mechanisms,
        conclusions,
        edges,
      });
    },

    getKnowledgeExplanation: () => {
      const state = get();
      const selectedTree = state.selectedTreeNodeId
        ? findTreeNodeById(state.treeData, state.selectedTreeNodeId)
        : null;
      const id = state.selectedNodeId ?? selectedTree?.nodeRef ?? null;
      if (!id) return null;
      const directCard = state.nodePool[id]?.card ?? null;
      const base = directCard ?? {
        nodeId: id,
        title: state.nodePool[id]?.label ?? id,
        tabs: [],
      };
      const cardDefinition = String(
        directCard?.rootContent ?? directCard?.tabs?.find((tab) => tab.id === 'def')?.content ?? '',
      ).trim();
      const findByRef = (node: TreeNode): TreeNode | null => {
        if (node.nodeRef === id) return node;
        for (const child of node.children ?? []) {
          const found = findByRef(child);
          if (found) return found;
        }
        return null;
      };
      const treeNode = selectedTree ?? findByRef(state.treeData);
      const definitionFor = (node: TreeNode): string => {
        const linked = node.nodeRef ? state.nodePool[node.nodeRef] : undefined;
        const root = String(linked?.card?.rootContent ?? '').trim();
        if (root) return root;
        const definition = linked?.card?.tabs?.find((tab) => tab.id === 'def')?.content;
        if (String(definition ?? '').trim()) return String(definition);
        return String(linked?.card?.tabs?.find((tab) => String(tab.content ?? '').trim())?.content ?? '');
      };
      const pageFor = (node: TreeNode): ExplanationPage => ({
        id: 'tree-page:' + node.id,
        knowledgeNodeId: node.nodeRef,
        label: node.name,
        content: definitionFor(node),
        pages: (node.children ?? []).filter((child) => Boolean(child.nodeRef)).map(pageFor),
      });
      const children = (treeNode?.children ?? []).filter((child) => Boolean(child.nodeRef));
      if (!treeNode || children.length === 0) return { ...base, nodeId: id, rootContent: String(base.rootContent ?? '').trim() || cardDefinition };
      const tabs = children.map((child): ExplanationTab => ({
        id: 'tree-tab:' + child.id,
        knowledgeNodeId: child.nodeRef,
        label: child.name,
        content: definitionFor(child),
        pages: (child.children ?? []).filter((grandchild) => Boolean(grandchild.nodeRef)).map(pageFor),
      }));
      return { ...base, nodeId: id, title: state.nodePool[id]?.label ?? treeNode.name, rootContent: String(base.rootContent ?? '').trim() || cardDefinition, tabs };
    },

    addKnowledgeEdge: (source, target, type, label, dimensions) => {
      if (!get().nodePool[source] || !get().nodePool[target]) return;
      const edge = createKnowledgeEdge(source, target, type, label, dimensions);
      set((s) => ({ knowledgeEdges: [...s.knowledgeEdges, edge] }));
      persist();
    },

    removeKnowledgeEdge: (id) => {
      set((s) => ({ knowledgeEdges: s.knowledgeEdges.filter((e) => e.id !== id) }));
      persist();
    },

    addTypeRelation: (source, target, kind) => {
      const state = get();
      const sourceNode = state.nodePool[source];
      if (!sourceNode || !state.nodePool[target] || sourceNode.locked) {
        get().addNotification('无法添加类型关系：源节点已锁定或目标不存在', 'warning');
        return false;
      }
      if (hasDirectTypeRelation(state.knowledgeEdges, source, target, kind)) {
        get().addNotification('已存在相同的类型关系', 'warning');
        return false;
      }
      if (wouldIntroduceTypeRelationCycle(state.knowledgeEdges, source, target)) {
        get().addNotification('会形成循环：请先删除或调整反向的 extends / implements 关系', 'warning');
        return false;
      }

      const edge = createKnowledgeEdge(
        source,
        target,
        kind,
        typeRelationLabel(kind),
        undefined,
        KnowledgeRelationKind.Classification,
      );
      set({ knowledgeEdges: [...state.knowledgeEdges, edge] });
      persist();
      return true;
    },

    removeTypeRelation: (id) => {
      const state = get();
      const edge = state.knowledgeEdges.find((item) => item.id === id);
      if (!edge || state.nodePool[edge.source]?.locked) return false;
      if (edge.type !== TypeRelationKind.Implements && edge.type !== TypeRelationKind.Extends) {
        return false;
      }

      set({ knowledgeEdges: state.knowledgeEdges.filter((item) => item.id !== id) });
      persist();
      return true;
    },

    addContainmentRelation: (source, target) => {
      const state = get();
      const sourceNode = state.nodePool[source];
      if (!sourceNode || !state.nodePool[target] || sourceNode.locked) {
        get().addNotification('无法添加包含关系：源节点已锁定或目标不存在', 'warning');
        return false;
      }
      if (hasDirectContainmentRelation(state.knowledgeEdges, source, target)) {
        get().addNotification('已存在相同的包含关系', 'warning');
        return false;
      }
      if (wouldIntroduceContainmentCycle(state.knowledgeEdges, source, target)) {
        get().addNotification('会形成包含循环：请先调整现有的包含关系', 'warning');
        return false;
      }

      const edge = createKnowledgeEdge(
        source,
        target,
        CONTAINMENT_EDGE_TYPE,
        CONTAINMENT_EDGE_LABEL,
        undefined,
        KnowledgeRelationKind.Structure,
      );
      set({ knowledgeEdges: [...state.knowledgeEdges, edge] });
      persist();
      return true;
    },

    removeContainmentRelation: (id) => {
      const state = get();
      const edge = state.knowledgeEdges.find((item) => item.id === id);
      if (
        !edge
        || state.nodePool[edge.source]?.locked
        || edge.type !== CONTAINMENT_EDGE_TYPE
        || isManagedContainmentEdge(edge)
      ) {
        return false;
      }

      set({ knowledgeEdges: state.knowledgeEdges.filter((item) => item.id !== id) });
      persist();
      return true;
    },

    updateKnowledgeNodeMeta: (id, patch) => {
      const state = get();
      const node = state.nodePool[id];
      if (!node) return;
      // Allow unlock even on locked nodes; block all other mutations.
      const isUnlockOnly = Object.keys(patch).length === 1 && 'locked' in patch && patch.locked === false;
      if (node.locked && !isUnlockOnly) {
        get().addNotification('节点已锁定，不可编辑', 'warning');
        return;
      }
      const nodePool = { ...state.nodePool, [id]: { ...node, ...patch } };
      set({ nodePool });
      persist();
    },

    updateKnowledgeEdgeRelationKind: (id, relationKind) => {
      const state = get();
      const edge = state.knowledgeEdges.find((item) => item.id === id);
      if (!edge || state.nodePool[edge.source]?.locked) return;
      set({
        knowledgeEdges: state.knowledgeEdges.map((item) =>
          item.id === id ? { ...item, relationKind } : item,
        ),
      });
      persist();
    },

    updateKnowledgeViewDimensions: (id, viewDimensions) => {
      const state = get();
      const node = state.nodePool[id];
      if (!node) return;

      const cleanDimensions = viewDimensions.map((dim) => ({
        ...dim,
        sections: dim.sections.map((section) => ({
          ...section,
          atoms: section.atoms.filter((atom) => !!state.nodePool[atom.nodeId]),
        })),
        groups: dim.groups?.map((group) => ({
          ...group,
          nodeId: group.nodeId && state.nodePool[group.nodeId] ? group.nodeId : undefined,
          members: group.members.filter((memberId) => !!state.nodePool[memberId]),
        })),
      }));

      const nodePool = {
        ...state.nodePool,
        [id]: { ...node, viewDimensions: cleanDimensions },
      };

      set({ nodePool });
      persist();
    },

    addNode: (node, zone) => {
      const state = get();
      const key = (zone === 'axiom' ? 'axioms' : zone === 'mechanism' ? 'mechanisms' : 'conclusions') as 'axioms' | 'mechanisms' | 'conclusions';
      set({
        [key]: [...state[key], node],
        history: [
          ...state.history,
          {
            action: 'addNode',
            data: {
              axioms: state.axioms,
              mechanisms: state.mechanisms,
              conclusions: state.conclusions,
            },
          },
        ],
      });
      persist();
    },

    removeNode: (id) => {
      const state = get();
      const prev = {
        axioms: state.axioms,
        mechanisms: state.mechanisms,
        conclusions: state.conclusions,
        edges: state.edges,
        selectedNodeId: state.selectedNodeId,
        hoveredNodeId: state.hoveredNodeId,
      };

      set({
        axioms: state.axioms.filter((n) => n.id !== id),
        mechanisms: state.mechanisms.filter((n) => n.id !== id),
        conclusions: state.conclusions.filter((n) => n.id !== id),
        edges: state.edges.filter((e) => e.source !== id && e.target !== id),
        selectedNodeId: state.selectedNodeId === id ? null : state.selectedNodeId,
        hoveredNodeId: state.hoveredNodeId === id ? null : state.hoveredNodeId,
        history: [...state.history, { action: 'removeNode', data: prev }],
      });
      persist();
    },

    addEdge: (edge) => {
      const state = get();
      set({
        edges: [...state.edges, edge],
        history: [...state.history, { action: 'addEdge', data: [...state.edges] }],
      });
      persist();
    },

    removeEdge: (id) => {
      const state = get();
      set({
        edges: state.edges.filter((e) => e.id !== id),
        history: [...state.history, { action: 'removeEdge', data: [...state.edges] }],
      });
      persist();
    },

    addNotification: (message, type) => {
      const id = genId('notif');
      set((s) => ({
        notifications: [...s.notifications, { id, message, type, timestamp: Date.now() }],
      }));
      setTimeout(() => get().removeNotification(id), 3000);
    },

    removeNotification: (id) =>
      set((s) => ({ notifications: s.notifications.filter((n) => n.id !== id) })),

    setLinkImportJobs: (jobs) => set({ linkImportJobs: jobs }),

    setActiveView: (view) => set({ activeView: view }),
    setActiveEvent: (id) => {
      if (id) {
        const event = get().evolutionEvents.find((item) => item.id === id);
        if (event) saveLastSelectedEvent(event.scopeRootId, id);
      }
      set({ activeEventId: id });
    },
    setFollowSelection: (follow) => set({ followSelection: follow }),
    openSupertag: (tag) => {
      const selectedSupertag = normalizeSupertag(tag);
      if (!selectedSupertag) return;
      set({ selectedSupertag, activeView: 'supertags' });
    },

    undo: () => {
      const state = get();
      const last = state.history[state.history.length - 1];
      if (!last) return;
      const data = last.data as Record<string, unknown>;
      if (last.action === 'addNode') {
        set({
          axioms: data.axioms as GraphNode[],
          mechanisms: data.mechanisms as GraphNode[],
          conclusions: data.conclusions as GraphNode[],
        });
      } else if (last.action === 'removeNode') {
        set({
          axioms: data.axioms as GraphNode[],
          mechanisms: data.mechanisms as GraphNode[],
          conclusions: data.conclusions as GraphNode[],
          edges: data.edges as GraphEdge[],
          selectedNodeId: data.selectedNodeId as string | null,
          hoveredNodeId: data.hoveredNodeId as string | null,
        });
      } else if (last.action === 'removeTreeNode') {
        const treeData = data.treeData as TreeNode;
        const nodePool = data.nodePool as Record<string, KnowledgeNode>;
        const knowledgeEdges = (data.knowledgeEdges as KnowledgeEdge[]) ?? get().knowledgeEdges;
        set({
          treeData,
          nodePool,
          knowledgeEdges,
          questions: (data.questions as Question[]) ?? get().questions,
          selectedNodeId: data.selectedNodeId as string | null,
          selectedTreeNodeId: data.selectedTreeNodeId as string | null,
          selectedQuestionId: data.selectedQuestionId as string | null,
          focusNodeId: data.focusNodeId as string | null,
        });
        persist();
      } else if (last.action === 'addEdge') {
        set({ edges: data as unknown as GraphEdge[] });
      }
      set((s) => ({ history: s.history.slice(0, -1) }));
    },

    toggleQuestion: (id) => {
      set((s) => ({
        questions: s.questions.map((q) =>
          q.id === id ? { ...q, answered: !q.answered, updatedAt: Date.now() } : q,
        ),
      }));
      persist();
    },

    addQuestion: (text: string, relatedNodeId?: string) => {
      const trimmed = text.trim();
      if (!trimmed) return;
      const state = get();
      const normalizedRelatedNodeId = relatedNodeId
        ? state.nodePool[relatedNodeId]
          ? relatedNodeId
          : resolvePoolIdFromTree(state.treeData, relatedNodeId) ?? relatedNodeId
        : undefined;
      const newId = genId('q');
      set((s) => ({
        questions: [
          ...s.questions,
          {
            id: newId,
            text: trimmed,
            answered: false,
            relatedNodeId: normalizedRelatedNodeId,
            createdAt: Date.now(),
            updatedAt: Date.now(),
          },
        ],
        selectedQuestionId:
          normalizedRelatedNodeId && normalizedRelatedNodeId === s.focusNodeId
            ? newId
            : s.selectedQuestionId,
      }));
      persist();
    },

    removeQuestion: (id) => {
      set((s) => {
        const removed = s.questions.find((q) => q.id === id);
        const nextQuestions = s.questions.filter((q) => q.id !== id);
        let selectedQuestionId = s.selectedQuestionId;
        if (selectedQuestionId === id) {
          const siblings = removed?.relatedNodeId
            ? questionsForNode(nextQuestions, removed.relatedNodeId)
            : [];
          selectedQuestionId = siblings[0]?.id ?? pickQuestionForFocus(nextQuestions, s.focusNodeId);
        }
        return { questions: nextQuestions, selectedQuestionId };
      });
      persist();
    },

    updateQuestion: (id, text) => {
      const trimmed = text.trim();
      if (!trimmed) return;
      set((s) => ({
        questions: s.questions.map((q) =>
          q.id === id ? { ...q, text: trimmed, updatedAt: Date.now() } : q,
        ),
      }));
      persist();
    },

    answerQuestion: (id, answer, answerSteps) => {
      const state = get();
      const normalizedAnswerSteps =
        answerSteps === undefined
          ? undefined
          : normalizeQuestionAnswerSteps(answerSteps, state.nodePool);
      set((s) => ({
        questions: s.questions.map((q) =>
          q.id === id
            ? {
              ...q,
              answer: answer.trim(),
              answered: true,
              ...(normalizedAnswerSteps !== undefined
                ? { answerSteps: normalizedAnswerSteps }
                : {}),
              updatedAt: Date.now(),
            }
            : q,
        ),
      }));
      persist();
    },

    moveQuestionToNode: (questionId, targetId) => {
      const state = get();
      const question = state.questions.find((q) => q.id === questionId);
      if (!question || !targetId) return null;

      // targetId 可能是节点池 ID，也可能是目录项 ID：统一归一化为节点池 ID
      const poolId = state.nodePool[targetId]
        ? targetId
        : resolvePoolIdFromTree(state.treeData, targetId);
      if (!poolId || !state.nodePool[poolId]) return null;

      const targetLabel = state.nodePool[poolId].label;
      if (question.relatedNodeId === poolId) return targetLabel;

      set((s) => ({
        questions: s.questions.map((q) =>
          q.id === questionId ? { ...q, relatedNodeId: poolId, updatedAt: Date.now() } : q,
        ),
        // 当前正展示这题时，同步右侧面板到新归属
        selectedQuestionId: s.selectedQuestionId === questionId ? null : s.selectedQuestionId,
      }));
      persist();
      return targetLabel;
    },

    // 导出是显式动作：池不完整时先补齐再导出（保证导出的是全量知识，不是索引壳）。
    // 不在这里裸调 snapshotState —— 那会同步抛错，导出按钮表现为"点了没反应"。
    exportKnowledgeJson: () => {
      if (nodesMissingCard(get().nodePool).length > 0) {
        void get().ensureFullPool().then(() => {
          get().addNotification('已补齐全部正文，可再次导出', 'info');
        });
        get().addNotification('正文尚未补齐，正在补齐后再导出...', 'warning');
        return null;
      }
      return exportAppStateJson(snapshotState(get()));
    },


    importKnowledgeJson: (json) => {
      const data = parseImportedAppState(json);
      if (!data) return false;
      clearTemporalPreferences();
      applyPersisted(set, data);
      persist();
      return true;
    },

    resetAllKnowledge: () => {
      clearPersistedAppState();
      clearTemporalPreferences();
      const fresh = createEmptyAppState();
      applyPersisted(set, fresh);
      persist();
    },

    loadDemoData: async () => {
      const loaded = await loadCompleteStateFromFiles();
      applyPersisted(set, loaded.state);
      const baseline = pickPersistedSlices(loaded.state);
      for (const failure of loaded.failures) delete baseline[failure.key];
      lastSavedSlices = baseline;
      applyLoadReport(loaded);
      persist();
      if (loaded.failures.length === 0) {
        get().addNotification('Demo knowledge restored', 'success');
      }
    },

    addKnowledgeNode: (label, shared = false) => {
      const trimmed = label.trim();
      if (!trimmed) return '';
      const node = createKnowledgeNode(trimmed);
      if (shared) node.shared = true;
      const state = get();
      const nodePool = { ...state.nodePool, [node.id]: node };
      set({ nodePool });
      persist();
      return node.id;
    },

    updateKnowledgeCard: (knowledgeId, patch) => {
      const state = get();
      const existing = state.nodePool[knowledgeId];
      if (!existing) return;
      const card = { ...cardOrEmpty(existing), ...patch };
      const label = patch.title?.trim() || existing.label;
      const nodePool = {
        ...state.nodePool,
        [knowledgeId]: {
          ...existing,
          label,
          tags: tagsForRenamedKnowledgeNode(existing, label),
          card: { ...card, title: label },
        },
      };
      set({ nodePool });
      // 防抖后由 flushPersist 走 /api/pool-batch，只提交这张卡的字段。
      // 不在这里再打一次单节点 PUT，避免同一次编辑把节点池文件重写两遍。
      persist();
    },

    updateKnowledgeTab: (knowledgeId, tabId, content) => {
      const state = get();
      const existing = state.nodePool[knowledgeId];
      if (!existing) return;
      if (existing.locked) {
        get().addNotification('节点已锁定，不可编辑', 'warning');
        return;
      }
      const tabs = mapTabRecursive(cardOrEmpty(existing).tabs, tabId, (tab) => ({ ...tab, content }));
      get().updateKnowledgeCard(knowledgeId, { tabs });
    },

    updateKnowledgeTabTable: (knowledgeId, tabId, table) => {
      const state = get();
      const existing = state.nodePool[knowledgeId];
      if (!existing) return;
      if (existing.locked) {
        get().addNotification('节点已锁定，不可编辑', 'warning');
        return;
      }
      const tabs = mapTabRecursive(cardOrEmpty(existing).tabs, tabId, (tab) => ({ ...tab, table }));
      get().updateKnowledgeCard(knowledgeId, { tabs });
    },

    updateKnowledgeRootContent: (knowledgeId, content) => {
      const state = get();
      const existing = state.nodePool[knowledgeId];
      if (!existing) return;
      if (existing.locked) {
        get().addNotification('节点已锁定，不可编辑', 'warning');
        return;
      }
      get().updateKnowledgeCard(knowledgeId, { rootContent: content });
    },

    updateKnowledgeRootTable: (knowledgeId, table) => {
      const state = get();
      const existing = state.nodePool[knowledgeId];
      if (!existing) return;
      if (existing.locked) {
        get().addNotification('节点已锁定，不可编辑', 'warning');
        return;
      }
      get().updateKnowledgeCard(knowledgeId, { rootTable: table });
    },

    updateKnowledgeTabPage: (knowledgeId, tabId, pageId, content) => {
      const state = get();
      const existing = state.nodePool[knowledgeId];
      if (!existing) return;
      if (existing.locked) {
        get().addNotification('节点已锁定，不可编辑', 'warning');
        return;
      }

      const tab = findTabRecursive(cardOrEmpty(existing).tabs, tabId);
      if (!tab) return;
      const pages = pagesForTab(cardOrEmpty(existing), tab);
      const nextPages = mapPageRecursive(pages, pageId, (page) => ({ ...page, content }));
      if (nextPages.every((page, index) => page === pages[index])) return;

      get().updateKnowledgeCard(knowledgeId, patchTabPages(cardOrEmpty(existing), tabId, nextPages));
    },

    updateKnowledgeTabPageTable: (knowledgeId, tabId, pageId, table) => {
      const state = get();
      const existing = state.nodePool[knowledgeId];
      if (!existing) return;
      if (existing.locked) {
        get().addNotification('节点已锁定，不可编辑', 'warning');
        return;
      }

      const tab = findTabRecursive(cardOrEmpty(existing).tabs, tabId);
      if (!tab) return;
      const pages = pagesForTab(cardOrEmpty(existing), tab);
      const nextPages = mapPageRecursive(pages, pageId, (page) => ({ ...page, table }));
      if (nextPages.every((page, index) => page === pages[index])) return;

      get().updateKnowledgeCard(knowledgeId, patchTabPages(cardOrEmpty(existing), tabId, nextPages));
    },

    removeKnowledgeNode: (knowledgeId) => {
      const state = get();

      // 1. 删除节点，并级联清除所有其它节点 viewDimensions 中指向该 nodeId 的引用
      const { [knowledgeId]: _, ...rawNodePool } = state.nodePool;
      const removedIds = new Set([knowledgeId]);
      const nodePool = Object.entries(rawNodePool).reduce((acc, [id, node]) => {
        if (node.viewDimensions) {
          const nextViewDims = removeNodeRefsFromViewDimensions(node.viewDimensions, removedIds);
          acc[id] = { ...node, viewDimensions: nextViewDims };
        } else {
          acc[id] = node;
        }
        return acc;
      }, {} as Record<string, NodeIndexEntry>);

      // 2. 删除相关的边
      const knowledgeEdges = state.knowledgeEdges.filter(
        (e) => e.source !== knowledgeId && e.target !== knowledgeId,
      );

      // 3. 级联删除目录中所有引用该节点的项及其子树
      const cascadeRemoveRefs = (node: TreeNode): TreeNode | null => {
        if (node.nodeRef === knowledgeId) {
          return null;
        }
        const cleanedChildren = node.children
          ?.map(cascadeRemoveRefs)
          .filter((child): child is TreeNode => child !== null) ?? [];
        return {
          ...node,
          children: node.children ? cleanedChildren : undefined,
        };
      };
      const treeData = cascadeRemoveRefs(cloneTree(state.treeData)) ?? state.treeData;
      const selectedTreeNodeId =
        state.selectedTreeNodeId && findTreeNodeById(treeData, state.selectedTreeNodeId)
          ? state.selectedTreeNodeId
          : null;

      // 4. 删除或清理相关问题的关联
      const questions = state.questions.map((q) => {
        const answerSteps = q.answerSteps?.filter((step) => step.nodeId !== knowledgeId);
        return {
          ...q,
          relatedNodeId: q.relatedNodeId === knowledgeId ? undefined : q.relatedNodeId,
          ...(answerSteps ? { answerSteps } : {}),
        };
      });

      set({
        nodePool,
        knowledgeEdges,
        treeData,
        questions,
        selectedNodeId: state.selectedNodeId === knowledgeId ? null : state.selectedNodeId,
        focusNodeId: state.focusNodeId === knowledgeId ? null : state.focusNodeId,
        selectedTreeNodeId,
      });
      persist();
    },

    removeKnowledgeNodeKeepTree: (knowledgeId) => {
      const state = get();
      const removedIds = new Set([knowledgeId]);

      const { [knowledgeId]: _, ...rawNodePool } = state.nodePool;
      const nodePool = Object.entries(rawNodePool).reduce((acc, [id, node]) => {
        if (node.viewDimensions) {
          const nextViewDims = removeNodeRefsFromViewDimensions(node.viewDimensions, removedIds);
          acc[id] = { ...node, viewDimensions: nextViewDims };
        } else {
          acc[id] = node;
        }
        return acc;
      }, {} as Record<string, NodeIndexEntry>);

      const knowledgeEdges = state.knowledgeEdges.filter(
        (e) => e.source !== knowledgeId && e.target !== knowledgeId,
      );

      // 同一个知识点的所有视图共享删除逻辑：对应目录项一并移除，子目录上移保留。
      const treeData = detachKnowledgeBinding(cloneTree(state.treeData), knowledgeId);

      const questions = state.questions.map((q) => {
        const answerSteps = q.answerSteps?.filter((step) => step.nodeId !== knowledgeId);
        return {
          ...q,
          relatedNodeId: q.relatedNodeId === knowledgeId ? undefined : q.relatedNodeId,
          ...(answerSteps ? { answerSteps } : {}),
        };
      });

      const removedTreeNodes = collectTreeNodes(state.treeData)
        .filter((node) => node.nodeRef === knowledgeId);
      // 删除当前选中节点后自动跳到父目录，避免索引视图空白。
      let nextSelectedTreeNodeId = state.selectedTreeNodeId;
      let nextSelectedNodeId = state.selectedNodeId;
      if (
        state.selectedNodeId === knowledgeId
        || removedTreeNodes.some((node) => node.id === state.selectedTreeNodeId)
      ) {
        const parent = removedTreeNodes
          .map((node) => findTreeParent(state.treeData, node.id))
          .find((candidate) => candidate !== null) ?? null;
        if (parent) {
          nextSelectedTreeNodeId = parent.id;
          nextSelectedNodeId = parent.nodeRef ?? null;
        } else {
          nextSelectedTreeNodeId = null;
          nextSelectedNodeId = null;
        }
      }

      set({
        nodePool,
        knowledgeEdges,
        treeData,
        questions,
        selectedNodeId: nextSelectedNodeId,
        selectedTreeNodeId: nextSelectedTreeNodeId,
        focusNodeId: state.focusNodeId === knowledgeId ? null : state.focusNodeId,
      });
      persist();
    },

    listKnowledgeNodes: () => Object.values(get().nodePool),

    addTreeEntry: (parentId, displayName, knowledgeId, supplement) => {
      const trimmed = displayName.trim();
      if (!trimmed || !get().nodePool[knowledgeId]) return;
      const state = get();
      const entry = createTreeEntry(trimmed, knowledgeId);
      if (supplement) entry.supplement = supplement;
      const treeData = appendTreeChild(state.treeData, parentId, entry);
      const bindingEdge = createTreeBindingEdge({
        tree: state.treeData,
        nodePool: state.nodePool,
        parentTreeId: parentId,
        childTreeId: entry.id,
        childKnowledgeId: knowledgeId,
      });
      const knowledgeEdges = appendUniqueKnowledgeEdge(state.knowledgeEdges, bindingEdge);
      set({ treeData, knowledgeEdges });
      persist();
    },

    createKnowledgeAndLink: (parentId, label, shared) => {
      const id = get().addKnowledgeNode(label, shared);
      if (!id) return '';
      get().addTreeEntry(parentId, label, id);
      return id;
    },

    setTreeSupplement: (treeNodeId, supplement) => {
      const state = get();
      const treeData = updateTreeNode(state.treeData, treeNodeId, { supplement });
      set({ treeData });
      persist();
    },

    updatePathSupplementContent: (treeNodeId, content) => {
      const state = get();
      const treeNode = findTreeNodeById(state.treeData, treeNodeId);
      if (!treeNode?.nodeRef) return;
      const prev = treeNode.supplement ?? {};
      const tabs = prev.tabs?.length
        ? prev.tabs.map((t, i) => (i === 0 ? { ...t, content } : t))
        : [{ id: 'path', label: '璺緞琛ュ厖', content }];
      get().setTreeSupplement(treeNodeId, { ...prev, tabs });
    },

    updatePathSupplementTable: (treeNodeId, tabId, table) => {
      const state = get();
      const treeNode = findTreeNodeById(state.treeData, treeNodeId);
      if (!treeNode?.nodeRef) return;
      const prev = treeNode.supplement ?? {};
      const tabs = prev.tabs?.length
        ? prev.tabs.map((tab) =>
            (tab.id || tab.label) === tabId ? { ...tab, table } : tab,
          )
        : [{ id: 'path', label: '路径补充', content: '', table }];
      get().setTreeSupplement(treeNodeId, { ...prev, tabs });
    },

    linkTreeToKnowledge: (treeNodeId, knowledgeId) => {
      if (!get().nodePool[knowledgeId]) return;
      const state = get();
      const parent = findTreeParent(state.treeData, treeNodeId);
      const treeData = updateTreeNode(state.treeData, treeNodeId, { nodeRef: knowledgeId });
      const treeIds = new Set([treeNodeId]);
      let knowledgeEdges = removeTreeBindingEdgesForTreeIds(state.knowledgeEdges, treeIds);
      knowledgeEdges = appendUniqueKnowledgeEdge(
        knowledgeEdges,
        parent
          ? createTreeBindingEdge({
            tree: treeData,
            nodePool: state.nodePool,
            parentTreeId: parent.id,
            childTreeId: treeNodeId,
            childKnowledgeId: knowledgeId,
          })
          : null,
      );
      const linkedNode = findTreeNodeById(treeData, treeNodeId);
      for (const child of linkedNode?.children ?? []) {
        if (!child.nodeRef) continue;
        knowledgeEdges = appendUniqueKnowledgeEdge(
          knowledgeEdges,
          createTreeBindingEdge({
            tree: treeData,
            nodePool: state.nodePool,
            parentTreeId: treeNodeId,
            childTreeId: child.id,
            childKnowledgeId: child.nodeRef,
          }),
        );
      }
      set({ treeData, knowledgeEdges });
      persist();
    },

    removeTreeNode: (nodeId) => {
      const state = get();
      if (state.treeData.id === nodeId) return;
      const removedNode = findTreeNodeById(state.treeData, nodeId);
      if (!removedNode) return;

      // 1. Collect all tree node IDs being deleted
      const removedTreeNodes = collectTreeNodes(removedNode);
      const removedTreeIds = new Set(removedTreeNodes.map((node) => node.id));

      // 2. Collect all referenced knowledge node IDs from those tree nodes
      const removedKnowledgeIds = new Set(
        removedTreeNodes
          .map((node) => node.nodeRef)
          .filter((nodeId): nodeId is string => Boolean(nodeId))
      );

      // 3. Remove tree nodes from the tree structure
      const nextTree = removeTreeChild(state.treeData, nodeId);
      if (!nextTree) return;

      // 4. Identify remaining referenced knowledge IDs in the remaining tree
      const remainingTreeNodes = collectTreeNodes(nextTree);
      const remainingKnowledgeIds = new Set(
        remainingTreeNodes
          .map((node) => node.nodeRef)
          .filter((nodeId): nodeId is string => Boolean(nodeId))
      );

      // 5. Determine which knowledge nodes are completely orphaned and should be deleted
      const knowledgeIdsToReallyDelete = new Set<string>();
      for (const kId of removedKnowledgeIds) {
        if (!remainingKnowledgeIds.has(kId)) {
          knowledgeIdsToReallyDelete.add(kId);
        }
      }

      // 6. Delete those knowledge nodes from the node pool and clean up references from other nodes' viewDimensions
      const rawNodePool = { ...state.nodePool };
      for (const kId of knowledgeIdsToReallyDelete) {
        delete rawNodePool[kId];
      }
      const nodePool = Object.entries(rawNodePool).reduce((acc, [id, node]) => {
        if (node.viewDimensions) {
          const nextViewDims = removeNodeRefsFromViewDimensions(
            node.viewDimensions,
            knowledgeIdsToReallyDelete,
          );
          acc[id] = { ...node, viewDimensions: nextViewDims };
        } else {
          acc[id] = node;
        }
        return acc;
      }, {} as Record<string, NodeIndexEntry>);

      // 7. Remove any custom and tree-binding edges referencing the deleted knowledge nodes or deleted tree IDs
      // Remove tree-binding edges first
      let nextEdges = removeTreeBindingEdgesForTreeIds(state.knowledgeEdges, removedTreeIds);
      // Remove custom edges that source from or target any deleted knowledge node
      nextEdges = nextEdges.filter(
        (edge) =>
          !knowledgeIdsToReallyDelete.has(edge.source) &&
          !knowledgeIdsToReallyDelete.has(edge.target)
      );

      // 8. Delete any questions related to the deleted knowledge nodes
      const nextQuestions = state.questions
        .filter((q) => !q.relatedNodeId || !knowledgeIdsToReallyDelete.has(q.relatedNodeId))
        .map((q) => {
          if (!q.answerSteps) return q;
          const remainingSteps = q.answerSteps.filter(
            (step) => !knowledgeIdsToReallyDelete.has(step.nodeId)
          );
          return { ...q, answerSteps: remainingSteps };
        });
      // 9. Handle selection and focus state cleanup
      let selectedTreeNodeId = state.selectedTreeNodeId;
      let selectedNodeId = state.selectedNodeId;
      let focusNodeId = state.focusNodeId;
      let selectedQuestionId = state.selectedQuestionId;

      if (removedTreeIds.has(selectedTreeNodeId ?? '')) {
        selectedTreeNodeId = null;
      }
      if (knowledgeIdsToReallyDelete.has(selectedNodeId ?? '')) {
        selectedNodeId = null;
      }
      if (knowledgeIdsToReallyDelete.has(focusNodeId ?? '')) {
        focusNodeId = null;
      }
      if (nextQuestions.every((q) => q.id !== selectedQuestionId)) {
        selectedQuestionId = null;
      }

      // 10. Save state to store, record history for undo, and persist
      set({
        treeData: nextTree,
        nodePool,
        knowledgeEdges: nextEdges,
        questions: nextQuestions,
        selectedTreeNodeId,
        selectedNodeId,
        focusNodeId,
        selectedQuestionId,
        history: [
          ...state.history,
          {
            action: 'removeTreeNode',
            data: {
              treeData: state.treeData,
              nodePool: state.nodePool,
              knowledgeEdges: state.knowledgeEdges,
              questions: state.questions,
              selectedNodeId: state.selectedNodeId,
              selectedTreeNodeId: state.selectedTreeNodeId,
              selectedQuestionId: state.selectedQuestionId,
              focusNodeId: state.focusNodeId,
            },
          },
        ],
      });
      persist();
    },

    moveTreeNode: (nodeId, nextParentId) => {
      return get().moveTreeNodes([nodeId], nextParentId) > 0;
    },

    moveTreeNodes: (nodeIds, nextParentId) => {
      const state = get();
      const moved = moveTreeNodesInTree(state.treeData, nodeIds, nextParentId);
      if (moved.movedNodeIds.length === 0) return 0;

      const movedTreeIds = new Set(moved.movedNodeIds);
      let knowledgeEdges = removeTreeBindingEdgesForTreeIds(
        state.knowledgeEdges,
        movedTreeIds,
      );

      for (const movedTreeId of moved.movedNodeIds) {
        for (const edge of createMovedTreeBindingEdges({
          tree: moved.tree,
          nodePool: state.nodePool,
          movedTreeId,
          nextParentTreeId: nextParentId,
        })) {
          knowledgeEdges = appendUniqueKnowledgeEdge(knowledgeEdges, edge);
        }
      }

      set({
        treeData: moved.tree,
        knowledgeEdges,
      });
      persist();
      return moved.movedNodeIds.length;
    },

    copyTreeNode: (nodeId, nextParentId) => {
      return get().copyTreeNodes([nodeId], nextParentId) > 0;
    },

    copyTreeNodes: (nodeIds, nextParentId) => {
      const state = get();
      const targetParent = findTreeNodeById(state.treeData, nextParentId);
      if (!targetParent) return 0;

      let treeData = state.treeData;
      let knowledgeEdges = state.knowledgeEdges;
      let copiedCount = 0;

      for (const nodeId of [...new Set(nodeIds)]) {
        const source = findTreeNodeById(treeData, nodeId);
        const currentTarget = findTreeNodeById(treeData, nextParentId);
        if (!source || !currentTarget || source.id === nextParentId || findTreeNodeById(source, nextParentId)) continue;

        const copiedNode = cloneTreeWithNewIds(source, () => genId('tree'));
        treeData = appendTreeChild(treeData, nextParentId, copiedNode);
        copiedCount += 1;

        for (const edge of createTreeBindingEdgesForSubtree({
          tree: treeData,
          nodePool: state.nodePool,
          rootTreeId: copiedNode.id,
          parentTreeId: nextParentId,
        })) {
          knowledgeEdges = appendUniqueKnowledgeEdge(knowledgeEdges, edge);
        }
      }

      if (copiedCount === 0) return 0;

      set({ treeData, knowledgeEdges });
      persist();
      return copiedCount;
    },

    renameTreeNode: (nodeId, newLabel) => {
      const trimmed = newLabel.trim();
      if (!trimmed || nodeId == null) return;
      const state = get();
      const treeNode = findTreeNodeById(state.treeData, nodeId);
      if (!treeNode) return;
      const treeData = updateTreeNode(state.treeData, nodeId, { name: trimmed });
      const nodePool = { ...state.nodePool };
      if (treeNode.nodeRef && nodePool[treeNode.nodeRef]) {
        const kNode = nodePool[treeNode.nodeRef];
        // 正文还没加载时不要造一张空卡。空卡写回会盖掉真源里的正文。
        const nextNode: NodeIndexEntry = { ...kNode, label: trimmed };
        if (kNode.card) nextNode.card = { ...kNode.card, title: trimmed };
        nodePool[treeNode.nodeRef] = nextNode;
      }
      set({ treeData, nodePool });
      persist();
    },
  };
});
