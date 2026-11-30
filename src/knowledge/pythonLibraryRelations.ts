/**
 * 全量 Python 节点库的「概念 → 概念」关系投影。
 *
 * 节点库里 792 个 canonical 节点并非孤立条目：每个节点的正文会明确引用
 * 另一个概念（运算符说明「触发 `__add__`」、异常说明基类、语法说明依赖的
 * 语句/协议等）。这里把这些正文引用提炼成节点级关系：
 * - `mention`：正文 / 行内代码里显式提到的其它概念；
 * - `sequence`：同领域内按原库编号相邻，只用于给完全没有正文引用的孤点补一条关系，
 *   保证「每个上屏节点至少连着另一个节点」。
 *
 * 推导是纯函数，输出只含 node id，不碰积木坐标；生成器把结果落到
 * `data/python-relations.json`，星系视图运行时再映射成积木连线。
 */
import type { NodeIndexEntry } from '../types';
import type { BlockConnection } from './conceptBlocks';
import { classifyPythonNode, LIBRARY_DOMAINS } from './pythonLibraryProjection';

export type PythonRelationKind = 'mention' | 'sequence';

export interface PythonRelation {
  source: string;
  target: string;
  label: string;
  kind: PythonRelationKind;
}

/** data/python-relations.json 的紧凑行格式：源节点、目标节点、关系文案、类型。 */
export type PythonRelationRow = readonly [string, string, string, string];

export function parsePythonRelationRows(rows: readonly PythonRelationRow[]): PythonRelation[] {
  return rows.map((row) => ({
    source: row[0],
    target: row[1],
    label: row[2],
    kind: row[3] === 'sequence' ? 'sequence' : 'mention',
  }));
}

/**
 * 过于泛化的标签。若允许它们参与匹配，几乎每个节点都会连到「类型 / 对象 / 函数」，
 * 关系图会退化成一个巨型毛球；这些概念本身仍是节点，只是不再靠正文引用制造边。
 */
const GENERIC_LABELS: ReadonlySet<string> = new Set([
  '值', '对象', '类型', '类', '实例', '属性', '方法', '函数', '表达式', '语句',
  '模块', '参数', '变量', '元素', '调用', '返回', '结果', '代码', 'Python', 'python',
  '符号', '文本', '数字', '内容', '操作', '使用', '表示', '不同', '相同', '一个',
]);

/** 纯符号标签（+、==、->、括号等）：只在行内代码恰好等于它时才算引用，避免正文噪声。 */
const SYMBOL_LABEL = /^[+\-*/%@&|^~<>=!()[\]{},.:;]+$/;

const SYMBOL_SPLIT = /[\s,，、;；()（）[\]{}]+/;

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function isAsciiLabel(label: string): boolean {
  return /[A-Za-z_]/.test(label);
}

/** 去围栏代码块，只保留讲解性正文；代码示例里的 token 不算概念引用。 */
function proseOf(raw: string): string {
  return raw.replace(/```[\s\S]*?```/g, ' ');
}

function inlineSpans(raw: string): string[] {
  return [...raw.matchAll(/`([^`\n]+)`/g)].map((match) => match[1]);
}

function proseMentions(prose: string, label: string): boolean {
  if (isAsciiLabel(label)) {
    const pattern = new RegExp(`(?<![A-Za-z0-9_])${escapeRegExp(label)}(?![A-Za-z0-9_])`);
    return pattern.test(prose);
  }
  return prose.includes(label);
}

interface MentionCandidate {
  node: NodeIndexEntry;
  label: string;
  strong: boolean;
}

function mentionCandidates(node: NodeIndexEntry, byLabel: Map<string, NodeIndexEntry>): MentionCandidate[] {
  const raw = node.card?.rootContent ?? '';
  if (!raw) return [];
  const prose = proseOf(raw);
  const spans = inlineSpans(raw);
  const spanTokens = new Set(spans.flatMap((span) => span.split(SYMBOL_SPLIT)));
  const exactSpans = new Set(spans.map((span) => span.trim()));

  const candidates: MentionCandidate[] = [];
  for (const [label, other] of byLabel) {
    if (other.id === node.id) continue;
    if (SYMBOL_LABEL.test(label)) {
      if (exactSpans.has(label)) candidates.push({ node: other, label, strong: true });
      continue;
    }
    if (label.length < 2 || GENERIC_LABELS.has(label)) continue;
    const strong = spanTokens.has(label);
    const weak = !strong && proseMentions(prose, label);
    if (strong || weak) candidates.push({ node: other, label, strong });
  }

  // 同一节点最多保留 10 条：优先行内代码的强引用，其次更长的标签（更具体）。
  candidates.sort(
    (a, b) =>
      Number(b.strong) - Number(a.strong)
      || b.label.length - a.label.length
      || a.node.id.localeCompare(b.node.id),
  );
  return candidates.slice(0, 10);
}

function pairKey(a: string, b: string): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

function canonicalOrder(nodes: readonly NodeIndexEntry[]): NodeIndexEntry[] {
  return [...nodes].sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true }));
}

/**
 * 推导全量节点的概念关系。
 *
 * @param nodes 已排除重定向条目的 canonical 节点
 */
export function derivePythonRelations(nodes: readonly NodeIndexEntry[]): PythonRelation[] {
  const byLabel = new Map<string, NodeIndexEntry>();
  for (const node of nodes) {
    const label = node.label.trim();
    if (label && !byLabel.has(label)) byLabel.set(label, node);
  }

  const relations: PythonRelation[] = [];
  const seen = new Set<string>();
  const degree = new Map<string, number>();

  const push = (source: string, target: string, label: string, kind: PythonRelationKind) => {
    if (source === target) return;
    const key = pairKey(source, target);
    if (seen.has(key)) return;
    seen.add(key);
    relations.push({ source, target, label, kind });
    degree.set(source, (degree.get(source) ?? 0) + 1);
    degree.set(target, (degree.get(target) ?? 0) + 1);
  };

  for (const node of nodes) {
    for (const candidate of mentionCandidates(node, byLabel)) {
      push(node.id, candidate.node.id, candidate.label, 'mention');
    }
  }

  // 孤点兜底：同一领域内取前一节点，没有则取后一节点。顺序来自原库编号，
  // 相邻条目通常同属一小节（右括号←左括号、转义序列一族、语句一族……）。
  // 整个领域只有它一个孤点时，退到编号最近的节点，保证没有一个概念是孤岛。
  const ordered = canonicalOrder(nodes);
  for (let index = 0; index < ordered.length; index += 1) {
    const node = ordered[index];
    if (degree.has(node.id)) continue;
    const domain = classifyPythonNode(node);
    let linked = false;
    for (const step of [-1, 1]) {
      const other = ordered[index + step];
      if (!other || classifyPythonNode(other) !== domain) continue;
      push(node.id, other.id, '同章节', 'sequence');
      linked = true;
      break;
    }
    if (linked) continue;
    for (const step of [-1, 1]) {
      const other = ordered[index + step];
      if (!other) continue;
      push(node.id, other.id, '同章节', 'sequence');
      break;
    }
  }

  return relations;
}

/**
 * 把节点级关系映射成积木连线。
 *
 * - 端点没有对应积木（例如节点被过滤）就跳过；
 * - 与手工积木里已有的概念连线重复时跳过，手工关系的文案优先；
 * - 输出 `kind: 'relation'`，星系视图据此使用更淡的线条和独立图例。
 */
export function projectPythonRelations(
  relations: readonly PythonRelation[],
  blockIdByNodeId: ReadonlyMap<string, string>,
  existingConnections: readonly BlockConnection[],
): BlockConnection[] {
  const nodeIdByBlock = new Map<string, string>();
  for (const [nodeId, blockId] of blockIdByNodeId) nodeIdByBlock.set(blockId, nodeId);

  const existingPairs = new Set<string>();
  const isGovernorBlock = (blockId: string) => blockId.startsWith('cat_') || blockId.startsWith('domain_');
  for (const connection of existingConnections) {
    // 管辖边（领域→成员）不是概念关系，不能把「领域代表的公理 ↔ 成员」误判成已有连线。
    if (isGovernorBlock(connection.sourceBlockId) || isGovernorBlock(connection.targetBlockId)) continue;
    const source = nodeIdByBlock.get(connection.sourceBlockId);
    const target = nodeIdByBlock.get(connection.targetBlockId);
    if (source && target && source !== target) existingPairs.add(pairKey(source, target));
  }

  const projected: BlockConnection[] = [];
  for (const relation of relations) {
    const sourceBlockId = blockIdByNodeId.get(relation.source);
    const targetBlockId = blockIdByNodeId.get(relation.target);
    if (!sourceBlockId || !targetBlockId || sourceBlockId === targetBlockId) continue;
    if (existingPairs.has(pairKey(relation.source, relation.target))) continue;
    existingPairs.add(pairKey(relation.source, relation.target));
    projected.push({
      id: `rel_${relation.source}_${relation.target}`,
      sourceBlockId,
      targetBlockId,
      label: relation.label,
      color: '#7dd3fc',
      kind: 'relation',
    });
  }
  return projected;
}

/** 纯语法领域：正文互相引用太多，不作为「相关领域」的扩展依据。 */
const SYNTAX_DOMAINS: ReadonlySet<string> = new Set([
  'cat_tokens',
  'cat_keywords',
  'cat_lexical_analysis',
]);

/**
 * 从概念关系反推「相关领域」，把节点补成多领域归属。
 *
 * 规则刻意保守，避免图变成毛球：
 * - 只认 `mention`（正文明确引用），不认 `sequence`（同章节兜底）；
 * - 两端都不能是纯语法领域；
 * - 同一目标领域至少出现 2 条引用；
 * - 每个节点最多补 2 个领域，且总领域数不超过 3。
 *
 * 手工 `CURATED_NODE_DOMAINS` 已经给的领域会跳过，不重复挂管辖边。
 */
export function projectRelationDomainMemberships(
  relations: readonly PythonRelation[],
  nodes: readonly NodeIndexEntry[],
  blockIdByNodeId: ReadonlyMap<string, string>,
  existingConnections: readonly BlockConnection[],
): BlockConnection[] {
  const domainById = new Map(LIBRARY_DOMAINS.map((domain) => [domain.id, domain]));
  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  const primaryDomain = new Map(nodes.map((node) => [node.id, classifyPythonNode(node)]));
  const nodeIdByBlock = new Map<string, string>();
  for (const [nodeId, blockId] of blockIdByNodeId) nodeIdByBlock.set(blockId, nodeId);

  const existingDomains = new Map<string, Set<string>>();
  for (const connection of existingConnections) {
    if (!connection.sourceBlockId.startsWith('cat_') && !connection.sourceBlockId.startsWith('domain_')) continue;
    const nodeId = nodeIdByBlock.get(connection.targetBlockId);
    if (!nodeId) continue;
    const set = existingDomains.get(nodeId) ?? new Set<string>();
    set.add(connection.sourceBlockId);
    existingDomains.set(nodeId, set);
  }

  const counts = new Map<string, Map<string, number>>();
  const add = (nodeId: string, domainId: string) => {
    if (!nodeById.has(nodeId) || primaryDomain.get(nodeId) === domainId) return;
    const perNode = counts.get(nodeId) ?? new Map<string, number>();
    perNode.set(domainId, (perNode.get(domainId) ?? 0) + 1);
    counts.set(nodeId, perNode);
  };

  for (const relation of relations) {
    if (relation.kind !== 'mention') continue;
    if (!nodeById.has(relation.source) || !nodeById.has(relation.target)) continue;
    const sourceDomain = primaryDomain.get(relation.source)!;
    const targetDomain = primaryDomain.get(relation.target)!;
    if (sourceDomain === targetDomain) continue;
    if (SYNTAX_DOMAINS.has(sourceDomain) || SYNTAX_DOMAINS.has(targetDomain)) continue;
    add(relation.source, targetDomain);
    add(relation.target, sourceDomain);
  }

  const projected: BlockConnection[] = [];
  for (const [nodeId, perNode] of counts) {
    const blockId = blockIdByNodeId.get(nodeId);
    if (!blockId) continue;
    const already = existingDomains.get(nodeId) ?? new Set<string>();
    const room = Math.max(0, 3 - already.size);
    if (room === 0) continue;
    const chosen = [...perNode.entries()]
      .filter(([domainId, count]) => count >= 2 && !already.has(domainId))
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, Math.min(2, room));
    for (const [domainId] of chosen) {
      const domain = domainById.get(domainId);
      if (!domain) continue;
      projected.push({
        id: `conn_relation_domain_${domainId}_${nodeId}`,
        sourceBlockId: domainId,
        targetBlockId: blockId,
        label: domain.label,
        color: domain.color,
      });
    }
  }
  return projected;
}
