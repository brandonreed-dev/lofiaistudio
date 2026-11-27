import { RefreshCw, Settings } from 'lucide-react';
import { SubTab } from '@/components/ui/field';
import { useModel3DStore } from '@/stores/model3dStore';
import { ProjectScopeSelect } from '../../shared/ProjectScopeSelect';
import { useProjectScope } from '../../shared/useProjectScope';
import type { Model3DPanelTab } from '../types';
import { useModel3DRuntime } from '../hooks/useModel3DRuntime';

interface Model3DHeaderProps {
  tab: Model3DPanelTab;
  onTab: (tab: Model3DPanelTab) => void;
  showParams: boolean;
  onToggleParams: () => void;
}

/**
 * The panel's top bar: the title, the runtime pill, the reconnect button and the
 * tab strip with live counts.
 *
 * It reads its own counts and runtime status, so the panel root stays a thin
 * orchestrator (`docs/panel-refactor-pattern.md`). The pill reports the real
 * `/api/runtimes` state for the selected 3D provider, and the button says
 * "Reconnect" because `POST /api/runtimes/connect` re-probes the configured
 * runtimes — it does not launch a server process, so the mock's "Start ComfyUI"
 * would be a claim the endpoint cannot keep.
 */
export function Model3DHeader({ tab, onTab, showParams, onToggleParams }: Model3DHeaderProps) {
  const rows = useModel3DStore((s) => s.models);
  const { isVisible } = useProjectScope();
  // The tab badge is the **scoped** count: a number that outnumbers the gallery below it is the
  // one thing a filter must never do.
  const historyCount = rows.filter((row) => isVisible(row)).length;
  const templateCount = useModel3DStore((s) => s.savedConfigs.length);
  const promptCount = useModel3DStore((s) => s.promptTemplates.length);
  const tagCount = useModel3DStore((s) => Object.keys(s.tags).length);
  const runtime = useModel3DRuntime();

  return (
    <>
      <div className="mb-3 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-[22px] font-bold tracking-[-0.015em]">3D Models</h1>
          <p className="mt-0.5 text-[13.5px] text-[var(--text-2)]">
            Generate 3D models with local runtimes. Inspect them in the viewport, save templates, and export the files.
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <ProjectScopeSelect id="model3d-scope" />
          <span
            className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-full border border-[var(--border-c)] bg-[var(--bg-1)] px-3 text-xs font-semibold text-[var(--text-1)]"
            title={`Runtime status from /api/runtimes — ${runtime.label}`}
          >
            <span
              className={`h-[7px] w-[7px] rounded-full ${runtime.connected ? 'bg-green-500' : 'bg-[var(--red)]'}`}
            />
            {runtime.label} · {runtime.connected ? 'connected' : 'offline'}
          </span>
          {!runtime.connected && (
            <button
              type="button"
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-3 text-[13px] font-semibold text-[var(--text-0)] transition-colors disabled:cursor-not-allowed disabled:opacity-50"
              disabled={runtime.reconnecting}
              onClick={runtime.reconnect}
              title="Re-probes the runtimes registered in Servers. It does not launch a server process."
            >
              <RefreshCw size={14} className={runtime.reconnecting ? 'animate-spin' : undefined} />
              {runtime.reconnecting ? 'Reconnecting…' : 'Reconnect runtimes'}
            </button>
          )}
          {tab === 'generator' && (
            <button
              type="button"
              aria-pressed={showParams}
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-3 text-[13px] font-semibold text-[var(--text-0)] transition-colors"
              onClick={onToggleParams}
            >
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
