import type { Node, Edge } from "@xyflow/react";
import type { Skill, Workflow as WorkflowType } from "@lofiaistudio/shared";
import { Field } from "@/components/ui/field";

interface RenderConfigFieldsProps {
  nodeType: string | undefined;
  nodeConfig: Record<string, unknown> | undefined;
  updateConfig: (key: string, value: unknown) => void;
  removeConfigKey: (key: string) => void;
  selectedNode: Node | null;
  onNodesChange: React.Dispatch<React.SetStateAction<Node[]>>;
  skills: Skill[];
  allWorkflows: WorkflowType[];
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
}: RenderConfigFieldsProps) {
    if (!nodeType) return null;

    // Type-specific config editors
    if (nodeType === 'model.text') {
      return (
        <>
          <Field label="Execution target">
            <select
              className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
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
            </select>
          </Field>
          {(nodeConfig?.cloudProvider as string | undefined) && (
            <Field label="Cloud model">
              <input
                className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
                value={(nodeConfig?.cloudModel as string) ?? ''}
                onChange={(e) => updateConfig('cloudModel', e.target.value)}
                placeholder="e.g. gpt-4o, claude-3-5-sonnet-20241022, deepseek-chat"
              />
            </Field>
          )}
          <Field label="Model ID">
            <input
              className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
              value={(nodeConfig?.modelId as string) ?? ''}
              onChange={(e) => updateConfig('modelId', e.target.value)}
              placeholder="e.g. llama3.2"
            />
          </Field>
          <Field label="Prompt">
            <textarea
              className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
              rows={3}
              value={(nodeConfig?.prompt as string) ?? ''}
              onChange={(e) => updateConfig('prompt', e.target.value)}
              placeholder="Enter prompt text..."
            />
          </Field>
          <Field label="Temperature">
            <input
              className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
              type="number"
              min={0}
              max={2}
              step={0.05}
              value={(nodeConfig?.temperature as number) ?? 0.7}
              onChange={(e) => updateConfig('temperature', parseFloat(e.target.value) || 0.7)}
            />
          </Field>
          <Field label="Max tokens">
            <input
              className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
              type="number"
              min={1}
              max={4096}
              step={1}
              value={(nodeConfig?.maxTokens as number) ?? 512}
              onChange={(e) => updateConfig('maxTokens', parseInt(e.target.value) || 512)}
            />
          </Field>
          <Field label="System prompt">
            <textarea
              className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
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
            <select
              className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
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
            </select>
          </Field>
          {(nodeConfig?.cloudProvider as string | undefined) && (
            <Field label="Cloud model">
              <input
                className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
                value={(nodeConfig?.cloudModel as string) ?? ''}
                onChange={(e) => updateConfig('cloudModel', e.target.value)}
                placeholder="e.g. dall-e-3, stable-diffusion-xl"
              />
            </Field>
          )}
          <Field label="Model ID">
            <input
              className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
              value={(nodeConfig?.modelId as string) ?? ''}
              onChange={(e) => updateConfig('modelId', e.target.value)}
              placeholder="e.g. sdxl"
            />
          </Field>
          <Field label="Prompt">
            <textarea
              className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
              rows={3}
              value={(nodeConfig?.prompt as string) ?? ''}
              onChange={(e) => updateConfig('prompt', e.target.value)}
              placeholder="Describe the image..."
            />
          </Field>
          <Field label="Negative prompt">
            <textarea
              className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
              rows={2}
              value={(nodeConfig?.negativePrompt as string) ?? ''}
              onChange={(e) => updateConfig('negativePrompt', e.target.value)}
              placeholder="What to avoid..."
            />
          </Field>
          <Field label="Steps">
            <input
              className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
              type="number"
              min={1}
              max={150}
              value={(nodeConfig?.steps as number) ?? 20}
              onChange={(e) => updateConfig('steps', parseInt(e.target.value) || 20)}
            />
          </Field>
          <Field label="Width">
            <input
              className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
              type="number"
              min={64}
              max={2048}
              step={64}
              value={(nodeConfig?.width as number) ?? 512}
              onChange={(e) => updateConfig('width', parseInt(e.target.value) || 512)}
            />
          </Field>
          <Field label="Height">
            <input
              className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
              type="number"
              min={64}
              max={2048}
              step={64}
              value={(nodeConfig?.height as number) ?? 512}
              onChange={(e) => updateConfig('height', parseInt(e.target.value) || 512)}
            />
          </Field>
          <Field label="CFG Scale">
            <input
              className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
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
            <input
              className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
              value={(nodeConfig?.modelId as string) ?? ''}
              onChange={(e) => updateConfig('modelId', e.target.value)}
              placeholder="e.g. svd"
            />
          </Field>
          <Field label="Prompt">
            <textarea
              className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
              rows={3}
              value={(nodeConfig?.prompt as string) ?? ''}
              onChange={(e) => updateConfig('prompt', e.target.value)}
              placeholder="Describe the video..."
            />
          </Field>
          <Field label="Frames">
            <input
              className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
              type="number"
              min={1}
              max={256}
              value={(nodeConfig?.frames as number) ?? 16}
              onChange={(e) => updateConfig('frames', parseInt(e.target.value) || 16)}
            />
          </Field>
          <Field label="FPS">
            <input
              className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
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
            <textarea
              className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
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
          <textarea
            className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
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
            <textarea
              className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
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
            <input
              className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
              value={(nodeConfig?.filename as string) ?? 'results.json'}
              onChange={(e) => updateConfig('filename', e.target.value)}
              placeholder="e.g. results.json"
            />
          </Field>
          <Field label="Format">
            <select
              className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
              value={(nodeConfig?.format as string) ?? 'json'}
              onChange={(e) => updateConfig('format', e.target.value)}
            >
              <option value="json">JSON</option>
              <option value="csv">CSV</option>
            </select>
          </Field>
          <Field label="Data selector (optional)">
            <input
              className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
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
            <input
              className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
              value={(nodeConfig?.label as string) ?? ''}
              onChange={(e) => updateConfig('label', e.target.value)}
              placeholder="e.g. My saved result"
            />
          </Field>
          <Field label="Data selector (optional)">
            <input
              className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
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
            <select
              className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
              value={(nodeConfig?.skillId as string) ?? ''}
              onChange={(e) => updateConfig('skillId', e.target.value)}
            >
              <option value="">Select skillâ€¦</option>
              {skills.filter((s) => s.enabled).map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </Field>
          {selectedSkillDef?.endpoint && (
            <div className="break-all text-[11px] text-[var(--text-3)]">
              URL template: <span className="font-mono">{selectedSkillDef.endpoint}</span>
            </div>
          )}
          <Field label="Input (JSON for URL placeholders + POST body)">
            <textarea
              key={`${selectedNode?.id}-${String(nodeConfig?.skillId ?? '')}`}
              className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors font-mono text-[11px]"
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
          <input
            className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
            value={(nodeConfig?.cron as string) ?? ''}
            onChange={(e) => updateConfig('cron', e.target.value)}
            placeholder="e.g. 0 6 * * *"
          />
        </Field>
      );
    }

    // â”€â”€â”€ New node type config forms â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

    if (nodeType === 'logic.branch') {
      return (
        <>
          <Field label="Condition (JS expression)">
            <textarea
              className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
              rows={3}
              value={(nodeConfig?.condition as string) ?? ''}
              onChange={(e) => updateConfig('condition', e.target.value)}
              placeholder="e.g. output.text.length > 100"
            />
          </Field>
          <div className="text-[11px] text-[var(--text-3)]">
            Use {'{{'}nodeId.field{'}}'} to reference upstream outputs. If true, follows the first output; otherwise the second.
          </div>
        </>
      );
    }

    if (nodeType === 'logic.loop') {
      return (
        <>
          <Field label="Iterable (JSON array)">
            <textarea
              className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors font-mono text-[11px]"
              rows={3}
              value={JSON.stringify((nodeConfig?.iterable as unknown[]) ?? [], null, 2)}
              onChange={(e) => {
                try { updateConfig('iterable', JSON.parse(e.target.value || '[]')); } catch {/* ignore */}
              }}
              placeholder='["item1", "item2", "item3"]'
            />
          </Field>
          <Field label="Max iterations">
            <input
              className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
              type="number"
              min={1}
              max={1000}
              value={(nodeConfig?.maxIterations as number) ?? 10}
              onChange={(e) => updateConfig('maxIterations', parseInt(e.target.value) || 10)}
            />
          </Field>
        </>
      );
    }

    if (nodeType === 'logic.transform') {
      return (
        <>
          <Field label="Transform expression (JS)">
            <textarea
              className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors font-mono text-[11px]"
              rows={4}
              value={(nodeConfig?.expression as string) ?? ''}
              onChange={(e) => updateConfig('expression', e.target.value)}
              placeholder="e.g. (input) => ({ result: input.toUpperCase() })"
            />
          </Field>
          <div className="text-[11px] text-[var(--text-3)]">
            Receives upstream data as `input` parameter. Return transformed data.
          </div>
        </>
      );
    }

    if (nodeType === 'logic.merge') {
      return (
        <>
          <Field label="Merge strategy">
            <select className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors" value={(nodeConfig?.strategy as string) ?? 'concat'} onChange={(e) => updateConfig('strategy', e.target.value)}>
              <option value="concat">Concatenate</option>
              <option value="merge">Deep merge</option>
              <option value="first">Use first</option>
              <option value="last">Use last</option>
            </select>
          </Field>
        </>
      );
    }

    if (nodeType === 'output.email') {
      return (
        <>
          <Field label="To">
            <input className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors" value={(nodeConfig?.to as string) ?? ''} onChange={(e) => updateConfig('to', e.target.value)} placeholder="user@example.com" />
          </Field>
          <Field label="Subject">
            <input className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors" value={(nodeConfig?.subject as string) ?? ''} onChange={(e) => updateConfig('subject', e.target.value)} placeholder="Workflow result" />
          </Field>
          <Field label="Body template">
            <textarea
              className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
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
          <textarea
            className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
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
            <select className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors" value={(nodeConfig?.workflowId as string) ?? ''} onChange={(e) => updateConfig('workflowId', e.target.value)}>
              <option value="">Select workflowâ€¦</option>
              {allWorkflows.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
            </select>
          </Field>
          <Field label="Input mapping (JSON)">
            <textarea
              className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors font-mono text-[11px]"
              rows={3}
              value={JSON.stringify((nodeConfig?.inputMapping as Record<string, unknown>) ?? {}, null, 2)}
              onChange={(e) => {
                try { updateConfig('inputMapping', JSON.parse(e.target.value || '{}')); } catch {/* ignore */}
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
            <input className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors" value={(nodeConfig?.url as string) ?? ''} onChange={(e) => updateConfig('url', e.target.value)} placeholder="https://api.example.com/data" />
          </Field>
          <Field label="Method">
            <select className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors" value={method} onChange={(e) => updateConfig('method', e.target.value)}>
              <option value="GET">GET</option>
              <option value="POST">POST</option>
              <option value="PUT">PUT</option>
              <option value="DELETE">DELETE</option>
            </select>
          </Field>
          {method !== 'GET' && (
            <Field label="Body (JSON)">
              <textarea
                className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors font-mono text-[11px]"
                rows={4}
                value={JSON.stringify((nodeConfig?.body as Record<string, unknown>) ?? {}, null, 2)}
                onChange={(e) => {
                  try { updateConfig('body', JSON.parse(e.target.value || '{}')); } catch {/* ignore */}
                }}
              />
            </Field>
          )}
          <Field label="Headers (JSON)">
            <textarea
              className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors font-mono text-[11px]"
              rows={3}
              value={JSON.stringify((nodeConfig?.headers as Record<string, string>) ?? {}, null, 2)}
              onChange={(e) => {
                try { updateConfig('headers', JSON.parse(e.target.value || '{}')); } catch {/* ignore */}
              }}
            />
          </Field>
        </>
      );
    }

    // Generic fallback: show all config keys as editable fields
    if (nodeConfig && Object.keys(nodeConfig).length > 0) {
      const keys = Object.keys(nodeConfig).filter(
        (k) => !['originalClassType', 'originalInputs', 'originalNodeType', 'originalTypeVersion', 'originalParameters'].includes(k),
      );
      return (
        <>
          {keys.map((key) => {
            const val = nodeConfig[key];
            return (
              <Field key={key} label={key}>
                <div className="flex gap-1">
                  <input
                    className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
                    value={String(val ?? '')}
                    onChange={(e) => updateConfig(key, e.target.value)}
                  />
                  <button
                    className="relative flex h-8 w-8 cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--text-1)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)] shrink-0 text-sm text-[var(--text-3)]"
                    title={`Remove ${key}`}
                    onClick={() => removeConfigKey(key)}
                  >
                    âœ•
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
        <textarea
          className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors font-mono text-[11px]"
          rows={4}
          value={JSON.stringify(nodeConfig ?? {}, null, 2)}
          onChange={(e) => {
            try {
              const parsed = JSON.parse(e.target.value);
              // Replace all config with the parsed value
              if (selectedNode) {
                onNodesChange((nds) =>
                  nds.map((n) =>
                    n.id === selectedNode.id
                      ? { ...n, data: { ...n.data, config: parsed } }
                      : n,
                  ),
                );
              }
            } catch { /* invalid JSON - don't update */ }
          }}
        />
      </Field>
    );
  };