import { useState } from 'react';
import type { Agent } from '@lofiaistudio/shared';

/**
 * The "grant to agent" picker.
 *
 * A dialog rather than a menu, because granting writes to *other* records: the panel adds the
 * skill's id to each chosen agent's `skillIds`, which is the real wiring the runner reads. An agent
 * that already has the skill is shown ticked and disabled, so the list says what is already true
 * rather than offering a no-op.
 */
export function SkillGrantDialog({
  skillName,
  skillId,
  agents,
  onCancel,
  onGrant,
}: {
  skillName: string;
  /** Present when one skill is being granted, so the list can say who already has it. */
  skillId?: string;
  agents: Agent[];
  onCancel: () => void;
  onGrant: (targets: Agent[]) => void;
}) {
  const [chosen, setChosen] = useState<string[]>([]);

  return (
    <div
      className="fixed inset-0 z-30 grid place-items-center bg-black/40 p-5"
      role="dialog"
      aria-label="Grant skill to agents"
    >
      <div className="w-[min(440px,94vw)] rounded-xl border border-[var(--border-c)] bg-[var(--bg-1)] p-5">
        <h3 className="m-0 text-[15px] font-bold">Grant {skillName}</h3>
        <p className="mt-1 mb-3 text-[12.5px] text-[var(--text-2)]">
          Adds the skill to each agent’s tool set. Agents already holding it are shown ticked.
        </p>

        <div className="max-h-[40vh] overflow-y-auto">
          {agents.length === 0 ? (
            <div className="py-4 text-[13px] text-[var(--text-2)]">No agents to grant it to yet.</div>
          ) : (
            agents.map((agent) => {
              // Only knowable for a single skill: with several selected, "already has it" would
              // be true for one and false for the next.
              const already = skillId ? (agent.skillIds ?? []).includes(skillId) : false;
              return (
                <label
                  key={agent.id}
                  className="flex cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 text-[13px] hover:bg-[var(--bg-3)]"
                >
                  <input
                    type="checkbox"
                    className="cursor-pointer accent-[var(--accent)]"
                    checked={chosen.includes(agent.id)}
                    onChange={(event) =>
                      setChosen((current) =>
                        event.target.checked ? [...current, agent.id] : current.filter((id) => id !== agent.id),
                      )
                    }
                  />
                  <span className="flex-1">{agent.name}</span>
                  {already && <span className="text-[11px] text-[var(--text-3)]">already has it</span>}
                </label>
              );
            })
          )}
        </div>

        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="h-8 cursor-pointer rounded-md border border-[var(--border-c)] bg-[var(--bg-1)] px-3 text-[13px] font-semibold"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={chosen.length === 0}
            onClick={() => onGrant(agents.filter((agent) => chosen.includes(agent.id)))}
            className="h-8 cursor-pointer rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
          >
            Grant to {chosen.length || ''}
          </button>
        </div>
      </div>
    </div>
  );
}
