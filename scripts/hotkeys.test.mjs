/**
 * 环形快捷菜单的动作目录 / 权限门禁（纯逻辑）单测
 *
 * 为什么能测：`src/knowledge/hotkeys.ts` 只描述「有哪些动作、能不能点、点了派发什么」，
 * 不含任何 React 渲染 —— 属于 AGENTS.md 允许的 `src/knowledge/*` 纯逻辑范畴
 * （UI 本体由 headless 探针实测，不在此处覆盖）。
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  EXPLANATION_ACTIONS,
  QUESTION_CARD_ACTIONS,
  TREE_ACTIONS,
  VIEW_ACTIONS,
  buildHotkeyCommand,
  getRadialRootActions,
  getShortcutActions,
  isActionDisabled,
} from '../src/knowledge/hotkeys.ts';

const FOCUS_SCOPES = ['tree', 'explanation', 'question-card', 'global'];
const byId = (list, id) => {
  const action = list.find((item) => item.id === id);
  if (!action) throw new Error(`动作目录里没有 ${id}`);
  return action;
};
const TREE_NEW_CHILD = byId(TREE_ACTIONS, 'tree-new-child');
const TREE_FOCUS = byId(TREE_ACTIONS, 'tree-focus');

const readOnlyContext = (extra = {}) => ({ isReadOnly: true, ...extra });
const writableContext = (extra = {}) => ({ isReadOnly: false, ...extra });
/** 三项都有的上下文（各动作门禁的「已满足」前提） */
const readyContext = {
  selectedTreeNodeId: 'tree_1',
  selectedNodeId: 'k_1',
  selectedQuestionId: 'q_1',
  isReadOnly: false,
};

test('H1 第一级固定五扇区：目录 / 解释卡 / 问题卡 / 视图切换 / 导航切换', () => {
  const root = getRadialRootActions();
  assert.deepEqual(
    root.map((action) => action.id),
    ['stage-tree', 'stage-explanation', 'stage-question-card', 'stage-views', 'stage-sidebar'],
  );
  assert.deepEqual(root.map((action) => action.label), ['目录', '解释卡', '问题卡', '视图切换', '导航切换']);
  // 每次调用都返回新数组（避免调用方误改目录），但内容恒定 —— 不随指针位置变化
  assert.notEqual(getRadialRootActions(), getRadialRootActions());
  assert.deepEqual(getRadialRootActions().map((a) => a.id), root.map((a) => a.id));
});

test('H2 前三扇区挂各自面板的动作，视图切换挂视图动作，导航切换可直接执行', () => {
  const [tree, explanation, questionCard, views, sidebar] = getRadialRootActions();
  assert.deepEqual(tree.children, TREE_ACTIONS);
  assert.deepEqual(explanation.children, EXPLANATION_ACTIONS);
  assert.deepEqual(questionCard.children, QUESTION_CARD_ACTIONS);
  assert.deepEqual(views.children, VIEW_ACTIONS);
  assert.deepEqual(sidebar.behavior, { kind: 'toggle-sidebar' });
  assert.equal(sidebar.children, undefined);
});

test('H3 动作目录自洽：叶子动作必须有 behavior，分组动作必须有 children', () => {
  const all = [
    ...TREE_ACTIONS,
    ...EXPLANATION_ACTIONS,
    ...QUESTION_CARD_ACTIONS,
    ...VIEW_ACTIONS,
    ...getRadialRootActions(),
  ];
  for (const action of all) {
    const hasChildren = Boolean(action.children?.length);
    assert.ok(
      hasChildren || action.behavior,
      `${action.id} 既无 children 又无 behavior：点下去没有任何反应`,
    );
    if (hasChildren) assert.equal(action.behavior, undefined, `${action.id} 分组扇区不应直接执行`);
  }
});

test('H4 只读部署：叶子写类动作禁用并给出原因，读类动作与分组扇区保持可用', () => {
  const context = readOnlyContext({
    selectedTreeNodeId: 'tree_x',
    selectedNodeId: 'k_x',
    selectedQuestionId: 'q_x',
  });
  for (const action of [...TREE_ACTIONS, ...EXPLANATION_ACTIONS, ...QUESTION_CARD_ACTIONS]) {
    const { disabled, reason } = isActionDisabled(action, context);
    assert.equal(disabled, action.readOnlyBlocked === true, `${action.id} 只读禁用应与 readOnlyBlocked 一致`);
    if (disabled) assert.match(reason, /只读模式/);
  }
  for (const action of [...VIEW_ACTIONS, { ...getRadialRootActions()[4] }]) {
    assert.equal(isActionDisabled(action, context).disabled, false, `${action.id} 只读下应可用`);
  }
  // 分组扇区只读也进得去：进去后写类叶子各自灰掉并说明原因，而不是把整个分组藏起来
  for (const group of getRadialRootActions()) {
    assert.equal(isActionDisabled(group, context).disabled, false, `${group.id} 只读下应可进入`);
  }
  assert.equal(isActionDisabled(EXPLANATION_ACTIONS[0], context).disabled, true, '切换编辑是写类');
  assert.equal(isActionDisabled(EXPLANATION_ACTIONS[1], context).disabled, false, '切 Tag 库是读类');
  assert.equal(isActionDisabled(QUESTION_CARD_ACTIONS[1], context).disabled, false, '展开/收问题是读类');
  assert.equal(isActionDisabled(QUESTION_CARD_ACTIONS[3], context).disabled, true, '重命名问题是写类');
});

test('H4b 空选中：三个分组照样进得去，拦截只发生在叶子动作上', () => {
  const empty = writableContext();
  const [treeGroup, explanationGroup, questionGroup] = getRadialRootActions();
  for (const group of [treeGroup, explanationGroup, questionGroup]) {
    assert.equal(isActionDisabled(group, empty).disabled, false, `${group.id} 空选中时也应可进入`);
  }
  // 进去之后：目录的「聚焦」不需要选中，其余写类动作都要先选中目录项
  assert.equal(isActionDisabled(TREE_FOCUS, empty).disabled, false, '聚焦目录树永远可用');
  for (const action of TREE_ACTIONS.filter((item) => item.id !== 'tree-focus')) {
    assert.equal(isActionDisabled(action, empty).disabled, true, `${action.id} 空选中应禁用`);
  }
  for (const action of EXPLANATION_ACTIONS) {
    assert.equal(isActionDisabled(action, empty).disabled, true, `${action.id} 空选中应禁用`);
  }
  // 问题卡组里「新建问题」只要焦点知识点，空选中时也被拦
  assert.equal(isActionDisabled(QUESTION_CARD_ACTIONS[0], empty).disabled, true);
  assert.equal(isActionDisabled(QUESTION_CARD_ACTIONS[1], empty).disabled, true);
  // 只选中问题卡：目录写类动作仍拦，问题卡动作放行
  const onlyCard = writableContext({ selectedQuestionId: 'q_1' });
  assert.equal(isActionDisabled(QUESTION_CARD_ACTIONS[1], onlyCard).disabled, false, '展开/收问题卡可用');
  assert.equal(isActionDisabled(TREE_NEW_CHILD, onlyCard).disabled, true, '新建子节点仍需选中目录项');
});

test('H4c 目录组第一项是「聚焦目录树」：不需选中、不受只读限制，且带 G 键直达', () => {
  assert.equal(TREE_ACTIONS[0].id, 'tree-focus', '目录组第一项应是聚焦');
  assert.equal(TREE_FOCUS.shortcut, 'G');
  for (const context of [writableContext(), readOnlyContext()]) {
    assert.equal(isActionDisabled(TREE_FOCUS, context).disabled, false, '聚焦任何时候都可用');
  }
  assert.deepEqual(buildHotkeyCommand('tree:focus', {}), { id: 'tree:focus' }, '聚焦不需要选中项');
  const treeKeys = getShortcutActions('tree').map((action) => action.shortcut);
  assert.ok(treeKeys.includes('G'), '焦点在树时 G 应直达聚焦');
});

test('H5 各类动作按各自的前提拦截：目录项 / 知识点 / 焦点知识点 / 问题卡', () => {
  const cases = [
    [TREE_NEW_CHILD, 'selectedTreeNodeId', /目录树中选中目录项/],
    [EXPLANATION_ACTIONS[0], 'selectedNodeId', /选中一个知识点/],
    [QUESTION_CARD_ACTIONS[0], 'selectedNodeId', /作为新问题的归属/],
    [QUESTION_CARD_ACTIONS[1], 'selectedQuestionId', /右栏点开一张问题卡/],
  ];
  for (const [action, key, pattern] of cases) {
    const empty = writableContext();
    const missing = isActionDisabled(action, empty);
    assert.equal(missing.disabled, true, `${action.id} 空选中时应禁用`);
    assert.match(missing.reason, pattern);
    assert.equal(
      isActionDisabled(action, writableContext({ [key]: 'v' })).disabled,
      false,
      `${action.id} 补上 ${key} 后应可用`,
    );
  }
  // 新建问题只要求焦点知识点，不要求已选中问题卡
  assert.equal(isActionDisabled(QUESTION_CARD_ACTIONS[0], writableContext({ selectedNodeId: 'k_1' })).disabled, false);
  assert.equal(isActionDisabled(QUESTION_CARD_ACTIONS[1], writableContext({ selectedNodeId: 'k_1' })).disabled, true);
});

test('H6 单键直达按焦点区域换键位：区域键位 + 全局键位，且无重复', () => {
  const expected = {
    tree: ['1', '2', '3', '4', '5', 'B', 'Delete', 'F2', 'G', 'N', 'Q'],
    explanation: ['1', '2', '3', '4', '5', 'B', 'E', 'I', 'M', 'T'],
    'question-card': ['1', '2', '3', '4', '5', 'A', 'B', 'Delete', 'F2', 'K', 'N'],
    global: ['1', '2', '3', '4', '5', 'B'],
  };
  for (const scope of FOCUS_SCOPES) {
    const keys = getShortcutActions(scope).map((action) => action.shortcut).sort();
    assert.deepEqual(keys, expected[scope], `${scope} 焦点区域的键位集合`);
    assert.ok(!getShortcutActions(scope).some((action) => action.children?.length), '分组扇区不应出现在快捷键列表');
  }
  // 侧栏开合在全局键位里只有一条（与一级扇区同源，不重复登记）
  const globalIds = getShortcutActions('global').map((action) => action.id);
  assert.equal(new Set(globalIds).size, globalIds.length);
});

test('H7 同一作用域内快捷键不重复，且没人占用 Space（Space 是环形菜单呼出键）', () => {
  for (const scope of FOCUS_SCOPES) {
    const keys = getShortcutActions(scope).map((action) => action.shortcut.toUpperCase());
    assert.equal(new Set(keys).size, keys.length, `${scope} 快捷键冲突`);
    assert.ok(!keys.includes('SPACE'), `${scope} 不应占用 Space`);
  }
});

test('H8 buildHotkeyCommand 按上下文补全载荷，缺必要选中项时返回 null', () => {
  assert.deepEqual(buildHotkeyCommand('tree:new-child', readyContext), { id: 'tree:new-child', treeNodeId: 'tree_1' });
  assert.deepEqual(buildHotkeyCommand('tree:delete', readyContext), { id: 'tree:delete', treeNodeId: 'tree_1' });
  assert.deepEqual(buildHotkeyCommand('explanation:toggle-edit', readyContext), { id: 'explanation:toggle-edit' });
  assert.deepEqual(buildHotkeyCommand('qcard:new-question', readyContext), { id: 'qcard:new-question' });
  assert.deepEqual(buildHotkeyCommand('qcard:edit-answer', readyContext), { id: 'qcard:edit-answer', questionId: 'q_1' });

  // 空选中：树 / 问题卡命令必须拿不到载荷
  assert.equal(buildHotkeyCommand('tree:rename', {}), null);
  assert.equal(buildHotkeyCommand('qcard:toggle-card', {}), null);
  assert.equal(buildHotkeyCommand('explanation:toggle-edit', {}), null);
  assert.equal(buildHotkeyCommand('qcard:new-question', {}), null);
});
