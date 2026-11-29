import { SUGGESTED_PROMPTS } from '../chatPromptHelpers';

/**
 * The chat's empty state.
 *
 * The four cards are starter prompts, not data: clicking one fills the
 * composer so the user can edit it before sending. Mirrors the image panel's
 * empty state, which uses the same card layout for its starter ideas.
 */
export function ChatEmptyState({ onPick }: { onPick: (prompt: string) => void }) {
  return (
    <div className="mx-auto mt-[6vh] max-w-[640px] text-center">
      <h2 className="mb-1.5 text-[26px] font-bold tracking-[-0.015em] text-[var(--text-0)]">What are we working on?</h2>
      <p className="mb-5 text-[13.5px] text-[var(--text-2)]">Everything stays on this machine.</p>
      <div className="mb-2 text-left text-[11px] font-bold uppercase tracking-[0.05em] text-[var(--text-3)]">
        Suggested prompts
      </div>
      <div className="grid grid-cols-1 gap-2.5 text-left sm:grid-cols-2">
        {SUGGESTED_PROMPTS.map((prompt) => (
          <button
            key={prompt.title}
            type="button"
            data-testid="suggested-prompt"
            onClick={() => onPick(prompt.prompt)}
            className="cursor-pointer rounded-xl border border-[var(--border-c)] bg-[var(--bg-1)] px-3.5 py-3 text-left transition-colors hover:border-[var(--accent)]"
          >
            <span className="block text-[13px] font-semibold text-[var(--text-0)]">{prompt.title}</span>
            <span className="text-[12.5px] text-[var(--text-2)]">{prompt.detail}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
