import { craftAppDefinition, type Agent, type Skill, type Workflow } from '@lofiaistudio/shared';
import {
  draftPreviewAgent,
  draftSkillCategories,
  grantedCapabilityLabels,
  namedSelection,
  type AgentDraft,
} from '../../agentEditorHelpers';
import { AgentAvatar } from '../shared/AgentAvatar';
import { AgentStatusBadge } from '../shared/AgentStatusBadge';

/**
 * The editor's "Live preview" column.
 *
 * It renders the *draft*, not the saved row, which is the whole point: a greeting or
 * a role is easier to judge when it is shown the way the user will meet it. Every
 * value comes from the draft through the same helpers the form writes with, so the
 * preview cannot drift from what saving will store.
 */
export function AgentEditorPreview({
  draft,
  agent,
  skills,
  workflows,
}: {
  draft: AgentDraft;
  agent?: Agent | undefined;
  skills: Skill[];
  workflows: Workflow[];
}) {
  const preview = draftPreviewAgent(draft, agent);
  const skillNames = namedSelection(draft.skillIds, skills);
  const workflowNames = namedSelection(draft.workflowIds, workflows);
  const tools = draftSkillCategories(draft, skills);
  const grants = grantedCapabilityLabels(draft);
  const integrationCount =
    (draft.craftAppIdsUnset ? 0 : draft.craftAppIds.length) + (draft.mcpServerIdsUnset ? 0 : draft.mcpServerIds.length);

  return (
    <aside
      aria-label="Live preview"
      className="flex w-[270px] shrink-0 flex-col gap-3 border-l border-[var(--border-c)] p-3.5"
    >
      <h3 className="text-[11px] font-bold uppercase tracking-[0.06em] text-[var(--text-3)]">Live preview</h3>

      <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-2)] p-3">
        <div className="flex items-center gap-2.5">
          <AgentAvatar agent={preview} size={40} />
          <div className="min-w-0 flex-1">
            <strong className="block truncate text-[14px]">{preview.name}</strong>
            <span className="block truncate text-[11.5px] text-[var(--text-3)]">{preview.role || 'No role set'}</span>
          </div>
        </div>
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
          <AgentStatusBadge status={preview.status} />
          <Chip>{preview.project}</Chip>
        </div>
      </div>

      <PreviewGroup title="Greeting">
        <p className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[12.5px] text-[var(--text-1)]">
          {draft.greeting.trim() || 'No greeting set.'}
        </p>
      </PreviewGroup>

      <PreviewGroup title="Model">
        <p className="truncate text-[12.5px] text-[var(--text-0)]" title={draft.model}>
          {draft.model || 'Not set'}
        </p>
        <p className="text-[11px] text-[var(--text-3)]">
          Voice: {draft.ttsModel || 'none'} · Ears: {draft.sttModel || 'none'}
        </p>
      </PreviewGroup>

      <PreviewGroup title={`Skills${skillNames.length ? ` · ${skillNames.length}` : ''}`}>
        {skillNames.length === 0 ? (
          <p className="text-[12px] text-[var(--text-3)]">No skills — it can only answer.</p>
        ) : (
          <div className="flex flex-wrap gap-1">
            {skillNames.map((name) => (
              <Chip key={name}>{name}</Chip>
            ))}
          </div>
        )}
      </PreviewGroup>

      <PreviewGroup title={`Workflows${workflowNames.length ? ` · ${workflowNames.length}` : ''}`}>
        {workflowNames.length === 0 ? (
          <p className="text-[12px] text-[var(--text-3)]">No workflows attached.</p>
        ) : (
          <div className="flex flex-wrap gap-1">
            {workflowNames.map((name) => (
              <Chip key={name}>{name}</Chip>
            ))}
          </div>
        )}
      </PreviewGroup>

      <PreviewGroup title={`Integrations${integrationCount ? ` · ${integrationCount}` : ''}`}>
        {draft.craftAppIdsUnset ? (
          <p className="text-[12px] text-[var(--text-3)]">All connected ArtCraft apps (legacy default).</p>
        ) : draft.craftAppIds.length === 0 ? (
          <p className="text-[12px] text-[var(--text-3)]">No ArtCraft apps granted.</p>
        ) : (
          <div className="flex flex-wrap gap-1">
            {draft.craftAppIds.map((id) => (
              <Chip key={id}>{craftAppDefinition(id)?.name ?? id}</Chip>
            ))}
          </div>
        )}
        {draft.mcpServerIdsUnset ? (
          <p className="mt-1 text-[12px] text-[var(--text-3)]">All enabled MCP servers (legacy default).</p>
        ) : draft.mcpServerIds.length === 0 ? (
          <p className="mt-1 text-[12px] text-[var(--text-3)]">No MCP servers granted.</p>
        ) : (
          <div className="mt-1 flex flex-wrap gap-1">
            <Chip>
              {draft.mcpServerIds.length} MCP server{draft.mcpServerIds.length === 1 ? '' : 's'}
            </Chip>
          </div>
        )}
      </PreviewGroup>

      <PreviewGroup title="Studio tools">
        {tools.length === 0 ? (
          <p className="text-[12px] text-[var(--text-3)]">
            No tools: the runner builds them from the categories of the skills above.
          </p>
        ) : (
          <p className="text-[12.5px] text-[var(--text-0)]">{tools.join(', ')}</p>
        )}
      </PreviewGroup>

      <PreviewGroup title="Permissions">
        {grants.length === 0 ? (
          <p className="text-[12px] text-[var(--text-3)]">Read-only.</p>
        ) : (
          <ul className="flex flex-col gap-0.5 text-[12px] text-[var(--text-1)]">
            {grants.map((grant) => (
              <li key={grant}>{grant}</li>
            ))}
          </ul>
        )}
      </PreviewGroup>
    </aside>
  );
}

function PreviewGroup({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <h4 className="text-[10.5px] font-bold uppercase tracking-[0.06em] text-[var(--text-3)]">{title}</h4>
      {children}
    </div>
  );
}

function Chip({ children }: { children: React.ReactNode }) {
  return (
    <span className="max-w-full truncate rounded-xl border border-[var(--border-c)] bg-[var(--bg-3)] px-2 py-0.5 text-[11px] font-semibold text-[var(--text-1)]">
      {children}
    </span>
  );
}
