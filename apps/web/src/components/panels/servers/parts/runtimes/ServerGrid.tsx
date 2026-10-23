import { ServerCard } from './ServerCard';
import type { ServerTestResult } from '../../hooks/useServerActions';
import type { ServerLightboxTab, ServerRow } from '../../types';

/**
 * The grid, or the empty state when the filters match nothing.
 *
 * The empty state offers Clear rather than an explanation of the whole panel: with seven
 * services registered the grid is never empty unless a filter is on, and "No runtime
 * connections found — click Refresh to scan" (the copy the old panel shipped) implied a
 * discovery step that did not exist.
 */
export function ServerGrid({
  rows,
  busyService,
  testResults,
  supervisionEnabled,
  onOpen,
  onStart,
  onStop,
  onRestart,
  onTest,
  onClearFilters,
}: {
  rows: ServerRow[];
  busyService: string | null;
  testResults: Partial<Record<string, ServerTestResult>>;
  supervisionEnabled: boolean;
  onOpen: (service: ServerRow['service'], tab: ServerLightboxTab) => void;
  onStart: (service: ServerRow['service']) => void;
  onStop: (service: ServerRow['service']) => void;
  onRestart: (service: ServerRow['service']) => void;
  onTest: (row: ServerRow) => void;
  onClearFilters: () => void;
}) {
  if (rows.length === 0) {
    return (
      <div className="rounded-2xl border border-[var(--border-c)] bg-[var(--bg-1)] p-10 text-center">
        <div className="text-sm text-[var(--text-2)]">No servers match these filters.</div>
        <button
          type="button"
          onClick={onClearFilters}
          className="mt-3 inline-flex h-8 cursor-pointer items-center rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-3 text-[13px] font-semibold transition-colors hover:bg-[var(--bg-4)]"
        >
          Clear filters
        </button>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(360px,1fr))] gap-3.5">
      {rows.map((row) => (
        <ServerCard
          key={row.service}
          row={row}
          busy={busyService === row.service}
          testResult={testResults[row.service]}
          supervisionEnabled={supervisionEnabled}
          onOpen={(tab) => onOpen(row.service, tab)}
          onStart={() => onStart(row.service)}
          onStop={() => onStop(row.service)}
          onRestart={() => onRestart(row.service)}
          onTest={() => onTest(row)}
        />
      ))}
    </div>
  );
}
