import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { buildGalaxyGraph } from '../src/knowledge/galaxy.ts';

const readData = (name) =>
  JSON.parse(fs.readFileSync(new URL(`../data/${name}`, import.meta.url), 'utf8'));

const substrate = readData('concept-blocks.json');
const graph = buildGalaxyGraph(substrate.blocks, substrate.connections ?? []);
const facetById = new Map(graph.facets.map((facet) => [facet.id, facet]));
const blockById = new Map(substrate.blocks.map((block) => [block.id, block]));

const memberIds = (facetId) => new Set(facetById.get(facetId)?.members ?? []);

test('交叉领域 facet 使用跨语言名称，不再把公共领域锁在单一语言下', () => {
  const expected = {
    domain_module_system: '模块系统',
    cat_exceptions: '异常处理',
    cat_java_oop: '面向对象',
    cat_data_types: '数据类型',
    cat_lexical_analysis: '词法分析',
    domain_data_structures: '数据结构',
    cat_java_concurrency: '并发编程',
    cat_java_reflection: '反射',
    domain_type_theory: '类型理论',
    domain_plt: '编程语言理论 (PLT)',
    domain_fp: '函数式编程',
    domain_protocol: '协议抽象',
    domain_memory: '内存管理',
    domain_compiler: '编译原理',
    domain_go: 'Go 语言',
    domain_javascript: 'JavaScript',
    domain_react: 'React',
    domain_nodejs: 'Node.js',
  };
  for (const [facetId, label] of Object.entries(expected)) {
    assert.equal(facetById.get(facetId)?.label, label, `${facetId} 标签应为 ${label}`);
  }
});

test('核心交叉领域都包含≥2 种语言/运行时的成员', () => {
  const expectations = {
    domain_module_system: [
      'mod_k_py_n164',
      'java_k_1784281281401_d1ijds',
      'nodejs_commonjs',
      'nodejs_node_modules',
      'mdn_js_statement_import',
      'go_k_go_导入',
    ],
    cat_exceptions: ['exc_k_py_n384', 'java_exc_arithmetic', 'mdn_js_statement_try_catch', 'go_k_go_panic'],
    cat_java_oop: ['oop_class', 'java_k_1784260051954_diol2t', 'mdn_js_statement_class', 'go_k_go_结构体'],
    cat_data_types: ['type_int', 'mdn_js_operator_typeof', 'go_k_go_整型', 'java_dt_number'],
    cat_lexical_analysis: ['lex_comment', 'java_k_1786334276943_y741fa', 'mdn_js_operator_addition', 'go_k_go_运算符'],
    domain_data_structures: ['type_list', 'java_k_1785463930010_invjhq', 'mdn_js_operator_destructuring', 'go_k_go_map'],
    cat_java_concurrency: [
      'java_k_1784367244619_s01xtn',
      'kw_async',
      'nodejs_event_loop',
      'mdn_js_statement_async_function',
      'go_k_go_channel',
    ],
    cat_java_reflection: [
      'java_k_java_type_c873ab34e3d97ca1',
      'oop_descriptor',
      'auto_k_py_n272',
      'go_k_go_reflect',
    ],
    domain_type_theory: ['type_type', 'java_k_1783873515654_g6ka8f', 'go_k_go_generic'],
    domain_plt: ['func_scope', 'mdn_js_statement_let', 'go_k_go_作用域'],
    domain_fp: ['kw_lambda', 'java_k_1787913909033_kvb8jo', 'mdn_js_function_arrow_functions', 'go_k_go_闭包'],
    domain_protocol: ['kw_with', 'java_k_vault_javajava_1ftk5m', 'mdn_js_iteration_protocols', 'go_k_go_接口'],
    domain_memory: ['kw_with', 'java_k_atom_escape_analysis', 'nodejs_v8', 'go_k_go_垃圾回收'],
    domain_compiler: ['lex_lexer', 'java_k_jvm_jit', 'auto_k_py_n517'],
  };
  for (const [facetId, expectedBlockIds] of Object.entries(expectations)) {
    const members = memberIds(facetId);
    assert.ok(members.size >= 2, `${facetId} 至少有两个领域成员`);
    for (const blockId of expectedBlockIds) {
      assert.ok(blockById.has(blockId), `缺少块 ${blockId}`);
      assert.ok(members.has(blockId), `${facetId} 应包含 ${blockId}`);
    }
  }
});

test('Go 核心概念完整进入星系且 Java 在交叉领域缺块补齐', () => {
  const goMembers = memberIds('domain_go');
  assert.ok(goMembers.size >= 95, `Go 领域应覆盖核心概念，当前 ${goMembers.size}`);
  assert.ok(goMembers.has('go_k_go_generic'));
  assert.ok(goMembers.has('go_k_go_gmp_调度'));
  assert.ok(goMembers.has('go_k_go_错误包装'));

  const oop = memberIds('cat_java_oop');
  assert.ok(oop.has('java_k_1784044129424_ffqm4z'), '内部类（Java）应进入面向对象');
  assert.ok(oop.has('java_k_1784045589643_icc5oo'), '最终类（Java）应进入面向对象');
  assert.ok(oop.has('java_k_1784043760861_gcvn05'), 'Java类应进入面向对象');

  const syntax = memberIds('cat_java_syntax');
  assert.ok(syntax.has('java_k_1784045643688_0g5s3i'), '访问修饰符应进入 Java 语法');
  assert.ok(syntax.has('java_k_java_syntax_j2se_5_0_1h3ikif'), '注解应进入 Java 语法');
});

test('新增与重命名的交叉领域块名遵守节点命名铁律', () => {
  const checkedIds = new Set([
    'cat_exceptions',
    'cat_java_oop',
    'cat_data_types',
  ]);
  for (const block of substrate.blocks) {
    if (block.id.startsWith('go_') || block.id.startsWith('js_') || block.id === 'domain_go') {
      checkedIds.add(block.id);
    }
  }
  for (const id of checkedIds) {
    const label = blockById.get(id)?.label ?? '';
    assert.doesNotMatch(label, /[与或和及]/, `${id} 标签不得用并列关联词拼接：${label}`);
  }
});

test('MDN 权威 JavaScript 语法节点全部归属为交叉领域', () => {
  const jsSyntax = graph.nodes.filter((n) => n.id.startsWith('mdn_js_'));
  assert.ok(jsSyntax.length >= 120, `MDN JavaScript 语法块数量异常：${jsSyntax.length}`);
  for (const node of jsSyntax) {
    assert.ok(
      node.facets.length >= 2,
      `${node.id}（${node.label}）应属于 ≥2 个交叉领域，当前：${node.facets.join(', ')}`,
    );
  }
  const jsFacet = facetById.get('domain_javascript');
  assert.ok(jsFacet);
  const nodeById = new Map(graph.nodes.map((n) => [n.id, n]));
  const bridges = jsFacet.members.filter((id) => (nodeById.get(id)?.facets.length ?? 0) >= 2);
  assert.equal(bridges.length, jsFacet.members.length, 'JavaScript 领域成员应全部是跨界概念');
  assert.ok(!substrate.blocks.some((b) => b.id.startsWith('js_')), '编造的 js_ 语法块应已全部移除');
  const syntax = nodeById.get('syntax_general');
  assert.ok(syntax, '缺少通用「语法」交叉领域块');
  assert.ok(syntax.facets.includes('domain_plt'), '通用「语法」应属于编程语言理论');
  assert.ok(!syntax.facets.includes('domain_javascript'), '通用「语法」不应把 JavaScript 实例当作并列交叉领域');
});

test('JavaScript 语法节点来自 MDN 中文参考并保留来源链接', () => {
  const pool = JSON.parse(fs.readFileSync(new URL('../data/node-pool.json', import.meta.url), 'utf8'));
  const mdnIds = Object.keys(pool).filter((id) => id.startsWith('k_mdn_js_'));
  assert.ok(mdnIds.length >= 120, `MDN JavaScript 节点数量异常：${mdnIds.length}`);
  assert.ok(!Object.keys(pool).some((id) => id.startsWith('k_javascript_syntax')), '编造的 JS 语法节点应已移除');
  for (const id of mdnIds) {
    const node = pool[id];
    assert.ok(node.tags?.includes('MDN'), `${id} 应标注 MDN 标签`);
    const notes = node.card?.notes ?? '';
    assert.match(
      notes,
      /https:\/\/developer\.mozilla\.org\/zh-CN\/docs\/Web\/JavaScript\//,
      `${id} 缺少 MDN 中文参考来源链接`,
    );
  }
});

test('领域级别显式写入数据并与 tree-data 派生结果一致', () => {
  const governors = substrate.blocks.filter(
    (b) => b.id.startsWith('cat_') || b.id.startsWith('domain_'),
  );
  assert.ok(governors.length > 0);
  for (const gov of governors) {
    assert.ok(
      Number.isInteger(gov.level) && gov.level >= 0,
      `${gov.id} 缺少数据显式 level 字段`,
    );
  }
  for (const facet of graph.facets) {
    assert.equal(facet.level, blockById.get(facet.id)?.level, `${facet.id} 渲染层应读取数据 level`);
  }
  assert.equal(blockById.get('domain_data_structures')?.level, 0);
  assert.equal(blockById.get('domain_go')?.level, 3);
  assert.equal(blockById.get('cat_java_concurrency')?.level, 4);
  assert.equal(blockById.get('cat_java_locks')?.level, 5);
});
