import assert from 'node:assert/strict';
import test from 'node:test';
import {
  derivePythonRelations,
  parsePythonRelationRows,
  projectPythonRelations,
  projectRelationDomainMemberships,
} from '../src/knowledge/pythonLibraryRelations.ts';

const node = (id, label, content = '') => ({
  id,
  label,
  tags: ['python'],
  dimensions: ['python'],
  card: { rootContent: content },
});

test('正文引用：行内代码里的魔术方法会连到对应节点', () => {
  const nodes = [
    node('k_py_n012', '+', '加法。触发 `__add__`、`__radd__`。'),
    node('k_py_n282', '__add__', '定义加法行为。'),
    node('k_py_n283', '__radd__', '反向加法。'),
  ];
  const relations = derivePythonRelations(nodes);
  const pairs = relations
    .filter((relation) => relation.kind === 'mention')
    .map((relation) => [relation.source, relation.target, relation.label].join('|'));
  assert.ok(pairs.includes('k_py_n012|k_py_n282|__add__'));
  assert.ok(pairs.includes('k_py_n012|k_py_n283|__radd__'));
});

test('正文引用：ASCII 标签按词边界匹配，不被 print / for 误伤', () => {
  const nodes = [
    node('k_py_n100', '源', 'print(1) 后 for 循环继续。'),
    node('k_py_n043', 'int', '整数类型。'),
    node('k_py_n044', 'or', '逻辑或。'),
    node('k_py_n045', 'in', '成员测试。'),
  ];
  const mentions = derivePythonRelations(nodes).filter((relation) => relation.kind === 'mention');
  assert.equal(mentions.length, 0);
});

test('正文引用：中文标签直接匹配，符号标签只认行内代码整体', () => {
  const nodes = [
    node('k_py_n037', ')', '右圆括号，和 `(` 配对。'),
    node('k_py_n036', '(', '左圆括号。'),
    node('k_py_n080', '示例', '写作 `+` 表示相加。'),
    node('k_py_n012', '+', '加法。'),
  ];
  const mentions = derivePythonRelations(nodes).filter((relation) => relation.kind === 'mention');
  const pairs = mentions.map((relation) => [relation.source, relation.target].sort().join('|'));
  assert.ok(pairs.includes('k_py_n036|k_py_n037'));
  assert.ok(pairs.includes('k_py_n012|k_py_n080'));
});

test('孤点兜底：同领域相邻节点补一条「同章节」关系', () => {
  const nodes = [node('k_py_n001', '甲'), node('k_py_n002', '乙')];
  const relations = derivePythonRelations(nodes);
  assert.equal(relations.length, 1);
  assert.equal(relations[0].kind, 'sequence');
  assert.equal(relations[0].label, '同章节');
  assert.deepEqual([relations[0].source, relations[0].target].sort(), ['k_py_n001', 'k_py_n002']);
});

test('投影：已有手工连线优先，缺积木的端点跳过，产物标记 relation', () => {
  const relations = parsePythonRelationRows([
    ['k_py_n012', 'k_py_n282', '__add__', 'mention'],
    ['k_py_n012', 'k_py_n283', '__radd__', 'mention'],
    ['k_py_n012', 'k_missing', '缺失', 'mention'],
  ]);
  const blocks = new Map([
    ['k_py_n012', 'op_add'],
    ['k_py_n282', 'magic_add'],
    ['k_py_n283', 'lib_k_py_n283'],
  ]);
  const projected = projectPythonRelations(relations, blocks, [
    { id: 'manual', sourceBlockId: 'op_add', targetBlockId: 'magic_add', label: '手工关系' },
  ]);
  assert.equal(projected.length, 1);
  assert.equal(projected[0].sourceBlockId, 'op_add');
  assert.equal(projected[0].targetBlockId, 'lib_k_py_n283');
  assert.equal(projected[0].kind, 'relation');
  assert.equal(projected[0].label, '__radd__');
});

test('投影：领域管辖边不吞掉「领域公理 ↔ 成员」的概念关系', () => {
  const relations = parsePythonRelationRows([['k_py_a01', 'k_py_n002', '同章节', 'sequence']]);
  const blocks = new Map([
    ['k_py_a01', 'domain_plt'],
    ['k_py_n002', 'lib_k_py_n002'],
  ]);
  const projected = projectPythonRelations(relations, blocks, [
    { id: 'gov', sourceBlockId: 'domain_plt', targetBlockId: 'lib_k_py_n002', label: '管辖' },
  ]);
  assert.equal(projected.length, 1);
  assert.equal(projected[0].kind, 'relation');
});

test('相关领域：同一领域被正文引用 2 次才补，纯语法领域不参与', () => {
  const nodes = [
    node('k_py_n200', '表达式甲'),
    node('k_py_n300', '对象乙'),
    node('k_py_n001', '记号'),
  ];
  const blocks = new Map([
    ['k_py_n200', 'b_expr'],
    ['k_py_n300', 'b_obj'],
    ['k_py_n001', 'b_tok'],
  ]);
  const existing = [
    { id: 'e1', sourceBlockId: 'domain_expressions', targetBlockId: 'b_expr', label: '' },
    { id: 'e2', sourceBlockId: 'cat_data_model', targetBlockId: 'b_obj', label: '' },
    { id: 'e3', sourceBlockId: 'cat_tokens', targetBlockId: 'b_tok', label: '' },
  ];
  const relations = parsePythonRelationRows([
    ['k_py_n200', 'k_py_n300', '对象', 'mention'],
    ['k_py_n200', 'k_py_n300', '实例', 'mention'],
    ['k_py_n001', 'k_py_n300', '对象', 'mention'],
    ['k_py_n001', 'k_py_n300', '实例', 'mention'],
  ]);
  const projected = projectRelationDomainMemberships(relations, nodes, blocks, existing);
  const pairs = projected
    .map((connection) => `${connection.sourceBlockId}->${connection.targetBlockId}`)
    .sort();
  assert.deepEqual(pairs, ['cat_data_model->b_expr', 'domain_expressions->b_obj']);
});

test('行格式解析：未知类型退回 mention', () => {
  const parsed = parsePythonRelationRows([
    ['a', 'b', '引用', 'mention'],
    ['c', 'd', '同章节', 'sequence'],
    ['e', 'f', '未知', 'whatever'],
  ]);
  assert.deepEqual(parsed.map((relation) => relation.kind), ['mention', 'sequence', 'mention']);
});
