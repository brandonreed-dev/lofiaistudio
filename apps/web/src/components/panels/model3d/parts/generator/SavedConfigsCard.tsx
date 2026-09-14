import { useState } from 'react';
import { Save, Trash2, X } from 'lucide-react';
import { EmptyState } from '@/components/ui/feedback';
import { useModel3DStore } from '@/stores/model3dStore';
import { useOrchestrationStore } from '@/stores/orchestrationStore';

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
    <div className="orch-card">
      <div className="orch-card-header">
        <div className="orch-card-title">Saved Configs</div>
        {open && (
          <button className="orch-btn xs ghost" onClick={() => { setConfigName(''); onClose(); }}>
            <X size={12} />Close
          </button>
        )}
      </div>
      <div className="orch-card-body">
        {open && (
          <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
            <input
              className="orch-input"
              value={configName}
              onChange={(e) => setConfigName(e.target.value)}
              placeholder="Config name"
              onKeyDown={(e) => { if (e.key === 'Enter') handleSaveConfig(); }}
            />
            <button className="orch-btn primary" onClick={handleSaveConfig}>
              <Save size={14} />Save
            </button>
          </div>
        )}
        {savedConfigs.length === 0 ? (
          <EmptyState title="No saved configs" subtitle="Save the current prompt and parameters for reuse." />
        ) : (
          <div className="orch-list">
            {savedConfigs.map((config) => (
              <div key={config.id} className="orch-row" onClick={() => { loadConfigIntoGenerator(config); onClose(); }}>
                <div className="orch-row-main">
                  <div className="orch-row-title">
                    {config.name}
                    <span className="orch-chip blue">{config.mode}</span>
                  </div>
                  <div className="orch-row-sub">{config.prompt}</div>
                </div>
                <div className="orch-row-actions">
                  <button
                    className="orch-btn xs ghost"
                    onClick={(e) => { e.stopPropagation(); deleteConfig(config.id); }}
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
