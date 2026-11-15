/**
 * 面板内动作命令总线（环形快捷菜单专用）
 *
 * 环形菜单挂在 `App` 上（全局单例：只有一个覆盖层、一处 Space 监听、一处位置钳制），
 * 但有些动作只有面板自己知道怎么做 —— 例如目录树的「新建子节点」模态框、
 * 解释卡的编辑/预览态、问题库的答案编辑态。这些动作不需要 App 重新实现一遍，
 * 而是派发一条一次性命令事件，由面板订阅后复用其**既有交互路径**（同一份状态、
 * 同一套通知文案），保证「快捷键触发的行为」与「点击触发的行为」完全一致。
 *
 * 与 zustand store 的分工：store 存的是**可持久化的领域状态**；这里是**一次性的
 * 界面意图**，不进 store、不落盘，故用 DOM 事件而非新增 store 切片。
 */

export const HOTKEY_COMMAND_EVENT = 'knowledge-os:hotkey-command';

/**
 * 载荷形状相同的命令合并在一个联合成员里（id 为字面量联合）——
 * 这样「按命令 id 分组派发」的代码不必为同一形状写 4 个 switch 分支，
 * 消费侧 `switch (command.id)` 仍能按组收窄出对应载荷字段。
 */
export type HotkeyCommand =
  /** 聚焦目录树：不需要载荷（不针对某一行，而是把焦点交给树并定位光标） */
  | { id: 'tree:focus' }
  | { id: 'tree:new-child' | 'tree:add-question' | 'tree:rename' | 'tree:delete'; treeNodeId: string }
  | { id: 'explanation:toggle-edit' }
  | { id: 'qcard:new-question' }
  | { id: 'qcard:toggle-card' | 'qcard:edit-answer' | 'qcard:edit-title' | 'qcard:delete-question'; questionId: string };

export type HotkeyCommandId = HotkeyCommand['id'];

/** 派发一条命令；返回是否有监听者接收（无监听者时为 false，不代表错误） */
export function dispatchHotkeyCommand(command: HotkeyCommand): boolean {
  if (typeof window === 'undefined') return false;
  return window.dispatchEvent(
    new CustomEvent<HotkeyCommand>(HOTKEY_COMMAND_EVENT, { detail: command }),
  );
}

/** 订阅命令；返回取消订阅函数（供 `useEffect` 直接 return） */
export function subscribeHotkeyCommands(
  handler: (command: HotkeyCommand) => void,
): () => void {
  if (typeof window === 'undefined') return () => {};
  const listener = (event: Event) => {
    const detail = (event as CustomEvent<HotkeyCommand | undefined>).detail;
    if (!detail || typeof detail.id !== 'string') return;
    handler(detail);
  };
  window.addEventListener(HOTKEY_COMMAND_EVENT, listener);
  return () => window.removeEventListener(HOTKEY_COMMAND_EVENT, listener);
}
