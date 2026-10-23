import { useCallback, useId, useMemo, useRef, useState } from 'react';
import type { Agent, Project, Skill, Workflow } from '@lofiaistudio/shared';
import {
  AGENT_EDITOR_SECTIONS,
  activeSectionId,
  draftSkillCategories,
  type AgentEditorSectionId,
} from '../../agentEditorHelpers';
import type { AgentEditorDraftState } from '../../hooks/useAgentEditorDraft';
import { useAgentEditorModels } from '../../hooks/useAgentEditorModels';
import { useAgentPromptImprove } from '../../hooks/useAgentPromptImprove';
import type { AgentAssociations } from '../../types';
import { AgentEditorNav } from './AgentEditorNav';
import { AgentEditorPreview } from './AgentEditorPreview';
import {
  BrainSection,
  IdentitySection,
  PermissionsSection,
  Section,
  SkillsSection,
  TriggersSection,
  VoiceSection,
} from './AgentEditorSections';

/**
 * The Configure tab: the six sections, the section nav and the live preview.
 *
 * Every control writes to the draft (never to the DOM), so the preview beside it shows
 * what saving would store rather than a second rendering of the same form. The fields
 * the old drawer got wrong are fixed where they are drawn: all six capabilities are
 * offered, and the project field suggests the real projects instead of a hard-coded
 * three.
 */
export function AgentConfigureTab({
  editor,
  agent,
  skills,
  workflows,
  projects,
  associations,
}: {
  editor: AgentEditorDraftState;
  agent?: Agent | undefined;
  skills: Skill[];
  workflows: Workflow[];
  projects: Project[];
  associations: AgentAssociations | undefined;
}) {
  const { draft, patch, setCapability, toggleSkill, toggleWorkflow, setSkills } = editor;
  const models = useAgentEditorModels();
  const { improving, canImprove, improve } = useAgentPromptImprove();
  const projectListId = useId();

  const scrollRef = useRef<HTMLDivElement>(null);
  const sectionRefs = useRef(new Map<string, HTMLElement>());
  const [activeId, setActiveId] = useState<string | null>(AGENT_EDITOR_SECTIONS[0]!.id);

  /**
   * The scroll-spy, from measured offsets rather than assumed ones: `scrollTop` is read
   * off the scrolling element and the sections are measured against it, so the rule in
   * `activeSectionId` stays a pure function.
   */
  const onScroll = useCallback(() => {
    const container = scrollRef.current;
    if (!container) return;
    const containerTop = container.getBoundingClientRect().top;
    const tops = AGENT_EDITOR_SECTIONS.map((section) => {
      const element = sectionRefs.current.get(section.id);
      return {
        id: section.id,
        top: element ? element.getBoundingClientRect().top - containerTop + container.scrollTop : 0,
      };
    });
    setActiveId(activeSectionId(tops, container.scrollTop));
  }, []);

  const jump = useCallback((id: AgentEditorSectionId) => {
    const container = scrollRef.current;
    const element = sectionRefs.current.get(id);
    if (!container || !element) return;
    container.scrollTop = element.offsetTop;
    setActiveId(id);
  }, []);

  const registerSection = useCallback((id: string) => {
    return (element: HTMLElement | null) => {
      if (element) sectionRefs.current.set(id, element);
      else sectionRefs.current.delete(id);
    };
  }, []);

  const projectOptions = useMemo(() => {
    const names = new Set<string>();
    for (const project of projects) if (project.name) names.add(project.name);
    if (draft.project.trim()) names.add(draft.project.trim());
    return [...names].sort((a, b) => a.localeCompare(b));
  }, [draft.project, projects]);

  const tools = draftSkillCategories(draft, skills);

  return (
    <div className="flex min-h-0 flex-1">
      <div className="max-[1100px]:hidden">
        <AgentEditorNav activeId={activeId} onJump={jump} />
      </div>

      <div
        ref={scrollRef}
        onScroll={onScroll}
        data-testid="agent-editor-form"
        className="min-w-0 flex-1 overflow-auto p-4"
      >
        <Section id="identity" title="Identity" register={registerSection('identity')}>
          <IdentitySection
            draft={draft}
            patch={patch}
            problem={editor.problem}
            projectListId={projectListId}
            projectOptions={projectOptions}
          />
        </Section>

        <Section id="brain" title="Brain" register={registerSection('brain')}>
          <BrainSection
            draft={draft}
            patch={patch}
            models={models}
            improving={improving}
            canImprove={canImprove}
            improve={improve}
          />
        </Section>

        <Section id="voice" title="Voice" register={registerSection('voice')}>
          <VoiceSection draft={draft} patch={patch} models={models} />
        </Section>

        <Section id="skills" title="Skills & workflows" register={registerSection('skills')}>
          <SkillsSection
            draft={draft}
            skills={skills}
            workflows={workflows}
            onToggleSkill={toggleSkill}
            onSetSkills={setSkills}
            onToggleWorkflow={toggleWorkflow}
          />
        </Section>

        <Section id="permissions" title="Permissions" register={registerSection('permissions')}>
          <PermissionsSection draft={draft} setCapability={setCapability} tools={tools} />
        </Section>

        <Section id="triggers" title="Triggers" register={registerSection('triggers')}>
          <TriggersSection associations={associations} />
        </Section>
      </div>

      <div className="flex max-[1100px]:hidden">
        <AgentEditorPreview draft={draft} agent={agent} skills={skills} workflows={workflows} />
      </div>
    </div>
  );
}
