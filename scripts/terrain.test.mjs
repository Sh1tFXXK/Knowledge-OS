import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildBranchSubstrate,
  computeTerrain,
  computeTiers,
  fogOf,
  judgePicks,
  pickMaskQuiz,
  pickQuizTarget,
  truthNeighbors,
} from '../src/knowledge/terrain.ts';

const block = (id, extra = {}) => ({ id, label: id, color: '#38bdf8', x: 0, y: 0, ...extra });
const conn = (id, source, target, label = '→') => ({ id, sourceBlockId: source, targetBlockId: target, label });

const BLOCKS = [
  block('cat_keywords', { nodeId: 'n_cat', label: '关键字' }),
  block('cat_builtin_types', { nodeId: 'n_catdt', label: '数据类型' }),
  block('kw_if', { nodeId: 'n_if', kind: 'keyword', label: 'if' }),
  block('kw_elif', { nodeId: 'n_elif', kind: 'keyword', label: 'elif' }),
  block('dt_int', { nodeId: 'n_int', kind: 'type', label: 'int' }),
  block('m1', { label: '环甲' }),
  block('m2', { label: '环乙' }),
  block('lonely', { nodeId: 'n_lonely', kind: 'mechanism', label: '孤块' }),
];

const CONNECTIONS = [
  conn('e1', 'cat_keywords', 'kw_if'),
  conn('e2', 'kw_if', 'kw_elif'),
  conn('e3', 'cat_builtin_types', 'dt_int'),
  conn('e4', 'm1', 'm2'),
  conn('e5', 'm2', 'm1'),
];

const POOL = {
  n_cat: { label: '关键字' }, // 有 nodeId、无卡肉 → hollow
  n_catdt: undefined, // 池里根本没有 → neutral
  n_if: { label: 'if', card: { rootContent: '正文', tabs: [] } },
  n_elif: { label: 'elif', card: { rootContent: '正文', tabs: [] } },
  n_int: { label: 'int', card: { rootContent: '正文', tabs: [{ title: '分节' }] } },
  n_lonely: { label: '孤块' },
};

const MASTERY = { n_if: { level: 1, checkedAt: '2026-01-01T00:00:00Z' } };

const nodeById = (region, id) => region.nodes.find((n) => n.id === id);

// ── 层级推导 ──────────────────────────────────────────────────────────

test('层级：被指向者沉底，链式引用逐层上升，环安全不炸栈', () => {
  const tiers = computeTiers(
    BLOCKS.map((b) => b.id),
    CONNECTIONS.map((c) => ({ id: c.id, source: c.sourceBlockId, target: c.targetBlockId, label: c.label })),
  );
  assert.equal(tiers.get('cat_keywords'), 0);
  assert.equal(tiers.get('kw_if'), 1);
  assert.equal(tiers.get('kw_elif'), 2);
  assert.equal(tiers.get('m1'), 0); // 环上节点按 0 截断
  assert.equal(tiers.get('m2'), 0);
});

// ── 泳道归属 ──────────────────────────────────────────────────────────

test('泳道：类别出边优先于 kind，kind 兜底，无依据落骨架', () => {
  const region = computeTerrain(BLOCKS, CONNECTIONS, POOL, MASTERY);
  assert.equal(nodeById(region, 'kw_if').zone, 'kw'); // cat_keywords 出边
  assert.equal(nodeById(region, 'dt_int').zone, 'dt'); // cat_builtin_types 出边
  assert.equal(nodeById(region, 'cat_keywords').zone, 'kw'); // 地基本身归位
  assert.equal(nodeById(region, 'lonely').zone, 'skeleton'); // kind=mechanism 无类别出边
  assert.equal(nodeById(region, 'm1').zone, 'skeleton');
});

// ── 迷雾推导 ──────────────────────────────────────────────────────────

test('迷雾：实心/半知/空壳/骨架四态按数据推导', () => {
  const region = computeTerrain(BLOCKS, CONNECTIONS, POOL, MASTERY);
  assert.equal(nodeById(region, 'kw_if').fog, 'solid'); // 有卡 + 账本 level≥1
  assert.equal(nodeById(region, 'kw_elif').fog, 'unverified'); // 有卡未验 → 半知
  assert.equal(nodeById(region, 'cat_keywords').fog, 'hollow'); // 有 nodeId 无卡肉
  assert.equal(nodeById(region, 'cat_builtin_types').fog, 'neutral'); // 池里没有
  assert.equal(nodeById(region, 'm1').fog, 'neutral'); // 无 nodeId
});

test('迷雾：tabs 有分节也算有肉，rootContent 空白不算', () => {
  const region = computeTerrain(
    [block('a', { nodeId: 'pa' }), block('b', { nodeId: 'pb' })],
    [],
    {
      pa: { card: { rootContent: '   ', tabs: [] } },
      pb: { card: { rootContent: '', tabs: [{ title: '节' }] } },
    },
    {},
  );
  assert.equal(nodeById(region, 'a').fog, 'hollow');
  assert.equal(nodeById(region, 'b').fog, 'unverified');
});

// ── 确定性与边过滤 ────────────────────────────────────────────────────

test('投影是确定的：同底册两次运行结果逐值相等', () => {
  const a = computeTerrain(BLOCKS, CONNECTIONS, POOL, MASTERY);
  const b = computeTerrain(BLOCKS, CONNECTIONS, POOL, MASTERY);
  assert.deepEqual(a, b);
});

test('投影：指向画布外块的连线被过滤，手摆坐标不参与布局', () => {
  const region = computeTerrain(
    BLOCKS,
    [...CONNECTIONS, conn('e6', 'kw_if', 'ghost_block')],
    POOL,
    MASTERY,
  );
  assert.equal(region.edges.length, CONNECTIONS.length);
  // 同一底册不管手摆坐标怎么变，布局不变
  const moved = computeTerrain(
    BLOCKS.map((b, i) => ({ ...b, x: 9999 + i, y: -777 })),
    CONNECTIONS,
    POOL,
    MASTERY,
  );
  const base = computeTerrain(BLOCKS, CONNECTIONS, POOL, MASTERY);
  assert.deepEqual(moved, base);
});

test('布局：泳道内自底向上的打包顺序 tier 不降（地基沉底）', () => {
  const region = computeTerrain(BLOCKS, CONNECTIONS, POOL, MASTERY);
  const kwNodes = region.nodes.filter((n) => n.zone === 'kw');
  // 底→顶、左→右的阅读顺序
  const order = [...kwNodes].sort((a, b) => (b.y - a.y) || (a.x - b.x));
  const tiersInOrder = order.map((n) => n.tier);
  const sorted = [...tiersInOrder].sort((a, b) => a - b);
  assert.deepEqual(tiersInOrder, sorted);
});

// ── 测绘判卷 ──────────────────────────────────────────────────────────

test('指认题：真值为直接相连块且不含自身', () => {
  const region = computeTerrain(BLOCKS, CONNECTIONS, POOL, MASTERY);
  const truth = truthNeighbors('kw_if', region.edges);
  assert.deepEqual([...truth].sort(), ['cat_keywords', 'kw_elif']);
});

test('判卷：全对 pass，缺多各报其名', () => {
  const truth = new Set(['a', 'b', 'c']);
  const pass = judgePicks(['a', 'b', 'c'], truth, (id) => id.toUpperCase());
  assert.deepEqual(pass, { pass: true, missing: [], extra: [] });
  const fail = judgePicks(['a', 'x'], truth, (id) => `「${id}」`);
  assert.equal(fail.pass, false);
  assert.deepEqual(fail.missing, ['「b」', '「c」']);
  assert.deepEqual(fail.extra, ['「x」']);
});

test('出题：只挑绑池节点且连接数≥3 的块，rand 注入可测', () => {
  const region = computeTerrain(BLOCKS, CONNECTIONS, POOL, MASTERY);
  const target = pickQuizTarget(region.nodes, region.edges, () => 0);
  // 夹具里连接数≥3 的块不存在（kw_if 度数 2）→ null
  assert.equal(target, null);
  const rich = [
    block('hub', { nodeId: 'n_hub', label: '枢纽' }),
    block('p1', { label: '甲' }),
    block('p2', { label: '乙' }),
    block('p3', { label: '丙' }),
  ];
  const richRegion = computeTerrain(rich, [conn('c1', 'hub', 'p1'), conn('c2', 'hub', 'p2'), conn('c3', 'hub', 'p3')], { n_hub: { card: { rootContent: 'x' } } }, {});
  const picked = pickQuizTarget(richRegion.nodes, richRegion.edges, () => 0);
  assert.equal(picked.id, 'hub');
});

test('迷雾：首屏索引态用 hasRoot/tabCount 判肉感', () => {
  const region = computeTerrain(
    [block('a', { nodeId: 'pa' }), block('b', { nodeId: 'pb' }), block('c', { nodeId: 'pc' })],
    [],
    { pa: { hasRoot: true }, pb: { tabCount: 2 }, pc: {} },
    {},
  );
  assert.equal(nodeById(region, 'a').fog, 'unverified');
  assert.equal(nodeById(region, 'b').fog, 'unverified');
  assert.equal(nodeById(region, 'c').fog, 'hollow');
});

// ── 自定义泳道（外部底册）─────────────────────────────────────────────

test('投影：options.lanes/laneOf 注入自定义泳道，未知归属落末位泳道', () => {
  const region = computeTerrain(
    [block('a'), block('b'), block('c')],
    [],
    {},
    {},
    {
      lanes: [
        { id: 'x', label: '甲道', color: '#f00' },
        { id: 'y', label: '乙道', color: '#00f' },
      ],
      laneOf: (b) => (b.id === 'a' ? 'x' : 'nowhere'),
    },
  );
  assert.deepEqual(region.lanes.map((l) => l.zone), ['x', 'y']);
  assert.equal(nodeById(region, 'a').zone, 'x');
  // nowhere 不在泳道表里 → 落末位泳道 y
  assert.equal(nodeById(region, 'b').zone, 'y');
  assert.equal(nodeById(region, 'c').zone, 'y');
});

// ── 树分支投影器 ──────────────────────────────────────────────────────

const branch = {
  id: 't_java',
  name: 'java',
  nodeRef: 'n_java',
  children: [
    {
      id: 't_collections',
      name: '集合框架',
      nodeRef: 'n_collections',
      children: [
        { id: 't_list', name: 'List', nodeRef: 'n_list', children: [] },
        { id: 't_arraylist', name: 'ArrayList', nodeRef: 'n_arraylist', children: [] },
      ],
    },
    { id: 't_leaf', name: '直属叶子', children: [] },
  ],
};

const EDGES = [
  { id: 'j1', source: 'n_list', target: 'n_collections', type: 'belongs-to', label: 'contains' }, // 翻转：collections 是地基
  { id: 'j2', source: 'n_arraylist', target: 'n_list', type: 'extends', label: 'extends' }, // 翻转
  { id: 'j3', source: 'n_java', target: 'n_collections', type: 'enables', label: '支撑' }, // 因果：方向保留
  { id: 'j4', source: 'n_outside', target: 'n_list', type: 'uses' }, // 域外 → 过滤
];

test('分支投影：子分支成泳道，直属叶子进总纲，翻转分类学边、保留因果边', () => {
  const sub = buildBranchSubstrate(branch, EDGES);
  assert.deepEqual(sub.lanes.map((l) => l.label), ['本域总纲', '集合框架']);
  assert.equal(sub.blocks.length, 5); // java 本体 + 叶子 + collections + list + arraylist
  const flipped = sub.connections.find((c) => c.id === 'j1');
  assert.equal(flipped.sourceBlockId, 'n_collections');
  assert.equal(flipped.targetBlockId, 'n_list');
  const causal = sub.connections.find((c) => c.id === 'j3');
  assert.equal(causal.sourceBlockId, 'n_java'); // 因果边不翻
  assert.equal(sub.connections.find((c) => c.id === 'j4'), undefined);
  assert.ok(sub.refIds.has('n_list'));

  // 走 computeTerrain：地基（collections）tier 低于被推导者（list）
  const region = computeTerrain(sub.blocks, sub.connections, {}, {}, {
    lanes: sub.lanes,
    laneOf: sub.laneOf,
  });
  const list = region.nodes.find((n) => n.id === 'n_list');
  const collections = region.nodes.find((n) => n.id === 'n_collections');
  assert.ok(list.tier > collections.tier);
  const treeItem = region.nodes.find((n) => n.id === 'tree:t_leaf');
  assert.equal(treeItem.fog, 'neutral'); // 无 nodeRef 的树项 = 骨架态
});

// ── 遮蔽题 ────────────────────────────────────────────────────────────

test('遮蔽题：抽掉枢纽邻居，候选含答案与干扰项且已打乱', () => {
  const region = computeTerrain(BLOCKS, CONNECTIONS, POOL, MASTERY);
  // kw_if 与 cat_keywords、kw_elif 相连 → hub 至少 2 邻居
  const quiz = pickMaskQuiz(region.nodes, region.edges, () => 0.0001);
  assert.ok(quiz);
  assert.equal(quiz.hub.id, 'kw_if'); // rand→0 取节点序里第一个合格枢纽（cat_keywords 只有 1 个邻居）
  assert.ok(quiz.candidates.some((c) => c.id === quiz.masked.id));
  const others = quiz.candidates.filter((c) => c.id !== quiz.masked.id);
  // 干扰项不是枢纽的邻居
  const truth = truthNeighbors(quiz.hub.id, region.edges);
  for (const o of others) assert.ok(!truth.has(o.id), `干扰项 ${o.id} 不应是真值`);
  // 候选恰好 4 个且无重复（rand 恒定只影响排列，不影响成员）
  assert.equal(quiz.candidates.length, 4);
  assert.equal(new Set(quiz.candidates.map((c) => c.id)).size, 4);
});

test('遮蔽题：无合格枢纽时返回 null', () => {
  const region = computeTerrain([block('solo')], [], {}, {});
  assert.equal(pickMaskQuiz(region.nodes, region.edges), null);
});
