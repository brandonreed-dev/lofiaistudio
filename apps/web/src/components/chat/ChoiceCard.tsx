import { ListChecks } from 'lucide-react';

/** The buttons behind a model's `choices` block. Choosing one sends it as the next user turn. */
export function ChoiceCard({ choices, onChoose }: { choices: string[]; onChoose?: (choice: string) => void }) {
  if (choices.length === 0 || !onChoose) return null;

  return (
    <div className="mt-2 rounded-lg border border-[var(--accent)]/35 bg-[var(--accent)]/8 p-2.5">
      <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold text-[var(--accent)]">
        <ListChecks size={12} />
        Choose one
      </div>
      <div className="flex flex-wrap gap-1.5">
        {choices.map((choice) => (
          <button
            key={choice}
            type="button"
            onClick={() => onChoose(choice)}
            className="cursor-pointer rounded-md border border-[var(--border-c)] bg-[var(--bg-1)] px-2.5 py-1 text-left text-xs font-semibold text-[var(--text-1)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
          >
            {choice}
          </button>
        ))}
      </div>
    </div>
  );
}
