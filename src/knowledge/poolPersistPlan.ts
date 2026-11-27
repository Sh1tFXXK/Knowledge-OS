/**
 * 首屏池不完整时，决定这次编辑该怎么落盘。
 *
 * 整池 PUT 的前提是每张卡都在内存里。索引首屏之后这个前提平时不成立，
 * 为了满足它去拉 node-pool.json，会把约两万张卡常驻在浏览器里。
 * 这里把「相对上次基线真正变了的节点」收成一批字段补丁：
 * 调用方只把这批补丁交给服务端合并，不在客户端补齐整池。
 *
 * 从服务端填进来的正文（对象引用还是当时那一个）不算编辑。
 * 没有正文的新节点不写入：那是索引壳，写回去会盖掉真源里的卡。
 */
import type { NodeIndexEntry } from '../types';

const DERIVED_KEYS = new Set(['tabCount', 'hasRoot']);

export interface NodeFieldPatch {
  id: string;
  patch: Record<string, unknown>;
}

export interface IncompletePoolWrite {
  kind: 'write';
  creates: NodeIndexEntry[];
  deletes: string[];
  patches: NodeFieldPatch[];
  /** 新出现但没有正文的 id。不能当新建写入。 */
  blockedIds: string[];
}

export type IncompletePoolPlan =
  | { kind: 'clean'; blockedIds: string[] }
  | IncompletePoolWrite;

function sameValue(left: unknown, right: unknown): boolean {
  if (left === right) return true;
  if (typeof left !== 'object' || typeof right !== 'object' || left === null || right === null) {
    return false;
  }
  try {
    return JSON.stringify(left) === JSON.stringify(right);
  } catch {
    return false;
  }
}

function withoutDerived(node: NodeIndexEntry): NodeIndexEntry {
  const { tabCount: _tabCount, hasRoot: _hasRoot, ...rest } = node;
  return rest;
}

export function planIncompletePoolPersist(
  current: Record<string, NodeIndexEntry>,
  baseline: Record<string, NodeIndexEntry> | null | undefined,
  hydratedCards: ReadonlyMap<string, unknown>,
): IncompletePoolPlan {
  if (!baseline) {
    // 没有基线就无法知道哪些是真改动。调用方会把当前池收成新基线，不把两万个索引条目当新建写出去。
    return { kind: 'clean', blockedIds: [] };
  }

  const creates: NodeIndexEntry[] = [];
  const deletes: string[] = [];
  const patches: NodeFieldPatch[] = [];
  const blockedIds: string[] = [];

  for (const id of Object.keys(baseline)) {
    if (!current[id]) deletes.push(id);
  }

  for (const id of Object.keys(current)) {
    const now = current[id];
    const prev = baseline[id];
    if (!now) continue;

    const hydratedCard = hydratedCards.get(id);
    if (!prev) {
      // 索引里没有、但是刚从服务端取回来的。它已经在真源里，不是用户新建。
      if (now.card != null && hydratedCard === now.card) continue;
      if (now.card == null) {
        blockedIds.push(id);
        continue;
      }
      creates.push(withoutDerived(now));
      continue;
    }

    if (now === prev) continue;

    const patch: Record<string, unknown> = {};
    const keys = new Set([
      ...Object.keys(now),
      ...Object.keys(prev),
    ]);
    for (const key of keys) {
      if (DERIVED_KEYS.has(key)) continue;
      const nextVal = (now as unknown as Record<string, unknown>)[key];
      const prevVal = (prev as unknown as Record<string, unknown>)[key];
      if (key === 'card' && prevVal == null && nextVal != null && hydratedCard === nextVal) {
        continue;
      }
      // 索引里没有正文。不能把「还没加载」写成「把卡删掉」。
      if (key === 'card' && nextVal == null) continue;
      if (sameValue(nextVal, prevVal)) continue;
      patch[key] = nextVal;
    }
    if (Object.keys(patch).length > 0) patches.push({ id, patch });
  }

  if (creates.length === 0 && deletes.length === 0 && patches.length === 0) {
    return { kind: 'clean', blockedIds };
  }
  return { kind: 'write', creates, deletes, patches, blockedIds };
}
