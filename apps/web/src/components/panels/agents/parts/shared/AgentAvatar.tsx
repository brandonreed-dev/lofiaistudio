import type { Agent } from '@lofiaistudio/shared';
import { getStudioOrigin } from '@/lib/studioOrigin';
import { studioMediaProps } from '@/lib/studioUrl';

/**
 * The agent's avatar: the uploaded image when there is one, otherwise its initial on
 * its own colour gradient, with a status dot.
 *
 * Shared by the card, the list row and the details drawer, so a change to the status
 * dot cannot make one of them disagree with the other two.
 */
export function AgentAvatar({ agent, size }: { agent: Agent; size: number }) {
  const dot =
    agent.status === 'idle'
      ? 'var(--text-3)'
      : agent.status === 'busy'
        ? 'var(--amber)'
        : agent.status === 'disabled'
          ? 'var(--red)'
          : 'var(--green)';
  const style = { width: size, height: size, fontSize: Math.round(size * 0.4) };
  const origin = getStudioOrigin();

  if (agent.avatarImageUrl) {
    return (
      <span className="relative shrink-0" style={style}>
        <img
          {...studioMediaProps(origin, agent.avatarImageUrl)}
          alt=""
          className="h-full w-full rounded-xl object-cover"
        />
        <span
          aria-hidden="true"
          className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-[var(--bg-1)]"
          style={{ background: dot }}
        />
      </span>
    );
  }

  return (
    <span
      aria-hidden="true"
      className="relative grid shrink-0 place-items-center rounded-xl font-bold text-white"
      style={{ ...style, background: `linear-gradient(135deg, ${agent.colorA}, ${agent.colorB})` }}
    >
      {/* `?? '?'`: a nameless row still renders an avatar instead of throwing. */}
      {agent.avatar || agent.name?.slice(0, 1).toUpperCase() || '?'}
      <span
        className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-[var(--bg-1)]"
        style={{ background: dot }}
      />
    </span>
  );
}
