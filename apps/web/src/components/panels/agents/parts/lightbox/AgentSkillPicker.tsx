import { useMemo, useState } from 'react';
import type { Skill } from '@lofiaistudio/shared';
import { Input } from '@/components/ui/input';
import { skillGroups } from '../../agentEditorHelpers';

/**
 * The Skills section's picker.
 *
 * The shared drawer listed every installed skill in one flat column, which stops
 * working at about twenty skills. This groups them by the category they already
 * carry, adds a filter, and gives each group a select-all — so "give this agent the
 * email skills" is one click rather than six.
 *
 * The search box's state is local on purpose: it is not part of the draft and must
 * not make the form look dirty.
 */
export function AgentSkillPicker({
  skills,
  selectedIds,
  onToggle,
  onSetSkills,
}: {
  skills: Skill[];
  selectedIds: string[];
  onToggle: (id: string) => void;
  /** Grant or revoke a whole group at once. */
  onSetSkills: (ids: string[], selected: boolean) => void;
}) {
  const [query, setQuery] = useState('');

  const groups = useMemo(() => {
    const term = query.trim().toLowerCase();
    const matching = term
      ? skills.filter(
          (skill) =>
            (skill.name ?? '').toLowerCase().includes(term) || (skill.category ?? '').toLowerCase().includes(term),
        )
      : skills;
    return skillGroups(matching);
  }, [query, skills]);

  if (skills.length === 0) {
    return (
      <p className="rounded-md border border-dashed border-[var(--border-c)] p-3.5 text-center text-[12px] text-[var(--text-3)]">
        No skills installed. Skills give an agent something to do beyond answering.
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-2.5">
      <Input
        type="search"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder="Search skills"
        aria-label="Search skills"
      />
      {groups.length === 0 && <p className="text-[12px] text-[var(--text-3)]">No skill matches “{query.trim()}”.</p>}
      {groups.map((group) => {
        const ids = group.skills.map((skill) => skill.id);
        const selectedCount = ids.filter((id) => selectedIds.includes(id)).length;
        const allSelected = selectedCount === ids.length;
        return (
          <div key={group.category} className="rounded-md border border-[var(--border-c)] bg-[var(--bg-2)]">
            <div className="flex items-center gap-2 border-b border-[var(--border-c)] px-2.5 py-1.5">
              <strong className="text-[11px] font-bold uppercase tracking-[0.06em] text-[var(--text-2)]">
                {group.category}
              </strong>
              <span className="text-[11px] text-[var(--text-3)]">
                {selectedCount}/{ids.length}
              </span>
              <button
                type="button"
                onClick={() => onSetSkills(ids, !allSelected)}
                className="ml-auto cursor-pointer rounded border border-[var(--border-c)] bg-[var(--bg-3)] px-2 py-0.5 text-[11px] font-semibold text-[var(--text-1)] hover:bg-[var(--bg-4)]"
              >
                {allSelected ? 'Clear' : 'Select all'}
              </button>
            </div>
            <ul className="flex flex-col">
              {group.skills.map((skill) => (
                <li key={skill.id}>
                  <label className="flex cursor-pointer items-center gap-2.5 px-2.5 py-1.5 hover:bg-[var(--bg-3)]">
                    <input
                      type="checkbox"
                      className="shrink-0 accent-[var(--accent)]"
                      checked={selectedIds.includes(skill.id)}
                      onChange={() => onToggle(skill.id)}
                    />
                    <span className="min-w-0 flex-1 truncate text-[12.5px] text-[var(--text-0)]">
                      {skill.name || skill.id}
                    </span>
                    {skill.enabled === false && (
                      <span className="shrink-0 text-[10.5px] text-[var(--text-3)]">disabled</span>
                    )}
                  </label>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </div>
  );
}
