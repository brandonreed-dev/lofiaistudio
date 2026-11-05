import { useMemo, useState } from 'react';
import { useAudioStore } from '@/stores/audioStore';
import { filterAndSortAudioHistory } from '../../historyFilter';
import type { HistoryKindFilter } from '../../types';
import type { AudioActions } from '../../hooks/useAudioActions';
import { HistoryToolbar } from './HistoryToolbar';
import { HistoryRow } from './HistoryRow';
import { ResultDetail } from './ResultDetail';
import { useProjectScope } from '../../../shared/useProjectScope';

interface AudioHistoryTabProps {
  /** Everything a row can do to a result. */
  actions: AudioActions;
}

const KINDS: { id: HistoryKindFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'stt', label: 'Speech' },
  { id: 'tts', label: 'Spoken' },
];

const SEGMENT =
  'inline-flex h-6 cursor-pointer items-center whitespace-nowrap rounded-md px-2.5 text-xs font-semibold transition-colors';
const SEGMENT_ON = 'bg-[var(--bg-1)] text-[var(--text-0)] shadow-[0_1px_3px_rgba(0,0,0,0.12)]';
const SEGMENT_OFF = 'text-[var(--text-2)] hover:text-[var(--text-0)]';

/**
 * History tab layout orchestrator: the kind filter, the toolbar, the list and the
 * detail sidebar.
 *
 * The kind filter is local state because this tab is its only consumer
 * (`docs/panel-refactor-pattern.md`, rule 2); the filtering *rule* lives in
 * `filterAndSortAudioHistory` so it stays unit-tested.
 */
export function AudioHistoryTab({ actions }: AudioHistoryTabProps) {
  const history = useAudioStore((s) => s.history);
  const isStarred = useAudioStore((s) => s.isStarred);
  const getTags = useAudioStore((s) => s.getTags);
  const showStarsOnly = useAudioStore((s) => s.showStarsOnly);
  const searchQuery = useAudioStore((s) => s.searchQuery);
  const sortBy = useAudioStore((s) => s.sortBy);
  const selectedResult = useAudioStore((s) => s.selectedResult);
  const setSelectedResult = useAudioStore((s) => s.setSelectedResult);
  const [kind, setKind] = useState<HistoryKindFilter>('all');
  const { isVisible, effectiveScopeId, label } = useProjectScope();

  /**
   * The results the scope allows.
   *
   * A history row wraps a `SynthesisResult`/`TranscriptionResult`, both stamped at creation, so the
   * filter reads `data.projectId` — the row itself has no project of its own.
   */
  const scoped = useMemo(() => history.filter((row) => isVisible(row.data)), [history, isVisible]);

  const results = useMemo(
    () => filterAndSortAudioHistory(scoped, { searchQuery, sortBy, showStarsOnly, kind, isStarred, getTags }),
    [scoped, searchQuery, sortBy, showStarsOnly, kind, isStarred, getTags],
  );

  const filtered = Boolean(searchQuery.trim()) || showStarsOnly || kind !== 'all';

  return (
    <div className={`grid items-start gap-3.5 ${selectedResult ? 'grid-cols-[minmax(0,1fr)_320px]' : ''}`}>
      <div className="min-w-0 rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors">
        <div className="flex flex-wrap items-center gap-2 border-b border-[var(--border-c)] px-4 py-3">
          <h2 className="text-sm font-semibold text-[var(--text-0)]">History</h2>
          <span className="text-xs text-[var(--text-2)]">
            {results.length} shown · {history.length} stored
          </span>
          <span className="flex-1" />
          <div className="flex gap-0.5 rounded-lg bg-[var(--bg-3)] p-0.5">
            {KINDS.map((entry) => (
              <button
                key={entry.id}
                type="button"
                aria-pressed={kind === entry.id}
                className={`${SEGMENT} ${kind === entry.id ? SEGMENT_ON : SEGMENT_OFF}`}
                onClick={() => setKind(entry.id)}
              >
                {entry.label}
              </button>
            ))}
          </div>
        </div>

        <HistoryToolbar />

        <div className="flex flex-col">
          {results.length === 0 ? (
            <div className="p-8 text-center text-[var(--text-2)]">
              {filtered
                ? 'Nothing matches these filters.'
                : effectiveScopeId && scoped.length === 0 && history.length > 0
                  ? `No audio in ${label}. A result belongs to the project it was produced in; the rest are in Internal.`
                  : 'No audio history yet. Go to the Generator tab to create some.'}
            </div>
          ) : (
            results.map((result) => (
              <HistoryRow
                key={result.data.id}
                result={result}
                selected={selectedResult?.data.id === result.data.id}
                onSelect={setSelectedResult}
                actions={actions}
              />
            ))
          )}
        </div>
      </div>

      <ResultDetail />
    </div>
  );
}
