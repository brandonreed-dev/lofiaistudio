import { useMemo } from 'react';
import type { Skill } from '@lofiaistudio/shared';
import { useCollection } from '@/lib/queries/collections';
import { skillAssociations, type AssociationSources } from '../skillHelpers';
import type { SkillAssociations } from '../types';

/**
 * What references each skill.
 *
 * A skill has no stored "used by" field to read — the old one was written as
 * `Math.max(usedBy, 1)` — so the panel reads the real wiring instead: the agents whose
 * `skillIds` include it, and the workflows whose graph has a `skill` node pointing at it. Both
 * collections are already cached by the panels that own them, so this adds reads rather than an
 * endpoint.
 */
export function useSkillAssociations(skills: Skill[]): Map<string, SkillAssociations> {
  const { data: agents = [] } = useCollection('agents');
  const { data: workflows = [] } = useCollection('workflows');

  const sources = useMemo<AssociationSources>(() => ({ agents, workflows }), [agents, workflows]);

  return useMemo(
    () => new Map(skills.map((skill) => [skill.id, skillAssociations(skill, sources)])),
    [skills, sources],
  );
}
