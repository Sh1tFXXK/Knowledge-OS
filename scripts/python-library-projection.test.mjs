import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CURATED_BLOCK_NODE_ALIASES,
  LIBRARY_DOMAINS,
  classifyPythonNode,
  isExamplePythonNode,
  projectPythonLibrary,
} from '../src/knowledge/pythonLibraryProjection.ts';
import { buildGalaxyGraph } from '../src/knowledge/galaxy.ts';

const blk = (id, extra = {}) => ({ id, label: id, color: '#38bdf8', x: 0, y: 0, ...extra });
const conn = (id, source, target) => ({ id, sourceBlockId: source, targetBlockId: target, label: '' });
const node = (id, label = id) => ({ id, label, tags: ['python'], dimensions: ['python'] });

test('全量 Python 节点分类：按 id 段落落到确定领域', () => {
  assert.equal(classifyPythonNode(node('k_py_n001')), 'cat_tokens');
  assert.equal(classifyPythonNode(node('k_py_n064')), 'cat_keywords');
  assert.equal(classifyPythonNode(node('k_py_n120')), 'cat_lexical_analysis');
  assert.equal(classifyPythonNode(node('k_py_n168')), 'domain_statements');
  assert.equal(classifyPythonNode(node('k_py_n195')), 'domain_expressions');
  assert.equal(classifyPythonNode(node('k_py_n279')), 'cat_data_model');
  assert.equal(classifyPythonNode(node('k_py_n340')), 'domain_builtin_functions');
  assert.equal(classifyPythonNode(node('k_py_n390')), 'cat_exceptions');
  assert.equal(classifyPythonNode(node('k_py_n463')), 'cat_exceptions');
  assert.equal(classifyPythonNode(node('k_py_n464')), 'domain_statements');
  assert.equal(classifyPythonNode(node('k_py_n465')), 'domain_protocol');
  assert.equal(classifyPythonNode(node('k_py_n480')), 'domain_concurrency');
  assert.equal(classifyPythonNode(node('k_py_n492')), 'domain_type_theory');
  assert.equal(classifyPythonNode(node('k_py_n540')), 'domain_concurrency');
  assert.equal(classifyPythonNode(node('k_py_n560')), 'domain_interop');
  assert.equal(classifyPythonNode(node('k_py_n590')), 'domain_stdlib');
  assert.equal(classifyPythonNode(node('k_py_n700')), 'domain_toolchain');
  assert.equal(classifyPythonNode(node('k_py_n740')), 'domain_runtime');
  assert.equal(classifyPythonNode(node('k_py_n760')), 'domain_ecosystem');
  assert.equal(classifyPythonNode(node('k_py_n772')), 'domain_overview');
  // 拆分节点沿用主节点的段落；手工 x 节点有显式落域。
  assert.equal(classifyPythonNode(node('k_py_n488_2')), 'domain_type_theory');
  assert.equal(classifyPythonNode(node('k_py_n699_2')), 'domain_toolchain');
  assert.equal(classifyPythonNode(node('k_py_x01')), 'domain_protocol');
  assert.equal(classifyPythonNode(node('k_py_x04')), 'cat_builtin_types');
  assert.equal(classifyPythonNode(node('k_py_x05')), 'cat_functions_scope');
});

test('公理节点按 aNN 精确落域，未知形状不丢节点', () => {
  assert.equal(classifyPythonNode(node('k_py_a01')), 'domain_plt');
  assert.equal(classifyPythonNode(node('k_py_a04_2')), 'domain_protocol');
  assert.equal(classifyPythonNode(node('k_py_a07_3')), 'domain_concurrency');
  assert.equal(classifyPythonNode(node('k_py_a12')), 'domain_overview');
  assert.equal(classifyPythonNode(node('k_other')), 'domain_overview');
});

test('投影：已覆盖节点不重复生成，未覆盖节点各生成一块并挂唯一领域', () => {
  const nodes = [
    node('k_py_n064', 'False'),
    node('k_py_n214', '身份'),
    node('k_py_n340', 'enumerate'),
    node('k_py_n700', 'requires-python'),
    node('k_py_a12', 'Python 知识体系总览'),
  ];
  const base = [
    blk('cat_keywords', { label: '关键字' }),
    blk('kw_false', { nodeId: 'k_py_n064', label: 'False' }),
    blk('model_identity', { label: '身份 (Identity)' }),
  ];
  const baseConns = [conn('gov_false', 'cat_keywords', 'kw_false')];

  const projection = projectPythonLibrary(base, baseConns, nodes);
  const autoIds = [...projection.autoBlockByNodeId.keys()];

  assert.deepEqual(autoIds.sort(), ['k_py_a12', 'k_py_n340', 'k_py_n700']);
  assert.equal(projection.graphedNodeIds.size, nodes.length);
  // 每个 canonical 节点都能通过唯一积木 id 找回自己的块（关系投影的端点映射）。
  assert.equal(projection.blockIdByNodeId.size, nodes.length);
  const blockIds = new Set(projection.blocks.map((block) => block.id));
  for (const blockId of projection.blockIdByNodeId.values()) assert.ok(blockIds.has(blockId));
  // 身份通过 CURATED_BLOCK_NODE_ALIASES 落到手工积木，不再新建。
  assert.equal(CURATED_BLOCK_NODE_ALIASES.model_identity, 'k_py_n214');
  assert.equal(projection.blockIdByNodeId.get('k_py_n214'), 'model_identity');

  const graph = buildGalaxyGraph(projection.blocks, projection.connections);
  const byLabel = new Map(graph.nodes.map((n) => [n.label, n]));
  assert.equal(byLabel.get('False').facets[0], 'cat_keywords');
  assert.equal(byLabel.get('enumerate').facets[0], 'domain_builtin_functions');
  assert.equal(byLabel.get('requires-python').facets[0], 'domain_toolchain');
  assert.equal(byLabel.get('Python 知识体系总览').facets[0], 'domain_overview');

  // 每个领域只补一次，且新领域管辖者一定存在。
  const ids = projection.blocks.map((b) => b.id);
  for (const domain of LIBRARY_DOMAINS) {
    assert.equal(ids.filter((id) => id === domain.id).length, 1, domain.id);
  }
});

test('示例节点不算概念：以「示例」结尾的节点被识别出来', () => {
  assert.equal(isExamplePythonNode(node('k_py_n549', '并发示例')), true);
  assert.equal(isExamplePythonNode(node('k_py_n688', 'uv 示例')), true);
  assert.equal(isExamplePythonNode(node('k_py_n549', '并发模型')), false);
  assert.equal(isExamplePythonNode(node('k_py_n549', '示例驱动设计')), false);
});

test('投影：标准库容器 / 算法模块同时归入数据结构', () => {
  const curated = [
    ['k_py_n576', 'collections', ['cat_builtin_types', 'domain_data_structures', 'domain_stdlib']],
    ['k_py_n577', 'heapq', ['domain_data_structures', 'domain_stdlib']],
    ['k_py_n578', 'bisect', ['domain_data_structures', 'domain_stdlib']],
    ['k_py_n579', 'queue', ['domain_concurrency', 'domain_data_structures', 'domain_stdlib']],
    ['k_py_n580', 'array', ['cat_builtin_types', 'domain_data_structures', 'domain_stdlib']],
  ];
  const nodes = curated.map(([id, label]) => node(id, label));
  const projection = projectPythonLibrary([], [], nodes);
  const graph = buildGalaxyGraph(projection.blocks, projection.connections);
  for (const [id, , expected] of curated) {
    const blockId = projection.blockIdByNodeId.get(id);
    assert.ok(blockId, id);
    const entry = graph.nodes.find((candidate) => candidate.id === blockId);
    assert.deepEqual([...entry.facets].sort(), expected, id);
    assert.equal(projection.connections.filter((c) => c.targetBlockId === blockId).length, expected.length, id);
  }
});

test('投影：积木层自造节点不上图，手工积木标签回落到 canonical', () => {
  const nodes = [node('k_py_n226', '局部作用域'), node('k_py_n255', '实例对象')];
  const base = [
    blk('func_scope', { label: '作用域 (Scope)', nodeId: 'k_py_n226' }),
    blk('scope_local', { label: 'L (Local 局部作用域)' }),
    blk('oop_method', { label: '方法 (Method)' }),
    blk('oop_instance', { label: '实例 / 对象 (Instance)', nodeId: 'k_py_n255' }),
  ];
  const baseConns = [conn('a', 'func_scope', 'scope_local'), conn('b', 'oop_method', 'oop_instance')];

  const projection = projectPythonLibrary(base, baseConns, nodes);
  const ids = projection.blocks.map((block) => block.id);
  assert.ok(!ids.includes('func_scope'));
  assert.ok(!ids.includes('oop_method'));
  assert.ok(ids.includes('scope_local'));
  // 分组块摘掉后，局部作用域的 canonical 节点仍由别名积木代表。
  assert.equal(projection.blockIdByNodeId.get('k_py_n226'), 'scope_local');
  assert.equal(projection.blocks.find((block) => block.id === 'oop_instance').label, '实例对象');
  assert.equal(projection.connections.length, 0);
});

test('投影：全量节点每个都恰好对应一个积木', () => {
  const nodes = Array.from({ length: 30 }, (_, i) => node(`k_py_n${String(i + 1).padStart(3, '0')}`));
  const projection = projectPythonLibrary([], [], nodes);
  const nodeIdCount = new Map();
  for (const block of projection.blocks) {
    if (!block.nodeId) continue;
    nodeIdCount.set(block.nodeId, (nodeIdCount.get(block.nodeId) ?? 0) + 1);
  }
  assert.equal(projection.graphedNodeIds.size, nodes.length);
  assert.equal(projection.blockIdByNodeId.size, nodes.length);
  assert.equal(nodeIdCount.size, nodes.length);
  for (const count of nodeIdCount.values()) assert.equal(count, 1);
  assert.equal(projection.connections.length, nodes.length);
});
