import { useState } from 'react';

const EMOJI_REACTIONS = ['👍', '❤️', '😄', '🎉', '👀', '💡'];

/** Emoji reaction pill bar with an inline picker. */
export function ReactionBar({
  reactions,
  onReact,
  messageId,
}: {
  reactions?: Record<string, string[]>;
  onReact?: (messageId: string, emoji: string) => void;
  messageId: string;
}) {
  const [showPicker, setShowPicker] = useState(false);

  if (!onReact) return null;

  return (
    <div className="mt-1 flex flex-wrap items-center gap-0.5">
      {reactions &&
        Object.entries(reactions).map(([emoji, users]) => (
          <button
            key={emoji}
            onClick={() => onReact(messageId, emoji)}
            className={`inline-flex cursor-pointer items-center gap-0.5 rounded-lg border px-1.5 py-px text-[11px] leading-4 ${
              users.includes('self')
                ? 'border-transparent bg-primary text-primary-foreground'
                : 'border-[var(--border-c)] bg-transparent text-[var(--text-1)]'
            }`}
          >
            <span>{emoji}</span>
            <span className="text-[10px]">{users.length}</span>
          </button>
        ))}
      <button
        onClick={() => setShowPicker(!showPicker)}
        className="inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded-lg border border-[var(--border-c)] bg-transparent text-xs leading-none text-[var(--text-3)]"
      >
        +
      </button>
      {showPicker && (
        <div className="ml-1 flex gap-0.5">
          {EMOJI_REACTIONS.map((emoji) => (
            <button
              key={emoji}
              onClick={() => {
                onReact(messageId, emoji);
                setShowPicker(false);
              }}
              className="flex h-[22px] w-[22px] cursor-pointer items-center justify-center rounded-md bg-secondary text-[13px]"
            >
              {emoji}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
