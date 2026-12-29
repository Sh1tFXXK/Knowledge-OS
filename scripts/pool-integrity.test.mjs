import assert from 'node:assert/strict';
import test from 'node:test';
import { nodesMissingCard, assertFullPool } from '../src/knowledge/poolIntegrity.ts';

const withCard = (id) => ({ id, label: id, card: { nodeId: id, title: id, rootContent: 'x', tabs: [] }, tabCount: 0, hasRoot: true });
const indexOnly = (id) => ({ id, label: id, card: undefined, tabCount: 2, hasRoot: true });

test('完整池通过门禁（不抛）', () => {
  const pool = { a: withCard('a'), b: withCard('b') };
  assert.doesNotThrow(() => assertFullPool(pool));
  assert.deepEqual(nodesMissingCard(pool), []);
});

test('缺一张卡就抛错，且错误信息带数量与示例 id', () => {
  const pool = { a: withCard('a'), b: indexOnly('b'), c: indexOnly('c') };
  assert.throws(
    () => assertFullPool(pool),
    (error) => {
      assert.match(error.message, /incomplete node pool/);
      assert.match(error.message, /2\/3/);
      assert.match(error.message, /b, c/);
      return true;
    },
  );
});

test('空池视为完整（没有任何节点要落盘）', () => {
  assert.doesNotThrow(() => assertFullPool({}));
  assert.deepEqual(nodesMissingCard({}), []);
});

test('card 为 null 也算缺（不能被 null 蒙混过关）', () => {
  const pool = { a: { ...withCard('a'), card: null } };
  assert.deepEqual(nodesMissingCard(pool), ['a']);
  assert.throws(() => assertFullPool(pool), /incomplete node pool/);
});

test('card 存在但内容为空对象也算已加载（判据是「有没有」不是「有没有内容」）', () => {
  const pool = { a: { ...withCard('a'), card: {} } };
  assert.deepEqual(nodesMissingCard(pool), []);
});

test('门禁就是防「索引条目被当正文写回」：混合池必须被拦住', () => {
  const pool = { a: withCard('a'), b: indexOnly('b') };
  // 这正是首屏只加载了索引 + 一张卡的真实形态
  assert.throws(() => assertFullPool(pool), /ensureFullPool/);
});
