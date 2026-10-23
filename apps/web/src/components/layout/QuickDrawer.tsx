import { useCollection } from '@/lib/queries/collections';
import { createEntity, updateEntity } from '@/lib/queries/collections';
import { X } from 'lucide-react';
import * as Dialog from '@radix-ui/react-dialog';
import { useOrchestrationStore, type DrawerKind } from '@/stores/orchestrationStore';
import type {
  Agent,
  Integration,
  Project,
  Skill,
  TaskSchedule,
  Workflow as WorkflowEntity,
} from '@lofiaistudio/shared';
import { Input, Select, Textarea } from '@/components/ui/input';
import { AgentLightbox } from '@/components/panels/agents/parts/lightbox/AgentLightbox';

type DrawerEditableEntity = Agent | WorkflowEntity | Skill | TaskSchedule | Project | Integration;

/**
 * What the drawer's own payload builder can be asked for.
 *
 * `'agent'` is excluded because the Agents panel owns its editor: this drawer delegates
 * that kind to `AgentLightbox`, so the builder cannot receive it. See `docs/agents.md`.
 */
type DrawerPayloadKind = Exclude<DrawerKind, null | 'quick-create' | 'agent'>;

export function QuickDrawer() {
  const store = useOrchestrationStore();
  const { drawerKind, drawerEntityId, drawerTab, setDrawerTab, closeDrawer } = store;
  const { data: agents = [] } = useCollection('agents');
  const { data: workflows = [] } = useCollection('workflows');
  const { data: skills = [] } = useCollection('skills');
  const { data: taskSchedules = [] } = useCollection('taskSchedules');
  const { data: projects = [] } = useCollection('projects');
  const { data: integrations = [] } = useCollection('integrations');

  const collections = {
    agent: 'agents',
    workflow: 'workflows',
    skill: 'skills',
    job: 'taskSchedules',
    project: 'projects',
    integration: 'integrations',
  } as const;
  const data = {
    agent: agents,
    workflow: workflows,
    skill: skills,
    job: taskSchedules,
    project: projects,
    integration: integrations,
  };

  if (!drawerKind) return null;

  const currentKind = drawerKind === 'quick-create' ? 'agent' : drawerKind;
  const entity =
    currentKind in data
      ? (data[currentKind as keyof typeof data].find((item) => item.id === drawerEntityId) as
          DrawerEditableEntity | undefined)
      : undefined;
  const agent = currentKind === 'agent' ? (entity as Agent | undefined) : undefined;
  const skillEntity = currentKind === 'skill' ? (entity as Skill | undefined) : undefined;

  /**
   * The agent kind is the Agents panel's editor, not a quick-create form: it is a tabbed
   * lightbox with a live preview, a dirty guard and `Ctrl+S`, which is more surface than
   * a side drawer should carry. Delegating here keeps every existing entry point working —
   * `openDrawer('agent')`, `openDrawer('agent', id, 'configure')` and the quick-create
   * type select — without any of them knowing which shell they get.
   */
  if (currentKind === 'agent') {
    return (
      <AgentLightbox
        key={drawerEntityId ?? 'new'}
        agent={agent}
        tab={drawerTab}
        onTabChange={setDrawerTab}
        onClose={closeDrawer}
      />
    );
  }

  const onSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const name = String(form.get('name') || 'Untitled');
    const description = String(form.get('description') || '');
    const kind = currentKind as DrawerPayloadKind;
    const collection = collections[kind];
    let payload: unknown;
    try {
      payload = buildDrawerPayload(kind, name, description, form, entity);
    } catch (e) {
      if (e instanceof SyntaxError) {
        store.pushToast('Invalid JSON in skill fields');
        return;
      }
      throw e;
    }
    if (entity) await updateEntity(collection, entity.id, payload as never);
    else await createEntity(collection, payload as never);
    closeDrawer();
  };

  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) closeDrawer();
      }}
    >
      <Dialog.Portal>
        {/* Radix supplies the outside-click dismissal, Escape handling and focus
            trap; `data-testid` stays so the overlay-click test still finds it. */}
        <Dialog.Overlay className="fixed inset-0 z-[90] bg-black/55" data-testid="drawer-overlay" />
        <Dialog.Content asChild>
          {/* A `div`, not an `aside`: Radix puts `role="dialog"` on whatever child
              it gets, and `aside` does not allow that role. */}
          <div className="fixed right-0 top-0 z-[91] flex h-screen w-[min(420px,100vw)] flex-col border-l border-[var(--border-c)] bg-[var(--bg-1)] shadow-[var(--shadow-lg)]">
            <div className="flex items-center justify-between gap-2.5 border-b border-[var(--border-c)] px-4 py-3.5">
              <Dialog.Title asChild>
                {/* `h2`, not `strong`: Radix puts `role="heading"` on whatever
                    child it gets, and `strong` does not allow that role. */}
                <h2 className="font-semibold">
                  {capitalize(drawerKind === 'quick-create' ? 'Quick Create' : drawerKind)}
                </h2>
              </Dialog.Title>
              <Dialog.Description className="sr-only">
                {`Create or edit a ${drawerKind === 'quick-create' ? 'agent' : drawerKind} and save it to the Studio.`}
              </Dialog.Description>
              <Dialog.Close asChild>
                <button
                  className="relative flex h-8 w-8 cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--text-1)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]"
                  aria-label="Close"
                >
                  <X />
                </button>
              </Dialog.Close>
            </div>
            <form className="flex flex-1 flex-col gap-3.5 overflow-y-auto p-4" onSubmit={onSubmit}>
              {drawerKind === 'quick-create' && (
                <label className="flex flex-col gap-1.5 [&>span]:text-xs [&>span]:font-semibold [&>span]:text-[var(--text-1)]">
                  <span>Type</span>
                  <Select defaultValue="agent" onChange={(event) => store.openDrawer(event.target.value as DrawerKind)}>
                    <option value="agent">Agent</option>
                    <option value="workflow">Workflow</option>
                    <option value="skill">Skill</option>
                    <option value="job">Job</option>
                    <option value="project">Project</option>
                    <option value="integration">Integration</option>
                  </Select>
                </label>
              )}
              <label className="flex flex-col gap-1.5 [&>span]:text-xs [&>span]:font-semibold [&>span]:text-[var(--text-1)]">
                <span>Name</span>
                <Input name="name" defaultValue={(entity as { name?: string } | null)?.name ?? ''} required />
              </label>
              <label className="flex flex-col gap-1.5 [&>span]:text-xs [&>span]:font-semibold [&>span]:text-[var(--text-1)]">
                <span>Description / role</span>
                <Textarea
                  className="rounded-md px-2.5 py-2 text-[13px] text-[var(--text-0)] resize-y"
                  name="description"
                  rows={4}
                  defaultValue={
                    (entity as { description?: string; role?: string } | null)?.description ??
                    (entity as { role?: string } | null)?.role ??
                    ''
                  }
                />
              </label>
              {currentKind === 'skill' && (
                <>
                  <label className="flex flex-col gap-1.5 [&>span]:text-xs [&>span]:font-semibold [&>span]:text-[var(--text-1)]">
                    <span>Category</span>
                    <Input name="category" defaultValue={skillEntity?.category ?? 'Custom'} />
                  </label>
                  <label className="flex flex-col gap-1.5 [&>span]:text-xs [&>span]:font-semibold [&>span]:text-[var(--text-1)]">
                    <span>Execution</span>
                    <Select name="executionType" defaultValue={skillEntity?.executionType ?? 'internal'}>
                      <option value="internal">Internal</option>
                      <option value="http">HTTP</option>
                      <option value="workflow">Workflow</option>
                    </Select>
                  </label>
                  <label className="flex flex-col gap-1.5 [&>span]:text-xs [&>span]:font-semibold [&>span]:text-[var(--text-1)]">
                    <span>HTTP method</span>
                    <Select name="method" defaultValue={skillEntity?.method ?? 'POST'}>
                      <option value="GET">GET</option>
                      <option value="POST">POST</option>
                    </Select>
                  </label>
                  <label className="flex flex-col gap-1.5 [&>span]:text-xs [&>span]:font-semibold [&>span]:text-[var(--text-1)]">
                    <span>
                      Endpoint URL (use {'{param}'} for template slots filled from Run defaults + workflow node input)
                    </span>
                    <Input
                      className="font-mono text-xs"
                      name="endpoint"
                      defaultValue={skillEntity?.endpoint ?? ''}
                      placeholder="https://api.example.com/{id}"
                    />
                  </label>
                  <label className="flex flex-col gap-1.5 [&>span]:text-xs [&>span]:font-semibold [&>span]:text-[var(--text-1)]">
                    <span>Linked workflow ID</span>
                    <Input
                      name="workflowId"
                      defaultValue={skillEntity?.workflowId ?? ''}
                      placeholder="For execution type Workflow"
                    />
                  </label>
                  <label className="flex flex-col items-center gap-2.5 rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-[9px] [&>input]:shrink-0 [&>input]:accent-[var(--accent)] [&>span]:flex [&>span]:min-w-0 [&>span]:flex-1 [&>span]:items-center [&>span]:justify-between [&>span]:gap-2 [&>span]:text-xs [&>span]:font-semibold [&>span]:text-[var(--text-1)]">
                    <input type="checkbox" name="enabled" value="on" defaultChecked={skillEntity?.enabled !== false} />
                    <span>Enabled</span>
                  </label>
                  <label className="flex flex-col gap-1.5 [&>span]:text-xs [&>span]:font-semibold [&>span]:text-[var(--text-1)]">
                    <span>Run defaults (JSON, optional)</span>
                    <Textarea
                      className="rounded-md px-2.5 py-2 text-[13px] text-[var(--text-0)] resize-y font-mono text-xs"
                      name="runInputDefaults"
                      rows={4}
                      defaultValue={
                        skillEntity?.runInputDefaults ? JSON.stringify(skillEntity.runInputDefaults, null, 2) : ''
                      }
                      placeholder='{"subreddit":"gamedev","t":"week","limit":25}'
                    />
                  </label>
                  <label className="flex flex-col gap-1.5 [&>span]:text-xs [&>span]:font-semibold [&>span]:text-[var(--text-1)]">
                    <span>Config schema (JSON, optional)</span>
                    <Textarea
                      className="rounded-md px-2.5 py-2 text-[13px] text-[var(--text-0)] resize-y font-mono text-xs"
                      name="configSchema"
                      rows={3}
                      defaultValue={skillEntity?.configSchema ? JSON.stringify(skillEntity.configSchema, null, 2) : ''}
                    />
                  </label>
                  <label className="flex flex-col gap-1.5 [&>span]:text-xs [&>span]:font-semibold [&>span]:text-[var(--text-1)]">
                    <span>Avg latency label</span>
                    <Input name="avgLatency" defaultValue={skillEntity?.avgLatency ?? '—'} />
                  </label>
                  <label className="flex flex-col gap-1.5 [&>span]:text-xs [&>span]:font-semibold [&>span]:text-[var(--text-1)]">
                    <span>Cost label</span>
                    <Input name="cost" defaultValue={skillEntity?.cost ?? 'Free'} />
                  </label>
                </>
              )}
              {currentKind === 'job' && (
                <label className="flex flex-col gap-1.5 [&>span]:text-xs [&>span]:font-semibold [&>span]:text-[var(--text-1)]">
                  <span>Cron</span>
                  <Input name="cron" defaultValue={(entity as { cron?: string } | null)?.cron ?? '*/30 * * * *'} />
                </label>
              )}
              {currentKind === 'workflow' && (
                <>
                  <label className="flex flex-col gap-1.5 [&>span]:text-xs [&>span]:font-semibold [&>span]:text-[var(--text-1)]">
                    <span>Project</span>
                    <Input
                      name="project"
                      defaultValue={(entity as { project?: string } | null)?.project ?? 'Internal'}
                    />
                  </label>
                  <label className="flex flex-col gap-1.5 [&>span]:text-xs [&>span]:font-semibold [&>span]:text-[var(--text-1)]">
                    <span>Category</span>
                    <Input
                      name="category"
                      defaultValue={(entity as { category?: string } | null)?.category ?? 'General'}
                    />
                  </label>
                </>
              )}
              {currentKind === 'integration' && (
                <>
                  <label className="flex flex-col gap-1.5 [&>span]:text-xs [&>span]:font-semibold [&>span]:text-[var(--text-1)]">
                    <span>Category</span>
                    <Select
                      name="category"
                      defaultValue={(entity as { category?: string } | null)?.category ?? 'analytics'}
                    >
                      <option value="analytics">Analytics</option>
                      <option value="feature-flags">Feature Flags</option>
                      <option value="monitoring">Monitoring</option>
                      <option value="storage">Storage</option>
                      <option value="other">Other</option>
                    </Select>
                  </label>
                  <label className="flex flex-col gap-1.5 [&>span]:text-xs [&>span]:font-semibold [&>span]:text-[var(--text-1)]">
                    <span>Status</span>
                    <Select
                      name="status"
                      defaultValue={(entity as { status?: string } | null)?.status ?? 'needs_config'}
                    >
                      <option value="connected">Connected</option>
                      <option value="disconnected">Disconnected</option>
                      <option value="needs_config">Needs Configuration</option>
                    </Select>
                  </label>
                  {(() => {
                    const integrationEntity = entity as {
                      environment?: string;
                      clientSideID?: string;
                      config?: Record<string, unknown>;
                    } | null;
                    const isLaunchDarkly =
                      (entity as { name?: string } | null)?.name?.toLowerCase().includes('launchdarkly') ?? false;
                    return (
                      <>
                        <label className="flex flex-col gap-1.5 [&>span]:text-xs [&>span]:font-semibold [&>span]:text-[var(--text-1)]">
                          <span>Environment</span>
                          <Input
                            name="environment"
                            placeholder="e.g., production, staging, development"
                            defaultValue={integrationEntity?.environment ?? ''}
                          />
                        </label>
                        <label className="flex flex-col gap-1.5 [&>span]:text-xs [&>span]:font-semibold [&>span]:text-[var(--text-1)]">
                          <span>Client-Side ID</span>
                          <Input
                            name="clientSideID"
                            placeholder="LaunchDarkly client-side ID"
                            defaultValue={integrationEntity?.clientSideID ?? ''}
                          />
                        </label>
                        {isLaunchDarkly && (
                          <label className="flex flex-col gap-1.5 [&>span]:text-xs [&>span]:font-semibold [&>span]:text-[var(--text-1)]">
                            <span>Config (JSON)</span>
                            <Textarea
                              className="rounded-md px-2.5 py-2 text-[13px] text-[var(--text-0)] resize-y font-mono text-xs"
                              name="config"
                              rows={4}
                              defaultValue={
                                integrationEntity?.config ? JSON.stringify(integrationEntity.config, null, 2) : ''
                              }
                              placeholder='{"customField": "value"}'
                            />
                          </label>
                        )}
                      </>
                    );
                  })()}
                </>
              )}
              <div className="mt-auto flex items-center justify-between gap-2.5 border-t border-[var(--border-c)] px-4 py-3.5">
                <button
                  type="button"
                  className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-3 text-[13px] font-semibold text-[var(--text-0)] transition-colors"
                  onClick={closeDrawer}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff]"
                >
                  Save
                </button>
              </div>
            </form>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function buildDrawerPayload(
  kind: DrawerPayloadKind,
  name: string,
  description: string,
  form: FormData,
  entity?: DrawerEditableEntity,
) {
  if (kind === 'workflow') {
    return {
      name,
      description,
      project: String(form.get('project') || 'Internal'),
      category: String(form.get('category') || 'General'),
      enabled: true,
      nodes: [
        { id: crypto.randomUUID(), type: 'trigger.manual', label: 'Manual trigger', x: 80, y: 120, config: {} },
        {
          id: crypto.randomUUID(),
          type: 'output.note',
          label: 'Output note',
          x: 360,
          y: 120,
          config: { note: description || name },
        },
      ],
      edges: [],
    };
  }
  if (kind === 'skill') {
    const existing = entity as Skill | undefined;
    const parseOptionalObject = (raw: string): Record<string, unknown> | undefined => {
      const t = raw.trim();
      if (!t) return undefined;
      return JSON.parse(t) as Record<string, unknown>;
    };
    let runInputDefaults: Record<string, unknown> | undefined;
    let configSchema: Record<string, unknown> | undefined;
    try {
      runInputDefaults = parseOptionalObject(String(form.get('runInputDefaults') ?? ''));
      configSchema = parseOptionalObject(String(form.get('configSchema') ?? ''));
    } catch {
      throw new SyntaxError('Invalid JSON in skill fields');
    }
    return {
      name,
      category: String(form.get('category') ?? existing?.category ?? 'Custom'),
      description,
      usedBy: existing?.usedBy ?? 0,
      runs7d: existing?.runs7d ?? 0,
      avgLatency: String(form.get('avgLatency') ?? existing?.avgLatency ?? '—'),
      cost: String(form.get('cost') ?? existing?.cost ?? 'Free'),
      enabled: form.get('enabled') === 'on',
      executionType: String(
        form.get('executionType') ?? existing?.executionType ?? 'internal',
      ) as Skill['executionType'],
      endpoint: String(form.get('endpoint') ?? existing?.endpoint ?? '').trim() || undefined,
      method: String(form.get('method') ?? existing?.method ?? 'POST') as 'GET' | 'POST',
      workflowId: String(form.get('workflowId') ?? existing?.workflowId ?? '').trim() || undefined,
      runInputDefaults,
      configSchema,
    };
  }
  if (kind === 'job')
    return {
      name,
      cron: String(form.get('cron') || '*/30 * * * *'),
      enabled: true,
      nextRunAt: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
    };
  if (kind === 'project') return { name, description, status: 'active' };
  if (kind === 'integration') {
    const parseOptionalObject = (raw: string): Record<string, unknown> | undefined => {
      const t = raw.trim();
      if (!t) return undefined;
      return JSON.parse(t) as Record<string, unknown>;
    };
    let config: Record<string, unknown> | undefined;
    try {
      config = parseOptionalObject(String(form.get('config') ?? ''));
    } catch {
      throw new SyntaxError('Invalid JSON in config field');
    }
    return {
      name,
      category: String(form.get('category') ?? 'analytics'),
      description,
      status: String(form.get('status') ?? 'needs_config') as 'connected' | 'disconnected' | 'needs_config',
      environment: String(form.get('environment') ?? '').trim() || undefined,
      clientSideID: String(form.get('clientSideID') ?? '').trim() || undefined,
      config,
    };
  }
  return { name, category: 'Custom', status: 'needs_config' };
}

function capitalize(value: string) {
  return value.charAt(0).toUpperCase() + value.slice(1);
}
