import { useState } from 'react';
import { useAudioStore } from '@/stores/audioStore';

interface SaveConfigDialogProps {
  open: boolean;
  onClose: () => void;
}

/**
 * Save-current-generator-settings dialog. Owns its input state; the open flag
 * lives at panel level because the header button and Ctrl+S also trigger it.
 */
export function SaveConfigDialog({ open, onClose }: SaveConfigDialogProps) {
  const [configName, setConfigName] = useState('');
  const saveConfig = useAudioStore((s) => s.saveConfig);
  const mode = useAudioStore((s) => s.mode);
  const params = useAudioStore((s) => s.params);
  const selectedSttModel = useAudioStore((s) => s.selectedSttModel);
  const selectedTtsModel = useAudioStore((s) => s.selectedTtsModel);
  const text = useAudioStore((s) => s.text);

  if (!open) return null;

  const handleSave = () => {
    if (!configName.trim()) return;
    saveConfig(configName.trim(), mode, params, selectedSttModel, selectedTtsModel, text);
    setConfigName('');
    onClose();
  };

  return (
    <div className="orch-card" style={{ padding: 14 }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <span style={{ fontSize: 12, fontWeight: 600 }}>Save Configuration</span>
        <input
          className="orch-input"
          placeholder="Config name..."
          value={configName}
          onChange={(e) => setConfigName(e.target.value)}
        />
        <div style={{ display: 'flex', gap: 6 }}>
          <button className="orch-btn primary" onClick={handleSave}>Save</button>
          <button className="orch-btn" onClick={onClose}>Cancel</button>
        </div>
      </div>
    </div>
  );
}
