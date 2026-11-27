import assert from 'node:assert/strict';
import test from 'node:test';
import { planIncompletePoolPersist } from '../src/knowledge/poolPersistPlan.ts';

const card = (id, text = 'body') => ({ nodeId: id, title: id, rootContent: text, tabs: [] });
const indexNode = (id, label = id) => ({
  id,
  label,
  tags: [label],
  card: undefined,
  tabCount: 1,
  hasRoot: true,
});

test('只改 label 时补丁不含正文，也不含索引派生字段', () => {
  const baseline = { a: indexNode('a') };
  const current = { a: { ...baseline.a, label: '甲' } };
  const plan = planIncompletePoolPersist(current, baseline, new Map());
  assert.equal(plan.kind, 'write');
  assert.deepEqual(plan.patches, [{ id: 'a', patch: { label: '甲' } }]);
  assert.deepEqual(plan.creates, []);
  assert.deepEqual(plan.deletes, []);
});

test('按需填进的正文不算编辑', () => {
  const baseline = { a: indexNode('a'), b: indexNode('b') };
  const loaded = card('a');
  const current = {
    a: { ...baseline.a, card: loaded },
    b: baseline.b,
  };
  const plan = planIncompletePoolPersist(current, baseline, new Map([['a', loaded]]));
  assert.equal(plan.kind, 'clean');
  assert.deepEqual(plan.blockedIds, []);
});

test('正文加载之后再改 label，只提交 label', () => {
  const baseline = { a: indexNode('a') };
  const loaded = card('a');
  const current = { a: { ...baseline.a, label: '甲', card: loaded } };
  const plan = planIncompletePoolPersist(current, baseline, new Map([['a', loaded]]));
  assert.equal(plan.kind, 'write');
  assert.deepEqual(plan.patches, [{ id: 'a', patch: { label: '甲' } }]);
});

test('用户改过的正文要写入，不能被当成加载', () => {
  const baseline = { a: indexNode('a') };
  const loaded = card('a', 'old');
  const edited = card('a', 'new');
  const current = { a: { ...baseline.a, card: edited } };
  const plan = planIncompletePoolPersist(current, baseline, new Map([['a', loaded]]));
  assert.equal(plan.kind, 'write');
  assert.equal(plan.patches[0].patch.card, edited);
});

test('新建且自带正文的节点进入 creates，并去掉 tabCount / hasRoot', () => {
  const created = { ...indexNode('n'), card: card('n'), tabCount: 0, hasRoot: false };
  const plan = planIncompletePoolPersist({ n: created }, { a: indexNode('a') }, new Map());
  assert.equal(plan.kind, 'write');
  assert.equal(plan.creates.length, 1);
  assert.equal(plan.creates[0].id, 'n');
  assert.equal(plan.creates[0].card.rootContent, 'body');
  assert.equal('tabCount' in plan.creates[0], false);
  assert.equal('hasRoot' in plan.creates[0], false);
});

test('没有正文的新节点不写入', () => {
  const plan = planIncompletePoolPersist(
    { a: indexNode('a'), ghost: indexNode('ghost') },
    { a: indexNode('a') },
    new Map(),
  );
  assert.equal(plan.kind, 'clean');
  assert.deepEqual(plan.blockedIds, ['ghost']);
});

test('删除节点进入 deletes，未加载的 card 不会被写成 null', () => {
  const baseline = { a: indexNode('a'), b: indexNode('b') };
  const current = { a: { ...baseline.a, label: '仍在' } };
  const plan = planIncompletePoolPersist(current, baseline, new Map());
  assert.equal(plan.kind, 'write');
  assert.deepEqual(plan.deletes, ['b']);
  assert.deepEqual(plan.patches, [{ id: 'a', patch: { label: '仍在' } }]);
  assert.equal('card' in plan.patches[0].patch, false);
});

test('从服务端补进索引里没有的节点，不当作新建', () => {
  const loaded = card('fresh');
  const plan = planIncompletePoolPersist(
    { fresh: { id: 'fresh', label: 'fresh', card: loaded } },
    {},
    new Map([['fresh', loaded]]),
  );
  assert.equal(plan.kind, 'clean');
});
