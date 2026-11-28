import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildConceptBlocksSave,
  CONCEPT_BLOCKS_DEFAULTS_VERSION,
  CONCEPT_BLOCKS_STORAGE_KEY,
  estimateBlockWidth,
  isDescendantOrSelf,
  loadConceptBlocksSaveFromStorage,
  migrateConceptBlocksSave,
  parseConceptBlocksSave,
} from '../src/knowledge/conceptBlocks.ts';

const block = (id, extra = {}) => ({
  id,
  label: id,
  color: '#38bdf8',
  x: 0,
  y: 0,
  ...extra,
});
const conn = (id, source, target, extra = {}) => ({
  id,
  sourceBlockId: source,
  targetBlockId: target,
  label: '→',
  ...extra,
});

const DEFAULTS = {
  blocks: [
    block('cat_keywords', { nodeId: 'k_py_n003', label: '关键字', x: 40, y: 40 }),
    block('kw_if', { nodeId: 'k_py_n084', label: 'if', x: 40, y: 88 }),
    block('kw_new_default', { nodeId: 'k_py_new', label: '新默认块', x: 300, y: 200 }),
  ],
  connections: [
    conn('conn_kw_if_link', 'cat_keywords', 'kw_if'),
    conn('conn_new_default', 'kw_new_default', 'cat_keywords', { label: '构成' }),
    conn('conn_lex_sample', 'cat_keywords', 'kw_new_default', { label: '默认标签' }),
  ],
};

// ── estimateBlockWidth ────────────────────────────────────────────────

test('宽度估算：容器与带子块的块一律 220', () => {
  assert.equal(estimateBlockWidth(block('any'), true), 220);
  assert.equal(estimateBlockWidth(block('any', { isContainer: true }), false), 220);
  assert.equal(estimateBlockWidth(block('any', { childrenIds: ['x'] }), false), 220);
});

test('宽度估算：ASCII 6.2px、CJK 10.5px、cat_/domain_ 前缀留 20px 内边距', () => {
  // "if" = 2 * 6.2 = 12.4 + 16 = 28.4 → round 28，夹到下限 28
  assert.equal(estimateBlockWidth(block('kw_if', { label: 'if' })), 28);
  // "关键字" = 3 * 10.5 = 31.5 + 20 = 51.5 → round 52（id 前缀是 cat_）
  assert.equal(estimateBlockWidth(block('cat_keywords', { label: '关键字' })), 52);
  // "关键字" + 普通前缀 = 31.5 + 16 = 47.5 → round 48
  assert.equal(estimateBlockWidth(block('kw_test', { label: '关键字' })), 48);
  // 超长文本夹到上限 260
  assert.equal(estimateBlockWidth(block('kw_long', { label: 'x'.repeat(80) })), 260);
});

// ── isDescendantOrSelf ────────────────────────────────────────────────

test('嵌套闭环检查：自身、直接子块与深层后代', () => {
  const blocks = [
    block('a', { childrenIds: ['b'] }),
    block('b', { childrenIds: ['c'] }),
    block('c'),
  ];
  assert.equal(isDescendantOrSelf(blocks, 'a', 'a'), true);
  assert.equal(isDescendantOrSelf(blocks, 'a', 'b'), true);
  assert.equal(isDescendantOrSelf(blocks, 'a', 'c'), true);
  assert.equal(isDescendantOrSelf(blocks, 'b', 'a'), false);
  assert.equal(isDescendantOrSelf(blocks, 'c', 'b'), false);
});

test('嵌套闭环检查：childrenIds 成环时返回 false 而不是栈溢出', () => {
  const blocks = [
    block('a', { childrenIds: ['b'] }),
    block('b', { childrenIds: ['a'] }),
    block('x'),
  ];
  assert.equal(isDescendantOrSelf(blocks, 'a', 'x'), false);
  assert.equal(isDescendantOrSelf(blocks, 'a', 'b'), true);
});

// ── parseConceptBlocksSave ────────────────────────────────────────────

test('存档解析：垃圾输入返回 null，坏字段逐项回落', () => {
  assert.equal(parseConceptBlocksSave(null), null);
  assert.equal(parseConceptBlocksSave('nope'), null);
  assert.equal(parseConceptBlocksSave([1, 2]), null);

  const parsed = parseConceptBlocksSave({
    blocks: [block('a')],
    connections: 'bad',
    pan: { x: 1, y: 'no' },
    zoom: 9,
    defaultsVersion: 14,
  });
  assert.deepEqual(parsed.blocks, [block('a')]);
  assert.equal(parsed.connections, undefined);
  assert.equal(parsed.pan, undefined);
  assert.equal(parsed.zoom, undefined);
  assert.equal(parsed.defaultsVersion, 14);
});

test('存档解析：合法视口与缩放放行，NaN 缩放拒绝', () => {
  const ok = parseConceptBlocksSave({ pan: { x: 12, y: 34 }, zoom: 0.72, defaultsVersion: 15 });
  assert.deepEqual(ok.pan, { x: 12, y: 34 });
  assert.equal(ok.zoom, 0.72);
  assert.equal(parseConceptBlocksSave({ zoom: NaN }).zoom, undefined);
  assert.equal(parseConceptBlocksSave({ zoom: 0.1 }).zoom, undefined);
  assert.equal(parseConceptBlocksSave({ pan: [1, 2] }).pan, undefined);
});

// ── migrateConceptBlocksSave ──────────────────────────────────────────

test('迁移：旧档缺 nodeId 的默认块按 id 回填，自定义块不动', () => {
  const migrated = migrateConceptBlocksSave(
    {
      blocks: [block('kw_if', { x: 999, y: 888 }), block('custom_box', { x: 1, y: 2 })],
      connections: [],
      defaultsVersion: CONCEPT_BLOCKS_DEFAULTS_VERSION,
    },
    DEFAULTS,
  );
  assert.equal(migrated.blocks[0].nodeId, 'k_py_n084');
  assert.equal(migrated.blocks[0].x, 999); // 用户布局保留
  assert.equal(migrated.blocks[1].nodeId, undefined);
  assert.deepEqual(migrated.pan, { x: 24, y: 64 }); // 视口回落默认
  assert.equal(migrated.zoom, 0.72);
});

test('迁移：过期档剥废弃块/连线、刷新默认块文案位置、补齐缺失默认项', () => {
  const stale = {
    blocks: [
      block('lex_trivia', { label: '废弃块' }), // 废弃 → 剥掉
      block('kw_if', { nodeId: 'k_py_n084', label: '旧文案', x: 1, y: 2 }), // 默认块 → 刷新
      block('custom_box', { x: 50, y: 60 }), // 自定义块 → 原样保留
    ],
    connections: [
      conn('conn_new_default', 'kw_new_default', 'cat_keywords', { label: '旧标签' }), // 非刷新白名单
      conn('conn_lex_sample', 'cat_keywords', 'kw_new_default', { label: '旧标签' }), // conn_lex_ 前缀 → 刷新标签
      conn('conn_dangling', 'lex_trivia', 'custom_box'), // 端点废弃 → 剥掉
    ],
    defaultsVersion: 14,
  };
  const migrated = migrateConceptBlocksSave(stale, DEFAULTS);

  // 废弃块剥掉，默认块刷新回默认文案与位置，自定义块保留
  const byId = new Map(migrated.blocks.map((b) => [b.id, b]));
  assert.equal(byId.has('lex_trivia'), false);
  assert.equal(byId.get('kw_if').label, 'if');
  assert.equal(byId.get('kw_if').x, 40);
  assert.equal(byId.get('kw_if').nodeId, 'k_py_n084');
  assert.equal(byId.get('custom_box').x, 50);

  // 存档里缺的新默认块补进来
  assert.equal(byId.has('kw_new_default'), true);

  // 连线：废弃端点剥掉，conn_lex_ 前缀标签刷新，缺失默认连线补齐
  const connIds = migrated.connections.map((c) => c.id);
  assert.deepEqual(connIds, ['conn_new_default', 'conn_lex_sample', 'conn_kw_if_link']);
  assert.equal(migrated.connections[1].label, '默认标签');
});

test('迁移：版本一致的档只做 nodeId 回填，不剥不补', () => {
  const current = {
    blocks: [block('kw_if', { nodeId: 'k_py_n084', x: 123, y: 456 })],
    connections: [conn('conn_user', 'kw_if', 'custom')],
    defaultsVersion: CONCEPT_BLOCKS_DEFAULTS_VERSION,
    pan: { x: 10, y: 20 },
    zoom: 1.5,
  };
  const migrated = migrateConceptBlocksSave(current, DEFAULTS);
  assert.deepEqual(migrated.blocks, current.blocks);
  assert.deepEqual(migrated.connections, current.connections);
  assert.deepEqual(migrated.pan, { x: 10, y: 20 });
  assert.equal(migrated.zoom, 1.5);
});

test('迁移：空档与坏档整体回落默认画布', () => {
  const migrated = migrateConceptBlocksSave({}, DEFAULTS);
  // 迁移会显式铺开 def 的可选字段（parentId: null 等），按关键属性投影比较
  assert.deepEqual(
    migrated.blocks.map(({ id, label, x, y, nodeId }) => ({ id, label, x, y, nodeId })),
    DEFAULTS.blocks.map(({ id, label, x, y, nodeId }) => ({ id, label, x, y, nodeId })),
  );
  assert.deepEqual(
    migrated.connections.map(({ id, sourceBlockId, targetBlockId, label }) => ({ id, sourceBlockId, targetBlockId, label })),
    DEFAULTS.connections.map(({ id, sourceBlockId, targetBlockId, label }) => ({ id, sourceBlockId, targetBlockId, label })),
  );
  assert.equal(migrated.defaultsVersion, CONCEPT_BLOCKS_DEFAULTS_VERSION);
});

// ── buildConceptBlocksSave ────────────────────────────────────────────

test('保存载荷统一盖 defaultsVersion', () => {
  const save = buildConceptBlocksSave({
    blocks: [block('a')],
    connections: [],
    pan: { x: 40, y: 30 },
    zoom: 0.75,
  });
  assert.equal(save.defaultsVersion, CONCEPT_BLOCKS_DEFAULTS_VERSION);
  assert.deepEqual(save.pan, { x: 40, y: 30 });
});

// ── loadConceptBlocksSaveFromStorage ──────────────────────────────────

const makeStorage = (map) => ({ getItem: (key) => map[key] ?? null });

const blockKey = ({ id, label, x, y, nodeId }) => ({ id, label, x, y, nodeId });

test('存储读取：无存档与坏 JSON 整体回落默认画布', () => {
  assert.deepEqual(
    loadConceptBlocksSaveFromStorage(null, DEFAULTS).blocks.map(blockKey),
    DEFAULTS.blocks.map(blockKey),
  );
  assert.deepEqual(
    loadConceptBlocksSaveFromStorage(makeStorage({ [CONCEPT_BLOCKS_STORAGE_KEY]: '{oops' }), DEFAULTS).blocks.map(blockKey),
    DEFAULTS.blocks.map(blockKey),
  );
});

test('存储读取：旧档走迁移，混合坏字段逐项回落', () => {
  const storage = makeStorage({
    [CONCEPT_BLOCKS_STORAGE_KEY]: JSON.stringify({
      blocks: [block('kw_if', { x: 7, y: 8 })],
      connections: 'bad',
      pan: { x: 5, y: 6 },
      zoom: 2,
      defaultsVersion: 1,
    }),
  });
  const loaded = loadConceptBlocksSaveFromStorage(storage, DEFAULTS);
  assert.equal(loaded.blocks[0].nodeId, 'k_py_n084');
  assert.equal(loaded.blocks[0].x, 40); // 过期档刷新回默认位置
  assert.deepEqual(loaded.connections, DEFAULTS.connections); // 坏字段回落默认
  assert.deepEqual(loaded.pan, { x: 5, y: 6 });
  assert.equal(loaded.zoom, 2);
});

// ── 管辖（分面）逻辑 ──────────────────────────────────────────────────

import {
  governanceSnapshot,
  governorIdsOf,
  govConnId,
  setGovernance,
} from '../src/knowledge/conceptBlocks.ts';

const GOV_BLOCKS = [
  block('cat_kw', { label: '关键字' }),
  block('cat_fn', { label: '函数与作用域' }),
  block('domain_plt', { label: '编程语言理论' }),
  block('def_kw', { label: 'def' }),
  block('model_x', { label: '无主块' }),
];
const GOV_CONNS = [
  conn('c1', 'cat_kw', 'def_kw', { label: '关键字' }),
  conn('c2', 'cat_fn', 'def_kw', { label: '函数与作用域' }), // def_kw 双管辖
];

test('管辖快照：多管辖成列表、无主清单不含管辖者自身', () => {
  const snap = governanceSnapshot(GOV_BLOCKS, GOV_CONNS);
  assert.deepEqual(snap.byBlock.get('def_kw'), [
    { governorId: 'cat_kw', identity: '关键字' },
    { governorId: 'cat_fn', identity: '函数与作用域' },
  ]);
  assert.deepEqual(snap.ungoverned, ['model_x']);
  assert.equal(snap.perGovernor.get('cat_kw'), 1);
  assert.equal(snap.perGovernor.get('cat_fn'), 1);
  assert.equal(snap.perGovernor.get('domain_plt'), 0);
});

test('管辖者集合：cat_ 与 domain_ 都算，成员不算', () => {
  const ids = governorIdsOf(GOV_BLOCKS);
  assert.ok(ids.has('cat_kw') && ids.has('domain_plt'));
  assert.ok(!ids.has('def_kw'));
});

test('勾管辖：新增带管辖者名的连线，幂等；摘管辖：清空该对全部连线（含手画 id）', () => {
  // 勾：domain_plt → model_x
  const added = setGovernance(GOV_CONNS, GOV_BLOCKS, 'domain_plt', 'model_x', true);
  assert.deepEqual(
    added.find((c) => c.sourceBlockId === 'domain_plt' && c.targetBlockId === 'model_x'),
    { id: govConnId('domain_plt', 'model_x'), sourceBlockId: 'domain_plt', targetBlockId: 'model_x', label: '编程语言理论' },
  );
  // 幂等：再勾不加第二条
  assert.equal(setGovernance(added, GOV_BLOCKS, 'domain_plt', 'model_x', true).length, added.length);
  // 摘（手画 id 也清）：cat_fn → def_kw
  const handDrawn = [...GOV_CONNS, conn('hand_999', 'cat_fn', 'def_kw', '手画')];
  const removed = setGovernance(handDrawn, GOV_BLOCKS, 'cat_fn', 'def_kw', false);
  assert.equal(removed.filter((c) => c.sourceBlockId === 'cat_fn' && c.targetBlockId === 'def_kw').length, 0);
  assert.equal(removed.find((c) => c.id === 'c1')?.id, 'c1'); // 别的管辖不受影响
  // 非法操作原样返回：管辖者勾自己、成员当管辖者、块不存在
  assert.equal(setGovernance(GOV_CONNS, GOV_BLOCKS, 'cat_kw', 'cat_kw', true).length, GOV_CONNS.length);
  assert.equal(setGovernance(GOV_CONNS, GOV_BLOCKS, 'def_kw', 'model_x', true).length, GOV_CONNS.length);
  assert.equal(setGovernance(GOV_CONNS, GOV_BLOCKS, 'cat_kw', 'ghost', true).length, GOV_CONNS.length);
});

// ── 体征（分面身份）──────────────────────────────────────────────────

import { setGovernanceIdentity } from '../src/knowledge/conceptBlocks.ts';

test('体征：快照按连线标签取身份，缺省回落领域名', () => {
  const blocks = [
    block('cat_dt', { label: '数据类型' }),
    block('cat_ds', { label: '数据结构' }),
    block('list_x', { label: 'list' }),
  ];
  const conns = [
    conn('g1', 'cat_dt', 'list_x', { label: '数据类型' }),
    conn('g2', 'cat_ds', 'list_x', { label: '动态数组实现' }),
  ];
  const snap = governanceSnapshot(blocks, conns);
  const facets = snap.byBlock.get('list_x');
  assert.deepEqual(facets, [
    { governorId: 'cat_dt', identity: '数据类型' },
    { governorId: 'cat_ds', identity: '动态数组实现' },
  ]);
  // 空白标签连线：回落领域名（'→' 这类非空标签是合法身份，不回落）
  const snap2 = governanceSnapshot(blocks, [conn('g3', 'cat_dt', 'list_x', { label: '  ' })]);
  assert.equal(snap2.byBlock.get('list_x')?.[0].identity, '数据类型');
});

test('体征改写：只动这一对之间的连线标签', () => {
  const blocks = [block('cat_dt', { label: '数据类型' }), block('list_x', { label: 'list' }), block('other')];
  const conns = [
    conn('g1', 'cat_dt', 'list_x', { label: '数据类型' }),
    conn('g2', 'cat_dt', 'other', { label: '数据类型' }),
  ];
  const next = setGovernanceIdentity(conns, 'cat_dt', 'list_x', '可变序列类型');
  assert.equal(next.find((c) => c.id === 'g1')?.label, '可变序列类型');
  assert.equal(next.find((c) => c.id === 'g2')?.label, '数据类型'); // 别的块不受影响
  // 再走一遍快照，身份已更新
  const snap = governanceSnapshot(blocks, next);
  assert.equal(snap.byBlock.get('list_x')?.[0].identity, '可变序列类型');
});

// ── 连线语义分类 ──────────────────────────────────────────────────────

import { wireClassOf } from '../src/knowledge/conceptBlocks.ts';

test('连线分类：继承/求值/组成/机制/关联 五类按标签关键词判定', () => {
  assert.equal(wireClassOf('常规异常继承根'), 'inherit');
  assert.equal(wireClassOf('算术异常子类'), 'inherit');
  assert.equal(wireClassOf('求值得到 int'), 'eval');
  assert.equal(wireClassOf('NUMBER (整数字面量 0b/0o/0x/_)'), 'eval');
  assert.equal(wireClassOf('涵盖关键字'), 'contain');
  assert.equal(wireClassOf('归类为 Token'), 'contain');
  assert.equal(wireClassOf('具体形式'), 'contain');
  assert.equal(wireClassOf('委托导入机制'), 'flow');
  assert.equal(wireClassOf('缓存命中返回模块'), 'flow');
  assert.equal(wireClassOf('查不到向外查找'), 'flow');
  assert.equal(wireClassOf('终止信号驱动迭代协议'), 'flow');
  assert.equal(wireClassOf('语句形式'), 'relate');
  assert.equal(wireClassOf('引用计数'), 'relate');
  // 优先级：继承压过机制词
  assert.equal(wireClassOf('自定义异常继承'), 'inherit');
});

// ── 紧凑布局 ──────────────────────────────────────────────────────────

import { compactFacetLayout } from '../src/knowledge/conceptBlocks.ts';

test('紧凑布局：全部顶层块有坐标、确定性、嵌套子块随父块', () => {
  const blocks = [
    block('cat_a', { label: '甲面' }),
    block('cat_b', { label: '乙面' }),
    block('m1', { label: '成员一' }),
    block('m2', { label: '成员二' }),
    block('m3', { label: '成员三' }),
    block('n1', { label: '嵌套子', parentId: 'm3' }),
  ];
  const conns = [conn('g1', 'cat_a', 'm1'), conn('g1b', 'cat_b', 'm1'), conn('g2', 'cat_a', 'm2'), conn('g3', 'cat_a', 'm3')];
  const pos = compactFacetLayout(blocks, conns);
  // 全部顶层块有坐标
  for (const id of ['cat_a', 'cat_b', 'm1', 'm2', 'm3', 'n1']) {
    assert.ok(pos.get(id), `${id} 缺坐标`);
  }
  // 确定性
  const pos2 = compactFacetLayout(blocks, conns);
  assert.deepEqual(JSON.stringify([...pos]), JSON.stringify([...pos2]));
  // 多面块 m1 归第一个管辖面 cat_a，与 cat_a 同带（x 接近）
  assert.equal(Math.abs(pos.get('m1').x - pos.get('cat_a').x) < 500, true);
  // 嵌套子块贴着父块
  assert.ok(Math.abs(pos.get('n1').x - pos.get('m3').x) < 400 && pos.get('n1').y >= pos.get('m3').y);
  // 无重叠：同带内 slot 位置互不相同
  const keys = [...pos.entries()].map(([id, p]) => `${Math.round(p.x)},${Math.round(p.y)}`);
  assert.equal(new Set(keys).size, keys.length);
});
