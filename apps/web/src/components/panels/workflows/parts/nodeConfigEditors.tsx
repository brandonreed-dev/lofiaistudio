import type { Node } from '@xyflow/react';
import type { Skill, Workflow as WorkflowType } from '@lofiaistudio/shared';
import { BRANCH_OPERATORS, branchOperatorTakesRight } from '@lofiaistudio/shared';
import { Field } from '@/components/ui/field';
import { Input, Select, Textarea } from '@/components/ui/input';

interface RenderConfigFieldsProps {
  nodeType: string | undefined;
  nodeConfig: Record<string, unknown> | undefined;
  updateConfig: (key: string, value: unknown) => void;
  removeConfigKey: (key: string) => void;
  selectedNode: Node | null;
  onNodesChange: React.Dispatch<React.SetStateAction<Node[]>>;
  skills: Skill[];
  allWorkflows: WorkflowType[];
  /** For the `agent.ref` node — the roster a graph can hand work to. */
  agents?: Array<{ id: string; name: string }>;
}

/** Type-specific config field renderers extracted from InspectorPanel. */
export function renderConfigFields({
  nodeType,
  nodeConfig,
  updateConfig,
  removeConfigKey,
  selectedNode,
  onNodesChange,
  skills,
  allWorkflows,
  agents = [],
}: RenderConfigFieldsProps) {
  if (!nodeType) return null;

  if (nodeType === 'agent.ref') {
    return (
      <>
        <Field label="Agent">
          <Select
            value={(nodeConfig?.agentId as string) ?? ''}
            onChange={(e) => updateConfig('agentId', e.target.value)}
          >
            <option value="">Select agent…</option>
            {agents.map((agent) => (
              <option key={agent.id} value={agent.id}>
                {agent.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Prompt">
          <Textarea
            className="rounded-md px-2.5 py-2 text-[13px] text-[var(--text-0)] resize-y text-[12px]"
            rows={3}
            value={(nodeConfig?.prompt as string) ?? ''}
            onChange={(e) => updateConfig('prompt', e.target.value)}
            placeholder="Summarise this for me: {{node-abc.text}}"
          />
        </Field>
        <div className="text-[11px] text-[var(--text-3)]">
          Runs one agent turn with the agent's own model, system prompt, skills and workflows, and records it in the
          Agents panel as a <code>workflow</code> run. The reply is this node's output; an agent with no connected model
          is recorded on the node rather than failing the run.
        </div>
      </>
    );
  }

  // Type-specific config editors
  if (nodeType === 'model.text') {
    return (
      <>
        <Field label="Execution target">
          <Select
            value={(nodeConfig?.cloudProvider as string) ?? ''}
            onChange={(e) => {
              const value = e.target.value;
              updateConfig('cloudProvider', value || undefined);
              if (!value) updateConfig('cloudModel', undefined);
            }}
          >
            <option value="">Local runtime</option>
            <option value="openai">OpenAI</option>
            <option value="anthropic">Anthropic</option>
            <option value="deepseek">Deepseek</option>
          </Select>
        </Field>
        {(nodeConfig?.cloudProvider as string | undefined) && (
          <Field label="Cloud model">
            <Input
              value={(nodeConfig?.cloudModel as string) ?? ''}
              onChange={(e) => updateConfig('cloudModel', e.target.value)}
              placeholder="e.g. gpt-4o, claude-3-5-sonnet-20241022, deepseek-chat"
            />
          </Field>
        )}
        <Field label="Model ID">
          <Input
            value={(nodeConfig?.modelId as string) ?? ''}
            onChange={(e) => updateConfig('modelId', e.target.value)}
            placeholder="e.g. llama3.2"
          />
        </Field>
        <Field label="Prompt">
          <Textarea
            className="rounded-md px-2.5 py-2 text-[13px] text-[var(--text-0)] resize-y"
            rows={3}
            value={(nodeConfig?.prompt as string) ?? ''}
            onChange={(e) => updateConfig('prompt', e.target.value)}
            placeholder="Enter prompt text..."
          />
        </Field>
        <Field label="Temperature">
          <Input
            type="number"
            min={0}
            max={2}
            step={0.05}
            value={(nodeConfig?.temperature as number) ?? 0.7}
            onChange={(e) => updateConfig('temperature', parseFloat(e.target.value) || 0.7)}
          />
        </Field>
        <Field label="Max tokens">
          <Input
            type="number"
            min={1}
            max={4096}
            step={1}
            value={(nodeConfig?.maxTokens as number) ?? 512}
            onChange={(e) => updateConfig('maxTokens', parseInt(e.target.value) || 512)}
          />
        </Field>
        <Field label="System prompt">
          <Textarea
            className="rounded-md px-2.5 py-2 text-[13px] text-[var(--text-0)] resize-y"
            rows={2}
            value={(nodeConfig?.systemPrompt as string) ?? ''}
            onChange={(e) => updateConfig('systemPrompt', e.target.value)}
            placeholder="Optional system prompt..."
          />
        </Field>
      </>
    );
  }

  if (nodeType === 'model.image') {
    return (
      <>
        <Field label="Execution target">
          <Select
            value={(nodeConfig?.cloudProvider as string) ?? ''}
            onChange={(e) => {
              const value = e.target.value;
              updateConfig('cloudProvider', value || undefined);
              if (!value) updateConfig('cloudModel', undefined);
            }}
          >
            <option value="">Local runtime</option>
            <option value="openai">OpenAI</option>
            <option value="stability-ai">Stability AI</option>
            <option value="replicate">Replicate</option>
          </Select>
        </Field>
        {(nodeConfig?.cloudProvider as string | undefined) && (
          <Field label="Cloud model">
            <Input
              value={(nodeConfig?.cloudModel as string) ?? ''}
              onChange={(e) => updateConfig('cloudModel', e.target.value)}
              placeholder="e.g. dall-e-3, stable-diffusion-xl"
            />
          </Field>
        )}
        <Field label="Model ID">
          <Input
            value={(nodeConfig?.modelId as string) ?? ''}
            onChange={(e) => updateConfig('modelId', e.target.value)}
            placeholder="e.g. sdxl"
          />
        </Field>
        <Field label="Prompt">
          <Textarea
            className="rounded-md px-2.5 py-2 text-[13px] text-[var(--text-0)] resize-y"
            rows={3}
            value={(nodeConfig?.prompt as string) ?? ''}
            onChange={(e) => updateConfig('prompt', e.target.value)}
            placeholder="Describe the image..."
          />
        </Field>
        <Field label="Negative prompt">
          <Textarea
            className="rounded-md px-2.5 py-2 text-[13px] text-[var(--text-0)] resize-y"
            rows={2}
            value={(nodeConfig?.negativePrompt as string) ?? ''}
            onChange={(e) => updateConfig('negativePrompt', e.target.value)}
            placeholder="What to avoid..."
          />
        </Field>
        <Field label="Steps">
          <Input
            type="number"
            min={1}
            max={150}
            value={(nodeConfig?.steps as number) ?? 20}
            onChange={(e) => updateConfig('steps', parseInt(e.target.value) || 20)}
          />
        </Field>
        <Field label="Width">
          <Input
            type="number"
            min={64}
            max={2048}
            step={64}
            value={(nodeConfig?.width as number) ?? 512}
            onChange={(e) => updateConfig('width', parseInt(e.target.value) || 512)}
          />
        </Field>
        <Field label="Height">
          <Input
            type="number"
            min={64}
            max={2048}
            step={64}
            value={(nodeConfig?.height as number) ?? 512}
            onChange={(e) => updateConfig('height', parseInt(e.target.value) || 512)}
          />
        </Field>
        <Field label="CFG Scale">
          <Input
            type="number"
            min={1}
            max={30}
            step={0.5}
            value={(nodeConfig?.cfgScale as number) ?? 7.5}
            onChange={(e) => updateConfig('cfgScale', parseFloat(e.target.value) || 7.5)}
          />
        </Field>
      </>
    );
  }

  if (nodeType === 'model.video') {
    return (
      <>
        <Field label="Model ID">
          <Input
            value={(nodeConfig?.modelId as string) ?? ''}
            onChange={(e) => updateConfig('modelId', e.target.value)}
            placeholder="e.g. svd"
          />
        </Field>
        <Field label="Prompt">
          <Textarea
            className="rounded-md px-2.5 py-2 text-[13px] text-[var(--text-0)] resize-y"
            rows={3}
            value={(nodeConfig?.prompt as string) ?? ''}
            onChange={(e) => updateConfig('prompt', e.target.value)}
            placeholder="Describe the video..."
          />
        </Field>
        <Field label="Frames">
          <Input
            type="number"
            min={1}
            max={256}
            value={(nodeConfig?.frames as number) ?? 16}
            onChange={(e) => updateConfig('frames', parseInt(e.target.value) || 16)}
          />
        </Field>
        <Field label="FPS">
          <Input
            type="number"
            min={1}
            max={60}
            value={(nodeConfig?.fps as number) ?? 20}
            onChange={(e) => updateConfig('fps', parseInt(e.target.value) || 20)}
          />
        </Field>
      </>
    );
  }

  if (nodeType === 'model.audio.tts') {
    return (
      <>
        <Field label="Text">
          <Textarea
            className="rounded-md px-2.5 py-2 text-[13px] text-[var(--text-0)] resize-y"
            rows={3}
            value={(nodeConfig?.text as string) ?? ''}
            onChange={(e) => updateConfig('text', e.target.value)}
            placeholder="Text to synthesize..."
          />
        </Field>
      </>
    );
  }

  if (nodeType === 'output.note') {
    return (
      <Field label="Note text">
        <Textarea
          className="rounded-md px-2.5 py-2 text-[13px] text-[var(--text-0)] resize-y"
          rows={3}
          value={(nodeConfig?.note as string) ?? ''}
          onChange={(e) => updateConfig('note', e.target.value)}
          placeholder="Write a note..."
        />
      </Field>
    );
  }

  if (nodeType === 'output.toast') {
    return (
      <>
        <Field label="Toast message">
          <Textarea
            className="rounded-md px-2.5 py-2 text-[13px] text-[var(--text-0)] resize-y"
            rows={3}
            value={(nodeConfig?.message as string) ?? ''}
            onChange={(e) => updateConfig('message', e.target.value)}
            placeholder="e.g. Task complete! Check the results."
          />
        </Field>
        <div className="text-[11px] text-[var(--text-3)]">
          Use {'{{'}nodeId.field{'}}'} to reference upstream outputs, e.g. {'{{'}node-abc.text{'}}'}
        </div>
      </>
    );
  }

  if (nodeType === 'output.file') {
    return (
      <>
        <Field label="Filename">
          <Input
            value={(nodeConfig?.filename as string) ?? 'results.json'}
            onChange={(e) => updateConfig('filename', e.target.value)}
            placeholder="e.g. results.json"
          />
        </Field>
        <Field label="Format">
          <Select
            value={(nodeConfig?.format as string) ?? 'json'}
            onChange={(e) => updateConfig('format', e.target.value)}
          >
            <option value="json">JSON</option>
            <option value="csv">CSV</option>
          </Select>
        </Field>
        <Field label="Data selector (optional)">
          <Input
            value={(nodeConfig?.dataSelector as string) ?? ''}
            onChange={(e) => updateConfig('dataSelector', e.target.value)}
            placeholder="e.g. node-abc.text"
          />
        </Field>
        <div className="text-[11px] text-[var(--text-3)]">
          Leave data selector empty to save the full workflow output.
        </div>
      </>
    );
  }

  if (nodeType === 'output.database') {
    return (
      <>
        <Field label="Label">
          <Input
            value={(nodeConfig?.label as string) ?? ''}
            onChange={(e) => updateConfig('label', e.target.value)}
            placeholder="e.g. My saved result"
          />
        </Field>
        <Field label="Data selector (optional)">
          <Input
            value={(nodeConfig?.dataSelector as string) ?? ''}
            onChange={(e) => updateConfig('dataSelector', e.target.value)}
            placeholder="e.g. node-abc.text"
          />
        </Field>
        <div className="text-[11px] text-[var(--text-3)]">
          Saves to the workflow results collection. Leave selector empty to save full output.
        </div>
      </>
    );
  }

  if (nodeType === 'skill') {
    const selectedSkillDef = skills.find((s) => s.id === (nodeConfig?.skillId as string));
    return (
      <>
        <Field label="Skill">
          <Select
            value={(nodeConfig?.skillId as string) ?? ''}
            onChange={(e) => updateConfig('skillId', e.target.value)}
          >
            <option value="">Select skill…</option>
            {skills
              .filter((s) => s.enabled)
              .map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
          </Select>
        </Field>
        {selectedSkillDef?.endpoint && (
          <div className="break-all text-[11px] text-[var(--text-3)]">
            URL template: <span className="font-mono">{selectedSkillDef.endpoint}</span>
          </div>
        )}
        <Field label="Input (JSON for URL placeholders + POST body)">
          <Textarea
            key={`${selectedNode?.id}-${String(nodeConfig?.skillId ?? '')}`}
            className="font-mono text-[11px]"
            rows={8}
            defaultValue={JSON.stringify((nodeConfig?.input as Record<string, unknown>) ?? {}, null, 2)}
            onChange={(e) => {
              try {
                const parsed = JSON.parse(e.target.value || '{}') as Record<string, unknown>;
                updateConfig('input', parsed);
              } catch {
                /* wait for valid JSON */
              }
            }}
          />
        </Field>
      </>
    );
  }

  if (nodeType === 'trigger.schedule') {
    return (
      <Field label="Cron expression">
        <Input
          value={(nodeConfig?.cron as string) ?? ''}
          onChange={(e) => updateConfig('cron', e.target.value)}
          placeholder="e.g. 0 6 * * *"
        />
      </Field>
    );
  }

  // ─── New node type config forms ────────────────────────────────────────

  if (nodeType === 'logic.branch') {
    const operator = (nodeConfig?.operator as string) ?? 'equals';
    return (
      <>
        <Field label="Left value">
          <Input
            value={(nodeConfig?.left as string) ?? ''}
            onChange={(e) => updateConfig('left', e.target.value)}
            placeholder="{{node-abc.text}}"
          />
        </Field>
        <Field label="Operator">
          <Select value={operator} onChange={(e) => updateConfig('operator', e.target.value)}>
            {BRANCH_OPERATORS.map((entry) => (
              <option key={entry} value={entry}>
                {entry.replace(/_/g, ' ')}
              </option>
            ))}
          </Select>
        </Field>
        {branchOperatorTakesRight(operator) && (
          <Field label="Right value">
            <Input
              value={(nodeConfig?.right as string) ?? ''}
              onChange={(e) => updateConfig('right', e.target.value)}
              placeholder="expected"
            />
          </Field>
        )}
        <div className="text-[11px] text-[var(--text-3)]">
          Both sides are rendered first — use {'{{'}nodeId.field{'}}'} to reference upstream output. The edges leaving
          this node are routed by their label: <code>true</code> or <code>false</code>, with an unlabelled edge taken
          when the comparison is true.
        </div>
      </>
    );
  }

  if (nodeType === 'logic.loop') {
    return (
      <>
        <Field label="Body workflow (run once per item)">
          <Select
            value={(nodeConfig?.workflowId as string) ?? ''}
            onChange={(e) => updateConfig('workflowId', e.target.value)}
          >
            <option value="">Select workflow…</option>
            {allWorkflows.map((entry) => (
              <option key={entry.id} value={entry.id}>
                {entry.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Iterable (JSON array, or one item per line)">
          <Textarea
            className="rounded-md px-2.5 py-2 text-[13px] text-[var(--text-0)] resize-y font-mono text-[11px]"
            rows={3}
            value={
              Array.isArray(nodeConfig?.iterable)
                ? JSON.stringify(nodeConfig.iterable, null, 2)
                : ((nodeConfig?.iterable as string) ?? '')
            }
            onChange={(e) => {
              const raw = e.target.value;
              // A JSON array is kept as an array; anything else stays text and is split into lines at
              // run time, so a half-typed array does not throw while the user is still typing.
              try {
                const parsed: unknown = JSON.parse(raw);
                updateConfig('iterable', Array.isArray(parsed) ? parsed : raw);
              } catch {
                updateConfig('iterable', raw);
              }
            }}
            placeholder={'["first", "second"] — or one item per line'}
          />
        </Field>
        <Field label="Max iterations">
          <Input
            type="number"
            min={1}
            max={1000}
            value={(nodeConfig?.maxIterations as number) ?? 10}
            onChange={(e) => updateConfig('maxIterations', parseInt(e.target.value) || 10)}
          />
        </Field>
        <div className="text-[11px] text-[var(--text-3)]">
          The body runs once per item with <code>{'{{item}}'}</code> and <code>{'{{index}}'}</code> in its context.
          Items are a JSON array or one per line, and the runner caps a loop at 200 iterations whatever this field says.
          Nodes drawn downstream of the loop run once, not per item.
        </div>
      </>
    );
  }

  if (nodeType === 'logic.transform') {
    return (
      <>
        <Field label="Template">
          <Textarea
            className="rounded-md px-2.5 py-2 text-[13px] text-[var(--text-0)] resize-y font-mono text-[11px]"
            rows={4}
            value={(nodeConfig?.template as string) ?? ''}
            onChange={(e) => updateConfig('template', e.target.value)}
            placeholder="{{node-abc.text}} — rendered and passed on as value"
          />
        </Field>
        <div className="text-[11px] text-[var(--text-3)]">
          Renders once against the upstream context and records the result as <code>value</code>. No JavaScript is
          evaluated — this is a template, not an expression.
        </div>
      </>
    );
  }

  if (nodeType === 'logic.merge') {
    return (
      <>
        <Field label="Merge strategy">
          <Select
            value={(nodeConfig?.strategy as string) ?? 'concat'}
            onChange={(e) => updateConfig('strategy', e.target.value)}
          >
            <option value="concat">Concatenate</option>
            <option value="merge">Deep merge</option>
            <option value="first">Use first</option>
            <option value="last">Use last</option>
          </Select>
        </Field>
      </>
    );
  }

  if (nodeType === 'output.email') {
    return (
      <>
        <Field label="To">
          <Input
            value={(nodeConfig?.to as string) ?? ''}
            onChange={(e) => updateConfig('to', e.target.value)}
            placeholder="user@example.com"
          />
        </Field>
        <Field label="Subject">
          <Input
            value={(nodeConfig?.subject as string) ?? ''}
            onChange={(e) => updateConfig('subject', e.target.value)}
            placeholder="Workflow result"
          />
        </Field>
        <Field label="Body template">
          <Textarea
            className="rounded-md px-2.5 py-2 text-[13px] text-[var(--text-0)] resize-y"
            rows={4}
            value={(nodeConfig?.body as string) ?? ''}
            onChange={(e) => updateConfig('body', e.target.value)}
            placeholder="The workflow completed with result: {{node-abc.text}}"
          />
        </Field>
      </>
    );
  }

  if (nodeType === 'utility.comment') {
    return (
      <Field label="Comment text">
        <Textarea
          className="rounded-md px-2.5 py-2 text-[13px] text-[var(--text-0)] resize-y"
          rows={4}
          value={(nodeConfig?.text as string) ?? ''}
          onChange={(e) => updateConfig('text', e.target.value)}
          placeholder="Use this node to document your workflow logic..."
        />
      </Field>
    );
  }

  if (nodeType === 'utility.subworkflow') {
    return (
      <>
        <Field label="Workflow">
          <Select
            value={(nodeConfig?.workflowId as string) ?? ''}
            onChange={(e) => updateConfig('workflowId', e.target.value)}
          >
            <option value="">Select workflow…</option>
            {allWorkflows.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Input mapping (JSON)">
          <Textarea
            className="rounded-md px-2.5 py-2 text-[13px] text-[var(--text-0)] resize-y font-mono text-[11px]"
            rows={3}
            value={JSON.stringify((nodeConfig?.inputMapping as Record<string, unknown>) ?? {}, null, 2)}
            onChange={(e) => {
              try {
                updateConfig('inputMapping', JSON.parse(e.target.value || '{}'));
              } catch {
                /* ignore */
              }
            }}
          />
        </Field>
      </>
    );
  }

  if (nodeType === 'utility.http') {
    const method = (nodeConfig?.method as string) ?? 'GET';
    return (
      <>
        <Field label="URL">
          <Input
            value={(nodeConfig?.url as string) ?? ''}
            onChange={(e) => updateConfig('url', e.target.value)}
            placeholder="https://api.example.com/data"
          />
        </Field>
        <Field label="Method">
          <Select value={method} onChange={(e) => updateConfig('method', e.target.value)}>
            <option value="GET">GET</option>
            <option value="POST">POST</option>
            <option value="PUT">PUT</option>
            <option value="DELETE">DELETE</option>
          </Select>
        </Field>
        {method !== 'GET' && (
          <Field label="Body (JSON)">
            <Textarea
              className="rounded-md px-2.5 py-2 text-[13px] text-[var(--text-0)] resize-y font-mono text-[11px]"
              rows={4}
              value={JSON.stringify((nodeConfig?.body as Record<string, unknown>) ?? {}, null, 2)}
              onChange={(e) => {
                try {
                  updateConfig('body', JSON.parse(e.target.value || '{}'));
                } catch {
                  /* ignore */
                }
              }}
            />
          </Field>
        )}
        <Field label="Headers (JSON)">
          <Textarea
            className="rounded-md px-2.5 py-2 text-[13px] text-[var(--text-0)] resize-y font-mono text-[11px]"
            rows={3}
            value={JSON.stringify((nodeConfig?.headers as Record<string, string>) ?? {}, null, 2)}
            onChange={(e) => {
              try {
                updateConfig('headers', JSON.parse(e.target.value || '{}'));
              } catch {
                /* ignore */
              }
            }}
          />
        </Field>
      </>
    );
  }

  // Generic fallback: show all config keys as editable fields
  if (nodeConfig && Object.keys(nodeConfig).length > 0) {
    const keys = Object.keys(nodeConfig).filter(
      (k) =>
        ![
          'originalClassType',
          'originalInputs',
          'originalNodeType',
          'originalTypeVersion',
          'originalParameters',
        ].includes(k),
    );
    return (
      <>
        {keys.map((key) => {
          const val = nodeConfig[key];
          return (
            <Field key={key} label={key}>
              <div className="flex gap-1">
                <Input value={String(val ?? '')} onChange={(e) => updateConfig(key, e.target.value)} />
                <button
                  className="relative flex h-8 w-8 cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--text-1)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)] shrink-0 text-sm text-[var(--text-3)]"
                  title={`Remove ${key}`}
                  onClick={() => removeConfigKey(key)}
                >
                  ✕
                </button>
              </div>
            </Field>
          );
        })}
      </>
    );
  }

  return (
    <Field label="Config (JSON)">
      <Textarea
        className="rounded-md px-2.5 py-2 text-[13px] text-[var(--text-0)] resize-y font-mono text-[11px]"
        rows={4}
        value={JSON.stringify(nodeConfig ?? {}, null, 2)}
        onChange={(e) => {
          try {
            const parsed = JSON.parse(e.target.value);
            // Replace all config with the parsed value
            if (selectedNode) {
              onNodesChange((nds) =>
                nds.map((n) => (n.id === selectedNode.id ? { ...n, data: { ...n.data, config: parsed } } : n)),
              );
            }
          } catch {
            /* invalid JSON - don't update */
          }
        }}
      />
    </Field>
  );
}
