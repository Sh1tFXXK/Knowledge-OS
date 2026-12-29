export default function SupertagPanel({
  tags,
  onOpenTag,
  onRemoveTag,
}: {
  tags: readonly string[];
  onOpenTag: (tag: string) => void;
  onRemoveTag?: (tag: string) => void;
}) {
  return (
    <div className="supertag-strip">
      {tags.map((tag) => (
        onRemoveTag ? (
          <span key={tag} className="concept-supertag concept-supertag--removable">
            <button
              type="button"
              className="concept-supertag-open"
              aria-label={`在 Supertag 库中查看 ${tag}`}
              title={`在 Supertag 库中查看 ${tag}`}
              onClick={() => onOpenTag(tag)}
            >
              {tag}
            </button>
            <button
              type="button"
              className="concept-supertag-remove"
              aria-label={`移除 super tag: ${tag}`}
              title={`移除 super tag: ${tag}`}
              onClick={() => onRemoveTag(tag)}
            >
              ×
            </button>
          </span>
        ) : (
          <button
            type="button"
            key={tag}
            className="concept-supertag concept-supertag--link"
            aria-label={`在 Supertag 库中查看 ${tag}`}
            title={`在 Supertag 库中查看 ${tag}`}
            onClick={() => onOpenTag(tag)}
          >
            {tag}
          </button>
        )
      ))}
    </div>
  );
}
