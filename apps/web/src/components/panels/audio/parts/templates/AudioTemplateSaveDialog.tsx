import { useState } from 'react';
import { useAudioStore } from '@/stores/audioStore';

interface AudioTemplateSaveDialogProps {
  open: boolean;
  onClose: () => void;
}

/**
 * Save-current-parameters dialog. Captures the active mode, parameters, model
 * selections, and text into a named template (with an optional description) via
 * `audioStore.saveConfig`. Mirrors the image panel's template save dialog.
 */
export function AudioTemplateSaveDialog({ open, onClose }: AudioTemplateSaveDialogProps) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const saveConfig = useAudioStore((s) => s.saveConfig);
  const mode = useAudioStore((s) => s.mode);
  const params = useAudioStore((s) => s.params);
  const selectedSttModel = useAudioStore((s) => s.selectedSttModel);
  const selectedTtsModel = useAudioStore((s) => s.selectedTtsModel);
  const text = useAudioStore((s) => s.text);

  if (!open) return null;

  const handleSave = () => {
    if (!name.trim()) return;
    saveConfig(
      name.trim(),
      mode,
      params,
      selectedSttModel,
      selectedTtsModel,
      text,
      description.trim() || undefined,
    );
    setName('');
    setDescription('');
    onClose();
  };

  return (
    <div style={{
      position: 'fixed', inset: 0, zIndex: 50, display: 'flex',
      alignItems: 'center', justifyContent: 'center', background: 'rgba(0,0,0,0.5)',
    }}>
      <div className="orch-card" style={{ width: 360 }}>
        <div className="orch-card-header">
          <div className="orch-card-title">Save Template</div>
        </div>
        <div className="orch-card-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <input
            className="orch-input"
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Template name..."
            autoFocus
            onKeyDown={(e) => { if (e.key === 'Enter') handleSave(); }}
          />
          <textarea
            className="orch-textarea"
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Optional description..."
          />
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
            <button className="orch-btn" onClick={onClose}>Cancel</button>
            <button className="orch-btn primary" onClick={handleSave} disabled={!name.trim()}>Save</button>
          </div>
        </div>
      </div>
    </div>
  );
}
