import * as Dialog from '@radix-ui/react-dialog';
import { useState } from 'react';
import { Sparkles, X } from 'lucide-react';
import { ApiError } from '@/lib/api';
import { completeText } from '@/lib/services/textService';
import { useChatStore } from '@/stores/chatStore';
import { useModelStore } from '@/stores';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { Textarea } from '@/components/ui/input';

export interface AiAssistOption {
  id: string;
  label: string;
  /** The instruction sent to the model. */
  instruction: string;
}

export const DEFAULT_AI_ASSIST_OPTIONS: AiAssistOption[] = [
  {
    id: 'improve',
    label: 'Improve writing',
    instruction: 'Improve clarity, flow and grammar while keeping the meaning and the voice.',
  },
  { id: 'shorten', label: 'Shorten', instruction: 'Make it more concise without losing important information.' },
  { id: 'expand', label: 'Expand', instruction: 'Add useful detail and make it more complete.' },
  { id: 'professional', label: 'Professional', instruction: 'Rewrite in a professional, polished tone.' },
  { id: 'friendly', label: 'Friendly', instruction: 'Rewrite in a warm, friendly tone.' },
  { id: 'summarize', label: 'Summarize', instruction: 'Summarize the key points in a short paragraph.' },
];

/**
 * The shared "AI Assist" action for a free-text field.
 *
 * It is deliberately a modal rather than a prompt box: the options are the point. The model and
 * sampling come from the same shared text selection the Chat, Inbox, Calendar and Code panels use
 * (`modelStore` + `chatStore.parameters`), so changing the pill in Chat changes what this calls.
 * The response replaces the field only when the caller accepts it through `onChange`; `onApply`
 * lets a panel persist immediately (the Tasks drawer saves on blur, for example).
 */
export function AiAssist({
  value,
  onChange,
  context,
  options = DEFAULT_AI_ASSIST_OPTIONS,
  onApply,
  label = 'AI Assist',
  className,
}: {
  value: string;
  onChange: (text: string) => void;
  /** What the text is for, e.g. "a calendar event description". */
  context: string;
  options?: AiAssistOption[];
  onApply?: (text: string) => void;
  label?: string;
  className?: string;
}) {
  const modelId = useModelStore((state) => state.selectedModel.text);
  const provider = useModelStore((state) => state.selectedProvider.text);
  const params = useChatStore((state) => state.parameters);
  const pushToast = useOrchestrationStore((state) => state.pushToast);
  const [open, setOpen] = useState(false);
  const [instruction, setInstruction] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const generate = async (chosen: string) => {
    if (!chosen.trim() || busy) return;
    if (!modelId) {
      setError('Choose a text model first — the model pill is in Chat → Parameters.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const prompt = [
        `You are helping with ${context}.`,
        'Current text:',
        '"""',
        value.trim() || '(empty)',
        '"""',
        `Task: ${chosen}`,
        'Return only the revised text, with no preamble, labels or surrounding quotes.',
      ].join('\n');
      const reply = await completeText({ modelId, prompt, params, provider });
      const text = reply.trim();
      if (!text) {
        setError('The model returned nothing usable.');
        return;
      }
      onChange(text);
      onApply?.(text);
      setOpen(false);
      setInstruction('');
      pushToast('AI draft applied');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'The request failed — is the text runtime running?');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setError(null);
          setOpen(true);
        }}
        className={
          className ??
          'inline-flex h-7 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2.5 text-xs font-semibold text-[var(--text-0)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]'
        }
      >
        <Sparkles size={12} /> {label}
      </button>

      {open && (
        <Dialog.Root open onOpenChange={(next) => !next && setOpen(false)}>
          <Dialog.Portal>
            <Dialog.Overlay className="fixed inset-0 z-[95] bg-black/55" />
            <Dialog.Content className="fixed left-1/2 top-1/2 z-[96] w-[min(520px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 rounded-[12px] border border-[var(--border-c)] bg-[var(--bg-1)] p-5 shadow-[var(--shadow-lg)]">
              <div className="mb-3 flex items-start justify-between gap-3">
                <div>
                  <Dialog.Title className="flex items-center gap-2 text-[15px] font-semibold">
                    <Sparkles size={14} className="text-[var(--accent)]" /> AI Assistant
                  </Dialog.Title>
                  <Dialog.Description className="mt-0.5 text-xs text-[var(--text-2)]">
                    Uses the text model selected in Chat → Parameters.
                  </Dialog.Description>
                </div>
                <Dialog.Close asChild>
                  <button
                    type="button"
                    aria-label="Close AI assistant"
                    className="grid h-7 w-7 cursor-pointer place-items-center rounded-md text-[var(--text-2)] hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]"
                  >
                    <X size={14} />
                  </button>
                </Dialog.Close>
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                {options.map((option) => (
                  <button
                    key={option.id}
                    type="button"
                    disabled={busy}
                    onClick={() => void generate(option.instruction)}
                    className="cursor-pointer rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-3 py-2 text-left text-[12.5px] font-semibold text-[var(--text-0)] transition-colors hover:border-[var(--accent)] hover:bg-[var(--bg-3)] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {option.label}
                  </button>
                ))}
              </div>

              <label className="mt-3 flex flex-col gap-1.5">
                <span className="text-xs font-semibold text-[var(--text-1)]">Or describe what you want</span>
                <Textarea
                  rows={3}
                  value={instruction}
                  onChange={(event) => setInstruction(event.target.value)}
                  placeholder="e.g. Turn these notes into a concise agenda"
                  className="resize-y"
                />
              </label>

              {error && (
                <p
                  className="mt-2 rounded-md border border-[var(--red)]/30 bg-[var(--red)]/10 px-2.5 py-2 text-xs text-[var(--red)]"
                  role="alert"
                >
                  {error}
                </p>
              )}

              <div className="mt-3 flex justify-end gap-2">
                <Dialog.Close asChild>
                  <button
                    type="button"
                    className="inline-flex h-8 cursor-pointer items-center rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-3 text-[13px] font-semibold"
                  >
                    Cancel
                  </button>
                </Dialog.Close>
                <button
                  type="button"
                  disabled={busy || !instruction.trim()}
                  onClick={() => void generate(instruction)}
                  className="inline-flex h-8 cursor-pointer items-center rounded-md bg-[var(--accent)] px-3 text-[13px] font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {busy ? 'Generating…' : 'Generate'}
                </button>
              </div>
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
      )}
    </>
  );
}
