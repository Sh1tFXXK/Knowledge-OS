import assert from 'node:assert/strict';
import test from 'node:test';
import {
  PYTHON_GALAXY_NODE_REF,
  planGalaxyTreeImport,
} from '../src/knowledge/galaxyTreeImport.ts';

const OOP_ANCHOR_REF = 'k_1782834118965_n5r1fr';

const root = (children = []) => ({ id: 'root', name: '根', count: 0, children });
const python = (children = []) => ({
  id: 'python-node',
  name: 'python',
  count: 0,
  nodeRef: PYTHON_GALAXY_NODE_REF,
  children,
});
const anchor = (nodeRef, name, children = []) => ({
  id: `anchor-${nodeRef}`,
  name,
  count: 0,
  nodeRef,
  children,
});
const generalOop = (children = []) => anchor(OOP_ANCHOR_REF, '面向对象', children);
const facet = (id, label) => ({ id, label });
const item = (nodeId, label, facets) => ({ nodeId, label, facets });

const findAnchor = (tree, nodeRef) => {
  const stack = [tree];
  while (stack.length > 0) {
    const node = stack.pop();
    if (node.nodeRef === nodeRef) return node;
    stack.push(...(node.children ?? []));
  }
  return null;
};

const refsUnder = (node) => {
  const refs = [];
  const walk = (current) => {
    if (current.nodeRef) refs.push(current.nodeRef);
    (current.children ?? []).forEach(walk);
  };
  (node.children ?? []).forEach(walk);
  return refs;
};

const lexicalTree = (children = []) => root([
  anchor('k_1784820871642_lporyx', '编程语言理论', [
    anchor('asplit_lexical_analysis', '词法分析', children),
  ]),
  python(),
]);

test('星系目录导入：通用 OOP 落领域锚点，Python 数据模型例外留在 Python', () => {
  const source = root([generalOop(), python()]);
  let sequence = 0;
  const plan = planGalaxyTreeImport(
    source,
    [
      // MRO 是通用 OOP 概念，落通用领域，不因星系面叫「面向对象」就算 Python 专属。
      item('k_oop_mro', 'MRO', [facet('cat_data_model', '面向对象')]),
      // __dict__ 是 Python 数据模型细节，落 Python 数据模型分组。
      item('k_py_n258', '__dict__', [facet('cat_data_model', '面向对象')]),
      item('n-def', 'def', [facet('cat_keywords', '关键字')]),
    ],
    () => `entry-${++sequence}`,
  );

  assert.deepEqual(plan.importedNodeIds.sort(), ['k_oop_mro', 'k_py_n258', 'n-def']);
  assert.equal(plan.changed, true);
  assert.equal(source.children.length, 2, '输入树保持不可变');
  assert.equal(plan.tree.children.some((node) => node.id === 'galaxy-import'), false, '不再建顶层星系概念目录');

  const oopAnchor = findAnchor(plan.tree, OOP_ANCHOR_REF);
  assert.ok(oopAnchor);
  assert.deepEqual(refsUnder(oopAnchor), ['k_oop_mro'], '通用 OOP 不再挂到 Python');

  const pythonAnchor = findAnchor(plan.tree, PYTHON_GALAXY_NODE_REF);
  assert.ok(pythonAnchor);
  assert.deepEqual(pythonAnchor.children.map((node) => node.name).sort(), ['关键字', '数据模型']);
  const dataModel = pythonAnchor.children.find((node) => node.name === '数据模型');
  assert.ok(dataModel);
  assert.equal(dataModel.id, 'galaxy-import-python-data-model');
  assert.deepEqual(refsUnder(dataModel), ['k_py_n258']);
});

test('星系目录导入：词法分析落到编程语言理论，不再挂到 Python', () => {
  const source = lexicalTree();
  let sequence = 0;
  const plan = planGalaxyTreeImport(
    source,
    [item('n-pattern', '模式', [facet('cat_lexical_analysis', '词法分析')])],
    () => `entry-${++sequence}`,
  );

  assert.deepEqual(plan.importedNodeIds, ['n-pattern']);
  const lexical = findAnchor(plan.tree, 'asplit_lexical_analysis');
  assert.deepEqual(refsUnder(lexical), ['n-pattern']);

  const pythonAnchor = findAnchor(plan.tree, PYTHON_GALAXY_NODE_REF);
  assert.deepEqual(pythonAnchor.children, [], 'Python 下不再出现词法分析目录');
});

test('星系目录导入：Token 作为词法分析的子分组', () => {
  const plan = planGalaxyTreeImport(
    lexicalTree(),
    [item('n-name', 'NAME', [facet('cat_tokens', 'Token')])],
    () => 'entry-1',
  );

  const lexical = findAnchor(plan.tree, 'asplit_lexical_analysis');
  assert.deepEqual(lexical.children.map((node) => [node.id, node.name]), [
    ['galaxy-import-cat_tokens', 'Token'],
  ]);
  assert.deepEqual(refsUnder(lexical.children[0]), ['n-name']);
});

test('星系目录导入：领域面落到真正的领域锚点', () => {
  const source = root([
    anchor('theory_domain_compiler_principles', '编译原理'),
    python(),
  ]);
  const plan = planGalaxyTreeImport(
    source,
    [item('n-symbol', '符号表', [facet('domain_compiler', '编译原理')])],
    () => 'entry-1',
  );

  const compiler = findAnchor(plan.tree, 'theory_domain_compiler_principles');
  assert.deepEqual(refsUnder(compiler), ['n-symbol']);
  const pythonAnchor = findAnchor(plan.tree, PYTHON_GALAXY_NODE_REF);
  assert.deepEqual(pythonAnchor.children, []);
});

test('星系目录导入：共享概念在多个领域各挂一次', () => {
  const source = root([
    anchor('theory_domain_data_structures', '数据结构'),
    python(),
  ]);
  const plan = planGalaxyTreeImport(
    source,
    [item('n-list', 'list', [
      facet('cat_builtin_types', '数据类型'),
      facet('domain_data_structures', '数据结构'),
    ])],
    () => 'entry-1',
  );

  assert.deepEqual(plan.importedNodeIds, ['n-list']);
  const structures = findAnchor(plan.tree, 'theory_domain_data_structures');
  assert.deepEqual(refsUnder(structures), ['n-list']);

  const pythonAnchor = findAnchor(plan.tree, PYTHON_GALAXY_NODE_REF);
  const dataTypes = pythonAnchor.children.find((node) => node.id === 'galaxy-import-cat_builtin_types');
  assert.ok(dataTypes);
  assert.deepEqual(refsUnder(dataTypes), ['n-list']);
});

test('星系目录导入：同一领域内的多个面不重复挂载', () => {
  const source = root([python()]);
  const plan = planGalaxyTreeImport(
    source,
    [item('n-try', 'try', [
      facet('cat_keywords', '关键字'),
      facet('cat_exceptions', '异常体系'),
    ])],
    () => 'entry-1',
  );

  const pythonAnchor = findAnchor(plan.tree, PYTHON_GALAXY_NODE_REF);
  assert.deepEqual(pythonAnchor.children.map((node) => node.name), ['关键字']);
  // 导入文件夹带领域章节 nodeRef（可点开视图），再加导入的概念引用
  assert.deepEqual(refsUnder(pythonAnchor), ['k_py_ch_keywords', 'n-try']);
});

test('星系目录导入：分组文件夹锚定领域章节节点（可点开视图）', () => {
  const source = root([python()]);
  const plan = planGalaxyTreeImport(
    source,
    [item('n-with', 'with', [facet('cat_exceptions', '异常体系')])],
    () => 'entry-1',
  );

  const pythonAnchor = findAnchor(plan.tree, PYTHON_GALAXY_NODE_REF);
  const folder = pythonAnchor.children.find((node) => node.id === 'galaxy-import-cat_exceptions');
  assert.ok(folder);
  assert.equal(folder.nodeRef, 'k_py_ch_exceptions');
});

test('星系目录导入：旧档缺 nodeRef 的分组文件夹在迁移时补上', () => {
  let sequence = 0;
  const first = planGalaxyTreeImport(
    root([python()]),
    [item('n-x', 'x', [facet('cat_modules', '模块系统')])],
    () => `entry-${++sequence}`,
  );
  const legacy = JSON.parse(JSON.stringify(first.tree));
  const folder = (() => {
    const stack = [legacy];
    while (stack.length) {
      const node = stack.pop();
      if (node.id === 'galaxy-import-cat_modules') return node;
      stack.push(...(node.children ?? []));
    }
    return null;
  })();
  assert.ok(folder);
  delete folder.nodeRef; // 模拟旧档
  const migrated = planGalaxyTreeImport(legacy, [], () => `entry-${++sequence}`);
  const refixed = (() => {
    const stack = [migrated.tree];
    while (stack.length) {
      const node = stack.pop();
      if (node.id === 'galaxy-import-cat_modules') return node;
      stack.push(...(node.children ?? []));
    }
    return null;
  })();
  assert.ok(refixed);
  assert.equal(refixed.nodeRef, 'k_py_ch_modules');
  assert.equal(migrated.changed, true);
});

test('星系目录导入：重复执行幂等', () => {
  let sequence = 0;
  const first = planGalaxyTreeImport(
    lexicalTree(),
    [item('n-pattern', '模式', [facet('cat_lexical_analysis', '词法分析')])],
    () => `entry-${++sequence}`,
  );
  const second = planGalaxyTreeImport(
    first.tree,
    [item('n-pattern', '模式', [facet('cat_lexical_analysis', '词法分析')])],
    () => `entry-${++sequence}`,
  );

  assert.deepEqual(second.importedNodeIds, []);
  assert.equal(second.changed, false);
  assert.deepEqual(second.tree, first.tree);
  const lexical = findAnchor(second.tree, 'asplit_lexical_analysis');
  assert.equal(refsUnder(lexical).filter((ref) => ref === 'n-pattern').length, 1);
});

test('星系目录导入：旧顶层「星系概念」按领域拆分并去掉外壳', () => {
  const source = root([
    {
      id: 'galaxy-import',
      name: '星系概念',
      count: 0,
      children: [
        {
          id: 'galaxy-import-cat_lexical_analysis',
          name: '词法分析',
          count: 0,
          children: [{ id: 'pattern-old', name: '模式', count: 0, nodeRef: 'n-pattern' }],
        },
        {
          id: 'galaxy-import-cat_keywords',
          name: '关键字',
          count: 0,
          children: [{ id: 'def-old', name: 'def', count: 0, nodeRef: 'n-def' }],
        },
      ],
    },
    anchor('k_1784820871642_lporyx', '编程语言理论', [
      anchor('asplit_lexical_analysis', '词法分析'),
    ]),
    python(),
  ]);

  const plan = planGalaxyTreeImport(source, [], () => 'unused');

  assert.deepEqual(plan.importedNodeIds, [], '已挂载的概念只迁移位置，不重复导入');
  assert.equal(plan.changed, true);
  assert.equal(plan.tree.children.some((node) => node.id === 'galaxy-import'), false);
  const lexical = findAnchor(plan.tree, 'asplit_lexical_analysis');
  assert.deepEqual(refsUnder(lexical), ['n-pattern']);
  const pythonAnchor = findAnchor(plan.tree, PYTHON_GALAXY_NODE_REF);
  assert.deepEqual(pythonAnchor.children.map((node) => [node.id, node.name]), [
    ['galaxy-import-cat_keywords', '关键字'],
  ]);
  assert.deepEqual(refsUnder(pythonAnchor.children[0]), ['n-def']);
});

test('星系目录导入：Python 下的旧词法分析目录会迁到领域锚点', () => {
  const source = root([
    anchor('k_1784820871642_lporyx', '编程语言理论', [
      anchor('asplit_lexical_analysis', '词法分析'),
    ]),
    python([
      {
        id: 'galaxy-import-cat_lexical_analysis',
        name: '词法分析',
        count: 0,
        children: [{ id: 'pattern-old', name: '模式', count: 0, nodeRef: 'n-pattern' }],
      },
    ]),
  ]);

  const plan = planGalaxyTreeImport(source, [], () => 'unused');

  const lexical = findAnchor(plan.tree, 'asplit_lexical_analysis');
  assert.deepEqual(refsUnder(lexical), ['n-pattern']);
  const pythonAnchor = findAnchor(plan.tree, PYTHON_GALAXY_NODE_REF);
  assert.deepEqual(pythonAnchor.children, []);
  assert.equal(plan.changed, true);
});

test('星系目录导入：领域锚点缺失时降级到上级领域，不回退 Python', () => {
  const source = root([
    anchor('k_1784820871642_lporyx', '编程语言理论'),
    python(),
  ]);
  const plan = planGalaxyTreeImport(
    source,
    [item('n-pattern', '模式', [facet('cat_lexical_analysis', '词法分析')])],
    () => 'entry-1',
  );

  const theory = findAnchor(plan.tree, 'k_1784820871642_lporyx');
  assert.deepEqual(theory.children.map((node) => [node.id, node.name]), [
    ['galaxy-import-cat_lexical_analysis', '词法分析'],
  ]);
  assert.deepEqual(refsUnder(theory.children[0]), ['n-pattern']);
  const pythonAnchor = findAnchor(plan.tree, PYTHON_GALAXY_NODE_REF);
  assert.deepEqual(pythonAnchor.children, []);
});

test('星系目录导入：嵌套领域锚点不吞掉共享概念的第二条引用', () => {
  // 真实树里「面向对象」在「编程范式」下；协议抽象也挂在「编程范式」下。
  // 先落子锚点后，祖先锚点的去重检查不能把协议抽象的引用挡掉。
  const source = root([
    anchor('k_1783183396947_46zdou', '编程范式', [generalOop()]),
    python(),
  ]);
  const plan = planGalaxyTreeImport(
    source,
    [item('k_py_n268', '抽象基类', [
      facet('cat_data_model', '面向对象'),
      facet('domain_protocol', '协议抽象'),
    ])],
    () => 'entry-1',
  );

  assert.deepEqual(refsUnder(findAnchor(plan.tree, OOP_ANCHOR_REF)), ['k_py_n268']);
  const protocol = findAnchor(plan.tree, 'k_1783183396947_46zdou');
  const protocolFolder = protocol.children.find((node) => node.id === 'galaxy-import-domain_protocol');
  assert.ok(protocolFolder);
  assert.deepEqual(refsUnder(protocolFolder), ['k_py_n268']);
  const pythonAnchor = findAnchor(plan.tree, PYTHON_GALAXY_NODE_REF);
  assert.deepEqual(pythonAnchor.children, []);
});

test('星系目录导入：旧抽象基类从协议分组迁到通用节点', () => {
  const source = root([
    anchor('k_1783183396947_46zdou', '编程范式', [
      generalOop(),
      {
        id: 'galaxy-import-domain_protocol',
        name: '协议抽象',
        count: 0,
        children: [
          { id: 'old-abc', name: '抽象基类', count: 0, nodeRef: 'k_py_n268' },
        ],
      },
    ]),
    python(),
  ]);
  const plan = planGalaxyTreeImport(
    source,
    [item('k_oop_abc', '抽象基类', [
      facet('cat_data_model', '面向对象'),
      facet('domain_protocol', '协议抽象'),
    ])],
    () => 'entry-1',
  );

  assert.deepEqual(refsUnder(findAnchor(plan.tree, OOP_ANCHOR_REF)), ['k_oop_abc']);
  const protocol = findAnchor(plan.tree, 'k_1783183396947_46zdou');
  const protocolFolder = protocol.children.find((node) => node.id === 'galaxy-import-domain_protocol');
  assert.ok(protocolFolder);
  assert.deepEqual(refsUnder(protocolFolder), ['k_oop_abc'], '旧 Python 侧抽象基类已被通用节点取代');
});

test('星系目录导入：旧「面向对象」文件夹迁为数据模型并剔除通用 OOP', () => {
  const source = root([
    generalOop(),
    python([
      {
        id: 'galaxy-import-cat_data_model',
        name: '面向对象',
        count: 0,
        children: [
          { id: 'old-dict', name: '__dict__', count: 0, nodeRef: 'k_py_n258' },
          { id: 'old-mro', name: 'MRO', count: 0, nodeRef: 'k_py_n265' },
          { id: 'old-multi', name: '多继承', count: 0, nodeRef: 'k_galaxy_oop_multi_inheritance' },
          { id: 'old-method', name: '方法', count: 0, nodeRef: 'k_1784169555803_adzqks' },
        ],
      },
    ]),
  ]);

  const plan = planGalaxyTreeImport(source, [], () => 'unused');
  assert.equal(plan.changed, true);

  const pythonAnchor = findAnchor(plan.tree, PYTHON_GALAXY_NODE_REF);
  assert.deepEqual(pythonAnchor.children.map((node) => [node.id, node.name]), [
    ['galaxy-import-python-data-model', '数据模型'],
  ]);
  assert.deepEqual(refsUnder(pythonAnchor.children[0]), ['k_py_n258'], '通用 OOP 概念不再留在 Python 数据模型下');

  const second = planGalaxyTreeImport(plan.tree, [], () => 'unused-2');
  assert.equal(second.changed, false);
  assert.deepEqual(second.tree, plan.tree);
});

test('星系目录导入：已改名的数据模型文件夹也会清掉残留通用 OOP', () => {
  const source = root([
    python([
      {
        id: 'galaxy-import-python-data-model',
        name: '数据模型',
        count: 0,
        children: [
          { id: 'old-abc', name: '抽象基类', count: 0, nodeRef: 'k_oop_abc' },
          { id: 'old-dict', name: '__dict__', count: 0, nodeRef: 'k_py_n258' },
        ],
      },
    ]),
  ]);

  const plan = planGalaxyTreeImport(source, [], () => 'unused');
  assert.equal(plan.changed, true);

  const dataModel = findAnchor(plan.tree, PYTHON_GALAXY_NODE_REF).children[0];
  assert.deepEqual(refsUnder(dataModel), ['k_py_n258']);
});

test('星系目录导入：未登记的星系面不默认塞进 Python', () => {
  const plan = planGalaxyTreeImport(
    root([python()]),
    [item('n-unknown', '未知概念', [facet('cat_future', '未来领域')])],
    () => 'entry-1',
  );

  assert.deepEqual(plan.importedNodeIds, []);
  assert.equal(plan.changed, false);
  const pythonAnchor = findAnchor(plan.tree, PYTHON_GALAXY_NODE_REF);
  assert.deepEqual(pythonAnchor.children, []);
});
