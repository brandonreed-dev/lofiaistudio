import { Send, Sparkles } from 'lucide-react';
import { useState } from 'react';
import { useCodeStore } from '@/stores/codeStore';
import { ModelParamsChip } from '@/components/panels/shared/params/ModelParamsChip';
import { CODE_QUICK_ACTIONS } from '../../codePromptHelpers';
import { useCodeAssistant } from '../../hooks/useCodeAssistant';
import type { CodeAssistantMessage } from '../../types';

/** One turn. A reply that can be applied offers the button; an error is tinted red. */
function Message({ message, onApply }: { message: CodeAssistantMessage; onApply: (m: CodeAssistantMessage) => void }) {
  const isUser = message.role === 'user';
  return (
    <div className={`mb-3 text-[13px] ${isUser ? 'ml-8 rounded-xl bg-[var(--accent-glow)] px-3 py-2' : ''}`}>
      {!isUser && (
        <div className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold text-[var(--text-3)]">
          <Sparkles size={11} />
          Local assistant
          {message.fileName && <span className="font-normal">· {message.fileName}</span>}
        </div>
      )}
      <div
        className={`whitespace-pre-wrap break-words ${message.error ? 'text-[var(--red)]' : 'text-[var(--text-1)]'}`}
      >
        {message.text}
      </div>
      {message.apply && (
        <button
          type="button"
          className="mt-2 inline-flex h-7 cursor-pointer items-center rounded-md border border-[var(--accent)] bg-[var(--accent)] px-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#8c6cff]"
          onClick={() => onApply(message)}
        >
          {message.apply === 'replace' ? 'Replace the file' : 'Add as header'}
        </button>
      )}
    </div>
  );
}

/**
 * The Assistant tab.
 *
 * A real conversation with the local text model about the open file (see
 * `useCodeAssistant`). The conversation lives in the store, so switching to Outline and
 * back does not wipe it, and the footer's model pill is the shared `ModelParamsChip` —
 * the same control the Chat, Inbox and Calendar panels render, so the model chosen here
 * is the model those panels use.
 */
export function CodeAssistantPanel({ onOpenParams }: { onOpenParams: () => void }) {
  const messages = useCodeStore((s) => s.assistantMessages);
  const clearMessages = useCodeStore((s) => s.clearAssistantMessages);
  const bufferName = useCodeStore((s) => s.buffers.find((b) => b.id === s.activeBufferId)?.name ?? null);
  const { asking, canAsk, ask, apply } = useCodeAssistant();
  const [draft, setDraft] = useState('');

  const submit = () => {
    const question = draft.trim();
    if (!question) return;
    setDraft('');
    void ask(question);
  };

  return (
    <>
      <div className="min-h-0 flex-1 overflow-auto px-3.5 py-3">
        {messages.length === 0 && (
          <div className="mb-3 text-[13px]">
            <b>Ask about this file.</b>
            <div className="mt-1 text-xs text-[var(--text-3)]">
              {bufferName ? `Reading ${bufferName}.` : 'Open a file to give the assistant context.'} Nothing leaves this
              machine.
            </div>
          </div>
        )}
        {messages.map((message) => (
          <Message key={message.id} message={message} onApply={(m) => m.apply && apply(m.text, m.apply)} />
        ))}
        {asking && <div className="text-xs text-[var(--text-3)]">Thinking locally…</div>}
        {messages.length > 0 && (
          <button
            type="button"
            className="cursor-pointer text-[11px] text-[var(--text-3)] underline-offset-2 hover:underline"
            onClick={clearMessages}
          >
            Clear conversation
          </button>
        )}
      </div>

      <div className="flex flex-wrap gap-1.5 border-t border-[var(--border)] px-3 py-2">
        {CODE_QUICK_ACTIONS.map((action) => (
          <button
            key={action.id}
            type="button"
            className="cursor-pointer rounded-full border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-0.5 text-[11.5px] text-[var(--text-2)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-50"
            disabled={asking}
            onClick={() => void ask(action.instruction, action.id)}
          >
            {action.label}
          </button>
        ))}
      </div>

      <div className="flex items-center gap-1.5 border-t border-[var(--border)] px-3 py-2">
        <input
          className="min-w-0 flex-1 rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-1.5 text-[12.5px] text-[var(--text-0)] outline-none placeholder:text-[var(--text-3)]"
          placeholder={bufferName ? 'Ask about this file…' : 'Open a file first…'}
          aria-label="Ask the assistant"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') submit();
          }}
        />
        <button
          type="button"
          className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md border border-[var(--accent)] bg-[var(--accent)] text-white transition-colors hover:bg-[#8c6cff] disabled:cursor-not-allowed disabled:opacity-50"
          onClick={submit}
          disabled={!draft.trim() || asking}
          aria-label="Send"
          title={canAsk ? 'Send' : 'No text model selected'}
        >
          <Send size={12} />
        </button>
      </div>

      <div className="border-t border-[var(--border)] px-3 py-2">
        <ModelParamsChip onOpen={onOpenParams} />
      </div>
    </>
  );
}
