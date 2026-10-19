import type { RefObject } from 'react';
import { LayoutGrid, List, Search, X } from 'lucide-react';
import type { Modality, RuntimeType } from '@lofiaistudio/shared';
import { Input, Select } from '@/components/ui/input';
import { useModelsStore } from '@/stores/modelsStore';
import { runtimeLabel } from '../../modelPanelHelpers';

interface ModelFilterBarProps {
  modalities: Modality[];
  runtimes: RuntimeType[];
  /** The root owns this ref so the `/` hotkey can focus the box. */
  searchRef: RefObject<HTMLInputElement>;
  shown: number;
  total: number;
}

const CHIP = 'cursor-pointer rounded-full border px-3 py-[3px] text-[12.5px] font-medium transition-colors';
const VIEW_BUTTON =
  'flex h-7 w-7 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent text-[var(--text-2)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]';

/**
 * Search, the modality chips, the runtime/status selects and the layout toggle.
 *
 * All four filter axes live in `modelsStore`, so the bar writes them and the
 * list, the counts and the empty state read them without threading props. The
 * mock's "Unload all" is deliberately absent: unload is a drawer action (see
 * `loadSemantics`), and a bulk button in list territory is exactly what this
 * redesign moved out of the list.
 */
export function ModelFilterBar({ modalities, runtimes, searchRef, shown, total }: ModelFilterBarProps) {
  const search = useModelsStore((s) => s.search);
  const modality = useModelsStore((s) => s.modality);
  const runtime = useModelsStore((s) => s.runtime);
  const status = useModelsStore((s) => s.status);
  const view = useModelsStore((s) => s.view);
  const setSearch = useModelsStore((s) => s.setSearch);
  const setModality = useModelsStore((s) => s.setModality);
  const setRuntime = useModelsStore((s) => s.setRuntime);
  const setStatus = useModelsStore((s) => s.setStatus);
  const setView = useModelsStore((s) => s.setView);
  const clearFilters = useModelsStore((s) => s.clearFilters);

  const filtered = Boolean(search) || modality !== 'all' || runtime !== 'all' || status !== 'all';

  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-[var(--border-c)] px-4 py-2">
      <div className="relative min-w-[200px] flex-1">
        <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--text-2)]" />
        <Input
          ref={searchRef}
          className="pl-8"
          aria-label="Search models"
          placeholder="Search models…"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
      </div>

      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter by modality">
        {(['all', ...modalities] as Array<'all' | Modality>).map((entry) => (
          <button
            key={entry}
            type="button"
            aria-pressed={modality === entry}
            className={`${CHIP} ${
              modality === entry
                ? 'border-[var(--text-0)] bg-[var(--text-0)] text-[var(--bg-1)]'
                : 'border-[var(--border-c)] bg-[var(--bg-1)] text-[var(--text-2)]'
            }`}
            onClick={() => setModality(entry)}
          >
            {entry === 'all' ? 'All' : entry}
          </button>
        ))}
      </div>

      <Select
        className="w-[150px]"
        aria-label="Filter by runtime"
        value={runtime}
        onChange={(event) => setRuntime(event.target.value as RuntimeType | 'all')}
      >
        <option value="all">All runtimes</option>
        {runtimes.map((entry) => (
          <option key={entry} value={entry}>
            {runtimeLabel(entry)}
          </option>
        ))}
      </Select>

      <Select
        className="w-[130px]"
        aria-label="Filter by status"
        value={status}
        onChange={(event) => setStatus(event.target.value as typeof status)}
      >
        <option value="all">All status</option>
        <option value="loaded">Loaded</option>
        <option value="loading">Loading</option>
        <option value="unloaded">Unloaded</option>
        <option value="error">Error</option>
      </Select>

      {filtered && (
        <button
          type="button"
          className="inline-flex h-7 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
          onClick={clearFilters}
        >
          <X size={12} /> Clear
        </button>
      )}

      <span className="text-[11.5px] text-[var(--text-3)]">
        {shown} of {total}
      </span>

      <div className="flex items-center gap-0.5 rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] p-0.5">
        <button
          type="button"
          className={VIEW_BUTTON}
          aria-pressed={view === 'list'}
          title="List view"
          aria-label="List view"
          onClick={() => setView('list')}
        >
          <List size={14} />
        </button>
        <button
          type="button"
          className={VIEW_BUTTON}
          aria-pressed={view === 'grid'}
          title="Grid view"
          aria-label="Grid view"
          onClick={() => setView('grid')}
        >
          <LayoutGrid size={14} />
        </button>
      </div>
    </div>
  );
}
