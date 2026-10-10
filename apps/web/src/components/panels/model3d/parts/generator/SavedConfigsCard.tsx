import { useState } from 'react';
import { Save, Trash2, X } from 'lucide-react';
import { EmptyState } from '@/components/ui/feedback';
import { useModel3DStore } from '@/stores/model3dStore';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { Input } from '@/components/ui/input';

interface SavedConfigsCardProps {
  /** Save-config input visibility (header button shares it). */
  open: boolean;
  onClose: () => void;
}

/** Saved generator configs: inline save input + loadable config list. */
export function SavedConfigsCard({ open, onClose }: SavedConfigsCardProps) {
  const [configName, setConfigName] = useState('');
  const savedConfigs = useModel3DStore((s) => s.savedConfigs);
  const saveConfig = useModel3DStore((s) => s.saveConfig);
  const deleteConfig = useModel3DStore((s) => s.deleteConfig);
  const loadConfigIntoGenerator = useModel3DStore((s) => s.loadConfigIntoGenerator);
  const prompt = useModel3DStore((s) => s.prompt);
  const negativePrompt = useModel3DStore((s) => s.negativePrompt);
  const mode = useModel3DStore((s) => s.mode);
  const params = useModel3DStore((s) => s.params);
  const pushToast = useOrchestrationStore((s) => s.pushToast);

  if (!open && savedConfigs.length === 0) return null;

  const handleSaveConfig = () => {
    if (!configName.trim()) return;
    saveConfig(configName, prompt, negativePrompt, mode, params);
    setConfigName('');
    onClose();
    pushToast('Config saved');
  };

  return (
    <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors">
      <div className="flex items-center justify-between gap-2.5 border-b border-[var(--border-c)] px-4 py-3.5">
        <div className="flex items-center gap-2 text-sm font-semibold [&_svg]:text-[var(--text-2)]">Saved Configs</div>
        {open && (
          <button
            className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
            onClick={() => {
              setConfigName('');
              onClose();
            }}
          >
            <X size={12} />
            Close
          </button>
        )}
      </div>
      <div className="p-4">
        {open && (
          <div className="mb-2.5 flex gap-2">
            <Input
              value={configName}
              onChange={(e) => setConfigName(e.target.value)}
              placeholder="Config name"
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleSaveConfig();
              }}
            />
            <button
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff]"
              onClick={handleSaveConfig}
            >
              <Save size={14} />
              Save
            </button>
          </div>
        )}
        {savedConfigs.length === 0 ? (
          <EmptyState title="No saved configs" subtitle="Save the current prompt and parameters for reuse." />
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
                  onClick={() => {
                    loadConfigIntoGenerator(config);
                    onClose();
                  }}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 text-[13.5px] font-semibold">
                      {config.name}
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-[rgba(59,130,246,0.2)] bg-[rgba(59,130,246,0.12)] px-2 py-0.5 text-[11px] font-semibold text-[var(--blue)]">
                        {config.mode}
                      </span>
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-[var(--text-2)]">
                      {config.prompt}
                    </div>
                  </div>
                </button>
                <div className="flex items-center gap-1">
                  <button
                    className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
                    onClick={() => deleteConfig(config.id)}
                    aria-label={`Delete config ${config.name}`}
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
