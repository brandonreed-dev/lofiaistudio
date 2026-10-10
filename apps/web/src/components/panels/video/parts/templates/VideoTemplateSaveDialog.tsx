import { useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { useVideoStore, videoModeFor } from '@/stores/videoStore';
import { useModelStore } from '@/stores';

interface VideoTemplateSaveDialogProps {
  open: boolean;
  onClose: () => void;
}

/**
 * Save-current-parameters dialog. Captures the active prompt, negative prompt,
 * parameters, model, and flow (derived from the reference image) into a named
 * template (with an optional description) via `videoStore.saveConfig`. The
 * reference image itself is intentionally not persisted.
 */
export function VideoTemplateSaveDialog({ open, onClose }: VideoTemplateSaveDialogProps) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const saveConfig = useVideoStore((s) => s.saveConfig);
  const prompt = useVideoStore((s) => s.prompt);
  const negativePrompt = useVideoStore((s) => s.negativePrompt);
  const params = useVideoStore((s) => s.params);
  const referenceImage = useVideoStore((s) => s.referenceImage);
  const selectedVideoModel = useModelStore((s) => s.selectedModel.video);

  if (!open) return null;

  const handleSave = () => {
    if (!name.trim()) return;
    saveConfig(
      name.trim(),
      prompt,
      negativePrompt || undefined,
      params,
      selectedVideoModel ?? '',
      videoModeFor(referenceImage),
      description.trim() || undefined,
    );
    setName('');
    setDescription('');
    onClose();
  };

  return (
    <Dialog.Root
      open
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[360px] -translate-x-1/2 -translate-y-1/2 rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors">
          <div className="flex items-center justify-between gap-2.5 border-b border-[var(--border-c)] px-4 py-3.5">
            <Dialog.Title className="flex items-center gap-2 text-sm font-semibold [&_svg]:text-[var(--text-2)]">
              Save Template
            </Dialog.Title>
            <Dialog.Description className="sr-only">Name the template and optionally describe it.</Dialog.Description>
          </div>
          <div className="flex flex-col gap-3 p-4">
            <input
              className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
              type="text"
              aria-label="Template name"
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
              aria-label="Template description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Optional description..."
            />
            <div className="flex justify-end gap-2">
              <Dialog.Close asChild>
                <button className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-3 text-[13px] font-semibold text-[var(--text-0)] transition-colors">
                  Cancel
                </button>
              </Dialog.Close>
              <button
                className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff]"
                onClick={handleSave}
                disabled={!name.trim()}
              >
                Save
              </button>
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
