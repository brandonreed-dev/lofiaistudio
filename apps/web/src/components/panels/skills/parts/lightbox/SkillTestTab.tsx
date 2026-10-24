import { useState } from 'react';
import type { Skill } from '@lofiaistudio/shared';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { api } from '@/lib/api';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { inputsFromSkill, testValuesFor } from '../../skillEditorHelpers';
import { SkillRunStatusBadge } from '../shared/SkillBadges';

interface ExecuteAnswer {
  kind?: 'http' | 'workflow' | 'internal';
  status?: number;
  result?: unknown;
  note?: string;
  run?: { workflowName?: string; status?: string };
}

/** One run this session, for the list under the output. */
interface SessionRun {
  ok: boolean;
  at: string;
  detail: string;
}

/**
 * The Test tab: run the skill with real inputs.
 *
 * The form is built from `inputsFromSkill` — the same rule the server's `buildToolParameters` uses
 * to describe the skill to an agent — so what is tested here is exactly what an agent would call.
 * The output is the server's own answer, and an internal skill says it has no executor rather than
 * pretending it ran.
 */
export function SkillTestTab({ skill }: { skill: Skill }) {
  const pushToast = useOrchestrationStore((state) => state.pushToast);
  const inputs = inputsFromSkill(skill);
  const [entered, setEntered] = useState<Record<string, string>>({});
  const [output, setOutput] = useState<string | null>(null);
  const [runs, setRuns] = useState<SessionRun[]>([]);
  const [running, setRunning] = useState(false);

  const run = async () => {
    setRunning(true);
    setOutput('Running…');
    try {
      const answer = await api<ExecuteAnswer>(`/api/skills/${skill.id}/execute`, {
        method: 'POST',
        body: JSON.stringify({ input: testValuesFor(skill, entered) }),
      });
      const rendered = renderAnswer(answer);
      setOutput(rendered.text);
      setRuns((current) =>
        [{ ok: rendered.ok, at: new Date().toLocaleTimeString(), detail: rendered.detail }, ...current].slice(0, 8),
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : 'The run failed';
      setOutput(message);
      setRuns((current) =>
        [{ ok: false, at: new Date().toLocaleTimeString(), detail: message }, ...current].slice(0, 8),
      );
      pushToast(message);
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_1.2fr]">
      <div className="flex flex-col gap-3">
        <h4 className="m-0 text-[15px] font-bold">Inputs</h4>
        {inputs.length === 0 ? (
          <p className="m-0 text-[13px] text-[var(--text-2)]">
            This skill declares no inputs — the run sends nothing and relies on the endpoint's own defaults.
          </p>
        ) : (
          inputs.map((input) => (
            <Field
              key={input.name}
              label={`${input.name}${input.required ? ' *' : ''}`}
              {...(input.description ? { hint: input.description } : {})}
            >
              <Input
                value={entered[input.name] ?? String(skill.runInputDefaults?.[input.name] ?? '')}
                onChange={(event) => setEntered((current) => ({ ...current, [input.name]: event.target.value }))}
                placeholder={input.type}
              />
            </Field>
          ))
        )}

        <button
          type="button"
          onClick={() => void run()}
          disabled={running || !skill.enabled}
          className="h-8 cursor-pointer rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white transition-colors hover:bg-[#8c6cff] disabled:cursor-not-allowed disabled:opacity-50"
        >
          {running ? 'Running…' : '▶ Run skill'}
        </button>
        {!skill.enabled && (
          <div className="text-[12px] text-[var(--red)]">This skill is disabled — enable it before testing.</div>
        )}
      </div>

      <div className="flex flex-col gap-3">
        <h4 className="m-0 text-[15px] font-bold">Output</h4>
        <pre className="m-0 max-h-[320px] min-h-[160px] overflow-auto whitespace-pre-wrap rounded-[10px] bg-[var(--bg-2)] p-3.5 font-mono text-[12px] text-[var(--text-1)]">
          {output ?? 'Run the skill to see what the server answers.'}
        </pre>

        <h4 className="m-0 text-[15px] font-bold">This session</h4>
        {runs.length === 0 ? (
          <div className="text-[13px] text-[var(--text-2)]">
            Nothing yet. Runs are recorded on the server either way, so the list and the figures update after.
          </div>
        ) : (
          <div className="flex flex-col">
            {runs.map((entry, index) => (
              <div
                key={`${entry.at}-${index}`}
                className="flex items-center gap-2 border-t border-[var(--border-c)] py-1.5 text-[12.5px] first:border-t-0"
              >
                <SkillRunStatusBadge status={entry.ok ? 'completed' : 'failed'} />
                <span className="flex-1 truncate text-[var(--text-2)]" title={entry.detail}>
                  {entry.detail}
                </span>
                <span className="text-[var(--text-3)]">{entry.at}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/** What the server's answer means, as text plus a one-line summary. */
function renderAnswer(answer: ExecuteAnswer): { text: string; ok: boolean; detail: string } {
  if (answer.kind === 'internal') {
    return {
      text: answer.note ?? 'Internal skills have no executor in this build.',
      ok: false,
      detail: 'no executor — recorded as skipped',
    };
  }
  if (answer.kind === 'workflow') {
    const name = answer.run?.workflowName ?? 'the workflow';
    const status = answer.run?.status ?? 'started';
    return {
      text: JSON.stringify(answer.run ?? answer, null, 2),
      ok: status !== 'failed',
      detail: `triggered ${name} (${status})`,
    };
  }
  const status = answer.status ?? 0;
  return {
    text: typeof answer.result === 'string' ? answer.result : JSON.stringify(answer.result ?? null, null, 2),
    ok: status >= 200 && status < 400,
    detail: `HTTP ${status}`,
  };
}
