/**
 * The Craft integration's wire and stored shapes.
 *
 * Only what is *dynamic* lives here: what is installed, what was saved, whether a session is
 * open, what tools it reports. The catalogue (names, suites, domains, flags, 17 rows) is
 * `../craftApps.ts`, which the web app imports directly — a second copy on the wire would be
 * the drift this repo keeps removing.
 */

import type { CraftAppId } from '../craftApps.js';

/** Where a session is. `error` is a real state with a reason, never a spinner for ever. */
export type CraftSessionState = 'idle' | 'connecting' | 'ready' | 'error';

/** Headless spawns the app's own engine; bridge attaches to the desktop app the user is using. */
export type CraftLaunchMode = 'headless' | 'bridge';

/**
 * What an agent may call.
 *
 * `read-only` is the default because a tool's own MCP annotation is the only claim we can
 * trust, and 26 tools of schema in every request is real context.
 */
export type CraftToolScope = 'read-only' | 'all';

/**
 * One app's saved configuration (`craftApps` collection, keyed by the app id).
 *
 * The arrays rather than a union of grant shapes: an app's contract decides which of them is
 * allowed (`craftAppConfigProblem`), and a single record keeps the merge patch and the draft
 * comparison in one place — the `IntegrationDraft` reasoning.
 */
export interface CraftAppConfig {
  id: CraftAppId;
  enabled: boolean;
  mode: CraftLaunchMode;
  /** Overrides discovery, for an install somewhere unusual. */
  cliPath?: string;
  /** Bridge port; absent means the app's own default from the catalogue. */
  bridgePort?: number;
  readRoots: string[];
  writeRoots: string[];
  /** SolidCraft's one-direction grant. */
  paths: string[];
  /** LightCraft's `--library` / Craft Anything's `--project`. */
  workdir?: string;
  allowedTools: CraftToolScope;
  createdAt: string;
  updatedAt: string;
}

/** The MCP annotations a tool declares. Absent means "no claim" — which we treat as a write. */
export interface CraftToolAnnotations {
  readOnlyHint?: boolean;
  destructiveHint?: boolean;
  idempotentHint?: boolean;
  openWorldHint?: boolean;
}

/** One tool as the app's own `tools/list` describes it. */
export interface CraftToolInfo {
  name: string;
  title?: string;
  description?: string;
  /** The tool's JSON Schema, passed to an agent verbatim — it is already the right shape. */
  inputSchema?: Record<string, unknown>;
  annotations?: CraftToolAnnotations;
}

/** One process's state, as `GET /api/craft/apps` reports it. */
export interface CraftSessionInfo {
  state: CraftSessionState;
  toolCount: number;
  serverName?: string;
  serverVersion?: string;
  lastError?: string;
  /**
   * The argv the session was started with, **token redacted**. Shown verbatim in the editor so a
   * user can see exactly which folders the app was granted.
   */
  argv?: string[];
}

/** One app's row state. The catalogue supplies everything static. */
export interface CraftAppState {
  id: CraftAppId;
  installed: boolean;
  /** Where the CLI was found, when it was. */
  cliPath?: string;
  /** The saved config, or `null` when this app has never been configured. */
  config: CraftAppConfig | null;
  session: CraftSessionInfo;
  /** True when the desktop app publishes `instance.json`, so bridge mode can work right now. */
  bridgeAvailable: boolean;
  /**
   * The Studio's `outputs/` folder, used when this app's own grant is blank.
   *
   * It is the generated-media root the Storage and Code panels already browse. Omitted for an app
   * whose contract takes no folder grant.
   */
  defaultRoot?: string;
}

/**
 * A tool call's answer.
 *
 * `truncated` is a fact, not a footnote: a render preview can be megabytes, and a caller that
 * cannot tell a cap from a short answer would treat half a document as the whole one.
 */
export interface CraftToolResult {
  text: string;
  isError: boolean;
  truncated: boolean;
}

/**
 * `GET /api/craft/apps`.
 *
 * `enabled` is the flag, answered **in the body** rather than as a 503: the panel renders all 17
 * rows and says why they are inert, which is the `GET /api/runtimes/supervisor` shape. A 503 here
 * would leave the directory with nothing to show and no sentence to explain it.
 */
export interface CraftAppsResponse {
  enabled: boolean;
  apps: CraftAppState[];
}
