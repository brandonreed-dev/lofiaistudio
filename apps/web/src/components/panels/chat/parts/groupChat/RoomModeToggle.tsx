import type { GroupChatMode } from '@lofiaistudio/shared';

export const GROUP_CHAT_MODE_LABELS: Record<GroupChatMode, string> = {
  'round-robin': 'Round Robin',
  'judge-jury': 'Judge & Jury',
};

/** Segmented control for choosing how the room decides who speaks next. */
export function RoomModeToggle({
  mode,
  onChange,
}: {
  mode: GroupChatMode;
  onChange: (mode: GroupChatMode) => void;
}) {
  return (
    <div>
      <label style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-1)', marginBottom: 6, display: 'block' }}>
        Conversation Mode
      </label>
      <div style={{ display: 'flex', gap: 6 }}>
        {(['round-robin', 'judge-jury'] as GroupChatMode[]).map((value) => (
          <button
            key={value}
            type="button"
            className={`orch-btn${mode === value ? ' primary' : ''}`}
            style={{ flex: 1 }}
            onClick={() => onChange(value)}
          >
            {GROUP_CHAT_MODE_LABELS[value]}
          </button>
        ))}
      </div>
      <div style={{ fontSize: 11, color: 'var(--text-3)', marginTop: 4 }}>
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
  return (
    <div>
      <label style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-1)', display: 'block', marginBottom: 6 }}>
        {label}
      </label>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
        <input
          type="range"
          min={min}
          max={max}
          step={1}
          value={value}
          onChange={(e) => onChange(parseInt(e.target.value, 10))}
          style={{ flex: 1 }}
        />
        <span style={{ fontSize: 14, fontWeight: 700, color: 'var(--accent)', minWidth: 24, textAlign: 'center' }}>
          {value}
        </span>
      </div>
      {hint && <div style={{ fontSize: 11, color: 'var(--text-3)', marginTop: 4 }}>{hint}</div>}
    </div>
  );
}
