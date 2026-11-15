import type { ComponentType } from 'react';
import {
  FolderPlus,
  HelpCircle,
  Edit3,
  Trash2,
  Eye,
  Tag,
  Layers,
  Compass,
  Database,
  PanelLeft,
  Network,
  Workflow,
  FilePlus2,
  LocateFixed,
} from 'lucide-react';
import { READ_ONLY_DEPLOYMENT } from './deploymentMode.ts';
import type { AppView } from '../types';
import type { HotkeyCommand, HotkeyCommandId } from './hotkeyCommands';

export type HotkeyScope =
  | 'tree'
  | 'explanation'
  | 'question-card'
  /** 焦点知识点（如「为当前节点新建问题」只要求有焦点，不要求已选中某张问题卡） */
  | 'focus-node'
  | 'global';

/**
 * 动作落地方式 —— 动作目录只描述「是什么」，不描述「怎么改数据」：
 *  - `command`：交给拥有该界面状态的组件（经 hotkeyCommands 总线），复用既有交互路径；
 *  - `view`：切换工作台视图（App 的 setActiveView）；
 *  - `toggle-sidebar`：左栏折叠/展开（App 本地状态）。
 * 允许暂缺（此时该动作只能作为分组父级，点了不产生副作用）。
 */
export type HotkeyBehavior =
  | { kind: 'command'; command: HotkeyCommandId }
  | { kind: 'view'; view: AppView }
  | { kind: 'toggle-sidebar' };

export interface HotkeyAction {
  id: string;
  label: string;
  description?: string;
  icon: ComponentType<{ size?: number; className?: string }>;
  shortcut?: string;
  scope: HotkeyScope;
  readOnlyBlocked?: boolean;
  requiresSelection?: boolean;
  behavior?: HotkeyBehavior;
  children?: HotkeyAction[];
}

export interface HotkeyExecutionContext {
  selectedTreeNodeId?: string | null;
  selectedNodeId?: string | null;
  selectedQuestionId?: string | null;
  isReadOnly?: boolean;
}

export const TREE_ACTIONS: HotkeyAction[] = [
  {
    id: 'tree-focus',
    label: '聚焦目录树',
    description: '把键盘焦点交给目录树并定位光标，之后 ↑↓ 选层、←→ 展开收起',
    icon: LocateFixed,
    shortcut: 'G',
    scope: 'tree',
    behavior: { kind: 'command', command: 'tree:focus' },
  },
  {
    id: 'tree-new-child',
    label: '新建子节点',
    description: '在当前选中的目录项下创建新子节点',
    icon: FolderPlus,
    shortcut: 'N',
    scope: 'tree',
    readOnlyBlocked: true,
    requiresSelection: true,
    behavior: { kind: 'command', command: 'tree:new-child' },
  },
  {
    id: 'tree-add-question',
    label: '添加关联问题',
    description: '为当前选中的节点快速添加问题',
    icon: HelpCircle,
    shortcut: 'Q',
    scope: 'tree',
    readOnlyBlocked: true,
    requiresSelection: true,
    behavior: { kind: 'command', command: 'tree:add-question' },
  },
  {
    id: 'tree-rename',
    label: '重命名',
    description: '修改当前目录项名称',
    icon: Edit3,
    shortcut: 'F2',
    scope: 'tree',
    readOnlyBlocked: true,
    requiresSelection: true,
    behavior: { kind: 'command', command: 'tree:rename' },
  },
  {
    id: 'tree-delete',
    label: '删除节点',
    description: '从目录树中移除当前选中项',
    icon: Trash2,
    shortcut: 'Delete',
    scope: 'tree',
    readOnlyBlocked: true,
    requiresSelection: true,
    behavior: { kind: 'command', command: 'tree:delete' },
  },
];

export const EXPLANATION_ACTIONS: HotkeyAction[] = [
  {
    id: 'explanation-toggle-edit',
    label: '切换编辑/预览',
    description: '在卡片正文的编辑态与阅读态之间切换',
    icon: Eye,
    shortcut: 'E',
    scope: 'explanation',
    readOnlyBlocked: true,
    requiresSelection: true,
    behavior: { kind: 'command', command: 'explanation:toggle-edit' },
  },
  {
    id: 'explanation-open-supertag',
    label: 'Supertag 库',
    description: '打开标签库查看当前节点的标签',
    icon: Tag,
    shortcut: 'T',
    scope: 'explanation',
    requiresSelection: true,
    behavior: { kind: 'view', view: 'supertags' },
  },
  {
    id: 'explanation-open-index',
    label: '解释索引',
    description: '在解释索引视图中查看当前节点',
    icon: Network,
    shortcut: 'I',
    scope: 'explanation',
    requiresSelection: true,
    behavior: { kind: 'view', view: 'index' },
  },
  {
    id: 'explanation-open-mechanism',
    label: '机制透镜',
    description: '打开当前节点的机制推演视图',
    icon: Workflow,
    shortcut: 'M',
    scope: 'explanation',
    requiresSelection: true,
    behavior: { kind: 'view', view: 'mechanism' },
  },
];


export const QUESTION_CARD_ACTIONS: HotkeyAction[] = [
  {
    id: 'qcard-new-question',
    label: '新建问题',
    description: '为当前焦点知识点添加一道问题',
    icon: HelpCircle,
    shortcut: 'N',
    scope: 'focus-node',
    readOnlyBlocked: true,
    requiresSelection: true,
    behavior: { kind: 'command', command: 'qcard:new-question' },
  },
  {
    id: 'qcard-toggle-card',
    label: '展开/收起问题卡',
    description: '折叠或展开当前问题卡的答案区',
    icon: Eye,
    shortcut: 'K',
    scope: 'question-card',
    requiresSelection: true,
    behavior: { kind: 'command', command: 'qcard:toggle-card' },
  },
  {
    id: 'qcard-edit-answer',
    label: '编写/修改答案',
    description: '进入当前问题卡的答案编辑状态',
    icon: Edit3,
    shortcut: 'A',
    scope: 'question-card',
    readOnlyBlocked: true,
    requiresSelection: true,
    behavior: { kind: 'command', command: 'qcard:edit-answer' },
  },
  {
    id: 'qcard-edit-title',
    label: '重命名问题',
    description: '修改当前问题的题干',
    icon: FilePlus2,
    shortcut: 'F2',
    scope: 'question-card',
    readOnlyBlocked: true,
    requiresSelection: true,
    behavior: { kind: 'command', command: 'qcard:edit-title' },
  },
  {
    id: 'qcard-delete-question',
    label: '删除问题',
    description: '永久移除当前问题',
    icon: Trash2,
    shortcut: 'Delete',
    scope: 'question-card',
    readOnlyBlocked: true,
    requiresSelection: true,
    behavior: { kind: 'command', command: 'qcard:delete-question' },
  },
];

/** 侧栏开合动作（一级扇区与视图动作共用同一条，避免 id 分叉导致快捷键无法去重） */
const SIDEBAR_ACTION: HotkeyAction = {
  id: 'global-toggle-sidebar',
  label: '折叠/展开侧栏',
  description: '切换左侧宇宙树导航可见性',
  icon: PanelLeft,
  shortcut: 'B',
  scope: 'global',
  behavior: { kind: 'toggle-sidebar' },
};

export const VIEW_ACTIONS: HotkeyAction[] = [
  {
    id: 'global-view-universe',
    label: '核心视图',
    description: '切换到知识内核推理舞台',
    icon: Compass,
    shortcut: '1',
    scope: 'global',
    behavior: { kind: 'view', view: 'universe' },
  },
  {
    id: 'global-view-index',
    label: '解释索引',
    description: '切换到解释索引网格视图',
    icon: Layers,
    shortcut: '2',
    scope: 'global',
    behavior: { kind: 'view', view: 'index' },
  },
  {
    id: 'global-view-qdb',
    label: '问题库',
    description: '切换到问题库视图（全库问题表格）',
    icon: HelpCircle,
    shortcut: '3',
    scope: 'global',
    behavior: { kind: 'view', view: 'questions' },
  },
  {
    id: 'global-view-nodes',
    label: '节点库',
    description: '切换到全库实体表格检索',
    icon: Database,
    shortcut: '4',
    scope: 'global',
    behavior: { kind: 'view', view: 'database' },
  },
  {
    id: 'global-view-supertags',
    label: 'Tag 库',
    description: '切换到标签库视图',
    icon: Tag,
    shortcut: '5',
    scope: 'global',
    behavior: { kind: 'view', view: 'supertags' },
  },
];

export const GLOBAL_ACTIONS: HotkeyAction[] = [...VIEW_ACTIONS, SIDEBAR_ACTION];

/**
 * 环形菜单第一级 —— **固定五扇区，不随指针位置变化**：
 * 目录 / 解释卡 / 问题卡 / 视图切换 / 导航切换。
 *
 * 固定的好处是肌肉记忆：同一组键位在任何面板下都指向同一件事，不必先判断
 * 「现在指针在哪」。每个扇区的可点性由二级动作的 `scope` 决定（目录树要选中目录项、
 * 解释卡要选中知识点、问题卡要选中问题卡），所以固定结构不会导致误操作。
 */
export function getRadialRootActions(): HotkeyAction[] {
  return [
    {
      id: 'stage-tree',
      label: '目录',
      description: '聚焦目录树后 ↑↓ 选层、←→ 展开、回车选中',
      icon: FolderPlus,
      scope: 'tree',
      // 第一级用 1–5 定位扇区；进入第二级后数字键改为「按位置选」，语义键仍是各动作自己的字母
      shortcut: '1',
      children: TREE_ACTIONS,
    },
    {
      id: 'stage-explanation',
      label: '解释卡',
      description: '解释卡的编辑态与相关视图',
      icon: Eye,
      scope: 'explanation',
      shortcut: '2',
      children: EXPLANATION_ACTIONS,
    },
    {
      id: 'stage-question-card',
      label: '问题卡',
      description: '问题卡的新建 / 展开 / 答案 / 删除',
      icon: HelpCircle,
      scope: 'question-card',
      shortcut: '3',
      children: QUESTION_CARD_ACTIONS,
    },
    {
      id: 'stage-views',
      label: '视图切换',
      description: '快速跳转工作台视图',
      icon: Layers,
      scope: 'global',
      shortcut: '4',
      children: VIEW_ACTIONS,
    },
    {
      // 与 getShortcutActions 共用同一条侧栏动作（同一 id），只是扇区文案按一级分组改写
      ...SIDEBAR_ACTION,
      id: 'stage-sidebar',
      label: '导航切换',
      description: '折叠 / 展开左侧宇宙树',
      shortcut: '5',
    },
  ];
}

/**
 * 单键直达：**按焦点区域给键位**（而不是全局一张表）。
 *
 * 同一批字母在不同面板上含义不同（目录树里 `Delete` 删目录、问题卡里 `Delete` 删问题），
 * 做成全局表必然有一边够不着；而 `N`/`F2`/`Delete` 在三套面板里都想要。所以规则是
 * 「焦点在哪，键位就换哪套」，语义与编辑器一致，也和目录树的方向键导航同源：
 * 焦点区域由真实交互（`pointerdown` / `focusin` 命中面板）决定，未命中任何面板时
 * 只保留全局键位（切视图 + 收侧栏）。
 */
export function getShortcutActions(scope: HotkeyScope): HotkeyAction[] {
  const regionActions: Partial<Record<HotkeyScope, HotkeyAction[]>> = {
    tree: TREE_ACTIONS,
    explanation: EXPLANATION_ACTIONS,
    'question-card': QUESTION_CARD_ACTIONS,
  };
  const byId = new Map<string, HotkeyAction>();
  for (const action of [...(regionActions[scope] ?? []), ...VIEW_ACTIONS, SIDEBAR_ACTION]) {
    if (action.children?.length) continue;
    if (!action.shortcut || !action.behavior) continue;
    if (!byId.has(action.id)) byId.set(action.id, action);
  }
  return [...byId.values()];
}

/**
 * 把「命令 id + 当前上下文」补成完整命令；缺少必要选中项时返回 `null`。
 * 这是 `isActionDisabled` 之外的第二道防线（例如键盘直达路径也要挡住空选中）。
 */
export function buildHotkeyCommand(
  commandId: HotkeyCommandId,
  context: HotkeyExecutionContext,
): HotkeyCommand | null {
  switch (commandId) {
    case 'tree:focus':
      // 聚焦不需要选中任何一行：没选中就把光标放到首行
      return { id: 'tree:focus' };
    case 'tree:new-child':
    case 'tree:add-question':
    case 'tree:rename':
    case 'tree:delete':
      return context.selectedTreeNodeId
        ? { id: commandId, treeNodeId: context.selectedTreeNodeId }
        : null;
    case 'explanation:toggle-edit':
      return context.selectedNodeId ? { id: commandId } : null;
    case 'qcard:new-question':
      // 只要求有焦点知识点（建问题的对象），不要求已选中某张问题卡
      return context.selectedNodeId ? { id: commandId } : null;
    case 'qcard:toggle-card':
    case 'qcard:edit-answer':
    case 'qcard:edit-title':
    case 'qcard:delete-question':
      return context.selectedQuestionId
        ? { id: commandId, questionId: context.selectedQuestionId }
        : null;
    default:
      return null;
  }
}

/** 各类动作「需要先选中什么」的门禁；返回原因文案供扇区悬停提示 */
function missingSelectionReason(
  action: HotkeyAction,
  context: HotkeyExecutionContext,
): string | null {
  if (!action.requiresSelection) return null;

  switch (action.scope) {
    case 'tree':
      return context.selectedTreeNodeId ? null : '请先在目录树中选中目录项';
    case 'explanation':
      return context.selectedNodeId ? null : '请先选中一个知识点（解释卡）';
    case 'focus-node':
      return context.selectedNodeId ? null : '请先选中一个知识点（作为新问题的归属）';
    case 'question-card':
      return context.selectedQuestionId ? null : '请先在右栏点开一张问题卡';
    default:
      return null;
  }
}

export function isActionDisabled(
  action: HotkeyAction,
  context: HotkeyExecutionContext,
): { disabled: boolean; reason?: string } {
  // 分组扇区（带 children）永远可进入：它自己不执行任何东西，门禁只作用在叶子动作上。
  // 锁死分组等于把「里面有哪些动作、为什么现在按不了」也一起藏起来 —— 空选中时用户
  // 会看到三个灰扇区却点不进去，无从知道要先选点什么。只读部署同理：分组可进，
  // 进去后写类叶子各自灰掉并给出「只读模式」原因。
  if (action.children?.length) return { disabled: false };

  const isReadOnly = context.isReadOnly ?? READ_ONLY_DEPLOYMENT;

  if (isReadOnly && action.readOnlyBlocked) {
    return { disabled: true, reason: '只读模式下禁止修改数据' };
  }

  const reason = missingSelectionReason(action, context);
  if (reason) return { disabled: true, reason };

  return { disabled: false };
}

