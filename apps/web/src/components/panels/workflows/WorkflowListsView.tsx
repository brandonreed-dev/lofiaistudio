export function WorkflowCategoriesView({
  categoryCounts,
  onSelect,
}: {
  categoryCounts: Map<string, number>;
  onSelect: (category: string) => void;
}) {
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-3.5">
      {Array.from(categoryCounts.entries()).map(([category, count]) => (
        <button
          type="button"
          className="cursor-pointer rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] p-5 text-left transition-colors"
          key={category}
          onClick={() => onSelect(category)}
        >
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[rgba(59,130,246,0.2)] bg-[rgba(59,130,246,0.12)] px-2 py-0.5 text-[11px] font-semibold text-[var(--blue)]">
              {category}
            </span>
            <span className="text-[22px] font-bold text-[var(--text-1)]">{count}</span>
          </div>
          <div className="mt-2 text-xs text-[var(--text-2)]">
            {count} workflow{count !== 1 ? 's' : ''} installed
          </div>
        </button>
      ))}
      {categoryCounts.size === 0 && (
        <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors p-8 text-center text-[var(--text-2)]">
          No workflows installed yet.
        </div>
      )}
    </div>
  );
}
