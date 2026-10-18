import { Plus, Trash2 } from 'lucide-react';
import { EmptyState } from '@/components/ui/feedback';
import { useVideoStore, type SavedVideoConfig } from '@/stores/videoStore';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { applyVideoTemplate } from './applyVideoTemplate';

interface VideoTemplatesTabProps {
  /** Panel root: jump back to the generator after loading a template. */
  onLoadConfig: () => void;
  /** Opens the panel's one Save-template dialog. */
  onSaveTemplate: () => void;
}

/** Compact one-line summary of a saved template's key settings. */
function describe(config: SavedVideoConfig): string {
  const parts: string[] = [];
  if (config.params.width && config.params.height) {
    parts.push(`${config.params.width}×${config.params.height}`);
  }
  if (config.params.frames) parts.push(`${config.params.frames} frames`);
  if (config.params.fps) parts.push(`${config.params.fps} fps`);
  if (config.params.steps) parts.push(`${config.params.steps} steps`);
  if (config.params.cfgScale) parts.push(`CFG ${config.params.cfgScale}`);
  return parts.join(' · ') || 'Default settings';
}

/**
 * Saved templates as the mock's card grid, with "＋ From current settings"
 * opening the same dialog the parameters rail uses — one save path, so the two
 * cannot drift.
 */
export function VideoTemplatesTab({ onLoadConfig, onSaveTemplate }: VideoTemplatesTabProps) {
  const savedConfigs = useVideoStore((s) => s.savedConfigs);
  const deleteConfig = useVideoStore((s) => s.deleteConfig);
  const pushToast = useOrchestrationStore((s) => s.pushToast);

  const handleLoad = (config: SavedVideoConfig) => {
    applyVideoTemplate(config);
    pushToast(`Loaded template "${config.name}" into generator`);
    onLoadConfig();
  };

  return (
    <div className="flex flex-col gap-3.5">
      <div className="flex flex-wrap items-center gap-2">
        <p className="mr-auto text-[12px] text-[var(--text-2)]">
          Saves provider, model, frame size, frames, FPS and sampling.
        </p>
        <button
          type="button"
          className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff]"
          onClick={onSaveTemplate}
        >
          <Plus size={14} />
          From current settings
        </button>
      </div>

      {savedConfigs.length === 0 ? (
        <EmptyState
          title="No saved templates"
          subtitle="Dial in a look in the generator, then save it from Parameters → Save as template."
        />
      ) : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-3.5">
          {savedConfigs.map((config) => (
            <div
              key={config.id}
              className="flex flex-col rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] p-4 transition-colors"
            >
              <div className="flex items-start gap-2">
                <span className="min-w-0 flex-1 truncate text-[14px] font-semibold text-[var(--text-0)]">
                  {config.name}
                </span>
                <button
                  type="button"
                  className="cursor-pointer text-[var(--text-2)] transition-colors hover:text-[var(--red)]"
                  title="Delete this template"
                  aria-label={`Delete template ${config.name}`}
                  onClick={() => deleteConfig(config.id)}
                >
                  <Trash2 size={14} />
                </button>
              </div>
              <p className="mb-3 mt-1 truncate text-[12px] text-[var(--text-2)]" title={describe(config)}>
                {config.mode ? `${config.mode} · ` : ''}
                {describe(config)}
              </p>
              {config.description && (
                <p className="mb-3 line-clamp-2 text-[12px] italic text-[var(--text-2)]">{config.description}</p>
              )}
              <button
                type="button"
                className="mt-auto inline-flex h-8 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white transition-colors hover:bg-[#8c6cff]"
                onClick={() => handleLoad(config)}
              >
                Use
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
