import { Settings } from 'lucide-react';
import { useModelStore } from '@/stores';

/**
 * The model pill: shows the model the panel will run on and opens the model +
 * parameters drawer.
 *
 * This is the chat panel's original chip, extracted so Chat, Inbox and Calendar
 * behave identically — clicking it anywhere opens the same controls over the
 * same shared text selection, which is what the server actually runs.
 */
export function ModelParamsChip({ onOpen, className }: { onOpen: () => void; className?: string }) {
  const model = useModelStore((state) => state.selectedModel.text);
  const provider = useModelStore((state) => state.selectedProvider.text);
  const label = model ? `${model}${provider ? ` · ${provider}` : ''}` : 'No model';

  return (
    <button
      type="button"
      onClick={onOpen}
      title="Model and parameters"
      aria-label={`Model and parameters — ${model || 'no model selected'}`}
      className={`inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full bg-[var(--accent)]/15 px-2.5 py-1 text-xs font-semibold text-[var(--accent)] transition-colors hover:bg-[var(--accent)]/25 ${className ?? ''}`}
    >
      <span className="h-[7px] w-[7px] rounded-full bg-green-500" />
      {label}
      <Settings size={12} />
    </button>
  );
}
