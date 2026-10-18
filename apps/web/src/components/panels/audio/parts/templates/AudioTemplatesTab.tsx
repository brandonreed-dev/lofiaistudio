import { Plus, Trash2 } from 'lucide-react';
import { EmptyState } from '@/components/ui/feedback';
import { useAudioStore, type SavedAudioConfig } from '@/stores/audioStore';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { describeAudioTemplate } from './templateSummary';

interface AudioTemplatesTabProps {
  /** Panel root: jump back to the generator after loading a template. */
  onLoadConfig: () => void;
  /** Panel root owns the save dialog, so this tab and the rail share one. */
  onSaveTemplate: () => void;
}

/**
 * Saved-template browser for the audio panel.
 *
 * Saving is offered from both places it makes sense — the Parameters rail (where
 * the settings are edited) and the button here, which is what a user who has
 * finished dialling something in will look for. Both open the panel root's single
 * dialog, so there is no second copy of it to drift.
 */
export function AudioTemplatesTab({ onLoadConfig, onSaveTemplate }: AudioTemplatesTabProps) {
  const savedConfigs = useAudioStore((s) => s.savedConfigs);
  const deleteConfig = useAudioStore((s) => s.deleteConfig);
  const loadConfigIntoGenerator = useAudioStore((s) => s.loadConfigIntoGenerator);
  const pushToast = useOrchestrationStore((s) => s.pushToast);

  const handleLoad = (config: SavedAudioConfig) => {
    loadConfigIntoGenerator(config);
    pushToast(`Loaded template "${config.name}" into generator`);
    onLoadConfig();
  };

  return (
    <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors">
      <div className="flex flex-wrap items-center gap-2.5 border-b border-[var(--border-c)] px-4 py-3.5">
        <div className="flex items-center gap-2 text-sm font-semibold [&_svg]:text-[var(--text-2)]">Templates</div>
        <span className="text-xs text-[var(--text-2)]">
          {savedConfigs.length} template{savedConfigs.length !== 1 ? 's' : ''}
        </span>
        <span className="flex-1" />
        <button
          type="button"
          className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff]"
          onClick={onSaveTemplate}
        >
          <Plus size={14} />
          From current settings
        </button>
      </div>
      <div className="p-4">
        <p className="mb-2.5 text-[11px] text-[var(--text-3)]">
          A template captures the direction, provider, model and parameters. Load one here, or pick it from the
          Parameters rail.
        </p>
        {savedConfigs.length === 0 ? (
          <EmptyState
            title="No saved templates"
            subtitle="Dial in the settings you like, then click “From current settings” to capture them for reuse."
          />
        ) : (
          <div className="flex flex-col">
            {savedConfigs.map((config) => (
              <div
                key={config.id}
                className="flex items-center gap-3 border-b border-[var(--border-c)] px-4 py-3 transition-colors hover:bg-[var(--bg-2)] last:border-b-0"
              >
                {/* Row holds both "load" and "delete", so the primary action wraps the content. */}
                <button
                  type="button"
                  className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 text-left"
                  onClick={() => handleLoad(config)}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 text-[13.5px] font-semibold">{config.name}</div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-[var(--text-2)]">
                      {describeAudioTemplate(config)}
                    </div>
                    {config.description && (
                      <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-[var(--text-2)] italic">
                        {config.description}
                      </div>
                    )}
                  </div>
                </button>
                <div className="flex items-center gap-1">
                  <button
                    className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
                    title="Delete this template"
                    onClick={() => deleteConfig(config.id)}
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
