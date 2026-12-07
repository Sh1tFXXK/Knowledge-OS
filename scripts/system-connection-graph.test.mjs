import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildSystemConnectionGraph,
  collectTreeHostSystems,
} from '../src/knowledge/systemConnectionGraph.ts';

const node = (id, label, extra = {}) => ({ id, label, dimensions: [], ...extra });
const edge = (id, source, target, type, label = type) => ({ id, source, target, type, label, dimensions: [] });
const tree = (id, nodeRef, children) => ({ id, nodeRef, children });

test('系统连接：知识边对端成为外部系统', () => {
  const graph = buildSystemConnectionGraph(
    'n_a',
    { n_a: node('n_a', 'with'), n_b: node('n_b', '内存管理') },
    [edge('e1', 'n_a', 'n_b', 'enables', '确定性资源清理')],
  );
  assert.equal(graph.connectedSystems.length, 1);
  assert.equal(graph.connectedSystems[0].label, '内存管理');
  assert.equal(graph.connectedSystems[0].direction, 'outgoing');
});

test('系统连接：目录直接父章节补进系统（incoming）', () => {
  const graph = buildSystemConnectionGraph(
    'n_try',
    {
      n_try: node('n_try', 'try'),
      n_exc: node('n_exc', '异常体系'),
      n_kw: node('n_kw', '关键字'),
    },
    [edge('e1', 'n_try', 'n_exc', 'enables', '捕获与处理异常')],
    {},
    tree('root', undefined, [
      tree('kw', 'n_kw', [tree('try', 'n_try')]),
    ]),
  );
  assert.deepEqual(graph.connectedSystems.map((s) => s.label), ['关键字', '异常体系']);
  const kw = graph.connectedSystems.find((s) => s.label === '关键字');
  assert.equal(kw.direction, 'incoming');
  assert.ok(kw.edgeIds[0].startsWith('treehost:'));
});

test('系统连接：多挂载点各算直接父级，跨树去重', () => {
  const graph = buildSystemConnectionGraph(
    'n_with',
    {
      n_with: node('n_with', 'with'),
      n_kw: node('n_kw', '关键字'),
      n_proto: node('n_proto', '协议抽象'),
      n_mem: node('n_mem', '内存管理'),
    },
    [],
    {},
    tree('root', undefined, [
      tree('proto', 'n_proto', [tree('with', 'n_with')]),
      tree('kw', 'n_kw', [tree('with', 'n_with')]),
    ]),
  );
  assert.deepEqual(graph.connectedSystems.map((s) => s.label).sort(), ['关键字', '协议抽象']);
});

test('系统连接：同名系统合并方向（树宿主 + 知识边对端）', () => {
  const graph = buildSystemConnectionGraph(
    'n_with',
    {
      n_with: node('n_with', 'with'),
      n_mem_tree: node('n_mem_tree', '内存管理'),
      n_mem_edge: node('n_mem_edge', '内存管理'),
    },
    [edge('e1', 'n_with', 'n_mem_edge', 'enables', '确定性资源清理')],
    {},
    tree('root', undefined, [
      tree('mem', 'n_mem_tree', [tree('with', 'n_with')]),
    ]),
  );
  assert.equal(graph.connectedSystems.length, 1);
  assert.equal(graph.connectedSystems[0].label, '内存管理');
  assert.equal(graph.connectedSystems[0].direction, 'bidirectional');
  assert.deepEqual(graph.connectedSystems[0].relationTypes, ['belongs-to', 'enables']);
});

test('系统连接：ACM 骨架（subsystem）不算系统', () => {
  const graph = buildSystemConnectionGraph(
    'n_try',
    {
      n_try: node('n_try', 'try'),
      n_kw: node('n_kw', '关键字'),
      n_ccs: node('n_ccs', '计算机科学', { role: 'subsystem' }),
    },
    [],
    {},
    tree('root', 'n_ccs', [
      tree('kw', 'n_kw', [tree('try', 'n_try')]),
    ]),
  );
  assert.deepEqual(graph.connectedSystems.map((s) => s.label), ['关键字']);
});

test('collectTreeHostSystems：无树或无父级时为空', () => {
  assert.deepEqual(collectTreeHostSystems(tree('root', 'n_kw', []), 'n_kw'), []);
  assert.deepEqual(
    collectTreeHostSystems(tree('root', undefined, [tree('a', 'n_a')]), 'n_a'),
    [],
  );
});

test('系统连接：无选中节点返回 null，无对端时为空面板', () => {
  assert.equal(buildSystemConnectionGraph(null, {}, []), null);
  const graph = buildSystemConnectionGraph('n_a', { n_a: node('n_a', '孤立节点') }, []);
  assert.deepEqual(graph.connectedSystems, []);
  assert.equal(graph.totalSystemCount, 0);
});
