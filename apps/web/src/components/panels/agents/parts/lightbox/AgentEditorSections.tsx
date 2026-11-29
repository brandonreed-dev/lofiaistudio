import { useState } from 'react';
import type { Agent, CraftAppState, Project, Skill, Workflow } from '@lofiaistudio/shared';
import { INTERNAL_PROJECT_ID, craftAppDefinition, resolveProjectId } from '@lofiaistudio/shared';
import { Bot, Plug, Sparkles } from 'lucide-react';
import { Field } from '@/components/ui/field';
import { Input, Select, Textarea } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { getStudioOrigin } from '@/lib/studioOrigin';
import { studioMediaProps } from '@/lib/studioUrl';
import { cn } from '@/lib/utils';
import { AGENT_COLOR_PAIRS } from '../../agentCatalog';
import {
  AGENT_CAPABILITY_META,
  DEFAULT_AGENT_PROJECT,
  toggleId,
  type AgentDraft,
  type AgentEditorSectionId,
} from '../../agentEditorHelpers';
import { useConnectCraftApp, useCraftApps } from '@/lib/queries/craft';
import { useCollection } from '@/lib/queries/collections';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import type { AgentEditorModels } from '../../hooks/useAgentEditorModels';
import type { AgentAssociations } from '../../types';
import { AgentSkillPicker } from './AgentSkillPicker';
import { AgentAvatarPicker } from '../editor/AgentAvatarPicker';
import { McpServersSection } from './AgentMcpServersSection';

/**
 * The Configure tab's six sections.
 *
 * Split out of the tab so the tab stays the shell — nav, scroll-spy, preview — and each
 * section stays readable on its own. Every section is presentational: it renders the
 * draft it is handed and reports edits back, so there is exactly one writable copy of
 * the form.
 *
 * Two sections are deliberately **read-only**, and say so rather than showing an inert
 * control: an agent has no stored trigger or tool fields, so "Triggers" reports the real
 * wiring (schedules, channels, cards, references) and "Studio tools" reports the tool set
 * the runner derives from the selected skills' categories.
 */

type Patch = (partial: Partial<AgentDraft>) => void;

/** One section of the form, anchored for the nav. */
export function Section({
  id,
  title,
  register,
  children,
}: {
  id: AgentEditorSectionId;
  title: string;
  register: (element: HTMLElement | null) => void;
  children: React.ReactNode;
}) {
  return (
    <section ref={register} data-section={id} className="mb-5 flex flex-col gap-3 last:mb-0">
      <h3 className="text-[11px] font-bold uppercase tracking-[0.06em] text-[var(--text-3)]">{title}</h3>
      {children}
    </section>
  );
}

export function IdentitySection({
  draft,
  patch,
  problem,
  projects,
}: {
  draft: AgentDraft;
  patch: Patch;
  problem: string | null;
  /** Every real project, so the field offers what exists instead of a free-text name (`P-3`). */
  projects: Project[];
}) {
  /**
   * The row the select shows.
   *
   * An agent stored before scoping has a `project` **name** and no id, so the name is resolved against the
   * list — otherwise opening such an agent would silently move it to Internal on the next save.
   */
  const selectedId =
    draft.projectId || resolveProjectId({ project: draft.project }, projects as never) || INTERNAL_PROJECT_ID;
  const [showAvatarPicker, setShowAvatarPicker] = useState(false);
  const origin = getStudioOrigin();
  return (
    <>
      <div className="grid grid-cols-2 gap-3 max-[900px]:grid-cols-1">
        <Field label="Name" hint={problem ?? 'Shown on the card, the roster and its chat header.'}>
          <Input
            value={draft.name}
            onChange={(event) => patch({ name: event.target.value })}
            placeholder="e.g. Scout"
            aria-invalid={Boolean(problem)}
          />
        </Field>
        <Field label="Role">
          <Input
            value={draft.role}
            onChange={(event) => patch({ role: event.target.value })}
            placeholder="What it is for"
          />
        </Field>
        <Field
          label="Project"
          hint="The project this agent belongs to, from the Studio's own list. A global agent shows in every project."
        >
          <Select
            value={selectedId}
            onChange={(event) => {
              const next = projects.find((project) => project.id === event.target.value);
              // The name is written alongside the id so the card, the search and the legacy readers keep working.
              patch({ projectId: event.target.value, project: next?.name ?? DEFAULT_AGENT_PROJECT });
            }}
          >
            {projects.map((project) => (
              <option key={project.id} value={project.id}>
                {project.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Visibility" hint="Global agents appear under every project scope; the default is their own.">
          <label className="flex items-center gap-2 text-[13px] text-[var(--text-1)]">
            <input
              type="checkbox"
              checked={draft.global}
              onChange={(event) => patch({ global: event.target.checked })}
              aria-label="Visible in every project"
            />
            Visible in every project (global)
          </label>
        </Field>
        <Field
          label="Availability"
          hint="Disabled agents are excluded from the roster counts. A running task shows as Busy on its own."
        >
          <label className="flex items-center gap-2 text-xs text-[var(--text-1)]">
            <input
              type="checkbox"
              checked={draft.status !== 'disabled'}
              onChange={(event) => patch({ status: event.target.checked ? 'active' : 'disabled' })}
              aria-label="Agent is available"
            />
            Available
          </label>
        </Field>
      </div>

      <Field label="Avatar colour">
        <div className="flex flex-wrap gap-1.5">
          {AGENT_COLOR_PAIRS.map(([colorA, colorB]) => {
            const active = draft.colorA === colorA && draft.colorB === colorB;
            return (
              <button
                key={`${colorA}-${colorB}`}
                type="button"
                aria-label={`Avatar colour ${colorA}`}
                aria-pressed={active}
                onClick={() => patch({ colorA, colorB })}
                className={cn(
                  'h-7 w-7 cursor-pointer rounded-lg border-2 p-0',
                  active ? 'border-[var(--text-0)]' : 'border-transparent',
                )}
                style={{ background: `linear-gradient(135deg, ${colorA}, ${colorB})` }}
              />
            );
          })}
        </div>
      </Field>

      <Field label="Avatar" hint="Optional. The initial and colour pair are used when this is empty.">
        <div className="flex flex-wrap items-center gap-3">
          {draft.avatarImageUrl ? (
            <img
              {...studioMediaProps(origin, draft.avatarImageUrl)}
              alt=""
              className="h-12 w-12 rounded-xl object-cover"
            />
          ) : (
            <span
              className="grid h-12 w-12 place-items-center rounded-xl text-lg font-bold text-white"
              style={{ background: `linear-gradient(135deg, ${draft.colorA}, ${draft.colorB})` }}
              aria-hidden="true"
            >
              {draft.avatar || draft.name.slice(0, 1).toUpperCase() || '?'}
            </span>
          )}
          <button
            type="button"
            onClick={() => setShowAvatarPicker(true)}
            className="inline-flex h-8 cursor-pointer items-center rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-3 text-[12.5px] font-semibold text-[var(--text-0)] hover:bg-[var(--bg-4)]"
          >
            {draft.avatarImageUrl ? 'Change image' : 'Choose image'}
          </button>
          {draft.avatarImageUrl && (
            <button
              type="button"
              onClick={() => patch({ avatarImageUrl: '' })}
              className="inline-flex h-8 cursor-pointer items-center rounded-md px-2 text-[12.5px] font-semibold text-[var(--text-2)] hover:bg-[var(--bg-3)] hover:text-[var(--red)]"
            >
              Remove
            </button>
          )}
        </div>
      </Field>

      {showAvatarPicker && (
        <AgentAvatarPicker
          value={draft.avatarImageUrl || undefined}
          onChange={(avatarImageUrl) => patch({ avatarImageUrl: avatarImageUrl ?? '' })}
          onClose={() => setShowAvatarPicker(false)}
        />
      )}
    </>
  );
}

export function BrainSection({
  draft,
  patch,
  models,
  improving,
  canImprove,
  improve,
}: {
  draft: AgentDraft;
  patch: Patch;
  models: AgentEditorModels;
  improving: boolean;
  canImprove: boolean;
  improve: (prompt: string) => Promise<string | null>;
}) {
  return (
    <>
      <Field label="Model">
        <Select value={draft.model} onChange={(event) => patch({ model: event.target.value })}>
          {models.text.map((model) => (
            <option key={model.id} value={model.id}>
              {model.name} ({model.runtime} · {model.status})
            </option>
          ))}
        </Select>
      </Field>

      <Field
        label={`Context length${draft.contextLength ? `: ${draft.contextLength.toLocaleString()} tokens` : ': engine default'}`}
        hint="The window this agent's runs open on local engines. Bigger fits a larger tool table and longer conversations; Auto follows the model's own default."
      >
        <div className="flex items-center gap-2">
          <input
            type="range"
            min={4096}
            max={262144}
            step={4096}
            value={draft.contextLength ?? 4096}
            onChange={(event) => patch({ contextLength: Number(event.target.value) })}
            className="flex-1"
            aria-label="Context length"
          />
          {draft.contextLength !== null && (
            <button
              type="button"
              onClick={() => patch({ contextLength: null })}
              className="inline-flex h-6 cursor-pointer items-center whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-4)]"
            >
              Auto
            </button>
          )}
        </div>
      </Field>

      <div className="flex flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <label className="text-xs font-semibold text-[var(--text-1)]" htmlFor="agent-system-prompt">
            System prompt
          </label>
          <span className="text-[11px] text-[var(--text-3)]">{draft.systemPrompt.length} chars</span>
          <button
            type="button"
            disabled={!canImprove || improving || !draft.systemPrompt.trim()}
            onClick={async () => {
              const improved = await improve(draft.systemPrompt);
              if (improved) patch({ systemPrompt: improved });
            }}
            title={canImprove ? undefined : 'Needs a text model — choose one in Chat → Parameters'}
            className="ml-auto inline-flex cursor-pointer items-center gap-1 rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2 py-0.5 text-[11px] font-semibold text-[var(--text-1)] hover:bg-[var(--bg-4)] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Sparkles size={11} aria-hidden="true" />
            {improving ? 'Improving…' : 'Improve with local model'}
          </button>
        </div>
        <Textarea
          id="agent-system-prompt"
          rows={8}
          value={draft.systemPrompt}
          onChange={(event) => patch({ systemPrompt: event.target.value })}
        />
      </div>

      <Field label="Greeting" hint="What it says when you open its chat.">
        <Textarea rows={3} value={draft.greeting} onChange={(event) => patch({ greeting: event.target.value })} />
      </Field>
    </>
  );
}

export function VoiceSection({ draft, patch, models }: { draft: AgentDraft; patch: Patch; models: AgentEditorModels }) {
  return (
    <>
      <div className="grid grid-cols-2 gap-3 max-[900px]:grid-cols-1">
        <Field label="Text to speech model">
          <Select value={draft.ttsModel} onChange={(event) => patch({ ttsModel: event.target.value })}>
            {models.tts.map((model) => (
              <option key={model.id} value={model.id}>
                {model.name} ({model.runtime} · {model.status})
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Speech to text model">
          <Select value={draft.sttModel} onChange={(event) => patch({ sttModel: event.target.value })}>
            {models.stt.map((model) => (
              <option key={model.id} value={model.id}>
                {model.name} ({model.runtime} · {model.status})
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <p className="text-[11.5px] text-[var(--text-3)]">
        There is no voice preview here: a sample would need an installed TTS runtime, and inventing one would be a
        promise the Studio cannot keep.
      </p>
    </>
  );
}

export function SkillsSection({
  draft,
  skills,
  workflows,
  onToggleSkill,
  onSetSkills,
  onToggleWorkflow,
}: {
  draft: AgentDraft;
  skills: Skill[];
  workflows: Workflow[];
  onToggleSkill: (id: string) => void;
  onSetSkills: (ids: string[], selected: boolean) => void;
  onToggleWorkflow: (id: string) => void;
}) {
  return (
    <>
      <div className="flex items-center gap-2">
        <span className="text-xs font-semibold text-[var(--text-1)]">Skills</span>
        <span className="text-[11px] text-[var(--text-3)]">{draft.skillIds.length} selected</span>
      </div>
      <AgentSkillPicker
        skills={skills}
        selectedIds={draft.skillIds}
        onToggle={onToggleSkill}
        onSetSkills={onSetSkills}
      />

      <div className="mt-1 flex items-center gap-2">
        <span className="text-xs font-semibold text-[var(--text-1)]">Workflows</span>
        <span className="text-[11px] text-[var(--text-3)]">{draft.workflowIds.length} attached</span>
      </div>
      {workflows.length === 0 ? (
        <p className="rounded-md border border-dashed border-[var(--border-c)] p-3.5 text-center text-[12px] text-[var(--text-3)]">
          No workflows created yet. An attached workflow can be run by this agent.
        </p>
      ) : (
        <ul className="flex flex-col gap-1.5">
          {workflows.map((workflow) => (
            <li key={workflow.id}>
              <label className="flex cursor-pointer items-center gap-2.5 rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-[9px]">
                <input
                  type="checkbox"
                  className="shrink-0 accent-[var(--accent)]"
                  checked={draft.workflowIds.includes(workflow.id)}
                  onChange={() => onToggleWorkflow(workflow.id)}
                />
                <span className="min-w-0 flex-1 truncate text-[12.5px] text-[var(--text-0)]">
                  {workflow.name || workflow.id}
                </span>
                <small className="shrink-0 text-[11px] text-[var(--text-3)]">{workflow.project || 'No project'}</small>
              </label>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/**
 * ArtCraft/MCP access, per agent.
 *
 * The selection is an allow-list over the apps that are already enabled in Integrations; the
 * runner intersects it with the apps that are connected right now. A checkbox is disabled when
 * the app is not installed or not enabled, with the reason beside it, rather than offering a
 * grant the runner would ignore.
 */
export function IntegrationsSection({
  draft,
  patch,
  agentId,
}: {
  draft: AgentDraft;
  patch: Patch;
  agentId?: string | undefined;
}) {
  const { data, isLoading } = useCraftApps();
  const apps = data?.apps ?? [];
  const { data: agents = [] } = useCollection('agents');
  const subagents = agents.filter((agent: Agent) => agent.id !== agentId && agent.status !== 'disabled');
  const connectCraft = useConnectCraftApp();
  const pushToast = useOrchestrationStore((state) => state.pushToast);

  /**
   * What a first tick starts from.
   *
   * A legacy row has no `craftAppIds` and means "every ready app". Ticking one checkbox must narrow
   * that set, not replace it with a single id and silently revoke the rest.
   */
  const selectedBase = () =>
    draft.craftAppIdsUnset
      ? apps.filter((app) => app.session.state === 'ready').map((app) => app.id)
      : draft.craftAppIds;

  const connectOne = async (app: CraftAppState) => {
    const name = craftAppDefinition(app.id)?.name ?? app.id;
    try {
      const state = await connectCraft.mutateAsync(app.id);
      pushToast(
        `${name}: ${state.session.state === 'ready' ? `connected — ${state.session.toolCount} tools` : 'not ready'}`,
      );
    } catch (error) {
      pushToast(error instanceof Error ? error.message : `Could not connect ${name}`);
    }
  };

  return (
    <>
      <p className="text-xs text-[var(--text-3)]">
        Choose which ArtCraft/MCP apps this agent may call. A Craft app must be installed and enabled; Connect opens it
        now, and an explicit grant is opened automatically on the next run. A read-only app hides its writing tools.
      </p>
      {data && !data.enabled && (
        <p className="rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-3 py-2 text-xs text-[var(--text-2)]">
          The ArtCraft integration is off. Enable it in Integrations, then reconnect the apps here.
        </p>
      )}
      {isLoading ? (
        <p className="text-xs text-[var(--text-3)]">Reading integrations…</p>
      ) : apps.length === 0 ? (
        <p className="text-xs text-[var(--text-3)]">No ArtCraft apps are installed.</p>
      ) : (
        <div className="flex flex-col gap-1.5">
          {apps.map((app) => {
            const name = craftAppDefinition(app.id)?.name ?? app.id;
            const enabled = data?.enabled === true && app.installed && app.config?.enabled === true;
            const selected = draft.craftAppIdsUnset
              ? app.session.state === 'ready'
              : draft.craftAppIds.includes(app.id);
            const ready = app.session.state === 'ready';
            return (
              <div
                key={app.id}
                className={`flex flex-wrap items-center gap-2 rounded-md border border-[var(--border-c)] bg-[var(--bg-1)] px-2.5 py-2 text-[13px] ${
                  enabled ? '' : 'opacity-60'
                }`}
              >
                <input
                  type="checkbox"
                  checked={selected}
                  // A selected grant must remain removable even if the app was disabled later.
                  disabled={!enabled && !selected}
                  onChange={() => patch({ craftAppIds: toggleId(selectedBase(), app.id), craftAppIdsUnset: false })}
                  aria-label={`Allow ${name}`}
                />
                <Plug size={13} className="shrink-0 text-[var(--text-3)]" />
                <span className="min-w-0 flex-1 truncate font-semibold text-[var(--text-1)]">{name}</span>
                <span
                  className="max-w-[260px] shrink-0 truncate text-[11px] text-[var(--text-3)]"
                  title={craftStatusLabel(app)}
                >
                  {craftStatusLabel(app)}
                </span>
                {app.config?.allowedTools === 'read-only' ? (
                  <span
                    className="shrink-0 rounded border border-[var(--border-c)] px-1.5 text-[10px] text-[var(--text-3)]"
                    title="The Integrations editor can change this to “All tools”. Writing tools then ask for approval."
                  >
                    read-only
                  </span>
                ) : null}
                {enabled && !ready ? (
                  <button
                    type="button"
                    onClick={() => void connectOne(app)}
                    disabled={connectCraft.isPending}
                    aria-label={`Connect ${name}`}
                    className="shrink-0 cursor-pointer rounded-md border border-[var(--border-c)] px-2 py-0.5 text-[11px] text-[var(--text-2)] hover:bg-[var(--bg-3)] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    Connect
                  </button>
                ) : null}
              </div>
            );
          })}
        </div>
      )}

      <div className="mt-2 flex flex-col gap-1.5">
        <span className="text-[11px] font-bold uppercase tracking-[0.06em] text-[var(--text-3)]">Subagents</span>
        <p className="text-xs text-[var(--text-3)]">
          Let this agent hand a scoped task to another agent. The subagent runs with its own model, skills and
          permissions.
        </p>
        {subagents.length === 0 ? (
          <p className="text-xs text-[var(--text-3)]">No other available agents.</p>
        ) : (
          subagents.map((agent) => (
            <label
              key={agent.id}
              className="flex cursor-pointer items-center gap-2 rounded-md border border-[var(--border-c)] bg-[var(--bg-1)] px-2.5 py-2 text-[13px]"
            >
              <input
                type="checkbox"
                checked={draft.subagentIds.includes(agent.id)}
                onChange={() => patch({ subagentIds: toggleId(draft.subagentIds, agent.id) })}
                aria-label={`Allow ${agent.name} as a subagent`}
              />
              <Bot size={13} className="shrink-0 text-[var(--text-3)]" />
              <span className="min-w-0 flex-1 truncate font-semibold text-[var(--text-1)]">{agent.name}</span>
              <span className="shrink-0 text-[11px] text-[var(--text-3)]">{agent.role || 'agent'}</span>
            </label>
          ))
        )}
      </div>

      <McpServersSection draft={draft} patch={patch} />
    </>
  );
}

/** The state the host reports, not an inference from the config alone. */
function craftStatusLabel(app: CraftAppState): string {
  if (!app.installed) return 'not installed';
  if (!app.config?.enabled) return 'not enabled';
  if (app.session.state === 'ready') return `ready · ${app.session.toolCount} tools`;
  if (app.session.state === 'connecting') return 'starting…';
  if (app.session.state === 'error') return app.session.lastError ?? 'will not start';
  return 'not connected';
}

export function PermissionsSection({
  draft,
  setCapability,
  tools,
}: {
  draft: AgentDraft;
  setCapability: (key: (typeof AGENT_CAPABILITY_META)[number]['key'], value: boolean) => void;
  tools: string[];
}) {
  return (
    <>
      <ul className="flex flex-col gap-1.5">
        {AGENT_CAPABILITY_META.map((meta) => (
          <li
            key={meta.key}
            className="flex items-center gap-3 rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2"
          >
            <span className="min-w-0 flex-1">
              <span className="block text-[12.5px] font-semibold text-[var(--text-0)]">{meta.label}</span>
              <small className="block text-[11px] text-[var(--text-3)]">{meta.hint}</small>
            </span>
            <Switch
              checked={draft.capabilities[meta.key]}
              onChange={(checked) => setCapability(meta.key, checked)}
              label={meta.label}
            />
          </li>
        ))}
      </ul>
      <p className="text-[11.5px] text-[var(--text-3)]">
        Read and write here are the flags the agent runner checks before it opens a project file.
      </p>

      <div className="rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] p-2.5">
        <span className="text-[11px] font-bold uppercase tracking-[0.06em] text-[var(--text-3)]">Studio tools</span>
        {tools.length === 0 ? (
          <p className="mt-1 text-[12px] text-[var(--text-3)]">
            None: the runner builds an agent's tools from the categories of the skills it may use, and none are
            selected.
          </p>
        ) : (
          <p className="mt-1 text-[12.5px] text-[var(--text-0)]">
            {tools.join(', ')} <span className="text-[var(--text-3)]">— derived from the selected skills.</span>
          </p>
        )}
      </div>
    </>
  );
}

export function TriggersSection({ associations }: { associations: AgentAssociations | undefined }) {
  if (!associations) {
    return <p className="text-[12px] text-[var(--text-3)]">Save the agent to see what it is wired to.</p>;
  }
  return (
    <>
      <Row label="Board cards" value={`${associations.cards} (${associations.cardsDone} done)`} />
      <Row
        label="Schedules"
        value={
          associations.schedules === 0
            ? 'none'
            : `${associations.schedulesEnabled} of ${associations.schedules} enabled${
                associations.nextRunAt ? ` · next ${new Date(associations.nextRunAt).toLocaleString()}` : ''
              }`
        }
      />
      <Row label="Channels" value={associations.channels === 0 ? 'none' : String(associations.channels)} />
      <Row label="Group rooms" value={associations.rooms === 0 ? 'none' : String(associations.rooms)} />
      <Row
        label="Referenced by"
        value={`${associations.workflows} workflow(s) · ${associations.projects} project(s)`}
      />
      <p className="text-[11.5px] text-[var(--text-3)]">
        An agent has no stored trigger fields, so this is a lookup rather than a setting. Schedules are created in Jobs,
        and channels are granted in Settings. Email and webhook triggers are not implemented.
      </p>
    </>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline gap-2 text-[12.5px]">
      <span className="text-[var(--text-2)]">{label}</span>
      <span className="ml-auto text-right text-[var(--text-0)]">{value}</span>
    </div>
  );
}
