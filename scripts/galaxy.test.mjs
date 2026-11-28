import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildGalaxyGraph,
  regionSpots,
  vennDistance,
  vennRadius,
  vennRegions,
} from '../src/knowledge/galaxy.ts';

const blk = (id, extra = {}) => ({ id, label: id, color: '#38bdf8', x: 0, y: 0, ...extra });
const conn = (id, source, target) => ({ id, sourceBlockId: source, targetBlockId: target, label: '' });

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
    conn('2', 'cat_fn', 'kw_def'), // def 双面
    conn('3', 'domain_mem', 'oop_dict'),
    conn('4', 'domain_mem', 'cat_fn'), // 管辖者→管辖者：跨面关系
  ];
  const g = buildGalaxyGraph(blocks, conns);
  const def = g.nodes.find((n) => n.id === 'kw_def');
  assert.deepEqual(def.facets, ['cat_kw', 'cat_fn']);
  const dict = g.nodes.find((n) => n.id === 'oop_dict');
  assert.deepEqual(dict.facets, ['domain_mem']);
  const mem = g.nodes.find((n) => n.id === 'domain_mem');
  assert.deepEqual(mem.facets, ['domain_mem']); // 管辖者不因跨面关系改隶属
  const kwFacet = g.facets.find((f) => f.id === 'cat_kw');
  assert.deepEqual(kwFacet.members, ['kw_def']);
  assert.equal(def.degree, 2);
});

test('韦恩三区：交集/独占/补集', () => {
  const r = vennRegions(['a', 'b', 'c'], ['b', 'c', 'd']);
  assert.deepEqual(r.onlyA, ['a']);
  assert.deepEqual(r.both, ['b', 'c']);
  assert.deepEqual(r.onlyB, ['d']);
});

test('韦恩几何：半径随成员数增长，圆心距保留可见交集', () => {
  assert.ok(vennRadius(100) > vennRadius(10));
  assert.ok(vennRadius(1) >= 70);
  const d = vennDistance(vennRadius(20), vennRadius(8));
  assert.ok(d < vennRadius(20) + vennRadius(8), '两圆必须相交');
  assert.ok(d > Math.abs(vennRadius(20) - vennRadius(8)), '且不是包含关系');
});

test('区域落位：向日葵螺旋确定且不重合', () => {
  const spots = regionSpots({ x: 0, y: 0 }, 12);
  assert.equal(spots.length, 12);
  const keys = new Set(spots.map((s) => `${s.x},${s.y}`));
  assert.equal(keys.size, 12);
  assert.deepEqual(regionSpots({ x: 0, y: 0 }, 12), spots);
});

test('韦恩语义：多面块同时出现在两个面的成员表里（交集可算）', () => {
  const blocks = [
    blk('cat_kw', { label: '关键字' }),
    blk('cat_fn', { label: '函数' }),
    blk('kw_def', { label: 'def' }),
  ];
  const conns = [conn('1', 'cat_kw', 'kw_def'), conn('2', 'cat_fn', 'kw_def')];
  const g = buildGalaxyGraph(blocks, conns);
  const kwMembers = g.facets.find((f) => f.id === 'cat_kw').members;
  const fnMembers = g.facets.find((f) => f.id === 'cat_fn').members;
  assert.deepEqual(kwMembers, ['kw_def']);
  assert.deepEqual(fnMembers, ['kw_def']);
  const r = vennRegions(kwMembers, fnMembers);
  assert.deepEqual(r.both, ['kw_def']);
  assert.deepEqual(r.onlyA, []);
  assert.deepEqual(r.onlyB, []);
});

import { allVennLayout } from '../src/knowledge/galaxy.ts';

test('全量韦恩：所有面成圆、所有概念落位、隶属线只给交叉块', () => {
  const blocks = [
    blk('cat_kw', { label: '关键字' }),
    blk('cat_fn', { label: '函数' }),
    blk('cat_dt', { label: '数据类型' }),
    blk('kw_def', { label: 'def' }),
    blk('kw_if', { label: 'if' }),
    blk('type_int', { label: 'int' }),
  ];
  const conns = [
    conn('1', 'cat_kw', 'kw_def'),
    conn('2', 'cat_fn', 'kw_def'),
    conn('3', 'cat_kw', 'kw_if'),
    conn('4', 'cat_dt', 'type_int'),
  ];
  const g = buildGalaxyGraph(blocks, conns);
  const layout = allVennLayout(g, 1200);
  assert.equal(layout.circles.length, 3);
  assert.equal(layout.nodePositions.size, 3); // 非管辖者概念全部落位（管辖者 = 圆标签本身）
  // 隶属线只给交叉块（def 双面 → 2 条；单面块无线）
  assert.equal(layout.lines.length, 2);
  // 交叉块 def 的落位介于两圆心之间（x 在两圆心之间）
  assert.ok(layout.nodePositions.has('kw_if'), '单面块也落位');
  const defP = layout.nodePositions.get('kw_def');
  const kwC = layout.circles.find((c) => c.facetId === 'cat_kw');
  const fnC = layout.circles.find((c) => c.facetId === 'cat_fn');
  assert.ok(defP.x >= Math.min(kwC.x, fnC.x) - 80 && defP.x <= Math.max(kwC.x, fnC.x) + 80,
    '交叉块应落在所属圆之间');
  // 确定性
  assert.deepEqual(JSON.stringify([...layout.nodePositions]), JSON.stringify([...allVennLayout(g, 1200).nodePositions]));
});
