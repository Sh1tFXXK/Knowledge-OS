/**
 * 积木视图（ConceptBlocksWorkspace）的纯逻辑层。
 *
 * 类型、默认画布版本号、过期积木清单、存档解析与旧档迁移都收敛在这里，
 * UI 层只做渲染与手势。落盘载荷统一经 buildConceptBlocksSave 构造，
 * 读取统一经 parseConceptBlocksSave + migrateConceptBlocksSave，
 * 两端形状一致，node --test 可直接覆盖迁移语义。
 */

export interface BlockItem {
  id: string;
  nodeId?: string;
  label: string;
  desc?: string;
  kind?: string;
  color: string;
  x: number;
  y: number;
  isContainer?: boolean;
  parentId?: string | null;
  childrenIds?: string[];
}

export interface BlockConnection {
  id: string;
  sourceBlockId: string;
  targetBlockId: string;
  label: string;
  color?: string;
  /** 运行时投影标记：relation = 由节点正文/定义推导出的概念关系，不写入积木真源。 */
  kind?: string;
}

/** localStorage 存档键（历史档沿用 v27 命名，换键等于丢档，不许随意改）。 */
export const CONCEPT_BLOCKS_STORAGE_KEY = 'knowledge_os_concept_blocks_v27';

/** 默认积木版本：老存档缺的新默认块，在加载迁移时补进来。 */
export const CONCEPT_BLOCKS_DEFAULTS_VERSION = 15;

/** 已废弃的默认积木：迁移时从存档里剥掉，缺省补齐不会把它们带回来。 */
export const DEPRECATED_BLOCK_IDS: ReadonlySet<string> = new Set([
  'lex_token_tuple',
  'dim_lexeme_props',
  'lex_fixed',
  'lex_dynamic',
  'lex_significant',
  'domain_oop',
  'lex_trivia',
]);

/** 已废弃的默认连线：迁移时随连线本体或其端点积木一起剥掉。 */
export const DEPRECATED_CONN_IDS: ReadonlySet<string> = new Set([
  'conn_lex_lexeme_to_tuple',
  'conn_lex_tokens_to_tuple',
  'conn_lex_tuple_to_symbol_table',
  'conn_lex_cat_to_tokens',
  'conn_token_to_type_int',
  'conn_token_to_type_float',
  'conn_token_to_type_str',
  'conn_token_to_type_bool',
  'conn_cat_token_op_add',
  'conn_cat_token_op_dot',
  'conn_cat_token_name',
  'conn_token_to_keywords',
  'conn_lex_tokens_to_literal',
  'conn_lex_tokens_to_operator',
  'conn_lex_tokens_to_delimiter',
  'conn_lex_lexeme_to_dim_props',
  'conn_tok_cat_to_name',
  'conn_tok_cat_to_number',
  'conn_tok_cat_to_string',
  'conn_tok_cat_to_op',
  'conn_tok_cat_to_newline',
  'conn_tok_cat_to_indent',
  'conn_tok_cat_to_dedent',
  'conn_tok_cat_to_endmarker',
  'conn_domain_oop_datamodel',
  'conn_domain_oop_builtins',
  'conn_lex_lexeme_to_trivia',
  'conn_oop_inheritance_mro',
]);

/** 这些连线在迁移时用默认数据的标签刷新文案。 */
const CONN_LABEL_REFRESH_IDS: ReadonlySet<string> = new Set(['conn_cat_token_name', 'conn_token_to_keywords']);
const CONN_LABEL_REFRESH_PREFIX = 'conn_lex_';

export const DEFAULT_VIEWPORT: { x: number; y: number } = { x: 24, y: 64 };
export const DEFAULT_ZOOM = 0.72;
const ZOOM_MIN = 0.25;
const ZOOM_MAX = 2.5;

export interface ConceptBlocksViewport {
  x: number;
  y: number;
}

/** 积木画布存档形状（localStorage 历史档与 data/concept-blocks.json 共用）。 */
export interface ConceptBlocksSave {
  blocks: BlockItem[];
  connections: BlockConnection[];
  pan: ConceptBlocksViewport;
  zoom: number;
  defaultsVersion: number;
}

export interface ConceptBlocksSaveInput {
  blocks: BlockItem[];
  connections: BlockConnection[];
  pan: ConceptBlocksViewport;
  zoom: number;
}

export interface ConceptBlocksDefaults {
  blocks: readonly BlockItem[];
  connections: readonly BlockConnection[];
}

/** 保存载荷统一构造：始终盖上当前 defaultsVersion，别处不许手拼。 */
export function buildConceptBlocksSave(input: ConceptBlocksSaveInput): ConceptBlocksSave {
  return {
    blocks: input.blocks,
    connections: input.connections,
    pan: input.pan,
    zoom: input.zoom,
    defaultsVersion: CONCEPT_BLOCKS_DEFAULTS_VERSION,
  };
}

/** 存档形状校验：字段各自独立判定，坏字段回落默认而不是整档作废。 */
export function parseConceptBlocksSave(raw: unknown): Partial<ConceptBlocksSave> | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const parsed = raw as Record<string, unknown>;
  const out: Partial<ConceptBlocksSave> = {};

  if (Array.isArray(parsed.blocks)) {
    out.blocks = parsed.blocks as BlockItem[];
  }
  if (Array.isArray(parsed.connections)) {
    out.connections = parsed.connections as BlockConnection[];
  }
  const pan = parsed.pan;
  if (
    pan &&
    typeof pan === 'object' &&
    !Array.isArray(pan) &&
    typeof (pan as Record<string, unknown>).x === 'number' &&
    typeof (pan as Record<string, unknown>).y === 'number'
  ) {
    out.pan = pan as ConceptBlocksViewport;
  }
  if (
    typeof parsed.zoom === 'number' &&
    Number.isFinite(parsed.zoom) &&
    parsed.zoom >= ZOOM_MIN &&
    parsed.zoom <= ZOOM_MAX
  ) {
    out.zoom = parsed.zoom;
  }
  if (typeof parsed.defaultsVersion === 'number') {
    out.defaultsVersion = parsed.defaultsVersion;
  }
  return out;
}

/**
 * 旧档迁移（保持迁移前 UI 内联实现的语义逐条不变）：
 * 1. 旧默认积木缺 nodeId 时按 id 从默认数据回填，用户布局保留；
 * 2. defaultsVersion 落后时剥掉废弃块/连线、刷新默认块的文案与位置、补齐缺失默认项；
 * 3. 版本一致时只做 nodeId 回填。
 */
export function migrateConceptBlocksSave(
  parsed: Partial<ConceptBlocksSave>,
  defaults: ConceptBlocksDefaults,
): ConceptBlocksSave {
  const blocks = Array.isArray(parsed.blocks) ? parsed.blocks : [...defaults.blocks];
  const connections = Array.isArray(parsed.connections) ? parsed.connections : [...defaults.connections];
  const stale = parsed.defaultsVersion !== CONCEPT_BLOCKS_DEFAULTS_VERSION;

  const defaultsById = new Map(defaults.blocks.map((b) => [b.id, b]));
  let migratedBlocks = blocks.map((b) => {
    if (b?.nodeId) return b;
    const def = defaultsById.get(b?.id);
    return def?.nodeId ? { ...b, nodeId: def.nodeId } : b;
  });

  let migratedConnections = connections;
  if (stale) {
    const savedIds = new Set(migratedBlocks.map((b) => b.id));
    migratedBlocks = migratedBlocks
      .filter((b) => !DEPRECATED_BLOCK_IDS.has(b.id))
      .map((b) => {
        const def = defaultsById.get(b.id);
        if (!def) return b;
        return {
          ...b,
          label: def.label,
          desc: def.desc,
          x: def.x,
          y: def.y,
          isContainer: def.isContainer,
          parentId: def.parentId ?? null,
          childrenIds: def.childrenIds,
        };
      });
    const missing = defaults.blocks.filter((b) => !savedIds.has(b.id));
    migratedBlocks = [...migratedBlocks, ...missing];

    const defaultConnsById = new Map(defaults.connections.map((c) => [c.id, c]));
    const cleanedConns = migratedConnections.filter(
      (c) =>
        !DEPRECATED_CONN_IDS.has(c.id) &&
        !DEPRECATED_BLOCK_IDS.has(c.sourceBlockId) &&
        !DEPRECATED_BLOCK_IDS.has(c.targetBlockId),
    );
    const refreshed = cleanedConns.map((c) => {
      const def = defaultConnsById.get(c.id);
      return def && (c.id.startsWith(CONN_LABEL_REFRESH_PREFIX) || CONN_LABEL_REFRESH_IDS.has(c.id))
        ? { ...c, label: def.label }
        : c;
    });
    const cleanedIds = new Set(refreshed.map((c) => c.id));
    const missingConns = defaults.connections.filter((c) => !cleanedIds.has(c.id));
    migratedConnections = [...refreshed, ...missingConns];
  }

  return {
    blocks: migratedBlocks,
    connections: migratedConnections,
    pan: parsed.pan ?? { ...DEFAULT_VIEWPORT },
    zoom: parsed.zoom ?? DEFAULT_ZOOM,
    defaultsVersion: CONCEPT_BLOCKS_DEFAULTS_VERSION,
  };
}

/**
 * 从 Web Storage 读存档并迁移。任何解析失败都整档回落默认画布，
 * 与迁移前 `try { JSON.parse } catch { ignore }` 的行为一致。
 */
export function loadConceptBlocksSaveFromStorage(
  storage: Pick<Storage, 'getItem'> | null,
  defaults: ConceptBlocksDefaults,
): ConceptBlocksSave {
  try {
    const saved = storage?.getItem(CONCEPT_BLOCKS_STORAGE_KEY) ?? null;
    if (!saved) return migrateConceptBlocksSave({}, defaults);
    return migrateConceptBlocksSave(parseConceptBlocksSave(JSON.parse(saved)) ?? {}, defaults);
  } catch {
    return migrateConceptBlocksSave({}, defaults);
  }
}

/**
 * 递归检查 targetId 是否为 parentId 的自身或后代（防止嵌套闭环）。
 * 带 visited 集合：手拼数据出现 childrenIds 环时不再栈溢出。
 */
export function isDescendantOrSelf(
  blocks: readonly BlockItem[],
  parentId: string,
  targetId: string,
  visited: ReadonlySet<string> = new Set(),
): boolean {
  if (parentId === targetId) return true;
  if (visited.has(parentId)) return false;
  const nextVisited = new Set(visited);
  nextVisited.add(parentId);
  const parent = blocks.find((b) => b.id === parentId);
  if (!parent || !parent.childrenIds) return false;
  for (const childId of parent.childrenIds) {
    if (isDescendantOrSelf(blocks, childId, targetId, nextVisited)) {
      return true;
    }
  }
  return false;
}

/**
 * 积木卡片宽度的兜底估算（无已挂载 DOM 时使用）。
 * 与迁移前 UI 内联实现一致：容器（显式标记或带子块）一律 220；
 * ASCII 按 6.2px、其余按 10.5px；cat_/domain_ 前缀留 20px 内边距，其余 16px；夹在 [28, 260]。
 */
export function estimateBlockWidth(
  block: Pick<BlockItem, 'id' | 'label' | 'isContainer' | 'childrenIds'>,
  isContainer = false,
): number {
  if (isContainer || block.isContainer || (block.childrenIds && block.childrenIds.length > 0)) {
    return 220;
  }
  let textW = 0;
  for (const ch of block.label || '') {
    textW += ch.charCodeAt(0) <= 127 ? 6.2 : 10.5;
  }
  const pad = block.id.startsWith('cat_') || block.id.startsWith('domain_') ? 20 : 16;
  return Math.max(28, Math.min(260, Math.round(textW + pad)));
}

// ── 管辖（分面）逻辑：东西 × 领域的多对多 ────────────────────────────
//
// 知识模型：一个域的东西有限可枚举；领域（cat_* 一级类别与 domain_* 理论域）
// 是伸进来的管辖视角，同一个东西可被多个领域同时管辖、在每个领域里身份不同。
// 管辖关系的真源就是画布连线：管辖者 → 成员的边。

/** 单条管辖关系：在哪个领域名下 + 该面里的身份/体征（连线标签，如「动态数组实现」）。 */
export interface FacetIdentity {
  governorId: string;
  /** 该领域下这个东西是什么。缺省等于领域名。 */
  identity: string;
}

export interface GovernanceSnapshot {
  /** 成员块 id → 各领域下的身份列表（按连线出现顺序，可含多个领域）。 */
  byBlock: Map<string, FacetIdentity[]>;
  /** 无主成员块 id（非管辖者且没有任何管辖边）——分面覆盖的缺口清单。 */
  ungoverned: string[];
  /** 管辖者 id → 成员数（列密度）。 */
  perGovernor: Map<string, number>;
}

/** 管辖者块：一级类别（cat_）与理论域（domain_）。 */
export function governorIdsOf(blocks: readonly BlockItem[]): Set<string> {
  return new Set(
    blocks.filter((b) => b.id.startsWith('cat_') || b.id.startsWith('domain_')).map((b) => b.id),
  );
}

/** 管辖边（由管辖面板/矩阵勾选产生）的连线 id 约定。 */
export function govConnId(governorId: string, blockId: string): string {
  return `conn_gov_${governorId}_${blockId}`;
}

/** 快照：谁管辖谁、谁无主、每个管辖者管多宽。 */
export function governanceSnapshot(
  blocks: readonly BlockItem[],
  connections: readonly BlockConnection[],
): GovernanceSnapshot {
  const governors = governorIdsOf(blocks);
  const labelOf = new Map(blocks.map((b) => [b.id, b.label]));
  const byBlock = new Map<string, FacetIdentity[]>();
  const perGovernor = new Map<string, number>();
  for (const g of governors) perGovernor.set(g, 0);
  for (const c of connections) {
    if (!governors.has(c.sourceBlockId)) continue;
    if (!blocks.some((b) => b.id === c.targetBlockId)) continue;
    const list = byBlock.get(c.targetBlockId) ?? [];
    if (!list.some((f) => f.governorId === c.sourceBlockId)) {
      const identity = c.label?.trim() || labelOf.get(c.sourceBlockId) || c.sourceBlockId;
      list.push({ governorId: c.sourceBlockId, identity });
      byBlock.set(c.targetBlockId, list);
      perGovernor.set(c.sourceBlockId, (perGovernor.get(c.sourceBlockId) ?? 0) + 1);
    }
  }
  const ungoverned: string[] = [];
  for (const b of blocks) {
    if (governors.has(b.id)) continue;
    if ((byBlock.get(b.id)?.length ?? 0) === 0) ungoverned.push(b.id);
  }
  return { byBlock, ungoverned, perGovernor };
}

/** 改写某个「领域 → 概念」管辖关系的体征（身份），只动这一对之间的连线。 */
export function setGovernanceIdentity(
  connections: readonly BlockConnection[],
  governorId: string,
  blockId: string,
  identity: string,
): BlockConnection[] {
  return connections.map((c) =>
    c.sourceBlockId === governorId && c.targetBlockId === blockId
      ? { ...c, label: identity }
      : c,
  );
}

/**
 * 勾/摘管辖边。on=true：新增 governor→block 连线（label 用管辖者名，幂等）；
 * on=false：摘掉该管辖者对该块的全部连线（含手画的，管辖语义不认 id）。
 */
export function setGovernance(
  connections: readonly BlockConnection[],
  blocks: readonly BlockItem[],
  governorId: string,
  blockId: string,
  on: boolean,
): BlockConnection[] {
  if (governorId === blockId) return [...connections];
  const governors = governorIdsOf(blocks);
  if (!governors.has(governorId)) return [...connections];
  if (!blocks.some((b) => b.id === blockId) || governors.has(blockId)) return [...connections];
  const kept = connections.filter(
    (c) => !(c.sourceBlockId === governorId && c.targetBlockId === blockId),
  );
  if (!on) return kept;
  const governor = blocks.find((b) => b.id === governorId)!;
  return [...kept, { id: govConnId(governorId, blockId), sourceBlockId: governorId, targetBlockId: blockId, label: governor.label }];
}

// ── 连线的语义分类（表现层编码，数据不动）─────────────────────────────

export type WireClass = 'inherit' | 'contain' | 'flow' | 'eval' | 'relate';

export const WIRE_CLASS_META: Record<WireClass, { color: string; dash: string; width: number; legend: string }> = {
  inherit: { color: '#7c8ea0', dash: '', width: 1.5, legend: '继承' },
  contain: { color: '#5b7a99', dash: '6 4', width: 1.3, legend: '组成/涵盖' },
  flow: { color: '#3e9bd6', dash: '', width: 1.7, legend: '机制/流程' },
  eval: { color: '#8b7cd8', dash: '2 4', width: 1.4, legend: '求值/映射' },
  relate: { color: '#5a6b7d', dash: '', width: 1.1, legend: '关联' },
};

/**
 * 从连线标签推断语义类别（优先级：继承 → 求值 → 组成 → 机制 → 关联）。
 * 纯投影：只读标签，不回写。
 */
export function wireClassOf(label: string): WireClass {
  const text = label ?? '';
  if (/子类|继承/.test(text)) return 'inherit';
  if (/求值得到|^[A-Z][A-Z_]* \(/.test(text)) return 'eval';
  if (/包含|涵盖|成员|容器|具体形式|归类|覆盖|组成/.test(text)) return 'contain';
  if (/委托|注册|缓存|返回|抛出|查找|驱动|实现|落地|安装|隔离|触发|进入|调用|引出|执行|终止信号|必达|匹配|捕获|指向|产出|标识|支撑|承载|登记|写入|读取/.test(text)) return 'flow';
  return 'relate';
}

// ── 紧凑布局：按管辖面聚类，带状双栏密排（只动坐标，不动关系）─────────

export interface PointXY { x: number; y: number }

const COMPACT_ROW_W = 760;
const COMPACT_GAP_X = 8;
const COMPACT_ROW_PITCH = 30;
const COMPACT_BAND_GAP = 8;
const COMPACT_MARGIN = 8;
const COMPACT_COL_GAP = 20;
const COMPACT_SHELF_W = 1560;
const COMPACT_BLOCK_H = 30;

/** 带内 DFS 序：从管辖者出发沿带内连线前序遍历，子树成员相邻落位。 */
export function bandDfsOrder(
  governor: BlockItem,
  members: readonly BlockItem[],
  connections: readonly BlockConnection[],
): BlockItem[] {
  const bandIds = new Set([governor.id, ...members.map((m) => m.id)]);
  const adj = new Map<string, string[]>();
  const addEdge = (a: string, b: string) => {
    if (!bandIds.has(a) || !bandIds.has(b) || a === b) return;
    const la = adj.get(a) ?? [];
    if (!la.includes(b)) la.push(b);
    adj.set(a, la);
    const lb = adj.get(b) ?? [];
    if (!lb.includes(a)) lb.push(b);
    adj.set(b, lb);
  };
  for (const c of connections) addEdge(c.sourceBlockId, c.targetBlockId);
  const byId = new Map<string, BlockItem>([governor, ...members].map((b) => [b.id, b] as [string, BlockItem]));
  const order: BlockItem[] = [];
  const visited = new Set<string>([governor.id]);
  const dfs = (id: string) => {
    visited.add(id);
    const node = byId.get(id);
    if (node) order.push(node);
    for (const nb of adj.get(id) ?? []) {
      if (!visited.has(nb)) dfs(nb);
    }
  };
  dfs(governor.id);
  for (const m of members) {
    if (!visited.has(m.id)) {
      visited.add(m.id);
      order.push(m);
    }
  }
  return order;
}

/** 块的 DOM 足迹估算：标签宽 + 管辖徽标宽 + 容器嵌套腔高。与渲染口径一致（宁宽勿窄）。 */
export function blockDomFootprint(
  block: BlockItem,
  facetIdentities: readonly string[],
  nestedCount: number,
): { w: number; h: number } {
  let w = estimateBlockWidth(block);
  for (const identity of facetIdentities) {
    w += estimateBlockWidth({ id: '', label: identity }) + 14; // 徽标胶囊：文字 + 内边距 + 间隙
  }
  const isContainerLike = Boolean(block.isContainer || (block.childrenIds && block.childrenIds.length > 0));
  const h = isContainerLike ? Math.max(160, 50 + nestedCount * 44) : 24;
  return { w: Math.max(w, isContainerLike ? 220 : 28), h: h + 6 };
}

interface FlowRow {
  items: Array<{ b: BlockItem; w: number; h: number }>;
  width: number;
  height: number;
}

/** 流式分行：按实测/估算宽装箱，行高取整行最大足迹高（高块不压后续行）。 */
function flowRows(
  slots: readonly BlockItem[],
  footprintOf: (b: BlockItem) => { w: number; h: number },
  rowW: number,
  gapX: number,
): FlowRow[] {
  const rows: FlowRow[] = [];
  let current: FlowRow = { items: [], width: 0, height: 0 };
  for (const b of slots) {
    const { w, h } = footprintOf(b);
    if (current.items.length > 0 && current.width + w > rowW) {
      rows.push(current);
      current = { items: [], width: 0, height: 0 };
    }
    current.items.push({ b, w, h });
    current.width += w + (current.items.length > 1 ? gapX : 0);
    current.height = Math.max(current.height, h);
  }
  if (current.items.length > 0) rows.push(current);
  return rows;
}

/**
 * 紧凑布局：每个管辖面一个带（管辖者带头，成员按首次管辖归属），
 * 带内 4 列密排，带按规模降序装入两栏（masonry），整体足迹最小化。
 * 嵌套子块不重排（容器内渲染不用 x/y），但挪到父块右侧供连线路由指向。
 * 确定性：同一底册永远得到同一布局。
 */
export function compactFacetLayout(
  blocks: readonly BlockItem[],
  connections: readonly BlockConnection[],
  measured?: Map<string, number>,
): Map<string, PointXY> {
  const positions = new Map<string, PointXY>();
  const governors = governorIdsOf(blocks);
  const governorsList = blocks.filter((b) => governors.has(b.id));

  // 首次管辖归属：多面块归第一个管辖它的面
  const facetOf = new Map<string, string>();
  for (const g of governorsList) facetOf.set(g.id, g.id);
  for (const c of connections) {
    if (!governors.has(c.sourceBlockId) || !blockIds2(blocks).has(c.targetBlockId)) continue;
    if (governors.has(c.targetBlockId)) continue; // 管辖者→管辖者是跨面关系，不改归属
    if (!facetOf.has(c.targetBlockId)) facetOf.set(c.targetBlockId, c.sourceBlockId);
  }

  // 分带：管辖者带头
  const bands = new Map<string, BlockItem[]>();
  for (const g of governorsList) bands.set(g.id, [g]);
  for (const b of blocks) {
    if (governors.has(b.id)) continue;
    const facet = facetOf.get(b.id);
    if (!facet) continue;
    bands.get(facet)!.push(b);
  }

  // 交叉块归属：被 ≥2 个面管辖的成员
  const facetsOfBlock = new Map<string, string[]>();
  for (const b of blocks) {
    if (governors.has(b.id)) continue;
    const facets: string[] = [];
    for (const c of connections) {
      if (c.targetBlockId !== b.id) continue;
      if (governors.has(c.sourceBlockId) && !facets.includes(c.sourceBlockId)) facets.push(c.sourceBlockId);
    }
    if (facets.length >= 2) facetsOfBlock.set(b.id, facets);
  }
  // 每块的管辖身份标签（徽标文字）与嵌套子块数（足迹计算用）
  const govLabelOf = new Map<string, string>();
  for (const b of blocks) if (governors.has(b.id)) govLabelOf.set(b.id, b.label);
  const facetIdentities = new Map<string, string[]>();
  const nestedCount = new Map<string, number>();
  for (const b of blocks) if (b.parentId) nestedCount.set(b.parentId, (nestedCount.get(b.parentId) ?? 0) + 1);
  for (const c of connections) {
    if (!governors.has(c.sourceBlockId) || !blockIds2(blocks).has(c.targetBlockId)) continue;
    const list = facetIdentities.get(c.targetBlockId) ?? [];
    if (!list.includes(c.label || govLabelOf.get(c.sourceBlockId) || '')) {
      list.push(c.label || govLabelOf.get(c.sourceBlockId) || '');
    }
    facetIdentities.set(c.targetBlockId, list);
  }
  // 实测宽优先：浏览器量出来的 offsetWidth 永远比估算准；无实测时用保守模型
  const widthOf = (b: BlockItem): number => {
    const measuredW = measured?.get(b.id);
    if (measuredW && measuredW > 0) return measuredW + 4; // +安全余量
    const f = facetIdentities.get(b.id) ?? [];
    const isMulti = facetsOfBlock.has(b.id);
    return blockDomFootprint(b, isMulti ? f.slice(0, facetsOfBlock.get(b.id)!.length) : f, nestedCount.get(b.id) ?? 0).w;
  };
  const heightOf = (b: BlockItem): number => {
    if (measured?.get(b.id) && (b.isContainer || (b.childrenIds && b.childrenIds.length > 0))) {
      const childCount = (b.childrenIds ?? []).length;
      return Math.max(160, 50 + childCount * 44) + 6;
    }
    return blockDomFootprint(b, [], nestedCount.get(b.id) ?? 0).h;
  };
  const footprintOf = (b: BlockItem): { w: number; h: number } => ({ w: widthOf(b), h: heightOf(b) });

  // 带尺寸：实测宽度流式装箱预演（得到每带的宽高）
  const bandMetrics = new Map<string, { width: number; height: number }>();
  for (const [facet, members] of bands) {
    const governor = members[0];
    const ordered = bandDfsOrder(governor, members.slice(1), connections);
    const slots = [governor, ...ordered].filter((b) => !b.parentId && !facetsOfBlock.has(b.id));
    const rows = flowRows(slots, footprintOf, COMPACT_ROW_W, COMPACT_GAP_X);
    const width = Math.max(...rows.map((r) => r.width), 100);
    const height = rows.reduce((acc, r) => acc + r.height + 4, 0);
    bandMetrics.set(facet, { width, height });
  }

  // 货架装箱：带按高度降序，层内左→右拼放，放不下换层（小带不再浪费整栏宽）
  const ordered = [...bands.keys()].sort(
    (a, b) => (bandMetrics.get(b)!.height - bandMetrics.get(a)!.height) ||
      a.localeCompare(b),
  );
  const SHELF_W = Math.max(
    COMPACT_SHELF_W,
    Math.max(...[...bandMetrics.values()].map((m) => m.width)) + COMPACT_MARGIN,
  );
  let shelfX = COMPACT_MARGIN;
  let shelfY = COMPACT_MARGIN;
  let shelfH = 0;
  const bandPos = new Map<string, { x: number; y: number }>();
  for (const facet of ordered) {
    const { width } = bandMetrics.get(facet)!;
    if (shelfX + width > SHELF_W && shelfX > COMPACT_MARGIN) {
      shelfY += shelfH + COMPACT_BAND_GAP;
      shelfX = COMPACT_MARGIN;
      shelfH = 0;
    }
    bandPos.set(facet, { x: shelfX, y: shelfY });
    shelfX += width + COMPACT_COL_GAP;
    shelfH = Math.max(shelfH, bandMetrics.get(facet)!.height);
  }

  // 带内流式密排（DFS 子树序；单面成员，交叉块在交汇处落位）
  const occupied: Array<{ x: number; y: number; w: number; h: number }> = [];
  const overlaps = (x: number, y: number, w: number, h: number) =>
    occupied.some((r) => x < r.x + r.w && x + w > r.x && y < r.y + r.h && y + h > r.y);
  const placeFree = (id: string, px: number, py: number, w: number): { x: number; y: number } => {
    let x = Math.max(COMPACT_MARGIN, Math.round(px));
    let y = Math.max(COMPACT_MARGIN, Math.round(py));
    let guard = 0;
    while (overlaps(x, y, w, 46) && guard < 64) {
      x += COMPACT_GAP_X + 40;
      if ((guard + 1) % 4 === 0) { x = Math.max(COMPACT_MARGIN, Math.round(px)); y += COMPACT_ROW_PITCH; }
      guard += 1;
    }
    positions.set(id, { x, y });
    occupied.push({ x, y, w: w + 2, h: 46 });
    return { x, y };
  };
  for (const [facet, members] of bands) {
    const governor = members[0];
    const origin = bandPos.get(facet)!;
    const ordered = bandDfsOrder(governor, members.slice(1), connections);
    const slots = [governor, ...ordered].filter((b) => !b.parentId && !facetsOfBlock.has(b.id));
    let x = origin.x, y = origin.y;
    for (const b of slots) {
      const w = footprintOf(b).w;
      if (x + w > origin.x + COMPACT_ROW_W && x > origin.x) { x = origin.x; y += footprintOf(b).h + 6; }
      positions.set(b.id, { x, y });
      occupied.push({ x, y, w: w + 2, h: footprintOf(b).h });
      x += w + COMPACT_GAP_X;
      y = Math.max(y, y);
    }
  }

  // 交叉块落位：各管辖者位置的重心，碰撞时避让
  const governorPos = new Map<string, PointXY>();
  for (const g of governorsList) {
    const p = positions.get(g.id);
    if (p) governorPos.set(g.id, p);
  }
  const multiBlocks = blocks
    .filter((b) => facetsOfBlock.has(b.id))
    .sort((a, b) => a.id.localeCompare(b.id));
  for (const b of multiBlocks) {
    const pts = facetsOfBlock.get(b.id)!
      .map((f) => governorPos.get(f))
      .filter((p): p is PointXY => Boolean(p));
    const cx = pts.length
      ? pts.reduce((acc, p) => acc + p.x + footprintOf(b).w / 2, 0) / pts.length - footprintOf(b).w / 2
      : COMPACT_MARGIN;
    const cy = pts.length ? pts.reduce((acc, p) => acc + p.y, 0) / pts.length : COMPACT_MARGIN;
    placeFree(b.id, cx, cy, footprintOf(b).w);
  }

  // 嵌套子块：父块右侧纵列（连线路由有据可指）
  const childrenByParent = new Map<string, BlockItem[]>();
  for (const b of blocks) {
    if (!b.parentId) continue;
    const list = childrenByParent.get(b.parentId) ?? [];
    list.push(b);
    childrenByParent.set(b.parentId, list);
  }
  for (const [parentId, children] of childrenByParent) {
    const parent = blocks.find((b) => b.id === parentId);
    const parentPos = positions.get(parentId);
    if (!parent || !parentPos) continue;
    const fp = footprintOf(parent);
    children.forEach((child, i) => {
      placeFree(child.id, parentPos.x + fp.w + 16, parentPos.y + i * 48, footprintOf(child).w);
    });
  }

  return positions;
}

function blockIds2(blocks: readonly BlockItem[]): Set<string> {
  return new Set(blocks.map((b) => b.id));
}

// ── 面带背板：由成员真实位置围出的分组底板（替代手写分区漆）─────────

export interface BandRect {
  facetId: string;
  label: string;
  color: string;
  x: number;
  y: number;
  w: number;
  h: number;
  members: number;
}

/**
 * 计算每个管辖面带的包围盒（用当前坐标，含 14px 内衬）。
 * 嵌套子块随父块渲染，不计入包围盒；交叉块按首面归属。
 */
export function facetBandRects(
  blocks: readonly BlockItem[],
  connections: readonly BlockConnection[],
  positions: ReadonlyMap<string, PointXY>,
): BandRect[] {
  const governors = governorIdsOf(blocks);
  const governorsList = blocks.filter((b) => governors.has(b.id));
  const facetOf = new Map<string, string>();
  for (const g of governorsList) facetOf.set(g.id, g.id);
  for (const c of connections) {
    if (!governors.has(c.sourceBlockId) || governors.has(c.targetBlockId)) continue;
    if (!facetOf.has(c.targetBlockId)) facetOf.set(c.targetBlockId, c.sourceBlockId);
  }
  const bands = new Map<string, BlockItem[]>();
  for (const g of governorsList) bands.set(g.id, [g]);
  for (const b of blocks) {
    if (governors.has(b.id) || b.parentId) continue;
    const facet = facetOf.get(b.id);
    if (!facet) continue;
    bands.get(facet)!.push(b);
  }
  const rects: BandRect[] = [];
  for (const [facet, members] of bands) {
    const pts = members.map((m) => positions.get(m.id)).filter((p): p is PointXY => Boolean(p));
    if (pts.length === 0) continue;
    const x = Math.min(...pts.map((p) => p.x)) - 14;
    const y = Math.min(...pts.map((p) => p.y)) - 14;
    const w = Math.max(...pts.map((p) => p.x)) - x + 150;
    const h = Math.max(...pts.map((p) => p.y)) - y + 56;
    const governor = members[0];
    rects.push({
      facetId: facet,
      label: governor.label,
      color: governor.color,
      x, y, w, h,
      members: members.length,
    });
  }
  return rects;
}
