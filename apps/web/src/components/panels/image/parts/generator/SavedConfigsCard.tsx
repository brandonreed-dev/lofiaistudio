import { useState } from 'react';
import { Trash2, X } from 'lucide-react';
import { useImageStore } from '@/stores/imageStore';

interface SavedConfigsCardProps {
  open: boolean;
  onClose: () => void;
}

/**
 * Save + browse card for image generator configs. The header's "Save Config"
 * button toggles it: the top section saves the current prompt/params, the list
 * below loads or deletes previously saved configs.
 */
export function SavedConfigsCard({ open, onClose }: SavedConfigsCardProps) {
  const [configName, setConfigName] = useState('');
  const savedConfigs = useImageStore((s) => s.savedConfigs);
  const saveConfig = useImageStore((s) => s.saveConfig);
  const deleteConfig = useImageStore((s) => s.deleteConfig);
  const loadConfigIntoGenerator = useImageStore((s) => s.loadConfigIntoGenerator);
  const prompt = useImageStore((s) => s.prompt);
  const negativePrompt = useImageStore((s) => s.negativePrompt);
  const mode = useImageStore((s) => s.mode);
  const params = useImageStore((s) => s.params);

  if (!open) return null;

  const handleSave = () => {
    saveConfig(configName.trim() || `Config ${savedConfigs.length + 1}`, prompt, negativePrompt, mode, params);
    setConfigName('');
  };

  return (
    <div className="orch-card" style={{ padding: 14, height: 'fit-content' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
        <span style={{ fontSize: 12, fontWeight: 600 }}>Save Configuration</span>
        <button className="orch-btn xs ghost" onClick={onClose}><X size={12} />Close</button>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ display: 'flex', gap: 6 }}>
          <input
            className="orch-input"
            placeholder="Config name..."
            value={configName}
            onChange={(e) => setConfigName(e.target.value)}
            style={{ flex: 1 }}
          />
          <button className="orch-btn primary" onClick={handleSave}>Save</button>
        </div>
        {savedConfigs.length === 0 ? (
          <span style={{ fontSize: 11, color: 'var(--text-3)' }}>
            No saved configs yet — save one to reuse its prompt, mode and parameters.
          </span>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span style={{ fontSize: 12, fontWeight: 600 }}>Saved Configs</span>
            {savedConfigs.map((config) => (
              <div key={config.id} style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                <button
                  className="orch-btn xs"
                  style={{ flex: 1, justifyContent: 'flex-start', overflow: 'hidden' }}
                  title={config.prompt}
                  onClick={() => {
                    loadConfigIntoGenerator(config);
                    onClose();
                  }}
                >
                  {config.name}
                </button>
                <button
                  className="orch-icon-btn"
                  title="Delete config"
                  onClick={() => deleteConfig(config.id)}
                >
                  <Trash2 size={12} />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
