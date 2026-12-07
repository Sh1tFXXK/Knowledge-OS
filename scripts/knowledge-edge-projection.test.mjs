import assert from 'node:assert/strict';
import test from 'node:test';
import {
  projectKnowledgeEdges,
  collectDomainMembers,
  isTaxonomyEdge,
  KNOWLEDGE_CONNECTION_COLOR,
} from '../src/knowledge/knowledgeEdgeProjection.ts';

const block = (id, nodeId) => ({ id, label: id, color: '#38bdf8', x: 0, y: 0, nodeId });
const edge = (id, source, target, type, label = type) => ({ id, source, target, type, label, dimensions: [] });
const tree = (id, nodeRef, children) => ({ id, nodeRef, children });
const anchor = (facetId, label, nodeId) => ({ facetId, label, nodeId });
const ids = (result) => result.connections
  .map((c) => [c.sourceBlockId, c.targetBlockId].sort((a, b) => a.localeCompare(b)))
  .sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]));

test('语义知识边两端命中星系概念 → kind:knowledge 紫色连线', () => {
  const result = projectKnowledgeEdges(
    [edge('e1', 'n_a', 'n_b', 'enables', '支撑')],
    [block('blk_a', 'n_a'), block('blk_b', 'n_b')],
    [],
  );
  assert.equal(result.connections.length, 1);
  assert.equal(result.dedupedCount, 0);
  const c = result.connections[0];
  assert.equal(c.sourceBlockId, 'blk_a');
  assert.equal(c.targetBlockId, 'blk_b');
  assert.equal(c.label, '支撑');
  assert.equal(c.color, KNOWLEDGE_CONNECTION_COLOR);
  assert.equal(c.kind, 'knowledge');
});

test('隶属边（belongs-to / contains）不投影', () => {
  const result = projectKnowledgeEdges(
    [edge('e1', 'n_a', 'n_b', 'belongs-to', 'contains'), edge('e2', 'n_b', 'n_a', 'contains')],
    [block('blk_a', 'n_a'), block('blk_b', 'n_b')],
    [],
  );
  assert.deepEqual(result.connections, []);
  assert.equal(result.dedupedCount, 0);
});

test('isTaxonomyEdge 判定', () => {
  assert.equal(isTaxonomyEdge({ type: 'belongs-to' }), true);
  assert.equal(isTaxonomyEdge({ type: 'contains' }), true);
  assert.equal(isTaxonomyEdge({ type: 'enables' }), false);
});

test('一端不在星系里的边不投影（无领域解析信息时）', () => {
  const result = projectKnowledgeEdges(
    [edge('e1', 'n_a', 'n_outside', 'enables', '支撑')],
    [block('blk_a', 'n_a')],
    [],
  );
  assert.deepEqual(result.connections, []);
});

test('手工连线已有的概念对被去重（按 nodeId 对齐，手工文案优先）', () => {
  const manual = {
    id: 'conn_manual',
    sourceBlockId: 'blk_a',
    targetBlockId: 'blk_b',
    label: '手工关系',
    color: '#38bdf8',
  };
  const result = projectKnowledgeEdges(
    [edge('e1', 'n_a', 'n_b', 'enables', '支撑'), edge('e2', 'n_b', 'n_a', 'enables', '反向支撑')],
    [block('blk_a', 'n_a'), block('blk_b', 'n_b')],
    [manual],
  );
  assert.deepEqual(result.connections, []);
  // 同一对出现两次 + 手工 1 次 → 2 条被去重
  assert.equal(result.dedupedCount, 2);
});

test('手工管辖边（cat_/domain_ 端）不算概念对，不挡投影', () => {
  const govConn = {
    id: 'conn_gov',
    sourceBlockId: 'cat_keywords',
    targetBlockId: 'blk_a',
    label: '管辖',
    color: '#ec4899',
  };
  const result = projectKnowledgeEdges(
    [edge('e1', 'n_a', 'n_b', 'enables', '支撑')],
    [block('blk_a', 'n_a'), block('blk_b', 'n_b')],
    [govConn],
  );
  assert.equal(result.connections.length, 1);
});

test('手工块的别名（无显式 nodeId）也参与解析与去重', () => {
  // oop_class 在 CURATED_BLOCK_NODE_ALIASES 里指向 k_1782836111549_qetpvx
  const result = projectKnowledgeEdges(
    [edge('e1', 'k_1782836111549_qetpvx', 'n_b', 'related', '关联')],
    [block('oop_class'), block('blk_b', 'n_b')],
    [],
  );
  assert.equal(result.connections.length, 1);
  assert.equal(result.connections[0].sourceBlockId, 'oop_class');
});

test('同一对概念知识边只投影一次', () => {
  const result = projectKnowledgeEdges(
    [edge('e1', 'n_a', 'n_b', 'uses', '使用'), edge('e2', 'n_a', 'n_b', 'produces', '产出')],
    [block('blk_a', 'n_a'), block('blk_b', 'n_b')],
    [],
  );
  assert.equal(result.connections.length, 1);
  assert.equal(result.dedupedCount, 1);
});

test('端点就是领域章节 nodeId → 概念→领域核心连线', () => {
  const result = projectKnowledgeEdges(
    [edge('e1', 'n_a', 'k_py_ch_exceptions', 'enables', '支撑')],
    [block('blk_a', 'n_a')],
    [],
    undefined,
    [anchor('cat_exceptions', '异常体系', 'k_py_ch_exceptions')],
  );
  assert.deepEqual(ids(result), [['blk_a', 'cat_exceptions']]);
  assert.equal(result.connections[0].kind, 'knowledge');
});

test('端点位于领域章节子树 → 概念→领域核心（子树归属）', () => {
  const anchors = [anchor('cat_exceptions', '异常体系', 'k_py_ch_exceptions')];
  collectDomainMembers(
    tree('root', undefined, [
      tree('branch', undefined, [
        tree('chapter', 'k_py_ch_exceptions', [
          tree('leaf', 'k_py_n097'),
        ]),
      ]),
    ]),
    anchors,
  );
  const result = projectKnowledgeEdges(
    [edge('e1', 'k_py_n097', 'n_outside', 'guards', '守护')],
    [block('blk_a', 'n_outside')],
    [],
    undefined,
    anchors,
  );
  assert.deepEqual(ids(result), [['blk_a', 'cat_exceptions']]);
});

test('端点位于嵌套领域子树 → 命中全部相关领域（多领域多线）', () => {
  // Token 章节嵌在 python 章节下：Token 成员同时归属 Token 与其祖先章节所在领域
  const anchors = [
    anchor('cat_tokens', 'Token', 'k_py_ch_token'),
    anchor('domain_fp', '函数式编程', 'k_py_a05'),
  ];
  collectDomainMembers(
    tree('root', undefined, [
      tree('python', 'k_py_a05', [
        tree('token-chapter', 'k_py_ch_token', [
          tree('name', 'k_py_tok_name'),
        ]),
      ]),
    ]),
    anchors,
  );
  const result = projectKnowledgeEdges(
    [edge('e1', 'k_py_tok_name', 'n_outside', 'uses', '使用')],
    [block('blk_a', 'n_outside')],
    [],
    undefined,
    anchors,
  );
  // Token 章节嵌在 python 章节下：成员同时归属两层领域 → 两条概念→领域线
  assert.deepEqual(ids(result), [['blk_a', 'cat_tokens'], ['blk_a', 'domain_fp']]);
});

test('嵌套领域章节的成员同时归属两层领域', () => {
  const anchors = [
    anchor('domain_fp', '函数式编程', 'k_py_a05'),
    anchor('cat_tokens', 'Token', 'k_py_ch_token'),
  ];
  collectDomainMembers(
    tree('root', undefined, [
      tree('python', 'k_py_a05', [
        tree('token-chapter', 'k_py_ch_token', [
          tree('name', 'k_py_tok_name'),
        ]),
      ]),
    ]),
    anchors,
  );
  assert.deepEqual(anchors[0].memberNodeIds, ['k_py_tok_name']);
  assert.deepEqual(anchors[1].memberNodeIds, ['k_py_tok_name']);
});

test('概念→领域 + 领域→概念方向归一', () => {
  const nodeLabels = new Map([['n_with', 'with'], ['n_memory', '内存管理']]);
  const r1 = projectKnowledgeEdges(
    [edge('e1', 'n_with', 'n_memory', 'enables', '确定性资源清理')],
    [block('kw_with', 'n_with')],
    [],
    nodeLabels,
    [{ facetId: 'domain_memory', label: '内存管理' }],
  );
  assert.equal(r1.connections.length, 1);
  assert.equal(r1.connections[0].sourceBlockId, 'domain_memory');
  assert.equal(r1.connections[0].targetBlockId, 'kw_with');
});

test('两端都解析出领域 → 领域↔领域连线（同领域不连）', () => {
  const anchors = [
    anchor('cat_exceptions', '异常体系', 'k_py_ch_exceptions'),
    anchor('domain_memory', '内存管理', 'k_py_a06'),
  ];
  collectDomainMembers(
    tree('root', undefined, [
      tree('ch-exc', 'k_py_ch_exceptions', [tree('with', 'k_py_n097')]),
      tree('ch-mem', 'k_py_a06', [tree('rc', 'k_py_rc1')]),
    ]),
    anchors,
  );
  const result = projectKnowledgeEdges(
    [edge('e1', 'k_py_n097', 'k_py_rc1', 'enables', '确定性资源清理')],
    [],
    [],
    undefined,
    anchors,
  );
  assert.deepEqual(ids(result), [['cat_exceptions', 'domain_memory']]);
});

test('概念→领域核心连线（真实 with→内存管理 形态）投影成功', () => {
  const nodeLabels = new Map([
    ['k_py_n097', 'with'],
    ['k_py_a06', '内存管理'],
  ]);
  const result = projectKnowledgeEdges(
    [{ id: 'rel_with_memory_mgmt', source: 'k_py_n097', target: 'k_py_a06', type: 'enables', label: '确定性资源清理', dimensions: [] }],
    [block('kw_with', 'k_py_n097')],
    [],
    nodeLabels,
    [{ facetId: 'domain_memory', label: '内存管理', nodeId: 'k_py_a06' }],
  );
  assert.equal(result.connections.length, 1);
  const c = result.connections[0];
  assert.equal(c.sourceBlockId, 'domain_memory');
  assert.equal(c.targetBlockId, 'kw_with');
  assert.equal(c.kind, 'knowledge');
});

test('端点为概念块时优先按概念连线，即使它也在某领域子树里', () => {
  const anchors = [anchor('cat_exceptions', '异常体系', 'k_py_ch_exceptions')];
  collectDomainMembers(
    tree('root', undefined, [
      tree('ch', 'k_py_ch_exceptions', [tree('leaf', 'k_py_n097')]),
    ]),
    anchors,
  );
  // k_py_n097 既是概念块（kw_with）又是异常体系成员：概念↔概念优先
  const result = projectKnowledgeEdges(
    [edge('e1', 'k_py_n097', 'n_b', 'enables', '支撑')],
    [block('kw_with', 'k_py_n097'), block('blk_b', 'n_b')],
    [],
    undefined,
    anchors,
  );
  assert.deepEqual(ids(result), [['blk_b', 'kw_with']]);
});
