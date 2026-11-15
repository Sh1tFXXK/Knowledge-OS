import assert from 'node:assert/strict';
import test from 'node:test';
import { buildNodeIndex, verifyNodeIndex } from './rebuild-node-index.mjs';

/**
 * 索引必须"除 card 外全字段带出"。
 *
 * 这条是回归测试：早期版本用白名单枚举要保留的字段，漏掉了 status / projection /
 * parentId / redirectTo 这些只出现在少数节点上的字段。首屏只装索引，于是整池回写时
 * 内存里没有这些字段 —— 写回真源就把它们静默抹掉了（不报错，最难查的一类丢数据）。
 */
const POOL = {
  full: {
    id: 'full',
    label: '全字段节点',
    tags: ['t'],
    role: 'axiom',
    dimensions: ['d'],
    status: 'archived-redirect',
    redirectTo: 'full-2',
    canonicalNodeId: 'full',
    parentId: 'root',
    projection: false,
    layoutHint: { x: 1 },
    locked: true,
    card: { nodeId: 'full', title: '全字段节点', rootContent: 'root', tabs: [{ id: 'x', label: 'X', content: 'c' }] },
  },
  bare: { id: 'bare', label: '最小节点', card: { nodeId: 'bare', title: '最小节点', rootContent: 'r', tabs: [] } },
};

test('索引带出真源的全部非 card 字段（含冷门字段）', () => {
  const index = buildNodeIndex(POOL);
  const { full } = index;
  assert.equal(full.status, 'archived-redirect');
  assert.equal(full.redirectTo, 'full-2');
  assert.equal(full.canonicalNodeId, 'full');
  assert.equal(full.parentId, 'root');
  assert.equal(full.projection, false);
  assert.deepEqual(full.layoutHint, { x: 1 });
  assert.equal(full.locked, true);
});

test('索引不携带 card，但带 tabCount/hasRoot 判据', () => {
  const index = buildNodeIndex(POOL);
  assert.equal(index.full.card, undefined);
  assert.equal(index.full.tabCount, 1);
  assert.equal(index.full.hasRoot, true);
  assert.equal(index.bare.tabCount, 0);
});

test('索引条目可与 card 合并回与真源同形的节点（回写不丢字段）', () => {
  const index = buildNodeIndex(POOL);
  // 模拟首屏装载 + 正文按需补齐后，整池回写要还原真源形状
  const rebuilt = {};
  for (const [id, entry] of Object.entries(index)) {
    const { tabCount: _t, hasRoot: _h, ...rest } = entry;
    rebuilt[id] = { ...rest, card: POOL[id].card };
  }
  for (const id of Object.keys(POOL)) {
    assert.deepEqual(
      Object.keys(rebuilt[id]).sort(),
      Object.keys(POOL[id]).sort(),
      `${id} 字段集合必须一致`,
    );
  }
});

test('verifyNodeIndex 对"真源有字段而索引没有"报问题', () => {
  const index = buildNodeIndex(POOL);
  // 故意删掉一个冷门字段：必须被校验拦下（旧的白名单式校验会放过它）
  const broken = JSON.parse(JSON.stringify(index));
  delete broken.full.status;
  const { problems } = verifyNodeIndex(clonePool(), broken);
  assert.ok(
    problems.some((p) => p.includes('full.status')),
    `缺失字段必须报错，实际：${JSON.stringify(problems)}`,
  );
});

test('verifyNodeIndex 对完整索引无告警', () => {
  const { problems } = verifyNodeIndex(POOL, buildNodeIndex(POOL));
  assert.deepEqual(problems, []);
});

/** 给一份独立副本，避免用例之间互相污染 */
function clonePool() {
  return JSON.parse(JSON.stringify(POOL));
}
