import type { NodeIndexEntry } from '../types';
import { nodeMetaSignature, nodePoolSortedByLabel } from './poolMeta';

export interface KnowledgeReference {
  nodeId: string;
  /** Text used for matching, including aliases derived from a bilingual title. */
  label: string;
  /** Canonical knowledge-node title shown in the link tooltip. */
  nodeLabel: string;
  /** Protected titles consume their full span without becoming clickable. */
  protected: boolean;
}

export const KnowledgeReferencePartKind = {
  Text: 0,
  Reference: 1,
} as const;

interface KnowledgeReferenceTextPart {
  kind: typeof KnowledgeReferencePartKind.Text;
  text: string;
}

interface KnowledgeReferenceNodePart {
  kind: typeof KnowledgeReferencePartKind.Reference;
  text: string;
  reference: KnowledgeReference;
}

export type KnowledgeReferencePart =
  | KnowledgeReferenceTextPart
  | KnowledgeReferenceNodePart;

// 预编译的正则：这些判断在匹配内层循环里会执行几十万次。
const ASCII_WORD_CHARACTER = /^[A-Za-z0-9_]$/;

function isAsciiWordCharacter(value: string | undefined): boolean {
  return value !== undefined && ASCII_WORD_CHARACTER.test(value);
}

const HAN_CHARACTER = /^[\u3400-\u9fff]$/;
const HAN_CHARACTER_ANY = /[\u3400-\u9fff]/;
const COMPOUND_JOINER = /^[级式型类层端侧间内外前后上下中性化态域]+$/;

function isHanCharacter(value: string | undefined): boolean {
  return value !== undefined && HAN_CHARACTER.test(value);
}

function isCompoundJoiner(value: string): boolean {
  return COMPOUND_JOINER.test(value);
}

/** 单个 Intl.Segmenter 可复用（无状态），避免每个文本块都重新构造。 */
const WORD_SEGMENTER = new Intl.Segmenter('zh-CN', { granularity: 'word' });

function collectWordBoundaries(text: string): ReadonlySet<number> {
  const boundaries = new Set<number>([0, text.length]);
  for (const segment of WORD_SEGMENTER.segment(text)) {
    boundaries.add(segment.index);
    boundaries.add(segment.index + segment.segment.length);
  }
  return boundaries;
}

/**
 * 引用词条的预计算字段。
 *
 * 之前每个候选都在内层循环里重新 `toLocaleLowerCase()` / `Array.from(label)` /
 * 跑汉字正则；一张卡会走到几十万次。这些值只与 label 有关，建索引时算一次。
 */
interface ReferenceIndexEntry {
  reference: KnowledgeReference;
  normalizedLabel: string;
  firstCharacter: string | undefined;
  lastCharacter: string | undefined;
  /** 按 code point 计的长度（与 `Array.from(label).length` 一致） */
  codePointLength: number;
  containsHan: boolean;
}

function createReferenceIndexEntry(reference: KnowledgeReference): ReferenceIndexEntry {
  const label = reference.label;
  return {
    reference,
    normalizedLabel: label.toLocaleLowerCase(),
    firstCharacter: label[0],
    lastCharacter: label[label.length - 1],
    codePointLength: Array.from(label).length,
    containsHan: HAN_CHARACTER_ANY.test(label),
  };
}

function hasValidBoundaries(
  text: string,
  start: number,
  entry: ReferenceIndexEntry,
  getWordBoundaries: () => ReadonlySet<number>,
): boolean {
  const labelLength = entry.reference.label.length;
  const before = start > 0 ? text[start - 1] : undefined;
  const after = text[start + labelLength];

  if (isAsciiWordCharacter(entry.firstCharacter) && isAsciiWordCharacter(before)) return false;
  if (isAsciiWordCharacter(entry.lastCharacter) && isAsciiWordCharacter(after)) return false;
  if (
    entry.codePointLength === 1
    && entry.containsHan
    && (isHanCharacter(before) || isHanCharacter(after))
  ) {
    return false;
  }
  if (entry.containsHan) {
    const wordBoundaries = getWordBoundaries();
    if (!wordBoundaries.has(start) || !wordBoundaries.has(start + labelLength)) {
      return false;
    }
  }
  return true;
}

/**
 * 「首字符/前两字符 → 引用」索引。挂在 `references` 数组的**引用身份**上缓存：
 * 上游 `collectKnowledgeReferencesCached` 在 id/label 不变时返回同一个数组，
 * 因此整池 1.9 万条引用只需要建一次索引。
 *
 * 为什么按前两个字分组：19,036 条引用里单首字母桶最大 1,915 条（`r`/`i`），
 * 原实现每个不匹配的位置都要扫完整个桶；两字符前缀把典型桶压到几十条。
 */
interface ReferenceIndex {
  /** 单字词条（长度 1），按该字索引 */
  bySingleCharacter: Map<string, ReferenceIndexEntry[]>;
  /** 多字词条（长度 >= 2），按前两个字索引 */
  byTwoCharacterPrefix: Map<string, ReferenceIndexEntry[]>;
}

const EMPTY_REFERENCE_INDEX: ReferenceIndex = {
  bySingleCharacter: new Map(),
  byTwoCharacterPrefix: new Map(),
};

const referenceIndexCache = new WeakMap<readonly KnowledgeReference[], ReferenceIndex>();

function buildReferenceIndex(references: readonly KnowledgeReference[]): ReferenceIndex {
  const index: ReferenceIndex = {
    bySingleCharacter: new Map(),
    byTwoCharacterPrefix: new Map(),
  };
  for (const reference of references) {
    const entry = createReferenceIndexEntry(reference);
    if (!entry.normalizedLabel) continue;
    const isSingleCharacter = entry.normalizedLabel.length === 1;
    const buckets = isSingleCharacter ? index.bySingleCharacter : index.byTwoCharacterPrefix;
    const key = isSingleCharacter
      ? entry.normalizedLabel
      : entry.normalizedLabel.slice(0, 2);
    // push 而不是 `[...bucket, entry]`：后者在同一个首字母桶上是 O(k^2) 拷贝，
    // 19k 引用里最大的桶近 2000 条，单次建索引就要几百毫秒。
    const bucket = buckets.get(key);
    if (bucket) bucket.push(entry);
    else buckets.set(key, [entry]);
  }
  return index;
}

function referenceIndexFor(references: readonly KnowledgeReference[]): ReferenceIndex {
  if (references.length === 0) return EMPTY_REFERENCE_INDEX;
  const cached = referenceIndexCache.get(references);
  if (cached) return cached;
  const built = buildReferenceIndex(references);
  referenceIndexCache.set(references, built);
  return built;
}

function findReferenceAt(
  normalizedText: string,
  text: string,
  cursor: number,
  index: ReferenceIndex,
  getWordBoundaries: () => ReadonlySet<number>,
): ReferenceIndexEntry | null {
  // 多字词条优先：它们一定比单字词条长，与原实现「按长度降序取首个命中」等价。
  const prefixBucket = index.byTwoCharacterPrefix.get(
    normalizedText.slice(cursor, cursor + 2),
  );
  if (prefixBucket) {
    for (const entry of prefixBucket) {
      if (
        normalizedText.startsWith(entry.normalizedLabel, cursor)
        && hasValidBoundaries(text, cursor, entry, getWordBoundaries)
      ) {
        return entry;
      }
    }
  }
  const singleBucket = index.bySingleCharacter.get(normalizedText[cursor]);
  if (singleBucket) {
    for (const entry of singleBucket) {
      if (
        normalizedText.startsWith(entry.normalizedLabel, cursor)
        && hasValidBoundaries(text, cursor, entry, getWordBoundaries)
      ) {
        return entry;
      }
    }
  }
  return null;
}

/**
 * 词条拆分的缓存：`knowledgeReferenceTerms` 只依赖 label 字符串本身。
 *
 * 选中节点会改变 `excludedNodeIds`，`collectKnowledgeReferencesCached` 因此必须
 * 重建整张引用表（不能复用上次结果）；重建里「两万节点的词条拆分 + 中文排序」
 * 是纯重复劳动 —— 同一个 label 每次拆出同样的词条。实测这一步占重建的一半以上。
 */
const REFERENCE_TERMS_CACHE = new Map<string, readonly string[]>();

function knowledgeReferenceTerms(label: string): readonly string[] {
  const cached = REFERENCE_TERMS_CACHE.get(label);
  if (cached) return cached;

  const terms = new Set<string>();
  const addTerm = (value: string) => {
    const term = value.trim();
    if (term) terms.add(term);
  };

  addTerm(label);
  for (const part of label.split(/\s+\/\s+|\s*[|｜]\s*/)) {
    addTerm(part);
    const parenthetical = part.match(/^(.+?)\s*[（(]([^）)]+)[）)]$/);
    if (parenthetical) {
      addTerm(parenthetical[1]);
      addTerm(parenthetical[2]);
    }
  }

  const sorted = Array.from(terms).sort((left, right) =>
    right.length - left.length || left.localeCompare(right, 'zh-CN'),
  );
  REFERENCE_TERMS_CACHE.set(label, sorted);
  return sorted;
}

export function collectKnowledgeReferences(
  nodePool: Record<string, NodeIndexEntry>,
  excludedNodeIds: ReadonlySet<string> = new Set<string>(),
): KnowledgeReference[] {
  const referencesByLabel = new Map<string, KnowledgeReference>();

  // 全池按 label 排序的结果按签名缓存（./poolMeta）：选中节点时池引用与签名都不变，
  // 两万节点的中文 localeCompare 排序不必每次重付。
  for (const node of nodePoolSortedByLabel(nodePool)) {
    const protectedTitle = excludedNodeIds.has(node.id);
    for (const label of knowledgeReferenceTerms(node.label)) {
      const normalizedLabel = label.toLocaleLowerCase();
      const reference: KnowledgeReference = {
        nodeId: node.id,
        label,
        nodeLabel: node.label,
        protected: protectedTitle,
      };
      const existing = referencesByLabel.get(normalizedLabel);
      const referenceIsCanonical = label === node.label;
      const existingIsCanonical = existing?.label === existing?.nodeLabel;
      if (
        !existing
        || (protectedTitle && !existing.protected)
        || (protectedTitle === existing.protected && referenceIsCanonical && !existingIsCanonical)
      ) {
        referencesByLabel.set(normalizedLabel, reference);
      }
    }
  }

  return Array.from(referencesByLabel.values()).sort((left, right) =>
    right.label.length - left.label.length
    || left.label.localeCompare(right.label, 'zh-CN')
    || left.nodeId.localeCompare(right.nodeId),
  );
}

/**
 * 全池「引用词条」派生的**带缓存包装**（性能：按需取正文之后的点击延迟）。
 *
 * 为什么需要：collectKnowledgeReferences 要对整池（4300+ 节点）做中文 locale 排序 +
 * 词条构造 + 再按长度排序，单次几十到上百毫秒。而它的输入**只有 id 与 label** ——
 * 正文（card）变化与它无关。但按需取正文会把整池换成新对象（`{...pool, [id]: {...}}`），
 * 于是所有以 nodePool 为依赖的 useMemo 全部失效重算：每点开一张卡就把这几十毫秒
 * 重付一次，表现为「正文已经取回来了，界面却还卡着」。
 *
 * 这里用 nodeMetaSignature（id + label 的哈希，见 ./poolMeta）做短路：
 * 签名不变即返回**同一个数组引用**，下游 memo 与渲染也一并免于失效。
 *
 * 注意：改变 id / label 的操作会改变签名，缓存自动失效；改 tags 或正文不影响本函数
 * 的结果，也不需要失效。
 */
let referenceCache: { signature: string; excludedKey: string; value: KnowledgeReference[] } | null = null;

export function collectKnowledgeReferencesCached(
  nodePool: Record<string, NodeIndexEntry>,
  excludedNodeIds: ReadonlySet<string> = new Set<string>(),
): KnowledgeReference[] {
  const signature = nodeMetaSignature(nodePool);
  const excludedKey = [...excludedNodeIds].sort().join(',');
  if (
    referenceCache
    && referenceCache.signature === signature
    && referenceCache.excludedKey === excludedKey
  ) {
    return referenceCache.value;
  }
  const value = collectKnowledgeReferences(nodePool, excludedNodeIds);
  referenceCache = { signature, excludedKey, value };
  return value;
}

export function splitKnowledgeReferences(
  text: string,
  references: readonly KnowledgeReference[],
): KnowledgeReferencePart[] {
  if (!text || references.length === 0) {
    return text ? [{ kind: KnowledgeReferencePartKind.Text, text }] : [];
  }

  const normalizedText = text.toLocaleLowerCase();
  const index = referenceIndexFor(references);
  // 词边界只在真的遇到汉字词条时才切：英文/代码块不再为 Intl.Segmenter 付代价。
  let wordBoundaries: ReadonlySet<number> | null = null;
  const getWordBoundaries = () => (wordBoundaries ??= collectWordBoundaries(text));

  const parts: KnowledgeReferencePart[] = [];
  let textStart = 0;
  let cursor = 0;

  while (cursor < text.length) {
    const match = findReferenceAt(normalizedText, text, cursor, index, getWordBoundaries);
    if (!match) {
      cursor += 1;
      continue;
    }

    const reference = match.reference;
    if (cursor > textStart) {
      parts.push({
        kind: KnowledgeReferencePartKind.Text,
        text: text.slice(textStart, cursor),
      });
    }

    const end = cursor + reference.label.length;
    if (reference.protected) {
      parts.push({
        kind: KnowledgeReferencePartKind.Text,
        text: text.slice(cursor, end),
      });
    } else {
      parts.push({
        kind: KnowledgeReferencePartKind.Reference,
        text: text.slice(cursor, end),
        reference,
      });
    }
    cursor = end;
    textStart = end;
  }

  if (textStart < text.length) {
    parts.push({ kind: KnowledgeReferencePartKind.Text, text: text.slice(textStart) });
  }

  const wholeParts: KnowledgeReferencePart[] = [];
  for (let index = 0; index < parts.length; index += 1) {
    const part = parts[index];
    if (part.kind !== KnowledgeReferencePartKind.Reference) {
      wholeParts.push(part);
      continue;
    }

    let endIndex = index + 1;
    let combinedText = part.text;
    let referenceCount = 1;
    while (endIndex < parts.length) {
      const nextPart = parts[endIndex];
      if (nextPart.kind === KnowledgeReferencePartKind.Reference) {
        combinedText += nextPart.text;
        referenceCount += 1;
        endIndex += 1;
        continue;
      }
      const followingPart = parts[endIndex + 1];
      if (
        followingPart?.kind === KnowledgeReferencePartKind.Reference
        && isCompoundJoiner(nextPart.text)
      ) {
        combinedText += nextPart.text + followingPart.text;
        referenceCount += 1;
        endIndex += 2;
        continue;
      }
      break;
    }

    if (referenceCount > 1) {
      wholeParts.push({ kind: KnowledgeReferencePartKind.Text, text: combinedText });
      index = endIndex - 1;
      continue;
    }

    wholeParts.push(part);
  }

  return wholeParts;
}
