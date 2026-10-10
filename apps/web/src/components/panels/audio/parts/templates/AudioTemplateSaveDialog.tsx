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
    saveConfig(name.trim(), mode, params, selectedSttModel, selectedTtsModel, text, description.trim() || undefined);
    setName('');
    setDescription('');
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
      <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors w-[360px]">
        <div className="flex items-center justify-between gap-2.5 border-b border-[var(--border-c)] px-4 py-3.5">
          <div className="flex items-center gap-2 text-sm font-semibold [&_svg]:text-[var(--text-2)]">
            Save Template
          </div>
        </div>
        <div className="flex flex-col gap-3 p-4">
          <input
            className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Template name..."
            autoFocus
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleSave();
            }}
          />
          <textarea
            className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Optional description..."
          />
          <div className="flex justify-end gap-2">
            <button
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-3 text-[13px] font-semibold text-[var(--text-0)] transition-colors"
              onClick={onClose}
            >
              Cancel
            </button>
            <button
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff]"
              onClick={handleSave}
              disabled={!name.trim()}
            >
              Save
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
