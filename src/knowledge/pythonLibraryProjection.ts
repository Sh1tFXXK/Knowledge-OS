/**
 * 把 node-pool 里的全量 Python 节点投影成星系图可渲染的积木底册。
 *
 * 关系图原先只收录 237 个手工积木；节点库里还有 570+ 个已规范化、但尚未
 * 上图的原概念。这里按「概念 → 领域」的确定性规则把它们投影成只读积木：
 * - 已有积木已经覆盖的节点不重复生成（一个概念全图只出现一次）；
 * - 未覆盖的节点生成 `lib_<nodeId>` 积木，并挂到唯一领域管辖边；
 * - 缺失的领域补一个 `domain_*` 管辖者积木。
 *
 * 投影是纯函数，只在星系视图运行时展开，不写回 data/concept-blocks.json，
 * 因此积木画布不受影响。node --test 可直接覆盖分类与去重语义。
 */
import type { NodeIndexEntry } from '../types';
import type { BlockConnection, BlockItem } from './conceptBlocks';

export interface LibraryDomainDef {
  id: string;
  label: string;
  color: string;
  desc: string;
}

/** 全量 Python 节点库的领域划分。既覆盖原 15 个领域，也补上语言外围领域。 */
export const LIBRARY_DOMAINS: readonly LibraryDomainDef[] = [
  { id: 'cat_tokens', label: 'Token', color: '#06b6d4', desc: '词法记号：运算符、定界符、字面量记号' },
  { id: 'cat_keywords', label: '关键字', color: '#ec4899', desc: '保留字与软关键字' },
  { id: 'cat_lexical_analysis', label: '词法分析', color: '#06b6d4', desc: '字符流切分、字面量细节、行结构与注释' },
  { id: 'domain_statements', label: '语句与控制流', color: '#fb7185', desc: '赋值、分支、循环、异常与复合语句' },
  { id: 'domain_expressions', label: '表达式', color: '#a78bfa', desc: '原子、显示、推导式、运算与优先级' },
  { id: 'cat_data_model', label: '面向对象', color: '#8b5cf6', desc: '对象模型、类与实例、方法契约与魔术协议' },
  { id: 'cat_functions_scope', label: '函数', color: '#f59e0b', desc: '函数抽象、参数、返回值与作用域闭包' },
  { id: 'cat_builtin_types', label: '数据类型', color: '#3b82f6', desc: '内置核心数据类型与单例' },
  { id: 'domain_builtin_functions', label: '内置函数', color: '#38bdf8', desc: '语言内置函数与反射工具' },
  { id: 'cat_exceptions', label: '异常体系', color: '#ef4444', desc: '异常继承树、抛出捕获、异常组与警告' },
  { id: 'domain_protocol', label: '协议抽象', color: '#8b5cf6', desc: '上下文管理器、迭代协议与抽象契约' },
  { id: 'domain_fp', label: '函数式编程', color: '#f59e0b', desc: '一等函数、生成器、惰性与高阶组合' },
  { id: 'domain_concurrency', label: '并发模型', color: '#2dd4bf', desc: '协程、线程、进程、GIL 与隔离模型' },
  { id: 'domain_type_theory', label: '类型理论', color: '#3b82f6', desc: '注解、泛型、联合类型与多态约束' },
  { id: 'cat_modules', label: '模块系统', color: '#f97316', desc: 'import 语法、模块包对象与导入机制' },
  { id: 'domain_compiler', label: '编译原理', color: '#06b6d4', desc: '解析、符号表、字节码与解释循环' },
  { id: 'domain_memory', label: '内存管理', color: '#10b981', desc: '引用计数、垃圾回收、分配器与弱引用' },
  { id: 'domain_interop', label: 'C 扩展与互操作', color: '#84cc16', desc: 'C API、ctypes、Cython、PyO3 与稳定 ABI' },
  { id: 'domain_stdlib', label: '标准库', color: '#fb923c', desc: '文本、容器、数学、文件、网络与系统模块' },
  { id: 'domain_toolchain', label: '工程工具链', color: '#facc15', desc: '测试、检查、打包、依赖与发布工具' },
  { id: 'domain_runtime', label: '运行时与性能', color: '#a3e635', desc: '调试、追踪、性能分析与解释器运行时' },
  { id: 'domain_ecosystem', label: '语言实现与治理', color: '#94a3b8', desc: '解释器实现分流、PEP、发布与社区治理' },
  { id: 'domain_overview', label: '知识体系分层', color: '#e879f9', desc: '总览、分层结构与概念分层示例' },
  // 理论根基：原关系图已有的分析哲学分面，这里保留并补充公理成员。
  { id: 'domain_plt', label: '编程语言理论 (PLT)', color: '#ec4899', desc: '文法、作用域、求值与计算模型' },
  { id: 'domain_data_structures', label: '数据结构', color: '#10b981', desc: '序列、映射、集合与算法原语' },
];

const DOMAIN_BY_ID = new Map(LIBRARY_DOMAINS.map((domain) => [domain.id, domain]));

/** 公理节点 → 领域。按 id 的 aNN / aNN_k 精确映射，避免用标签猜。 */
const AXIOM_DOMAIN: Readonly<Record<string, string>> = {
  a01: 'domain_plt',
  a02: 'domain_plt',
  a02_2: 'domain_plt',
  a03: 'domain_type_theory',
  a03_2: 'domain_type_theory',
  a04: 'cat_data_model',
  a04_2: 'domain_protocol',
  a05: 'domain_fp',
  a05_2: 'domain_fp',
  a06: 'domain_memory',
  a06_2: 'domain_memory',
  a07: 'domain_concurrency',
  a07_2: 'domain_concurrency',
  a07_3: 'domain_concurrency',
  a08: 'domain_data_structures',
  a08_2: 'domain_data_structures',
  a09: 'domain_compiler',
  a09_2: 'domain_runtime',
  a10: 'domain_interop',
  a10_2: 'domain_interop',
  a11: 'domain_toolchain',
  a11_2: 'domain_toolchain',
  a11_3: 'domain_runtime',
  a12: 'domain_overview',
};

/**
 * 手工积木 id → 节点 id。
 *
 * 这些积木没有 nodeId，但表达的就是节点库里的同名概念。映射后不再为它们
 * 生成第二份投影积木，保证「一个概念全图只出现一次」。
 * 领域管辖者（domain_plt 等）同时充当对应理论公理的落地块。
 */
export const CURATED_BLOCK_NODE_ALIASES: Readonly<Record<string, string>> = {
  model_identity: 'k_py_n214',
  model_type: 'k_py_n215',
  model_value: 'k_py_n216',
  // 通用 OOP 概念优先指向通用节点；Python 专属的类对象 / 实例对象 / 继承语义
  // 仍保留在 Python 分支，不再占用这些星系块的联动入口。
  oop_class: 'k_1782836111549_qetpvx',
  oop_attribute: 'k_1784128568399_dmfdv7',
  oop_instance: 'k_1783238676302_ggr3kg',
  oop_inheritance: 'k_1783167541244_d3d092',
  oop_metaclass: 'k_class_programming_metaclass',
  oop_multi_inheritance: 'k_oop_multi_inheritance',
  method_magic: 'k_galaxy_method_magic',
  oop_mro: 'k_oop_mro',
  oop_super: 'k_py_n266',
  oop_duck_typing: 'k_oop_duck_typing',
  oop_abc: 'k_oop_abc',
  oop_dict: 'k_py_n258',
  oop_slots: 'k_py_n259',
  oop_descriptor: 'k_py_n271',
  oop_property: 'k_py_n270',
  oop_init_subclass: 'k_py_n273',
  oop_name_mangling: 'k_py_n274',
  oop_dataclass: 'k_py_n275',
  oop_enum: 'k_py_n277',
  magic_new: 'k_py_n278',
  magic_del: 'k_py_n235',
  magic_str: 'k_py_n281',
  magic_repr: 'k_py_n280',
  magic_len: 'k_py_n293',
  magic_getitem: 'k_py_n294',
  magic_setitem: 'k_py_n295',
  magic_iter: 'k_py_n298',
  magic_next: 'k_py_n299',
  magic_enter: 'k_py_n308',
  magic_exit: 'k_py_n309',
  magic_call: 'k_py_n313',
  magic_getattr: 'k_py_n289',
  magic_setattr: 'k_py_n290',
  mech_generator: 'k_py_n473',
  func_closure: 'k_py_n233',
  scope_local: 'k_py_n226',
  scope_enclosing: 'k_py_n229',
  scope_global: 'k_py_n227',
  scope_builtin: 'k_py_n228',
  op_dot: 'k_py_n045',
  lex_lexer: 'k_py_n515',
  lex_pattern: 'k_galaxy_lex_pattern',
  lex_lexeme: 'k_galaxy_lex_lexeme',
  lex_whitespace: 'k_galaxy_lex_whitespace',
  lex_tok_literal: 'k_galaxy_lex_tok_literal',
  dim_grammar: 'k_galaxy_dim_grammar',
  dim_tokenize: 'k_galaxy_dim_tokenize',
  lex_symbol_table: 'k_py_n517',
  lex_comment: 'k_py_n149',
  lex_tok_operator: 'k_py_n011',
  lex_tok_delimiter: 'k_py_n035',
  tok_type_name: 'k_py_n135',
  tok_type_number: 'k_py_n136',
  tok_type_string: 'k_py_n137',
  tok_type_op: 'k_py_n138',
  tok_type_fstring: 'k_py_n010',
  tok_type_newline: 'k_py_n139',
  tok_type_indent: 'k_py_n140',
  tok_type_dedent: 'k_py_n141',
  tok_type_endmarker: 'k_py_n142',
  domain_plt: 'k_py_a01',
  domain_type_theory: 'k_py_a03',
  domain_data_structures: 'k_py_a08',
  domain_protocol: 'k_py_a04_2',
  domain_fp: 'k_py_a05',
  domain_memory: 'k_py_a06',
  domain_compiler: 'k_py_a09',
};

/**
 * 积木层自造、但不在 792 个 canonical 节点里的节点。
 *
 * 它们不是概念，而是手工画布上的分组 / 容器 / 通用枢纽（「方法」「魔术协议方法」
 * 「语言规范分类」「tokenize 输出枚举」「作用域」等），或者 canonical 库里根本没有
 * 的补充概念（多继承、词素、空白、字面量）。星系图只呈现全量库本身，这些块在
 * 投影时整体移除；积木画布的原数据不受影响。
 */
export const SYNTHETIC_BLOCK_IDS: ReadonlySet<string> = new Set([
  'oop_multi_inheritance',
  'oop_method',
  'method_magic',
  'func_scope',
  'lex_pattern',
  'lex_lexeme',
  'dim_grammar',
  'dim_tokenize',
  'lex_whitespace',
  'lex_tok_literal',
]);

/**
 * 正文是代码 / 流程示例、而不是概念的 canonical 节点。
 *
 * 例如「并发示例」「uv 示例」「标准库判断示例」：它们讲的是怎么用，不是知识概念。
 * 星系图和全量清单不把它们当概念计数；节点池原数据保留。
 */
export function isExamplePythonNode(node: Pick<NodeIndexEntry, 'label'>): boolean {
  return /示例$/.test(node.label.trim());
}

/**
 * 手工补充的跨领域归属：节点的主领域之外，额外挂到这些领域。
 *
 * 标准库里的 `array` 是紧凑存放同类型数值的序列，既属于「标准库」，也属于
 * 「数据结构」；只按 id 段落分类会把它锁死在标准库里，图上看不到这层关系。
 */
export const CURATED_NODE_DOMAINS: Readonly<Record<string, readonly string[]>> = {
  // 标准库里的容器 / 算法模块：主领域仍是标准库，同时归入数据结构 / 数据类型。
  k_py_n576: ['domain_data_structures', 'cat_builtin_types'], // collections：deque / Counter / OrderedDict 等
  k_py_n577: ['domain_data_structures'], // heapq：堆 / 优先队列
  k_py_n578: ['domain_data_structures'], // bisect：有序列表二分查找
  k_py_n579: ['domain_data_structures', 'domain_concurrency'], // queue：线程安全队列
  k_py_n580: ['domain_data_structures', 'cat_builtin_types'], // array：紧凑同类型数值序列

  // 内置容器类型：主领域是数据类型，同时是数据结构。
  k_py_n319: ['domain_data_structures'], // bytes
  k_py_n320: ['domain_data_structures'], // bytearray
  k_py_n321: ['domain_data_structures'], // memoryview
  k_py_n323: ['domain_data_structures'], // tuple
  k_py_n326: ['domain_data_structures'], // frozenset
  k_py_n327: ['domain_data_structures'], // range

  // 迭代协议与调用栈：既属于原领域，也属于数据结构。
  k_py_n470: ['domain_data_structures'], // 可迭代对象
  k_py_n471: ['domain_data_structures'], // 迭代器
  k_py_n472: ['domain_data_structures'], // 迭代器协议
  k_py_n526: ['domain_data_structures'], // 求值栈
  k_py_n527: ['domain_data_structures'], // 栈帧
  k_py_n528: ['domain_data_structures'], // 调用栈
  k_py_n545: ['domain_data_structures'], // 队列（并发模型里的数据结构）
};

function classifyAtom(n: number): string {
  if (n <= 62) return 'cat_tokens';
  if (n <= 103) return 'cat_keywords';
  if (n <= 149) return 'cat_lexical_analysis';
  if (n <= 178) return 'domain_statements';
  if (n <= 212) return 'domain_expressions';
  if (n <= 224) return 'cat_data_model';
  if (n <= 253) return 'cat_functions_scope';
  if (n <= 313) return 'cat_data_model';
  if (n <= 333) return 'cat_builtin_types';
  if (n <= 383) return 'domain_builtin_functions';
  if (n <= 463) return 'cat_exceptions';
  if (n === 464) return 'domain_statements';
  if (n <= 469) return 'domain_protocol';
  if (n <= 477) return 'domain_fp';
  if (n <= 487) return 'domain_concurrency';
  if (n <= 499) return 'domain_type_theory';
  if (n <= 514) return 'cat_modules';
  if (n <= 532) return 'domain_compiler';
  if (n <= 539) return 'domain_memory';
  if (n <= 552) return 'domain_concurrency';
  if (n <= 570) return 'domain_interop';
  if (n <= 631) {
    if (n >= 615 && n <= 618) return 'domain_concurrency';
    if (n === 619 || n === 620) return 'domain_protocol';
    if (n === 625 || n === 626) return 'domain_compiler';
    if (n === 627 || n === 628) return 'domain_memory';
    if (n === 629) return 'cat_modules';
    if (n === 630 || n === 631) return 'domain_type_theory';
    return 'domain_stdlib';
  }
  if (n <= 641) {
    if (n === 632 || n === 633 || n === 637 || n === 639) return 'domain_toolchain';
    if (n === 634 || n === 635 || n === 636 || n === 638) return 'domain_runtime';
    return 'domain_stdlib';
  }
  if (n <= 657) return 'domain_toolchain';
  if (n <= 663) return 'domain_ecosystem';
  if (n <= 669) return 'domain_interop';
  if (n === 670) return 'domain_stdlib';
  if (n <= 732) return 'domain_toolchain';
  if (n <= 747) return 'domain_runtime';
  if (n <= 765) return 'domain_ecosystem';
  if (n === 769 || n === 770) return 'domain_stdlib';
  return 'domain_overview';
}

/** 少量手工补充分裂节点的 id（x01…）→ 领域。 */
const EXTRA_NODE_DOMAIN: Readonly<Record<string, string>> = {
  k_py_x01: 'domain_protocol',
  k_py_x02: 'domain_protocol',
  k_py_x03: 'domain_protocol',
  k_py_x04: 'cat_builtin_types',
  k_py_x05: 'cat_functions_scope',
  k_py_x06: 'cat_functions_scope',
};

/** 单概念节点 → 领域 id。未知形状退回「知识体系分层」，绝不丢节点。 */
export function classifyPythonNode(node: Pick<NodeIndexEntry, 'id' | 'tags'>): string {
  const axiom = /^k_py_a(\d+)(?:_(\d+))?$/.exec(node.id);
  if (axiom) {
    const key = `a${axiom[1]}${axiom[2] ? `_${axiom[2]}` : ''}`;
    return AXIOM_DOMAIN[key] ?? 'domain_overview';
  }
  const atom = /^k_py_n(\d+)(?:_\d+)?$/.exec(node.id);
  if (atom) return classifyAtom(Number(atom[1]));
  return EXTRA_NODE_DOMAIN[node.id] ?? 'domain_overview';
}

export interface LibraryProjection {
  blocks: BlockItem[];
  connections: BlockConnection[];
  /** 已经上图（有对应积木）的节点 id。 */
  graphedNodeIds: Set<string>;
  /** 全量节点 id → 唯一代表它的积木 id（手工积木、别名积木或自动积木）。 */
  blockIdByNodeId: Map<string, string>;
  /** 本次为补齐全量库新生成的节点 id → 积木 id。 */
  autoBlockByNodeId: Map<string, string>;
}

/**
 * 合并手工积木与全量节点库。
 *
 * 不修改入参；返回的新数组可直接交给 buildGalaxyGraph。
 */
export function projectPythonLibrary(
  baseBlocksInput: readonly BlockItem[],
  baseConnectionsInput: readonly BlockConnection[],
  nodes: readonly NodeIndexEntry[],
): LibraryProjection {
  // 先把积木层自造的节点整体摘掉，再算别名 / 自动补块，避免它们占用 canonical 节点的位置。
  const baseBlocks = baseBlocksInput.filter((block) => !SYNTHETIC_BLOCK_IDS.has(block.id));
  const baseConnections = baseConnectionsInput.filter(
    (connection) =>
      !SYNTHETIC_BLOCK_IDS.has(connection.sourceBlockId)
      && !SYNTHETIC_BLOCK_IDS.has(connection.targetBlockId),
  );
  const baseIds = new Set(baseBlocks.map((block) => block.id));
  const nodeIds = new Set(nodes.map((node) => node.id));

  // 一个节点只认一个积木：手工 nodeId 优先，其次别名积木，最后才新建。
  const blockIdByNodeId = new Map<string, string>();
  for (const block of baseBlocks) {
    if (!block.nodeId || !nodeIds.has(block.nodeId) || blockIdByNodeId.has(block.nodeId)) continue;
    blockIdByNodeId.set(block.nodeId, block.id);
  }
  for (const [blockId, nodeId] of Object.entries(CURATED_BLOCK_NODE_ALIASES)) {
    if (!baseIds.has(blockId) || !nodeIds.has(nodeId) || blockIdByNodeId.has(nodeId)) continue;
    blockIdByNodeId.set(nodeId, blockId);
  }
  const graphedNodeIds = new Set(blockIdByNodeId.keys());

  const blocks: BlockItem[] = baseBlocks.map((block) => ({ ...block }));
  const connections: BlockConnection[] = [...baseConnections];

  for (const domain of LIBRARY_DOMAINS) {
    if (baseIds.has(domain.id)) continue;
    blocks.push({
      id: domain.id,
      label: domain.label,
      desc: domain.desc,
      kind: 'governor',
      color: domain.color,
      x: 0,
      y: 0,
      isContainer: false,
    });
    baseIds.add(domain.id);
  }

  const autoBlockByNodeId = new Map<string, string>();
  for (const node of nodes) {
    if (graphedNodeIds.has(node.id)) continue;
    const domainId = classifyPythonNode(node);
    const domain = DOMAIN_BY_ID.get(domainId);
    const blockId = `lib_${node.id}`;
    blocks.push({
      id: blockId,
      nodeId: node.id,
      label: node.label,
      kind: 'auto',
      color: domain?.color ?? '#94a3b8',
      x: 0,
      y: 0,
      isContainer: false,
    });
    connections.push({
      id: `conn_lib_${node.id}`,
      sourceBlockId: domainId,
      targetBlockId: blockId,
      label: domain?.label ?? '全量节点',
      color: domain?.color,
    });
    graphedNodeIds.add(node.id);
    blockIdByNodeId.set(node.id, blockId);
    autoBlockByNodeId.set(node.id, blockId);
  }

  // 补充跨领域归属：一条领域管辖边 = 图上的一个 facet。array 因此成为
  // 标准库 ↔ 数据结构之间的桥梁节点，而不是只在标准库里当一个孤立的库函数。
  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  for (const [nodeId, domainIds] of Object.entries(CURATED_NODE_DOMAINS)) {
    const blockId = blockIdByNodeId.get(nodeId);
    const node = nodeById.get(nodeId);
    if (!blockId || !node) continue;
    const primaryDomain = classifyPythonNode(node);
    for (const domainId of domainIds) {
      if (domainId === primaryDomain) continue;
      const domain = DOMAIN_BY_ID.get(domainId);
      if (!domain) continue;
      connections.push({
        id: `conn_curated_domain_${domainId}_${nodeId}`,
        sourceBlockId: domainId,
        targetBlockId: blockId,
        label: domain.label,
        color: domain.color,
      });
    }
  }

  // 图上节点名一律用 canonical 标签：手工积木里的「实例 / 对象」「类 (Class)」
  // 这类复合名会让人误以为是一个新概念，而它实际就是节点库里的「实例对象」「类对象」。
  // 领域管辖者保留自己的领域名，不参与覆盖。
  const blockIdByNodeIdInverse = new Map<string, string>();
  for (const [nodeId, blockId] of blockIdByNodeId) blockIdByNodeIdInverse.set(blockId, nodeId);
  for (const block of blocks) {
    if (block.kind === 'governor' || block.id.startsWith('cat_') || block.id.startsWith('domain_')) continue;
    const nodeId = blockIdByNodeIdInverse.get(block.id);
    const node = nodeId ? nodeById.get(nodeId) : undefined;
    if (node) block.label = node.label;
  }

  return { blocks, connections, graphedNodeIds, blockIdByNodeId, autoBlockByNodeId };
}
