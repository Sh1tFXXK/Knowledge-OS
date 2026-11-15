import type { TreeNode } from '../types';
import { collectTreeNodes } from './treeUtils';

/**
 * 包节点的「分类轴」约定 —— `group` 标签（如 std 包的「API 组成 / 子包」）是唯一驱动，
 * 不写死任何具体节点：包消化一个就自动长一个。
 *
 * ⚠️ **两处的画法已经分家**（2026-10-02 用户裁决「目录树改为层层嵌套，子包在父包下」）：
 * - **目录树**（`layout/UniverseTree.tsx`）改成**纯层层嵌套**：所有分组一律沿父行下方排成
 *   分组块。**树里不再有横轴**（`子包` 曾被画到父行右侧，260px 左栏下几乎出界看不见），
 *   所以树只用 `packageAxisVariantFor()`，不再调 `isPackageHorizontalAxisGroup()`。
 * - **索引视图**（`explanation-index/`）仍保留双轴，即下面两个函数的唯一用途：
 *   包自身 = 坐标原点；`子包` = **横轴**（与包本体同一条水平线，沿右方排开）；
 *   其余分组（如 `API 组成`）= **纵轴**（沿下方堆叠）。
 */
export const PACKAGE_AXIS_HORIZONTAL_GROUP = '子包';

/** 纵轴分组的兜底显示名：分组标签缺失时画轴用（有标签就优先用标签本身） */
export const PACKAGE_AXIS_VERTICAL_LABEL = 'API 组成';

/** 分组标签 → CSS 变体后缀（中文标签不能直接做 class 名；未登记的分组走 other 中性样式） */
export const PACKAGE_AXIS_GROUP_VARIANT: Record<string, string> = {
  'API 组成': 'api',
  '子包': 'pkg',
};

export function packageAxisVariantFor(group?: string | null): string {
  if (!group) return 'other';
  return PACKAGE_AXIS_GROUP_VARIANT[group] ?? 'other';
}

export function isPackageHorizontalAxisGroup(group?: string | null): boolean {
  return group === PACKAGE_AXIS_HORIZONTAL_GROUP;
}

/**
 * 从宇宙树里收集「知识节点 id → 目录分组标签」。
 * 同一知识节点可能被多处挂载，取第一个带 group 的挂载点（当前只有 std 包的
 * 组成轴在用，不会出现同一节点既属横轴又属纵轴的情形）。
 */
export function collectTreeGroupByNodeRef(root: TreeNode): Map<string, string> {
  const map = new Map<string, string>();
  for (const node of collectTreeNodes(root)) {
    if (!node.group || !node.nodeRef || map.has(node.nodeRef)) continue;
    map.set(node.nodeRef, node.group);
  }
  return map;
}
