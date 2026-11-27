import { RefreshCw, Settings } from 'lucide-react';
import { SubTab } from '@/components/ui/field';
import { useAudioStore } from '@/stores/audioStore';
import { ProjectScopeSelect } from '../../shared/ProjectScopeSelect';
import { useProjectScope } from '../../shared/useProjectScope';
import type { AudioPanelTab } from '../types';
import { useAudioRuntime } from '../hooks/useAudioRuntime';

interface AudioHeaderProps {
  tab: AudioPanelTab;
  onTab: (tab: AudioPanelTab) => void;
  showParams: boolean;
  onToggleParams: () => void;
}

const GHOST_BUTTON =
  'inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-3 text-[13px] font-semibold text-[var(--text-0)] transition-colors disabled:cursor-not-allowed disabled:opacity-50';

/**
 * The panel's top bar: title, the runtime pill, the reconnect button and the tab
 * strip with live counts.
 *
 * It reads its own counts and runtime status, so the panel root stays a thin
 * orchestrator (`docs/panel-refactor-pattern.md`). The pill names the model the
 * active direction will actually run and reports the real `/api/runtimes` state
 * for its provider; the button says "Reconnect" because
 * `POST /api/runtimes/connect` re-probes the configured runtimes — it does not
 * launch a server process, so "Start runtime" would be a claim it cannot keep.
 */
export function AudioHeader({ tab, onTab, showParams, onToggleParams }: AudioHeaderProps) {
  const rows = useAudioStore((s) => s.history);
  const { isVisible } = useProjectScope();
  // The tab badge is the **scoped** count: a number that outnumbers the gallery below it is the
  // one thing a filter must never do. A history row wraps its result, so the attribution is `data`'s.
  const historyCount = rows.filter((row) => isVisible(row.data)).length;
  const templateCount = useAudioStore((s) => s.savedConfigs.length);
  const promptCount = useAudioStore((s) => s.promptTemplates.length);
  const tagCount = useAudioStore((s) => Object.keys(s.tags).length);
  const runtime = useAudioRuntime();

  return (
    <>
      <div className="mb-3 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-[22px] font-bold tracking-[-0.015em]">Audio</h1>
          <p className="mt-0.5 text-[13.5px] text-[var(--text-2)]">
            Speech-to-text transcription and text-to-speech synthesis with built-in local models.
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <ProjectScopeSelect id="audio-scope" />
          <span
            className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-full border border-[var(--border-c)] bg-[var(--bg-1)] px-3 text-xs font-semibold text-[var(--text-1)]"
            title={`${runtime.providerLabel} — status from /api/runtimes`}
          >
            <span
              className={`h-[7px] w-[7px] rounded-full ${runtime.connected ? 'bg-green-500' : 'bg-[var(--red)]'}`}
            />
            {runtime.label}
          </span>
          {!runtime.connected && (
            <button
              type="button"
              className={GHOST_BUTTON}
              disabled={runtime.reconnecting}
              onClick={runtime.reconnect}
              title="Re-probes the runtimes registered in Servers. It does not launch a server process."
            >
              <RefreshCw size={14} className={runtime.reconnecting ? 'animate-spin' : undefined} />
              {runtime.reconnecting ? 'Reconnecting…' : 'Reconnect'}
            </button>
          )}
          {tab === 'generator' && (
            <button type="button" aria-pressed={showParams} className={GHOST_BUTTON} onClick={onToggleParams}>
              <Settings size={14} />
              Parameters
            </button>
          )}
        </div>
      </div>

      <div className="mb-4 flex gap-0.5 overflow-x-auto border-b border-[var(--border-c)]">
        <SubTab active={tab === 'generator'} onClick={() => onTab('generator')}>
          Generator
        </SubTab>
        <SubTab active={tab === 'history'} onClick={() => onTab('history')}>
          History{' '}
          <span className="rounded-full bg-[var(--bg-3)] px-1.5 py-px text-[11px] font-semibold text-[var(--text-2)]">
            {historyCount}
          </span>
        </SubTab>
        <SubTab active={tab === 'templates'} onClick={() => onTab('templates')}>
          Templates{' '}
          <span className="rounded-full bg-[var(--bg-3)] px-1.5 py-px text-[11px] font-semibold text-[var(--text-2)]">
            {templateCount}
          </span>
        </SubTab>
        <SubTab active={tab === 'prompts'} onClick={() => onTab('prompts')}>
          Prompts{' '}
          <span className="rounded-full bg-[var(--bg-3)] px-1.5 py-px text-[11px] font-semibold text-[var(--text-2)]">
            {promptCount}
          </span>
        </SubTab>
        <SubTab active={tab === 'tags'} onClick={() => onTab('tags')}>
          Tags{' '}
          <span className="rounded-full bg-[var(--bg-3)] px-1.5 py-px text-[11px] font-semibold text-[var(--text-2)]">
            {tagCount}
          </span>
        </SubTab>
      </div>
    </>
  );
}
