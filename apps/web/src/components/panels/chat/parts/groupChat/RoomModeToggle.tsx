import { useId } from 'react';
import { defined } from '@lofiaistudio/shared';
import type { GroupChatMode } from '@lofiaistudio/shared';
import { Field } from '@/components/ui/field';

export const GROUP_CHAT_MODE_LABELS: Record<GroupChatMode, string> = {
  'round-robin': 'Round Robin',
  'judge-jury': 'Judge & Jury',
};

/** Segmented control for choosing how the room decides who speaks next. */
export function RoomModeToggle({ mode, onChange }: { mode: GroupChatMode; onChange: (mode: GroupChatMode) => void }) {
  // A segmented control is a group of buttons rather than one form control, so the visible
  // heading names the group instead of being a `<label>` for a single field.
  const labelId = useId();
  return (
    <div role="group" aria-labelledby={labelId}>
      <span id={labelId} className="mb-1.5 block text-xs font-semibold text-[var(--text-1)]">
        Conversation Mode
      </span>
      <div className="flex gap-1.5">
        {(['round-robin', 'judge-jury'] as GroupChatMode[]).map((value) => (
          <button
            key={value}
            type="button"
            className={
              mode === value
                ? 'inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff]'
                : 'inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-3 text-[13px] font-semibold text-[var(--text-0)] transition-colors'
            }
            onClick={() => onChange(value)}
          >
            {GROUP_CHAT_MODE_LABELS[value]}
          </button>
        ))}
      </div>
      <div className="mt-1 text-[11px] text-[var(--text-3)]">
        {mode === 'round-robin'
          ? 'Every agent in the room speaks each round, in order.'
          : 'A Judge orchestrates the jury: it plans, delegates, reviews and decides when to stop.'}
      </div>
    </div>
  );
}

/** Labelled range input used for the Judge & Jury budgets. */
export function LimitSlider({
  label,
  min,
  max,
  value,
  onChange,
  hint,
}: {
  label: string;
  min: number;
  max: number;
  value: number;
  onChange: (value: number) => void;
  hint?: string;
}) {
  // The slider is a raw <input>, so it cannot pick its id up from `Field`'s
  // context the way the Input/Select primitives do -- pass it explicitly.
  const id = useId();
  return (
    <Field label={label} {...defined('hint', hint)} htmlFor={id}>
      <div className="flex items-center gap-2.5">
        <input
          id={id}
          type="range"
          min={min}
          max={max}
          step={1}
          value={value}
          onChange={(e) => onChange(parseInt(e.target.value, 10))}
        />
        <span className="min-w-[24px] text-center text-sm font-bold text-[var(--accent)]">{value}</span>
      </div>
    </Field>
  );
}
