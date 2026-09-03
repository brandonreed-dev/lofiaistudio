import { useState } from 'react';

const EMOJI_REACTIONS = ['👍', '❤️', '😄', '🎉', '👀', '💡'];

/** Emoji reaction pill bar with an inline picker. */
export function ReactionBar({ reactions, onReact, messageId }: {
  reactions?: Record<string, string[]>;
  onReact?: (messageId: string, emoji: string) => void;
  messageId: string;
}) {
  const [showPicker, setShowPicker] = useState(false);

  if (!onReact) return null;

  return (
    <div style={{ display: 'flex', gap: 2, marginTop: 4, alignItems: 'center', flexWrap: 'wrap' }}>
      {reactions && Object.entries(reactions).map(([emoji, users]) => (
        <button
          key={emoji}
          onClick={() => onReact(messageId, emoji)}
          style={{
            display: 'inline-flex', alignItems: 'center', gap: 2,
            padding: '1px 5px', borderRadius: 8, border: '1px solid var(--border-c)',
            background: users.includes('self') ? 'var(--accent)' : 'transparent',
            color: 'var(--text-1)', cursor: 'pointer', fontSize: 11, lineHeight: '16px',
          }}
        >
          <span>{emoji}</span>
          <span style={{ fontSize: 10 }}>{users.length}</span>
        </button>
      ))}
      <button
        onClick={() => setShowPicker(!showPicker)}
        style={{
          display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
          width: 20, height: 20, borderRadius: 8, border: '1px solid var(--border-c)',
          background: 'transparent', cursor: 'pointer', color: 'var(--text-3)',
          fontSize: 12, lineHeight: 1,
        }}
      >
        +
      </button>
      {showPicker && (
        <div style={{ display: 'flex', gap: 2, marginLeft: 4 }}>
          {EMOJI_REACTIONS.map(emoji => (
            <button
              key={emoji}
              onClick={() => { onReact(messageId, emoji); setShowPicker(false); }}
              style={{
                width: 22, height: 22, borderRadius: 6, border: 'none',
                background: 'var(--bg-3)', cursor: 'pointer', fontSize: 13,
                display: 'flex', alignItems: 'center', justifyContent: 'center',
              }}
            >
              {emoji}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
