import { useMemo, type ReactElement } from 'react';
import type { KnowledgeEdge } from '../../types';
import type { UnifiedIndexGraphNode } from './indexGraphLayout';

export interface NestedRelationEdge {
  source: string;
  target: string;
  type: string;
}

interface Props {
  rootLabel: string;
  nodes: readonly UnifiedIndexGraphNode[];
  /** 全部知识边（source/target 是知识节点 id），内部只取 extends / implements */
  edges: readonly KnowledgeEdge[];
  onOpenNode: (knowledgeNodeId: string) => void;
}

const EXTENDS = 'extends';
const IMPLEMENTS = 'implements';
const MAX_NEST_DEPTH = 6;

/**
 * 嵌套盒：把「继承」画成盒套盒，而不是连线。
 *
 * 不同逻辑关系用不同的嵌套手法：
 * - 继承（extends）：子类盒直接嵌在父类盒里，零连线；
 * - 实现（implements）：子盒用虚线框 + 左侧斜纹，表示"按契约实现"而非"是其中一种"；
 * - 多父类：第一个父类嵌套，其余父类在子盒里显示为引用胶囊（不重复嵌套）；
 * - 语法 / 机制节点：不属于类型层级，单独排成底部胶囊条。
 */
export function ClassHierarchyNestedBoxes({ rootLabel, nodes, edges, onOpenNode }: Props) {
  const model = useMemo(() => {
    // 关系边用的是知识节点 id，画布节点 id 是 graph id，按 knowledgeNodeId 对齐
    const byId = new Map<string, UnifiedIndexGraphNode>();
    for (const node of nodes) {
      if (!byId.has(node.knowledgeNodeId)) byId.set(node.knowledgeNodeId, node);
    }
    const childrenOf = new Map<string, string[]>();
    const parentsOf = new Map<string, string[]>();
    const extendsIds = new Set<string>();
    const implementsIds = new Set<string>();

    for (const edge of edges) {
      if (edge.type !== EXTENDS && edge.type !== IMPLEMENTS) continue;
      if (!byId.has(edge.source) || !byId.has(edge.target)) continue;
      if (edge.type === EXTENDS) {
        extendsIds.add(edge.source);
        extendsIds.add(edge.target);
      } else {
        implementsIds.add(edge.source);
      }
      const kids = childrenOf.get(edge.target) ?? [];
      if (!kids.includes(edge.source)) kids.push(edge.source);
      childrenOf.set(edge.target, kids);
      const parents = parentsOf.get(edge.source) ?? [];
      if (!parents.includes(edge.target)) parents.push(edge.target);
      parentsOf.set(edge.source, parents);
    }

    const labelOf = (id: string) => byId.get(id)?.label ?? id;
    for (const kids of childrenOf.values()) {
      kids.sort((left, right) => labelOf(left).localeCompare(labelOf(right)));
    }

    const classIds = new Set<string>([...extendsIds, ...implementsIds]);
    const roots = [...extendsIds]
      .filter((id) => !(parentsOf.get(id)?.length))
      .sort((left, right) => labelOf(left).localeCompare(labelOf(right)));
    const syntaxNodes = [...byId.values()]
      .filter((node) => !node.owner && !classIds.has(node.knowledgeNodeId))
      .slice()
      .sort((left, right) => left.label.localeCompare(right.label));

    return {
      byId,
      childrenOf,
      parentsOf,
      roots,
      syntaxNodes,
      classCount: classIds.size,
      syntaxCount: syntaxNodes.length,
      implementsIds,
    };
  }, [nodes, edges]);

  const { byId, childrenOf, parentsOf, roots, syntaxNodes, classCount, syntaxCount, implementsIds } = model;

  const renderClass = (id: string, depth: number, ancestors: ReadonlySet<string>): ReactElement | null => {
    const node = byId.get(id);
    if (!node || depth > MAX_NEST_DEPTH) return null;
    const nextAncestors = new Set(ancestors);
    nextAncestors.add(id);
    const kids = (childrenOf.get(id) ?? []).filter((kid) => !nextAncestors.has(kid));
    // 第一个父类负责嵌套，其余父类只做引用胶囊，避免同一子类在多个盒子里重复出现
    const extraParents = (parentsOf.get(id) ?? []).slice(1);
    const isImplements = implementsIds.has(id) && !kids.length;

    return (
      <div
        key={id}
        className={[
          'nested-class-box',
          kids.length > 0 ? 'has-children' : 'is-leaf',
          isImplements ? 'is-implements' : '',
          `is-depth-${Math.min(depth, 4)}`,
        ].filter(Boolean).join(' ')}
        data-nested-class={node.label}
      >
        <div className="nested-class-head">
          <span className="nested-class-dot" aria-hidden="true" />
          <button
            type="button"
            className="nested-class-name"
            title={`打开 ${node.label}`}
            onClick={() => onOpenNode(node.knowledgeNodeId)}
          >
            {node.label}
          </button>
          {extraParents.map((parentId) => (
            <span className="nested-class-alias" key={parentId} title={`同时继承 ${byId.get(parentId)?.label ?? parentId}`}>
              <span aria-hidden="true">⚡</span>
              {byId.get(parentId)?.label ?? parentId}
            </span>
          ))}
          {isImplements && <span className="nested-class-alias is-implements">implements</span>}
        </div>
        {kids.length > 0 && (
          <div className="nested-class-children" data-nest-label="继承">
            {kids.map((kid) => renderClass(kid, depth + 1, nextAncestors))}
          </div>
        )}
      </div>
    );
  };

  return (
    <section className="nested-hierarchy" aria-label={`${rootLabel} 继承层级（嵌套盒）`}>
      <header className="nested-hierarchy-head">
        <span className="nested-hierarchy-title">
          <span className="nested-hierarchy-dot" aria-hidden="true" />
          {rootLabel}
        </span>
        <span className="nested-hierarchy-counts">
          {classCount} 类 + {syntaxCount} 语法
        </span>
      </header>
      <div className="nested-hierarchy-hint">
        <span>继承层级</span>
        <span>框内 = 子类 · 实线盒 = 继承 · 虚线盒 = 语法/机制 · 胶囊 = 多父类引用</span>
      </div>
      <div className="nested-hierarchy-stage">
        {roots.length > 0 ? (
          roots.map((rootId) => renderClass(rootId, 0, new Set()))
        ) : (
          <p className="nested-hierarchy-empty">当前视图没有类型层级，切回关系图查看。</p>
        )}
      </div>
      {syntaxNodes.length > 0 && (
        <footer className="nested-syntax-strip">
          <span className="nested-syntax-title">语法 / 机制</span>
          <div className="nested-syntax-chips">
            {syntaxNodes.map((node) => (
              <button
                type="button"
                key={node.id}
                className="nested-syntax-chip"
                title={`打开 ${node.label}`}
                onClick={() => onOpenNode(node.knowledgeNodeId)}
              >
                {node.label}
              </button>
            ))}
          </div>
        </footer>
      )}
    </section>
  );
}
