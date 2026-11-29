import {
  craftToolName,
  craftToolNeedsApproval,
  type CraftAppId,
  type CraftToolInfo,
  type CraftToolResult,
} from '@lofiaistudio/shared';
import type { CraftAgentApp } from '../services/craft/craftRegistry.js';

/**
 * The Craft tools an agent may call.
 *
 * **The name is namespaced** — `c_<app>_<tool>` — because `doc_new` exists in all 17 apps, and a tool
 * list is one flat namespace.
 *
 * **The schema is the app's own `inputSchema`, verbatim.** It is already the JSON Schema the tool
 * loop hands a model, so re-deriving parameters from anything else would be a second, worse copy of
 * a contract this file does not own.
 *
 * **The read-only default is enforced here, not by the prompt.** With `allowedTools: 'read-only'` a
 * tool whose own annotations do not say `readOnlyHint: true` is simply not in the list, so a model
 * never sees a call it would have to be stopped from making. `'all'` shows everything and relies on
 * the approval gate, which is what `toolPolicy` is for.
 */

/** One tool, resolved to the app it belongs to. */
export interface CraftToolCall {
  appId: CraftAppId;
  appName: string;
  tool: CraftToolInfo;
}

/**
 * Where a surface gets its Craft tools from.
 *
 * `apps` are already scoped by the caller — that is the point: a surface with an approver passes
 * `craftRegistry.agentApps()` as-is, and one without passes the same list narrowed to `'read-only'`.
 */
export interface CraftToolAccess {
  apps: CraftAgentApp[];
  call: (appId: CraftAppId, tool: string, args: Record<string, unknown>) => Promise<CraftToolResult>;
}

/**
 * Narrow an app list to its reading tools.
 *
 * **This is what a surface with no approver gets.** A room turn, a scheduled task and a workflow node
 * have nobody to ask, and a question nobody answers is a no — so the writing tools are not offered at
 * all rather than offered and then refused. The loop's gate would skip them anyway (that is pinned in
 * `runner.test.ts`); removing them from the list also keeps them out of the prompt, which is the
 * difference between "cannot" and "was told not to".
 */
export function readOnlyCraftApps(apps: readonly CraftAgentApp[]): CraftAgentApp[] {
  return apps.map((app) => ({ ...app, allowedTools: 'read-only' as const }));
}

/** A description long enough to be useful and short enough not to swamp the prompt. */
const MAX_DESCRIPTION_CHARS = 400;

function describe(app: CraftAgentApp, tool: CraftToolInfo): string {
  const title = tool.title ?? tool.name;
  const body = tool.description ? `${title}. ${tool.description}` : title;
  const text = `${app.name} — ${body}`.replace(/\s+/g, ' ').trim();
  return text.length > MAX_DESCRIPTION_CHARS ? `${text.slice(0, MAX_DESCRIPTION_CHARS - 1)}…` : text;
}

/**
 * Whether one tool belongs in an app's visible list.
 *
 * The same rule `buildCraftTools` applies, exported so the capability prompt and the tool loop cannot
 * disagree about what an agent can call. A read-only app contributes no writing tool at all, so the
 * model is never told about a call it would have to be stopped from making.
 */
export function craftToolVisible(app: CraftAgentApp, tool: CraftToolInfo): boolean {
  return app.allowedTools !== 'read-only' || !craftToolNeedsApproval(tool);
}

/** The tools an agent would actually be offered for this app. */
export function visibleCraftTools(app: CraftAgentApp): CraftToolInfo[] {
  return app.tools.filter((tool) => craftToolVisible(app, tool));
}

export function buildCraftTools(apps: readonly CraftAgentApp[]): {
  tools: unknown[];
  toolNameToCraft: Map<string, CraftToolCall>;
} {
  const toolNameToCraft = new Map<string, CraftToolCall>();
  const tools: unknown[] = [];

  for (const app of apps) {
    for (const tool of app.tools) {
      // The scope, applied where the list is built: a read-only app contributes no writing tool at
      // all, so the model cannot ask for one.
      if (!craftToolVisible(app, tool)) continue;

      const name = craftToolName(app.id, tool.name);
      toolNameToCraft.set(name, { appId: app.id, appName: app.name, tool });
      tools.push({
        type: 'function',
        function: {
          name,
          description: describe(app, tool),
          parameters: tool.inputSchema ?? { type: 'object', properties: {} },
        },
      });
    }
  }

  return { tools, toolNameToCraft };
}

/**
 * Run one call and shape the answer for the loop.
 *
 * The result is an object rather than a bare string so the model can see three distinct facts: what
 * the app said, whether the app reported an error, and whether the answer was cut short. A tool that
 * failed throws, and the loop's own catch turns it into `{ error }` with the tool's words.
 */
export async function invokeCraftTool(
  call: CraftToolCall,
  args: Record<string, unknown>,
  invoke: (appId: CraftAppId, tool: string, args: Record<string, unknown>) => Promise<CraftToolResult>,
): Promise<Record<string, unknown>> {
  const result = await invoke(call.appId, call.tool.name, args);
  return {
    app: call.appName,
    tool: call.tool.name,
    text: result.text,
    ...(result.isError ? { isError: true } : {}),
    ...(result.truncated ? { truncated: true } : {}),
  };
}
