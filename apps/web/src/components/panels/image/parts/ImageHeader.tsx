import { RefreshCw, Settings } from 'lucide-react';
import { SubTab } from '@/components/ui/field';
import { useImageStore } from '@/stores/imageStore';
import { ProjectScopeSelect } from '../../shared/ProjectScopeSelect';
import { useProjectScope } from '../../shared/useProjectScope';
import type { ImagePanelTab } from '../types';
import { useImageRuntime } from '../hooks/useImageRuntime';

interface ImageHeaderProps {
  tab: ImagePanelTab;
  onTab: (tab: ImagePanelTab) => void;
  showParams: boolean;
  onToggleParams: () => void;
}

/**
 * The panel's top bar: the title, the runtime pill, the reconnect button and the
 * tab strip with live counts.
 *
 * It reads its own counts and runtime status, so the panel root stays a thin
 * orchestrator (`docs/panel-refactor-pattern.md`). The pill reports the real
 * `/api/runtimes` state for the selected image provider, and the button says
 * "Reconnect" because `POST /api/runtimes/connect` re-probes the configured
 * runtimes — it does not launch a server process, so "Start runtime" would be a
 * claim the endpoint cannot keep.
 */
export function ImageHeader({ tab, onTab, showParams, onToggleParams }: ImageHeaderProps) {
  const images = useImageStore((s) => s.images);
  const templateCount = useImageStore((s) => s.savedConfigs.length);
  const promptCount = useImageStore((s) => s.promptTemplates.length);
  const tagCount = useImageStore((s) => Object.keys(s.tags).length);
  const runtime = useImageRuntime();
  const { isVisible } = useProjectScope();
  // The tab count is the scoped count: a badge that outnumbers the grid below it is the one thing a
  // filter must never do.
  const imageCount = images.filter((image) => isVisible(image)).length;

  return (
    <>
      <div className="mb-3 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-[22px] font-bold tracking-[-0.015em]">Image</h1>
          <p className="mt-0.5 text-[13.5px] text-[var(--text-2)]">
            Generate images with local runtimes. Browse history, save templates, and reuse setups.
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <ProjectScopeSelect id="image-scope" />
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
            {imageCount}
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
