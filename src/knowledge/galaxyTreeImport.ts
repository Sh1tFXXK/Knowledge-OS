import type { TreeNode } from '../types';
import {
  cloneTree,
  collectTreeReferencesByNodeRef,
  findTreeParent,
  findTreeNodeById,
} from './treeUtils';

export interface GalaxyTreeImportFacet {
  id: string;
  label: string;
}

export interface GalaxyTreeImportItem {
  nodeId: string;
  label: string;
  /** 概念所属的全部星系面；不同面会落到各自领域，形成目录树多领域引用。 */
  facets: readonly GalaxyTreeImportFacet[];
}

export interface GalaxyTreeImportPlan {
  tree: TreeNode;
  /** 新挂载的概念节点（按 nodeId 去重）；同一概念可能产生多条目录引用。 */
  importedNodeIds: string[];
  /** 目录树是否发生变化（含旧星系目录的迁移）。 */
  changed: boolean;
}

/** Python 语言节点：仅 Python 专属概念仍挂在这里。 */
export const PYTHON_GALAXY_NODE_REF = 'k_1794726685329_3qryer';
/** 通用面向对象领域锚点：编程范式/面向对象。 */
const OOP_DOMAIN_NODE_REF = 'k_1782834118965_n5r1fr';
/** 找不到领域锚点时的兜底父目录：编程语言。 */
const PROGRAMMING_LANGUAGES_NODE_REF = 'k_acm2012_software_notations_tools_programming_languages';
/** 旧版把所有星系概念塞进这个顶层目录；现在只作为迁移来源，不再新建。 */
const LEGACY_IMPORT_ROOT_ID = 'galaxy-import';
/** 领域文件夹沿用旧 id，保证迁移与重复导入幂等。 */
const FOLDER_ID_PREFIX = 'galaxy-import';
/** Python 数据模型分组：旧「面向对象」文件夹迁到这里，避免把 OOP 范式算成 Python 专属。 */
const PYTHON_DATA_MODEL_FOLDER_ID = 'galaxy-import-python-data-model';
const PYTHON_DATA_MODEL_FOLDER_LABEL = '数据模型';
/** 通用 OOP 锚点缺失时的降级分组 id，避免和 Python 数据模型文件夹撞 id。 */
const OOP_FALLBACK_FOLDER_ID = 'galaxy-import-domain-oop';

interface ImportContext {
  changed: boolean;
}

interface FacetDestination {
  /** 概念真正的领域锚点。命中后按 flat / folderLabel 决定是否再建一层分组。 */
  anchorRef: string;
  /** 领域锚点被删除时的降级路径；绝不降级回 Python。 */
  fallbackAnchorRefs?: readonly string[];
  /** true = 直接挂到领域锚点下；false/未填 = 在锚点下按 facet 标签建组。 */
  flat?: boolean;
  /** 固定分组名；未填时使用 facet.label。 */
  folderLabel?: string;
  /** 降级到 fallback 锚点时使用的分组名。 */
  fallbackFolderLabel?: string;
  /** 固定分组 id；未填时使用 `galaxy-import-${facet.id}`。 */
  folderId?: string;
}

/**
 * 星系面 → 目录树领域锚点。
 *
 * facet 只是星系里的分组提示，不是所有权声明：
 * - 「面向对象」默认落到通用领域「编程范式/面向对象」；
 * - 只有 Python 专属的数据模型概念（dunder、property、dataclass 等）由
 *   `PYTHON_DATA_MODEL_NODE_REFS` 覆盖到「python/数据模型」；
 * - 关键字、内置类型、函数、模块、异常这些 Python 专属面才留在 Python；
 * - 词法分析、Token、编译原理、类型理论、数据结构、内存管理、协议抽象、
 *   函数式编程回到各自领域。
 *
 * 未登记的面不再默认塞进 Python：宁可不导入，也不制造错误归属。
 */
const FACET_DESTINATIONS: Record<string, FacetDestination> = {
  // 面向对象是通用编程范式，默认落通用 OOP；Python 数据模型概念见概念级覆盖。
  cat_data_model: {
    anchorRef: OOP_DOMAIN_NODE_REF,
    fallbackAnchorRefs: [PROGRAMMING_LANGUAGES_NODE_REF],
    flat: true,
    folderId: OOP_FALLBACK_FOLDER_ID,
    fallbackFolderLabel: '面向对象',
  },
  // Python 专属面：关键字、内置类型、函数、模块、异常。
  cat_keywords: {
    anchorRef: PYTHON_GALAXY_NODE_REF,
    folderLabel: '关键字',
  },
  cat_builtin_types: {
    anchorRef: PYTHON_GALAXY_NODE_REF,
    folderLabel: '数据类型',
  },
  cat_functions_scope: {
    anchorRef: PYTHON_GALAXY_NODE_REF,
    folderLabel: '函数',
  },
  cat_modules: {
    anchorRef: PYTHON_GALAXY_NODE_REF,
    folderLabel: '模块系统',
  },
  cat_exceptions: {
    anchorRef: PYTHON_GALAXY_NODE_REF,
    folderLabel: '异常体系',
  },
  // 词法分析属于编程语言理论，不再挂在 Python 下。
  cat_lexical_analysis: {
    anchorRef: 'asplit_lexical_analysis',
    fallbackAnchorRefs: ['k_1784820871642_lporyx', PROGRAMMING_LANGUAGES_NODE_REF],
    flat: true,
    fallbackFolderLabel: '词法分析',
  },
  // Token 是词法分析的下一层，保留独立分组。
  cat_tokens: {
    anchorRef: 'asplit_lexical_analysis',
    fallbackAnchorRefs: ['k_1784820871642_lporyx', PROGRAMMING_LANGUAGES_NODE_REF],
    folderLabel: 'Token',
  },
  domain_plt: {
    anchorRef: 'k_1784820871642_lporyx',
    fallbackAnchorRefs: [PROGRAMMING_LANGUAGES_NODE_REF],
    flat: true,
    fallbackFolderLabel: '编程语言理论',
  },
  domain_compiler: {
    anchorRef: 'theory_domain_compiler_principles',
    fallbackAnchorRefs: [PROGRAMMING_LANGUAGES_NODE_REF],
    flat: true,
    fallbackFolderLabel: '编译原理',
  },
  domain_type_theory: {
    anchorRef: 'theory_domain_type_theory',
    fallbackAnchorRefs: [PROGRAMMING_LANGUAGES_NODE_REF],
    flat: true,
    fallbackFolderLabel: '类型理论',
  },
  domain_data_structures: {
    anchorRef: 'theory_domain_data_structures',
    fallbackAnchorRefs: ['n_6dgtsmpj', PROGRAMMING_LANGUAGES_NODE_REF],
    flat: true,
    fallbackFolderLabel: '数据结构',
  },
  domain_memory: {
    anchorRef: 'k_1783263380028_2hhr2a',
    fallbackAnchorRefs: [PROGRAMMING_LANGUAGES_NODE_REF],
    flat: true,
    fallbackFolderLabel: '内存管理',
  },
  domain_protocol: {
    anchorRef: 'k_1783183396947_46zdou',
    fallbackAnchorRefs: [PROGRAMMING_LANGUAGES_NODE_REF],
    folderLabel: '协议抽象',
  },
  domain_fp: {
    anchorRef: 'k_1783183396947_46zdou',
    fallbackAnchorRefs: [PROGRAMMING_LANGUAGES_NODE_REF],
    folderLabel: '函数式编程',
  },
};

/** 通用 OOP 概念：节点池里沿用了 Python 侧节点，但归属是通用领域。 */
const GENERAL_OOP_DESTINATION: FacetDestination = {
  anchorRef: OOP_DOMAIN_NODE_REF,
  fallbackAnchorRefs: [PROGRAMMING_LANGUAGES_NODE_REF],
  flat: true,
  folderId: OOP_FALLBACK_FOLDER_ID,
  fallbackFolderLabel: '面向对象',
};

/**
 * 导入分组文件夹 → 领域章节节点。
 *
 * galaxy-import-* 文件夹过去只是纯容器（无 nodeRef），索引里点不开任何视图。
 * 这里把每个领域文件夹锚到节点池的真实章节节点：协议抽象/函数式编程复用
 * 现成章节（k_py_a04_2 / k_py_a05），其余指向 k_py_ch_* 概览节点。
 */
const FACET_FOLDER_NODE_REFS: Readonly<Record<string, string>> = {
  'galaxy-import-domain_protocol': 'k_py_a04_2',
  'galaxy-import-domain_fp': 'k_py_a05',
  'galaxy-import-cat_tokens': 'k_py_ch_token',
  'galaxy-import-cat_keywords': 'k_py_ch_keywords',
  'galaxy-import-cat_functions_scope': 'k_py_ch_functions',
  'galaxy-import-python-data-model': 'k_py_ch_data_model',
  'galaxy-import-cat_modules': 'k_py_ch_modules',
  'galaxy-import-cat_builtin_types': 'k_py_ch_builtin_types',
  'galaxy-import-cat_exceptions': 'k_py_ch_exceptions',
};

/** Python 数据模型概念：只属于 Python 实现层。 */
const PYTHON_DATA_MODEL_DESTINATION: FacetDestination = {
  anchorRef: PYTHON_GALAXY_NODE_REF,
  folderId: PYTHON_DATA_MODEL_FOLDER_ID,
  folderLabel: PYTHON_DATA_MODEL_FOLDER_LABEL,
};

/**
 * Python 数据模型专属节点。
 *
 * 这些概念描述的是 Python 的实现细节（dunder 协议、绑定方法、property、
 * dataclass、Enum、身份/类型/值等），不是通用 OOP 理论，因此留在 Python 下。
 * 通用 OOP 概念（类、属性、对象、继承、元类、方法、MRO、多继承、鸭子类型、
 * 抽象基类）不走这张表。
 */
const PYTHON_DATA_MODEL_NODE_REFS: ReadonlySet<string> = new Set([
  'k_py_n214', // 身份
  'k_py_n215', // 类型
  'k_py_n216', // 值
  'k_py_n266', // super()
  'k_py_n258', // __dict__
  'k_py_n259', // __slots__
  'k_py_n270', // property
  'k_py_n271', // 描述符
  'k_py_n272', // 元类（Python 实现）
  'k_py_n273', // __init_subclass__
  'k_py_n274', // 名称改写
  'k_py_n275', // dataclass
  'k_py_n277', // Enum
  'k_py_n254', // 类对象
  'k_py_n255', // 实例对象
  'k_py_n256', // 类属性
  'k_py_n264', // 继承（Python 语义）
  'k_py_n260', // 实例方法
  'k_py_n261', // 类方法
  'k_py_n262', // 静态方法
  'k_py_n279', // __init__
  'k_galaxy_method_magic', // 魔术协议方法
  'k_py_n278', // __new__
  'k_py_n235', // __del__
  'k_py_n281', // __str__
  'k_py_n280', // __repr__
  'k_py_n293', // __len__
  'k_py_n294', // __getitem__
  'k_py_n295', // __setitem__
  'k_py_n298', // __iter__
  'k_py_n299', // __next__
  'k_py_n308', // __enter__
  'k_py_n309', // __exit__
  'k_py_n313', // __call__
  'k_py_n289', // __getattr__
  'k_py_n290', // __setattr__
]);

/**
 * 通用 OOP 节点：已由「编程范式/面向对象」或新的概念节点承接。
 *
 * 旧版导入把整个「面向对象」面塞进 Python，这些通用概念因此留在
 * `python/面向对象` 下；文件夹改名为「数据模型」时要把它们剔出去。
 * 其中 `k_py_n265` / `k_py_n267` / `k_py_n268` /
 * `k_galaxy_oop_multi_inheritance` 是旧星系块用过的 Python 侧节点，
 * 现在分别由 `k_oop_mro` / `k_oop_duck_typing` / `k_oop_abc` /
 * `k_oop_multi_inheritance` 承接。
 */
const GENERAL_OOP_NODE_REFS: ReadonlySet<string> = new Set([
  'k_1782836111549_qetpvx', // 类
  'k_1784128568399_dmfdv7', // 属性
  'k_1783238676302_ggr3kg', // 对象
  'k_1783167541244_d3d092', // 继承
  'k_class_programming_metaclass', // 元类
  'k_1784169555803_adzqks', // 方法
  'k_oop_mro', // MRO
  'k_oop_multi_inheritance', // 多继承
  'k_oop_duck_typing', // 鸭子类型
  'k_oop_abc', // 抽象基类
  'k_py_n265', // 旧版 MRO
  'k_py_n267', // 旧版鸭子类型
  'k_py_n268', // 旧版抽象基类
  'k_galaxy_oop_multi_inheritance', // 旧版多继承
]);

/** 已被通用节点取代的旧版概念：从任何自动导入分组里清掉，避免同一概念出现两条。 */
const LEGACY_OOP_NODE_REFS: ReadonlySet<string> = new Set([
  'k_py_n265',
  'k_py_n267',
  'k_py_n268',
  'k_galaxy_oop_multi_inheritance',
]);

/**
 * 概念级覆盖：key = nodeId，value = facetId → 目标。
 *
 * 只覆盖指定 facet，不影响同一节点在其他领域的引用（例如抽象基类同时属于
 * 协议抽象）。通用 OOP 节点即使沿用 Python 侧节点 id，也落到通用 OOP 领域。
 */
const CONCEPT_FACET_DESTINATIONS: Readonly<
  Record<string, Readonly<Record<string, FacetDestination>>>
> = {
  k_py_n265: { cat_data_model: GENERAL_OOP_DESTINATION }, // MRO
  k_py_n267: { cat_data_model: GENERAL_OOP_DESTINATION }, // 鸭子类型
  k_py_n268: { cat_data_model: GENERAL_OOP_DESTINATION }, // 抽象基类
  k_galaxy_oop_multi_inheritance: { cat_data_model: GENERAL_OOP_DESTINATION }, // 多继承
};

function conceptDestination(nodeId: string, facetId: string): FacetDestination | undefined {
  if (facetId === 'cat_data_model' && PYTHON_DATA_MODEL_NODE_REFS.has(nodeId)) {
    return PYTHON_DATA_MODEL_DESTINATION;
  }
  return CONCEPT_FACET_DESTINATIONS[nodeId]?.[facetId];
}

function findTreeNodeByNodeRef(root: TreeNode, nodeRef: string): TreeNode | null {
  const references = collectTreeReferencesByNodeRef(root, nodeRef);
  return references.length > 0 ? findTreeNodeById(root, references[0].treeNodeId) : null;
}

function collectNodes(root: TreeNode): TreeNode[] {
  return [root, ...(root.children ?? []).flatMap(collectNodes)];
}

function hasNodeRef(root: TreeNode, nodeRef: string): boolean {
  if (root.nodeRef === nodeRef) return true;
  return (root.children ?? []).some((child) => hasNodeRef(child, nodeRef));
}

function removeNode(tree: TreeNode, nodeId: string, ctx: ImportContext): boolean {
  const parent = findTreeParent(tree, nodeId);
  if (!parent?.children) return false;
  const nextChildren = parent.children.filter((child) => child.id !== nodeId);
  if (nextChildren.length === parent.children.length) return false;
  parent.children = nextChildren;
  ctx.changed = true;
  return true;
}

/** 递归摘掉指定 nodeRef 的子树；用于把通用概念从 Python 数据模型里清出去。 */
function pruneNodeRefs(
  root: TreeNode,
  refs: ReadonlySet<string>,
  ctx: ImportContext,
): void {
  if (!root.children?.length) return;
  const kept = root.children.filter(
    (child) => !(child.nodeRef && refs.has(child.nodeRef)),
  );
  if (kept.length !== root.children.length) {
    root.children = kept;
    ctx.changed = true;
  }
  for (const child of root.children) pruneNodeRefs(child, refs, ctx);
}

/** 把来源节点的子目录并入目标，按目录 id 与叶子 nodeRef 去重。 */
function mergeChildren(target: TreeNode, source: TreeNode, ctx: ImportContext): void {
  if (!target.children) target.children = [];
  const targetIds = new Set(target.children.map((child) => child.id));
  const targetRefs = new Set(
    collectNodes(target)
      .map((node) => node.nodeRef)
      .filter((ref): ref is string => Boolean(ref)),
  );

  for (const child of source.children ?? []) {
    if (targetIds.has(child.id)) continue;
    if (child.nodeRef && targetRefs.has(child.nodeRef)) continue;
    target.children.push(child);
    targetIds.add(child.id);
    if (child.nodeRef) targetRefs.add(child.nodeRef);
    ctx.changed = true;
  }
}

function attachNode(tree: TreeNode, node: TreeNode, anchor: TreeNode, ctx: ImportContext): void {
  if (node === anchor || findTreeNodeById(node, anchor.id)) return;
  const parent = findTreeParent(tree, node.id);
  if (!parent) return;
  if (parent === anchor) return;
  parent.children = (parent.children ?? []).filter((child) => child.id !== node.id);
  if (!anchor.children) anchor.children = [];
  anchor.children.push(node);
  ctx.changed = true;
}

/** 把已有领域文件夹搬到锚点下；同 id 文件夹已存在时合并。 */
function attachFolder(
  tree: TreeNode,
  folder: TreeNode,
  anchor: TreeNode,
  ctx: ImportContext,
): void {
  const existing = (anchor.children ?? []).find((child) => child.id === folder.id);
  if (existing && existing !== folder) {
    mergeChildren(existing, folder, ctx);
    removeNode(tree, folder.id, ctx);
    return;
  }
  if (existing === folder) return;
  attachNode(tree, folder, anchor, ctx);
}

/** 把「词法分析」这类与领域锚点同义的旧文件夹拍平，叶子直接挂到锚点下。 */
function flattenFolder(
  tree: TreeNode,
  folder: TreeNode,
  anchor: TreeNode,
  ctx: ImportContext,
): void {
  if (folder === anchor || findTreeNodeById(folder, anchor.id)) return;
  if (!anchor.children) anchor.children = [];

  const folderIds = new Set(collectNodes(folder).map((node) => node.id));
  const existingIds = new Set(
    collectNodes(anchor)
      .filter((node) => !folderIds.has(node.id))
      .map((node) => node.id),
  );
  const existingRefs = new Set(
    collectNodes(anchor)
      .filter((node) => !folderIds.has(node.id))
      .map((node) => node.nodeRef)
      .filter((ref): ref is string => Boolean(ref)),
  );

  for (const child of folder.children ?? []) {
    if (existingIds.has(child.id)) continue;
    if (child.nodeRef && existingRefs.has(child.nodeRef)) continue;
    anchor.children.push(child);
    existingIds.add(child.id);
    if (child.nodeRef) existingRefs.add(child.nodeRef);
    ctx.changed = true;
  }

  removeNode(tree, folder.id, ctx);
}

function ensureFolder(
  anchor: TreeNode,
  folderId: string,
  folderLabel: string,
  ctx: ImportContext,
): TreeNode {
  if (!anchor.children) anchor.children = [];
  let folder = anchor.children.find((child) => child.id === folderId);
  if (!folder) {
    folder = {
      id: folderId,
      name: folderLabel,
      count: 0,
      children: [],
      // 文件夹挂上领域章节节点：索引里可点开视图，不再是无锚点的纯容器。
      nodeRef: FACET_FOLDER_NODE_REFS[folderId],
    };
    anchor.children.push(folder);
    ctx.changed = true;
  } else {
    if (!folder.children) folder.children = [];
    if (folder.name !== folderLabel) {
      folder.name = folderLabel;
      ctx.changed = true;
    }
    // 旧档迁移：导入文件夹缺 nodeRef 时补上，让索引项获得可点开的视图。
    if (!folder.nodeRef) {
      const ref = FACET_FOLDER_NODE_REFS[folderId];
      if (ref) {
        folder.nodeRef = ref;
        ctx.changed = true;
      }
    }
  }
  return folder;
}

function ensurePythonAnchor(tree: TreeNode, ctx: ImportContext): TreeNode {
  const existing = findTreeNodeByNodeRef(tree, PYTHON_GALAXY_NODE_REF);
  if (existing) return existing;

  // 锚点被删过时补回来，优先挂在「编程语言」下，避免又长出一个顶层目录。
  const parent = findTreeNodeByNodeRef(tree, PROGRAMMING_LANGUAGES_NODE_REF);
  const anchor: TreeNode = {
    id: 'galaxy-python',
    name: 'Python',
    count: 0,
    nodeRef: PYTHON_GALAXY_NODE_REF,
    children: [],
  };
  if (parent) {
    if (!parent.children) parent.children = [];
    parent.children.push(anchor);
  } else {
    if (!tree.children) tree.children = [];
    tree.children.push(anchor);
  }
  ctx.changed = true;
  return anchor;
}

function isPythonFacet(facetId: string): boolean {
  return FACET_DESTINATIONS[facetId]?.anchorRef === PYTHON_GALAXY_NODE_REF;
}

/** 领域面优先，Python 面最后；同一概念先落真正领域，再补 Python 引用。 */
function orderedFacets(item: GalaxyTreeImportItem): GalaxyTreeImportFacet[] {
  return [...item.facets].sort((left, right) => (
    Number(isPythonFacet(left.id)) - Number(isPythonFacet(right.id))
  ));
}

interface ResolvedDestination {
  anchor: TreeNode;
  /** null = 直接挂到锚点下。 */
  folderLabel: string | null;
  /** 固定分组 id；未填时由调用方按 facet.id 生成。 */
  folderId?: string;
}

function resolveFacetDestination(
  tree: TreeNode,
  facet: GalaxyTreeImportFacet,
  nodeId: string,
  ctx: ImportContext,
): ResolvedDestination | null {
  // 概念级覆盖优先于 facet 默认：同一个 facet 里可以既有通用概念，也有语言专属概念。
  const config = conceptDestination(nodeId, facet.id) ?? FACET_DESTINATIONS[facet.id];
  if (!config) {
    // 未登记的面不再默认塞进 Python：宁可不导入，也不制造错误归属。
    return null;
  }

  if (config.anchorRef === PYTHON_GALAXY_NODE_REF) {
    return {
      anchor: ensurePythonAnchor(tree, ctx),
      folderLabel: config.flat ? null : config.folderLabel ?? facet.label,
      folderId: config.folderId,
    };
  }

  const primary = findTreeNodeByNodeRef(tree, config.anchorRef);
  if (primary) {
    return {
      anchor: primary,
      folderLabel: config.flat ? null : config.folderLabel ?? facet.label,
      folderId: config.folderId,
    };
  }

  for (const ref of config.fallbackAnchorRefs ?? []) {
    const anchor = findTreeNodeByNodeRef(tree, ref);
    if (anchor) {
      return {
        anchor,
        folderLabel: config.fallbackFolderLabel ?? config.folderLabel ?? facet.label,
        folderId: config.folderId,
      };
    }
  }

  return null;
}

/**
 * 迁移历史数据：
 * - 旧顶层「星系概念」外壳拆掉，剩下的子目录并回 Python；
 * - 已存在的 galaxy-import-* 领域文件夹搬到新的领域锚点；
 * - 与领域锚点同义的旧文件夹（如 Python/词法分析）拍平到锚点下。
 */
function migrateLegacyFacetPlacement(tree: TreeNode, ctx: ImportContext): void {
  const folders = collectNodes(tree).filter(
    (node) => node.id.startsWith(`${FOLDER_ID_PREFIX}-`),
  );

  for (const folder of folders) {
    // 旧版把「面向对象」整体挂在 Python 下；它实际是 Python 数据模型。
    // 改 id/name 后留在 Python，并剔掉已经由通用 OOP 领域承接的概念。
    const isPythonDataModel =
      folder.id === `${FOLDER_ID_PREFIX}-cat_data_model`
      || folder.id === PYTHON_DATA_MODEL_FOLDER_ID;

    // 所有自动导入分组都清掉被通用节点取代的旧概念，避免同一概念出现两条。
    pruneNodeRefs(
      folder,
      isPythonDataModel ? GENERAL_OOP_NODE_REFS : LEGACY_OOP_NODE_REFS,
      ctx,
    );

    if (isPythonDataModel) {
      if (folder.id !== PYTHON_DATA_MODEL_FOLDER_ID) {
        folder.id = PYTHON_DATA_MODEL_FOLDER_ID;
        ctx.changed = true;
      }
      if (folder.name !== PYTHON_DATA_MODEL_FOLDER_LABEL) {
        folder.name = PYTHON_DATA_MODEL_FOLDER_LABEL;
        ctx.changed = true;
      }
      attachFolder(tree, folder, ensurePythonAnchor(tree, ctx), ctx);
      continue;
    }

    const facetId = folder.id.slice(FOLDER_ID_PREFIX.length + 1);
    if (!facetId) continue;

    const destination = resolveFacetDestination(
      tree,
      { id: facetId, label: folder.name },
      '',
      ctx,
    );
    if (!destination) continue;

    if (destination.folderLabel === null) {
      flattenFolder(tree, folder, destination.anchor, ctx);
    } else {
      if (folder.name !== destination.folderLabel) {
        folder.name = destination.folderLabel;
        ctx.changed = true;
      }
      // 旧档迁移：分组文件夹缺 nodeRef 时补上领域章节引用（索引里可点开视图）。
      if (!folder.nodeRef) {
        const ref = FACET_FOLDER_NODE_REFS[folder.id];
        if (ref) {
          folder.nodeRef = ref;
          ctx.changed = true;
        }
      }
      attachFolder(tree, folder, destination.anchor, ctx);
    }
  }

  const wrapper = findTreeNodeById(tree, LEGACY_IMPORT_ROOT_ID);
  if (!wrapper) return;
  const python = ensurePythonAnchor(tree, ctx);
  for (const child of [...(wrapper.children ?? [])]) {
    attachNode(tree, child, python, ctx);
  }
  removeNode(tree, wrapper.id, ctx);
}

/**
 * 把星系知识点挂到各自领域，不再统一塞进 Python。
 *
 * 落位分两层：
 * 1. facet 默认决定概念的大类（面向对象 → 编程范式/面向对象）；
 * 2. 概念级覆盖处理语言专属例外（Python 数据模型 → python/数据模型）。
 *
 * 同一概念可以同时出现在多个领域：例如 list 同时出现在「Python / 数据类型」
 * 和「数据结构」，with 同时出现在「Python / 关键字」「协议抽象」「内存管理」。
 * 每个领域只挂一次；重复执行幂等。已有手工挂载不会被覆盖或删除。
 */
export function planGalaxyTreeImport(
  root: TreeNode,
  items: readonly GalaxyTreeImportItem[],
  createId: () => string,
): GalaxyTreeImportPlan {
  const ctx: ImportContext = { changed: false };
  const tree = cloneTree(root);

  migrateLegacyFacetPlacement(tree, ctx);

  const sortedItems = [...items].sort((left, right) => {
    const leftFacet = orderedFacets(left)[0]?.label ?? '';
    const rightFacet = orderedFacets(right)[0]?.label ?? '';
    return (
      leftFacet.localeCompare(rightFacet, 'zh-CN')
      || left.label.localeCompare(right.label, 'zh-CN')
      || left.nodeId.localeCompare(right.nodeId)
    );
  });

  const importedNodeIds = new Set<string>();
  for (const item of sortedItems) {
    let mounted = false;
    const visitedAnchors = new Set<string>();

    for (const facet of orderedFacets(item)) {
      const destination = resolveFacetDestination(tree, facet, item.nodeId, ctx);
      if (!destination) continue;
      if (visitedAnchors.has(destination.anchor.id)) continue;
      visitedAnchors.add(destination.anchor.id);

      let parent = destination.anchor;
      if (destination.folderLabel) {
        parent = ensureFolder(
          destination.anchor,
          destination.folderId ?? `${FOLDER_ID_PREFIX}-${facet.id}`,
          destination.folderLabel,
          ctx,
        );
      }
      // 只检查实际落位点，不检查整个领域锚点：领域锚点可能嵌套（例如
      // 「协议抽象」在「编程范式」下），祖先锚点里的挂载不该挡住子领域引用。
      if (hasNodeRef(parent, item.nodeId)) continue;

      if (!parent.children) parent.children = [];
      parent.children.push({
        id: createId(),
        name: item.label,
        count: 0,
        nodeRef: item.nodeId,
        children: undefined,
      });
      ctx.changed = true;
      mounted = true;
    }

    if (mounted) importedNodeIds.add(item.nodeId);
  }

  return {
    tree,
    importedNodeIds: [...importedNodeIds],
    changed: ctx.changed,
  };
}
