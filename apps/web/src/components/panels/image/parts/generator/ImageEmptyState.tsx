import { EXAMPLE_PROMPTS } from '../../imagePromptHelpers';

/**
 * The generator's empty state.
 *
 * The four cards are *starter ideas* (`EXAMPLE_PROMPTS`), not data: nothing here
 * claims an image was generated, saved or seen before. Clicking one fills the
 * prompt box so the user can edit it before rendering.
 */
export function ImageEmptyState({ onPick }: { onPick: (prompt: string) => void }) {
  return (
    <div className="mx-auto mt-[6vh] max-w-[640px] text-center">
      <h2 className="mb-1.5 text-[26px] font-bold tracking-[-0.015em]">What should we create?</h2>
      <p className="mb-5 text-[13.5px] text-[var(--text-2)]">
        Everything renders on this machine. Start with an idea, or pick one.
      </p>
      <div className="grid grid-cols-1 gap-2.5 text-left sm:grid-cols-2">
        {EXAMPLE_PROMPTS.map((example) => (
          <button
            key={example.title}
            type="button"
            onClick={() => onPick(example.prompt)}
            className="cursor-pointer rounded-xl border border-[var(--border-c)] bg-[var(--bg-1)] px-3.5 py-3 text-left transition-colors hover:border-[var(--accent)]"
          >
            <span className="block text-[13px] font-semibold text-[var(--text-0)]">{example.title}</span>
            <span className="text-[12.5px] text-[var(--text-2)]">{example.detail}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
