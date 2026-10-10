import { useCollection } from '@/lib/queries/collections';
import { createEntity, updateEntity } from '@/lib/queries/collections';
import { useAllModels } from '@/lib/queries/models';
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
import { DEFAULT_AGENT_PROMPT, JAYNE_AGENT_ID, JAYNE_AGENT_MODEL, JAYNE_AGENT_PROMPT } from '@lofiaistudio/shared';

type DrawerEditableEntity = Agent | WorkflowEntity | Skill | TaskSchedule | Project | Integration;

export function QuickDrawer() {
  const store = useOrchestrationStore();
  const models = useAllModels();
  const { drawerKind, drawerEntityId, closeDrawer } = store;
  const { data: agents = [] } = useCollection('agents');
  const { data: workflows = [] } = useCollection('workflows');
  const { data: skills = [] } = useCollection('skills');
  const { data: tasks = [] } = useCollection('tasks');
  const { data: projects = [] } = useCollection('projects');
  const { data: integrations = [] } = useCollection('integrations');

  const collections = {
    agent: 'agents',
    workflow: 'workflows',
    skill: 'skills',
    task: 'tasks',
    project: 'projects',
    integration: 'integrations',
  } as const;
  const data = {
    agent: agents,
    workflow: workflows,
    skill: skills,
    task: tasks,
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
  const textModelOptions = Array.from(
    new Map(
      [
        { id: JAYNE_AGENT_MODEL, name: JAYNE_AGENT_MODEL, runtime: 'ollama', status: 'available' },
        ...models.text.map((model) => ({
          id: model.id,
          name: model.name || model.id,
          runtime: model.runtime,
          status: model.status,
        })),
      ].map((model) => [model.id, model]),
    ).values(),
  );
  const audioModelOptions = Array.from(
    new Map(
      [
        { id: 'Qwen3-TTS', name: 'Qwen3-TTS', runtime: 'qwen3-tts', status: 'available', type: 'tts' },
        { id: 'Qwen3-ASR', name: 'Qwen3-ASR', runtime: 'qwen3-asr', status: 'available', type: 'stt' },
        ...models.audio.map((model) => ({
          id: model.id,
          name: model.name || model.id,
          runtime: model.runtime,
          status: model.status,
          type: 'type' in model ? model.type : 'audio',
        })),
      ].map((model) => [model.id, model]),
    ).values(),
  );
  const ttsModelOptions = audioModelOptions.filter((model) => model.type === 'tts' || model.runtime === 'qwen3-tts');
  const sttModelOptions = audioModelOptions.filter((model) => model.type === 'stt' || model.runtime === 'qwen3-asr');

  const onSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const name = String(form.get('name') || 'Untitled');
    const description = String(form.get('description') || '');
    const kind = currentKind as Exclude<DrawerKind, null | 'quick-create'>;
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
          <aside className="fixed right-0 top-0 z-[91] flex h-screen w-[min(420px,100vw)] flex-col border-l border-[var(--border-c)] bg-[var(--bg-1)] shadow-[var(--shadow-lg)]">
            <div className="flex items-center justify-between gap-2.5 border-b border-[var(--border-c)] px-4 py-3.5">
              <Dialog.Title asChild>
                <strong>{capitalize(drawerKind === 'quick-create' ? 'Quick Create' : drawerKind)}</strong>
              </Dialog.Title>
              <Dialog.Description className="sr-only">
                {`Create or edit a ${drawerKind === 'quick-create' ? 'agent' : drawerKind} and save it to the Studio.`}
              </Dialog.Description>
              <Dialog.Close asChild>
                <button className="relative flex h-8 w-8 cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--text-1)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]">
                  <X />
                </button>
              </Dialog.Close>
            </div>
            <form className="flex flex-1 flex-col gap-3.5 overflow-y-auto p-4" onSubmit={onSubmit}>
              {drawerKind === 'quick-create' && (
                <label className="flex flex-col gap-1.5 [&>span]:text-xs [&>span]:font-semibold [&>span]:text-[var(--text-1)]">
                  <span>Type</span>
                  <select
                    className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
                    defaultValue="agent"
                    onChange={(event) => store.openDrawer(event.target.value as DrawerKind)}
                  >
                    <option value="agent">Agent</option>
                    <option value="workflow">Workflow</option>
                    <option value="skill">Skill</option>
                    <option value="task">Task</option>
                    <option value="project">Project</option>
                    <option value="integration">Integration</option>
                  </select>
                </label>
              )}
              <label className="flex flex-col gap-1.5 [&>span]:text-xs [&>span]:font-semibold [&>span]:text-[var(--text-1)]">
                <span>Name</span>
                <input
                  className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
                  name="name"
                  defaultValue={(entity as { name?: string } | null)?.name ?? ''}
                  required
                />
              </label>
              <label className="flex flex-col gap-1.5 [&>span]:text-xs [&>span]:font-semibold [&>span]:text-[var(--text-1)]">
                <span>Description / role</span>
                <textarea
                  className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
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
                    <input
                      className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
                      name="category"
                      defaultValue={skillEntity?.category ?? 'Custom'}
                    />
                  </label>
                  <label className="flex flex-col gap-1.5 [&>span]:text-xs [&>span]:font-semibold [&>span]:text-[var(--text-1)]">
                    <span>Execution</span>
                    <select
                      className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
                      name="executionType"
                      defaultValue={skillEntity?.executionType ?? 'internal'}
                    >
                      <option value="internal">Internal</option>
                      <option value="http">HTTP</option>
                      <option value="workflow">Workflow</option>
                    </select>
                  </label>
                  <label className="flex flex-col gap-1.5 [&>span]:text-xs [&>span]:font-semibold [&>span]:text-[var(--text-1)]">
                    <span>HTTP method</span>
                    <select
                      className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
                      name="method"
                      defaultValue={skillEntity?.method ?? 'POST'}
                    >
                      <option value="GET">GET</option>
                      <option value="POST">POST</option>
                    </select>
                  </label>
                  <label className="flex flex-col gap-1.5 [&>span]:text-xs [&>span]:font-semibold [&>span]:text-[var(--text-1)]">
                    <span>
                      Endpoint URL (use {'{param}'} for template slots filled from Run defaults + workflow node input)
                    </span>
                    <input
                      className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors font-mono text-xs"
                      name="endpoint"
                      defaultValue={skillEntity?.endpoint ?? ''}
                      placeholder="https://api.example.com/{id}"
                    />
                  </label>
                  <label className="flex flex-col gap-1.5 [&>span]:text-xs [&>span]:font-semibold [&>span]:text-[var(--text-1)]">
                    <span>Linked workflow ID</span>
                    <input
                      className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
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
                    <textarea
                      className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors font-mono text-xs"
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
                    <textarea
                      className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors font-mono text-xs"
                      name="configSchema"
                      rows={3}
                      defaultValue={skillEntity?.configSchema ? JSON.stringify(skillEntity.configSchema, null, 2) : ''}
                    />
                  </label>
                  <label className="flex flex-col gap-1.5 [&>span]:text-xs [&>span]:font-semibold [&>span]:text-[var(--text-1)]">
                    <span>Avg latency label</span>
                    <input
                      className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
                      name="avgLatency"
                      defaultValue={skillEntity?.avgLatency ?? '—'}
                    />
                  </label>
                  <label className="flex flex-col gap-1.5 [&>span]:text-xs [&>span]:font-semibold [&>span]:text-[var(--text-1)]">
                    <span>Cost label</span>
                    <input
                      className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
                      name="cost"
                      defaultValue={skillEntity?.cost ?? 'Free'}
                    />
                  </label>
                </>
              )}
              {currentKind === 'agent' && (
                <>
                  <label className="flex flex-col gap-1.5 [&>span]:text-xs [&>span]:font-semibold [&>span]:text-[var(--text-1)]">
                    <span>Model</span>
                    <select
                      className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
                      name="model"
                      defaultValue={agent?.model ?? JAYNE_AGENT_MODEL}
                    >
                      {textModelOptions.map((model) => (
                        <option key={model.id} value={model.id}>
                          {model.name} ({model.runtime} - {model.status})
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="flex flex-col gap-1.5 [&>span]:text-xs [&>span]:font-semibold [&>span]:text-[var(--text-1)]">
                    <span>System prompt</span>
                    <textarea
                      className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
                      name="systemPrompt"
                      rows={6}
                      defaultValue={
                        agent?.systemPrompt ??
                        (agent?.id === JAYNE_AGENT_ID ? JAYNE_AGENT_PROMPT : DEFAULT_AGENT_PROMPT)
                      }
                    />
                  </label>
                  <label className="flex flex-col gap-1.5 [&>span]:text-xs [&>span]:font-semibold [&>span]:text-[var(--text-1)]">
                    <span>Project</span>
                    <input
                      className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
                      name="project"
                      defaultValue={agent?.project ?? 'Internal'}
                    />
                  </label>
                  <label className="flex flex-col gap-1.5 [&>span]:text-xs [&>span]:font-semibold [&>span]:text-[var(--text-1)]">
                    <span>Status</span>
                    <select
                      className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
                      name="status"
                      defaultValue={agent?.status ?? 'active'}
                    >
                      <option value="active">Active</option>
                      <option value="idle">Idle</option>
                      <option value="busy">Busy</option>
                      <option value="disabled">Disabled</option>
                    </select>
                  </label>
                  {/* Agent persona features: TTS, STT, avatar image, greeting */}
                  <label className="flex flex-col gap-1.5 [&>span]:text-xs [&>span]:font-semibold [&>span]:text-[var(--text-1)]">
                    <span>Text to speech model</span>
                    <select
                      className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
                      name="ttsModel"
                      defaultValue={agent?.ttsModel ?? agent?.voiceModel ?? 'Qwen3-TTS'}
                    >
                      {ttsModelOptions.map((model) => (
                        <option key={model.id} value={model.id}>
                          {model.name} ({model.runtime} - {model.status})
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="flex flex-col gap-1.5 [&>span]:text-xs [&>span]:font-semibold [&>span]:text-[var(--text-1)]">
                    <span>Speech to text model</span>
                    <select
                      className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
                      name="sttModel"
                      defaultValue={agent?.sttModel ?? 'Qwen3-ASR'}
                    >
                      {sttModelOptions.map((model) => (
                        <option key={model.id} value={model.id}>
                          {model.name} ({model.runtime} - {model.status})
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="flex flex-col gap-1.5 [&>span]:text-xs [&>span]:font-semibold [&>span]:text-[var(--text-1)]">
                    <span>Avatar image URL</span>
                    <input
                      className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
                      name="avatarImageUrl"
                      defaultValue={agent?.avatarImageUrl ?? ''}
                      placeholder="Optional image URL or local asset path"
                    />
                  </label>
                  <label className="flex flex-col gap-1.5 [&>span]:text-xs [&>span]:font-semibold [&>span]:text-[var(--text-1)]">
                    <span>Greeting</span>
                    <textarea
                      className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
                      name="greeting"
                      rows={3}
                      defaultValue={agent?.greeting ?? 'Ready when you are.'}
                    />
                  </label>
                  <div className="flex flex-col gap-1.5 [&>span]:text-xs [&>span]:font-semibold [&>span]:text-[var(--text-1)]">
                    <span>Skills</span>
                    <div className="flex flex-col gap-1.5">
                      {skills.length > 0 ? (
                        skills.map((skill) => (
                          <label
                            className="flex items-center gap-2.5 rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-[9px] [&>input]:shrink-0 [&>input]:accent-[var(--accent)] [&>span]:flex [&>span]:min-w-0 [&>span]:flex-1 [&>span]:items-center [&>span]:justify-between [&>span]:gap-2 [&>span>strong]:truncate [&>span>strong]:text-[12.5px] [&>span>small]:shrink-0 [&>span>small]:text-[11px] [&>span>small]:text-[var(--text-2)]"
                            key={skill.id}
                          >
                            <input
                              type="checkbox"
                              name="skillIds"
                              value={skill.id}
                              defaultChecked={agent?.skillIds.includes(skill.id) ?? false}
                            />
                            <span>
                              <strong>{skill.name}</strong>
                              <small>{skill.category}</small>
                            </span>
                          </label>
                        ))
                      ) : (
                        <div className="rounded-md border border-dashed border-[var(--border-c)] p-3.5 text-center text-[var(--text-3)]">
                          No skills installed.
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-col gap-1.5 [&>span]:text-xs [&>span]:font-semibold [&>span]:text-[var(--text-1)]">
                    <span>Workflows</span>
                    <div className="flex flex-col gap-1.5">
                      {workflows.length > 0 ? (
                        workflows.map((wf) => (
                          <label
                            className="flex items-center gap-2.5 rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-[9px] [&>input]:shrink-0 [&>input]:accent-[var(--accent)] [&>span]:flex [&>span]:min-w-0 [&>span]:flex-1 [&>span]:items-center [&>span]:justify-between [&>span]:gap-2 [&>span>strong]:truncate [&>span>strong]:text-[12.5px] [&>span>small]:shrink-0 [&>span>small]:text-[11px] [&>span>small]:text-[var(--text-2)]"
                            key={wf.id}
                          >
                            <input
                              type="checkbox"
                              name="workflowIds"
                              value={wf.id}
                              defaultChecked={agent?.workflowIds?.includes(wf.id) ?? false}
                            />
                            <span>
                              <strong>{wf.name}</strong>
                              <small>{wf.project}</small>
                            </span>
                          </label>
                        ))
                      ) : (
                        <div className="rounded-md border border-dashed border-[var(--border-c)] p-3.5 text-center text-[var(--text-3)]">
                          No workflows created.
                        </div>
                      )}
                    </div>
                  </div>
                  {/* Agent capabilities: skill management tools */}
                  <div className="flex flex-col gap-1.5 [&>span]:text-xs [&>span]:font-semibold [&>span]:text-[var(--text-1)]">
                    <span>Skill Management Capabilities</span>
                    <div className="mb-2 text-xs text-[var(--text-2)]">
                      Grant this agent the ability to manage skills during chat interactions.
                    </div>
                    <div className="flex flex-col gap-1.5">
                      <label className="flex items-center gap-2.5 rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-[9px] [&>input]:shrink-0 [&>input]:accent-[var(--accent)] [&>span]:flex [&>span]:min-w-0 [&>span]:flex-1 [&>span]:items-center [&>span]:justify-between [&>span]:gap-2 [&>span>strong]:truncate [&>span>strong]:text-[12.5px] [&>span>small]:shrink-0 [&>span>small]:text-[11px] [&>span>small]:text-[var(--text-2)]">
                        <input
                          type="checkbox"
                          name="capability.skillRead"
                          defaultChecked={agent?.capabilities?.skillRead ?? false}
                        />
                        <span>
                          <strong>Read / list skills</strong>
                          <small>Inspect installed skills and their definitions</small>
                        </span>
                      </label>
                      <label className="flex items-center gap-2.5 rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-[9px] [&>input]:shrink-0 [&>input]:accent-[var(--accent)] [&>span]:flex [&>span]:min-w-0 [&>span]:flex-1 [&>span]:items-center [&>span]:justify-between [&>span]:gap-2 [&>span>strong]:truncate [&>span>strong]:text-[12.5px] [&>span>small]:shrink-0 [&>span>small]:text-[11px] [&>span>small]:text-[var(--text-2)]">
                        <input
                          type="checkbox"
                          name="capability.skillCreate"
                          defaultChecked={agent?.capabilities?.skillCreate ?? false}
                        />
                        <span>
                          <strong>Create new skills</strong>
                          <small>Define and install new skills via chat</small>
                        </span>
                      </label>
                      <label className="flex items-center gap-2.5 rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-[9px] [&>input]:shrink-0 [&>input]:accent-[var(--accent)] [&>span]:flex [&>span]:min-w-0 [&>span]:flex-1 [&>span]:items-center [&>span]:justify-between [&>span]:gap-2 [&>span>strong]:truncate [&>span>strong]:text-[12.5px] [&>span>small]:shrink-0 [&>span>small]:text-[11px] [&>span>small]:text-[var(--text-2)]">
                        <input
                          type="checkbox"
                          name="capability.skillUpdate"
                          defaultChecked={agent?.capabilities?.skillUpdate ?? false}
                        />
                        <span>
                          <strong>Update existing skills</strong>
                          <small>Modify skill properties via chat</small>
                        </span>
                      </label>
                      <label className="flex items-center gap-2.5 rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-[9px] [&>input]:shrink-0 [&>input]:accent-[var(--accent)] [&>span]:flex [&>span]:min-w-0 [&>span]:flex-1 [&>span]:items-center [&>span]:justify-between [&>span]:gap-2 [&>span>strong]:truncate [&>span>strong]:text-[12.5px] [&>span>small]:shrink-0 [&>span>small]:text-[11px] [&>span>small]:text-[var(--text-2)]">
                        <input
                          type="checkbox"
                          name="capability.skillDelete"
                          defaultChecked={agent?.capabilities?.skillDelete ?? false}
                        />
                        <span>
                          <strong>Delete skills</strong>
                          <small>Remove installed skills (requires agent to ask for confirmation)</small>
                        </span>
                      </label>
                    </div>
                  </div>
                </>
              )}
              {currentKind === 'task' && (
                <label className="flex flex-col gap-1.5 [&>span]:text-xs [&>span]:font-semibold [&>span]:text-[var(--text-1)]">
                  <span>Cron</span>
                  <input
                    className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
                    name="cron"
                    defaultValue={(entity as { cron?: string } | null)?.cron ?? '*/30 * * * *'}
                  />
                </label>
              )}
              {currentKind === 'workflow' && (
                <>
                  <label className="flex flex-col gap-1.5 [&>span]:text-xs [&>span]:font-semibold [&>span]:text-[var(--text-1)]">
                    <span>Project</span>
                    <input
                      className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
                      name="project"
                      defaultValue={(entity as { project?: string } | null)?.project ?? 'Internal'}
                    />
                  </label>
                  <label className="flex flex-col gap-1.5 [&>span]:text-xs [&>span]:font-semibold [&>span]:text-[var(--text-1)]">
                    <span>Category</span>
                    <input
                      className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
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
                    <select
                      className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
                      name="category"
                      defaultValue={(entity as { category?: string } | null)?.category ?? 'analytics'}
                    >
                      <option value="analytics">Analytics</option>
                      <option value="feature-flags">Feature Flags</option>
                      <option value="monitoring">Monitoring</option>
                      <option value="storage">Storage</option>
                      <option value="other">Other</option>
                    </select>
                  </label>
                  <label className="flex flex-col gap-1.5 [&>span]:text-xs [&>span]:font-semibold [&>span]:text-[var(--text-1)]">
                    <span>Status</span>
                    <select
                      className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
                      name="status"
                      defaultValue={(entity as { status?: string } | null)?.status ?? 'needs_config'}
                    >
                      <option value="connected">Connected</option>
                      <option value="disconnected">Disconnected</option>
                      <option value="needs_config">Needs Configuration</option>
                    </select>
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
                          <input
                            className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
                            name="environment"
                            placeholder="e.g., production, staging, development"
                            defaultValue={integrationEntity?.environment ?? ''}
                          />
                        </label>
                        <label className="flex flex-col gap-1.5 [&>span]:text-xs [&>span]:font-semibold [&>span]:text-[var(--text-1)]">
                          <span>Client-Side ID</span>
                          <input
                            className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
                            name="clientSideID"
                            placeholder="LaunchDarkly client-side ID"
                            defaultValue={integrationEntity?.clientSideID ?? ''}
                          />
                        </label>
                        {isLaunchDarkly && (
                          <label className="flex flex-col gap-1.5 [&>span]:text-xs [&>span]:font-semibold [&>span]:text-[var(--text-1)]">
                            <span>Config (JSON)</span>
                            <textarea
                              className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors font-mono text-xs"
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
          </aside>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function buildDrawerPayload(
  kind: Exclude<DrawerKind, null | 'quick-create'>,
  name: string,
  description: string,
  form: FormData,
  entity?: DrawerEditableEntity,
) {
  if (kind === 'agent') {
    const existing = entity as Agent | undefined;
    const ttsModel = String(form.get('ttsModel') || existing?.ttsModel || existing?.voiceModel || 'Qwen3-TTS');
    return {
      name,
      role: description || (existing?.id === JAYNE_AGENT_ID ? 'LoFi AI Studio spokesperson' : 'Local AI worker'),
      model: String(form.get('model') || JAYNE_AGENT_MODEL),
      systemPrompt: String(
        form.get('systemPrompt') || (existing?.id === JAYNE_AGENT_ID ? JAYNE_AGENT_PROMPT : DEFAULT_AGENT_PROMPT),
      ),
      status: String(form.get('status') || 'active'),
      project: String(form.get('project') || 'Internal'),
      avatar: existing?.avatar ?? name[0]?.toUpperCase() ?? 'A',
      avatarImageUrl: String(form.get('avatarImageUrl') || ''),
      colorA: existing?.colorA ?? '#00d4ff',
      colorB: existing?.colorB ?? '#7c5cff',
      capabilities: {
        skillRead: form.get('capability.skillRead') === 'on',
        skillCreate: form.get('capability.skillCreate') === 'on',
        skillUpdate: form.get('capability.skillUpdate') === 'on',
        skillDelete: form.get('capability.skillDelete') === 'on',
      },
      skillIds: form.getAll('skillIds').map(String),
      workflowIds: form.getAll('workflowIds').map(String),
      ttsModel,
      sttModel: String(form.get('sttModel') || existing?.sttModel || 'Qwen3-ASR'),
      voiceModel: ttsModel,
      greeting: String(form.get('greeting') || existing?.greeting || 'Ready when you are.'),
      ...(existing ? {} : { runCount: 0 }),
    };
  }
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
  if (kind === 'task')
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
