import { memo, useMemo } from 'react';
import {
  KnowledgeReferencePartKind,
  splitKnowledgeReferences,
  type KnowledgeReference,
} from '../../knowledge/nodeReferences';

function KnowledgeReferenceText({
  text,
  references,
  onOpenReference,
}: {
  text: string;
  references: readonly KnowledgeReference[];
  onOpenReference?: (nodeId: string) => void;
}) {
  // 一张卡有几十个文本节点，每个都跑一遍整池词条匹配；没有缓存时任何重渲染
  // 都会把 1 秒级的工作重付一遍。references 由 collectKnowledgeReferencesCached
  // 保证同一引用，这里按 (文本, 引用表) 记忆即可。
  const parts = useMemo(() => splitKnowledgeReferences(text, references), [text, references]);

  return (
    <>
      {parts.map((part, index) => {
        if (part.kind === KnowledgeReferencePartKind.Text) {
          return <span key={`text-${index}`}>{part.text}</span>;
        }

        if (!onOpenReference) {
          return (
            <mark key={`${part.reference.nodeId}-${index}`} className="knowledge-reference">
              {part.text}
            </mark>
          );
        }

        return (
          <button
            key={`${part.reference.nodeId}-${index}`}
            type="button"
            className="knowledge-reference knowledge-reference--link"
            title={`打开知识点：${part.reference.nodeLabel}`}
            onClick={() => onOpenReference(part.reference.nodeId)}
          >
            {part.text}
          </button>
        );
      })}
    </>
  );
}

export default memo(KnowledgeReferenceText);
