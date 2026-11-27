import { useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { EmptyState } from '@/components/ui/feedback';
import { Input, Select } from '@/components/ui/input';

export interface TaggedEntry {
  id: string;
  label: string;
  tags: string[];
  meta?: string;
}

type TagSort = 'count' | 'name';

/**
 * The Tags tab shared by the four generation panels.
 *
 * It reads the same tag assignments the history rows and detail panels write, so there is one
 * source of truth. Selecting a tag filters the entries; the tag cloud itself can be sorted by
 * usage or name, and a tag can be removed from an entry without opening it.
 */
export function TagsTab({
  entries,
  description,
  emptyHint,
  onOpen,
  onRemoveTag,
}: {
  entries: TaggedEntry[];
  description: string;
  emptyHint: string;
  onOpen: (id: string) => void;
  onRemoveTag: (id: string, tag: string) => void;
}) {
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<TagSort>('count');
  const [selectedTag, setSelectedTag] = useState<string | null>(null);

  const counts = useMemo(() => {
    const map = new Map<string, number>();
    for (const entry of entries) {
      for (const tag of entry.tags) map.set(tag, (map.get(tag) ?? 0) + 1);
    }
    return map;
  }, [entries]);

  const tags = useMemo(() => {
    const query = search.trim().toLowerCase();
    return [...counts.entries()]
      .filter(([tag]) => !query || tag.includes(query))
      .sort((a, b) => (sort === 'count' ? b[1] - a[1] || a[0].localeCompare(b[0]) : a[0].localeCompare(b[0])));
  }, [counts, search, sort]);

  const visibleEntries = useMemo(() => {
    const query = search.trim().toLowerCase();
    return entries
      .filter((entry) => entry.tags.length > 0)
      .filter((entry) => !selectedTag || entry.tags.includes(selectedTag))
      .filter(
        (entry) => !query || entry.label.toLowerCase().includes(query) || entry.tags.some((tag) => tag.includes(query)),
      )
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [entries, search, selectedTag]);

  return (
    <div className="flex flex-col gap-3.5">
      <div className="flex flex-wrap items-center gap-2">
        <p className="mr-auto max-w-[620px] text-[12px] text-[var(--text-2)]">{description}</p>
        <Input
          className="h-8 w-52"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search tags or items…"
          aria-label="Search tags"
        />
        <Select
          className="h-8 w-36"
          value={sort}
          onChange={(event) => setSort(event.target.value as TagSort)}
          aria-label="Sort tags"
        >
          <option value="count">Most used</option>
          <option value="name">Name</option>
        </Select>
      </div>

      {counts.size === 0 ? (
        <EmptyState title="No tags yet" subtitle={emptyHint} />
      ) : (
        <>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Tags">
            {tags.map(([tag, count]) => {
              const active = selectedTag === tag;
              return (
                <button
                  key={tag}
                  type="button"
                  aria-pressed={active}
                  aria-label={`${tag} (${count})`}
                  onClick={() => setSelectedTag(active ? null : tag)}
                  className={`inline-flex cursor-pointer items-center gap-1 rounded-full border px-2.5 py-1 text-[11.5px] font-semibold transition-colors ${
                    active
                      ? 'border-[var(--accent)] bg-[var(--accent)]/15 text-[var(--accent)]'
                      : 'border-[var(--border-c)] bg-[var(--bg-2)] text-[var(--text-1)] hover:border-[var(--accent)]'
                  }`}
                >
                  {tag}
                  <span className="text-[10px] opacity-70">{count}</span>
                </button>
              );
            })}
          </div>

          {visibleEntries.length === 0 ? (
            <p className="rounded-md border border-[var(--border-c)] bg-[var(--bg-1)] px-3 py-6 text-center text-xs text-[var(--text-3)]">
              No tagged items match this filter.
            </p>
          ) : (
            <div className="flex flex-col gap-2">
              {visibleEntries.map((entry) => (
                <div
                  key={entry.id}
                  className="flex flex-wrap items-center gap-2 rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] px-3 py-2.5"
                >
                  <button
                    type="button"
                    onClick={() => onOpen(entry.id)}
                    className="min-w-[180px] flex-1 cursor-pointer truncate text-left text-[13px] font-semibold text-[var(--text-0)]"
                  >
                    {entry.label}
                  </button>
                  {entry.meta && <span className="text-[11px] text-[var(--text-3)]">{entry.meta}</span>}
                  <div className="flex flex-wrap items-center gap-1">
                    {entry.tags.map((tag) => (
                      <span
                        key={tag}
                        className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-3)] px-2 py-0.5 text-[10.5px] text-[var(--text-2)]"
                      >
                        {tag}
                        <button
                          type="button"
                          aria-label={`Remove ${tag} from ${entry.label}`}
                          onClick={() => onRemoveTag(entry.id, tag)}
                          className="cursor-pointer text-[var(--text-3)] hover:text-[var(--red)]"
                        >
                          <X size={9} />
                        </button>
                      </span>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpen(entry.id)}
                    className="inline-flex h-7 cursor-pointer items-center rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2.5 text-xs font-semibold text-[var(--text-0)] hover:bg-[var(--bg-4)]"
                  >
                    Open
                  </button>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
