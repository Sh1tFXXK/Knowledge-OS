import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildGalaxyGraph,
  isMechanismBlock,
  withoutMechanismBlocks,
} from '../src/knowledge/galaxy.ts';

const blk = (id, extra = {}) => ({ id, label: id, color: '#38bdf8', x: 0, y: 0, ...extra });
const conn = (id, source, target) => ({ id, sourceBlockId: source, targetBlockId: target, label: '' });
const node = (graph, id) => graph.nodes.find((n) => n.id === id);
const facet = (graph, id) => graph.facets.find((f) => f.id === id);

test('星系图：面 = 集合，多面块隶属全部面，管辖者不互改隶属', () => {
  const blocks = [
    blk('cat_kw', { label: '关键字' }),
    blk('cat_fn', { label: '函数' }),
    blk('domain_mem', { label: '内存管理' }),
    blk('kw_def', { label: 'def' }),
    blk('oop_dict', { label: '__dict__' }),
    blk('model_x', { label: '孤块' }),
  ];
  const conns = [
    conn('1', 'cat_kw', 'kw_def'),
    conn('2', 'cat_fn', 'kw_def'),
    conn('3', 'domain_mem', 'oop_dict'),
    conn('4', 'domain_mem', 'cat_fn'),
  ];
  const g = buildGalaxyGraph(blocks, conns);
  assert.deepEqual(node(g, 'kw_def').facets, ['cat_kw', 'cat_fn']);
  assert.deepEqual(node(g, 'oop_dict').facets, ['domain_mem']);
  assert.deepEqual(node(g, 'domain_mem').facets, ['domain_mem']);
  assert.deepEqual(facet(g, 'cat_kw').members, ['kw_def']);
  assert.deepEqual(node(g, 'model_x').facets, []);
  assert.equal(node(g, 'kw_def').degree, 2);
});

test('韦恩语义：多面块同时出现在两个面的成员表里', () => {
  const blocks = [blk('cat_kw'), blk('cat_fn'), blk('kw_def')];
  const conns = [conn('1', 'cat_kw', 'kw_def'), conn('2', 'cat_fn', 'kw_def')];
  const g = buildGalaxyGraph(blocks, conns);
  assert.deepEqual(facet(g, 'cat_kw').members, ['kw_def']);
  assert.deepEqual(facet(g, 'cat_fn').members, ['kw_def']);
});

test('有向归属补全：多级子概念继承主面，但不制造额外跨界', () => {
  const blocks = [blk('cat_a'), blk('cat_b'), blk('a_root'), blk('a_leaf'), blk('b_root')];
  const conns = [
    conn('1', 'cat_a', 'a_root'),
    conn('2', 'cat_b', 'b_root'),
    conn('3', 'a_root', 'a_leaf'),
    conn('4', 'a_root', 'b_root'),
  ];
  const g = buildGalaxyGraph(blocks, conns);
  assert.deepEqual(node(g, 'a_root').facets, ['cat_a']);
  assert.deepEqual(node(g, 'a_leaf').facets, ['cat_a']);
  assert.deepEqual(node(g, 'b_root').facets, ['cat_b']);
});

test('无向归属补全：反向分支也可归队，循环边保持稳定', () => {
  const blocks = [blk('cat_a'), blk('a_root'), blk('a_leaf'), blk('a_tip')];
  const conns = [
    conn('1', 'cat_a', 'a_root'),
    conn('2', 'a_leaf', 'a_root'),
    conn('3', 'a_tip', 'a_leaf'),
  ];
  const g = buildGalaxyGraph(blocks, conns);
  for (const id of ['a_root', 'a_leaf', 'a_tip']) {
    assert.deepEqual(node(g, id).facets, ['cat_a']);
  }
  assert.deepEqual(buildGalaxyGraph(blocks, conns), g, '同一输入的布局归属应确定');
});

test('星系图：过程 / 机制说明节点不上图，指向它的连线一并摘除', () => {
  assert.equal(isMechanismBlock({ label: '异常处理的执行顺序' }), true);
  assert.equal(isMechanismBlock({ label: '优化顺序' }), true);
  assert.equal(isMechanismBlock({ label: '弃用流程' }), true);
  assert.equal(isMechanismBlock({ label: 'MRO (方法解析顺序)' }), false);
  assert.equal(isMechanismBlock({ label: 'try/except 结构' }), false);

  const blocks = [
    blk('cat_exc', { label: '异常体系' }),
    blk('exc_try', { label: 'try/except 结构' }),
    blk('exc_order', { label: '异常处理的执行顺序' }),
    blk('exc_custom', { label: '自定义异常' }),
  ];
  const conns = [
    conn('1', 'cat_exc', 'exc_try'),
    conn('2', 'cat_exc', 'exc_order'),
    conn('3', 'exc_try', 'exc_order'),
    conn('4', 'cat_exc', 'exc_custom'),
  ];
  const visible = withoutMechanismBlocks(blocks, conns);
  assert.deepEqual(visible.blocks.map((block) => block.id), ['cat_exc', 'exc_try', 'exc_custom']);
  assert.deepEqual(visible.connections.map((connection) => connection.id), ['1', '4']);
  const g = buildGalaxyGraph(visible.blocks, visible.connections);
  assert.equal(node(g, 'exc_order'), undefined);
  assert.deepEqual(facet(g, 'cat_exc').members, ['exc_try', 'exc_custom']);
});

test('星系块：手工块别名解析成节点池 id，目录树联动才能定位', () => {
  const g = buildGalaxyGraph([blk('oop_mro', { label: 'MRO (方法解析顺序)' })], []);
  assert.equal(node(g, 'oop_mro').nodeId, 'k_oop_mro');

  const explicit = buildGalaxyGraph([blk('custom', { label: '自定义', nodeId: 'k_custom' })], []);
  assert.equal(node(explicit, 'custom').nodeId, 'k_custom');
});

test('同前缀仅兜底孤立块，不覆盖显式归属，不吞并真孤块', () => {
  const blocks = [blk('cat_a'), blk('cat_b'), blk('kw_x_a'), blk('kw_x_orphan'), blk('kw_y_b'), blk('other')];
  const conns = [conn('1', 'cat_a', 'kw_x_a'), conn('2', 'cat_b', 'kw_y_b')];
  const g = buildGalaxyGraph(blocks, conns);
  assert.deepEqual(node(g, 'kw_x_orphan').facets, ['cat_a']);
  assert.deepEqual(node(g, 'kw_y_b').facets, ['cat_b']);
  assert.deepEqual(node(g, 'other').facets, []);
});
