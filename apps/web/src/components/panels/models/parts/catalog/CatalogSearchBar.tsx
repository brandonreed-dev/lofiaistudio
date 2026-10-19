import { Search } from 'lucide-react';
import type { Modality } from '@lofiaistudio/shared';
import { Input, Select } from '@/components/ui/input';

interface CatalogSearchBarProps {
  query: string;
  modality: 'all' | Modality;
  searching: boolean;
  onQuery: (query: string) => void;
  onModality: (modality: 'all' | Modality) => void;
  onSearch: () => void;
}

/**
 * The catalog query row.
 *
 * The modality select offers the four modalities a HuggingFace search can
 * actually return: audio repos are searched by pipeline tag (ONNX), everything
 * else is a GGUF search, and `modalityForPipelineTag` never resolves to `3d` or
 * an "embedding" kind — so those options would only ever return text repos.
 */
export function CatalogSearchBar({ query, modality, searching, onQuery, onModality, onSearch }: CatalogSearchBarProps) {
  return (
    <div className="flex flex-wrap gap-2 border-b border-[var(--border-c)] px-4 py-2">
      <Input
        className="min-w-40 flex-1"
        aria-label="Search HuggingFace"
        placeholder={modality === 'audio' ? 'Search HuggingFace (ONNX)…' : 'Search HuggingFace (GGUF)…'}
        value={query}
        onChange={(event) => onQuery(event.target.value)}
        onKeyDown={(event) => event.key === 'Enter' && onSearch()}
      />
      <Select
        className="w-[120px]"
        aria-label="Catalog modality"
        value={modality}
        onChange={(event) => onModality(event.target.value as 'all' | Modality)}
      >
        <option value="all">All</option>
        <option value="text">Text</option>
        <option value="image">Image</option>
        <option value="audio">Audio</option>
        <option value="video">Video</option>
      </Select>
      <button
        type="button"
        className="inline-flex h-7 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-2.5 text-[12.5px] font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff] disabled:cursor-not-allowed disabled:opacity-50"
        onClick={onSearch}
        disabled={searching}
      >
        <Search size={14} /> {searching ? 'Searching…' : 'Search'}
      </button>
    </div>
  );
}
