import {
  CRAFT_APP_IDS,
  craftAppDefinition,
  craftArgv,
  defaultCraftAppConfig,
  type CraftAppConfig,
  type CraftAppId,
  type CraftSessionInfo,
  type CraftToolInfo,
  type CraftToolResult,
  type CraftToolScope,
} from '@lofiaistudio/shared';
import type { CraftClient, CraftTransport } from './craftClient.js';

/**
 * One session per app, and the state the panel reads.
 *
 * **Lazy, never at boot.** Nothing is spawned because the server started: a session opens when
 * something asks for one (Connect, or the first tool call from an agent) and closes after `idleMs`
 * of quiet, or at shutdown. That is the difference between "the Studio can drive 17 creative apps"
 * and "the Studio runs 17 engines".
 *
 * **Every refusal is a state, not a throw.** "Not installed", "the app is not running", "the CLI
 * refused the roots" and "the handshake timed out" all arrive as `state: 'error'` with a sentence
 * the row renders — which is why a session is built from a `CraftArgvResult`, not an argv.
 *
 * Everything with an outside effect (`locate`, `instance`, `createTransport`, `createClient`,
 * `isEnabled`) is injected, so the whole state machine is testable without a process.
 */

/** The environment flag that turns the integration on. Absent or falsy means off. */
export const CRAFT_ENV_VAR = 'LOFIAISTUDIO_CRAFT';

/** True when `LOFIAISTUDIO_CRAFT` asks for the Craft integration. */
export function craftEnabled(source: NodeJS.ProcessEnv = process.env): boolean {
  const value = source[CRAFT_ENV_VAR]?.trim().toLowerCase();
  return value === '1' || value === 'true' || value === 'yes';
}

/**
 * How long a session may sit unused before it is closed.
 *
 * Ten minutes: long enough that a conversation with an agent does not respawn a 120 MB engine
 * between turns, short enough that an untouched app is not holding memory all afternoon.
 */
export const DEFAULT_CRAFT_IDLE_MS = 10 * 60_000;

export interface CraftSessionDeps {
  /** The stored config for an app, or `undefined` when it has never been configured. */
  readConfig: (id: CraftAppId) => CraftAppConfig | undefined;
  /** Where the CLI is. Honours a stored override, then discovery. */
  locate: (id: CraftAppId, config: CraftAppConfig | undefined) => string | undefined;
  /** The running desktop app's control port and token, when it publishes one. */
  instance: (id: CraftAppId) => { port: number; token: string } | undefined;
  createTransport: (cliPath: string, argv: string[]) => CraftTransport;
  createClient: (transport: CraftTransport) => CraftClient;
  isEnabled: () => boolean;
  /**
   * The folder a root-taking app uses when its own grant is blank.
   *
   * Optional so the state-machine tests can drive argv without a filesystem; the real dependency
   * returns the configured `outputs/` folder and creates it. It is only consulted for a launch that
   * actually takes roots, so a bridge that refuses them never creates a folder it cannot use.
   */
  defaultRoot?: (id: CraftAppId) => string | undefined;
  now?: () => number;
  idleMs?: number;
  /**
   * Told after every tool call, for the one Activity row (`craft.tool.called`).
   *
   * It carries the app, the tool and a measured duration — **never the arguments**: an argument can
   * be a document path or a mailbox body, and an activity row is stored and rendered.
   */
  onCall?: (call: CraftCallRecord) => void;
}

/** What one call reports, and all it reports. */
export interface CraftCallRecord {
  appId: CraftAppId;
  tool: string;
  ok: boolean;
  durationMs: number;
  error?: string;
}

/** An app an agent may use, with the tools it may see. */
export interface CraftAgentApp {
  id: CraftAppId;
  name: string;
  allowedTools: CraftToolScope;
  tools: CraftToolInfo[];
}

export interface CraftRegistry {
  /** False when the flag is off; every route answers 503 rather than hiding the rows. */
  available: () => boolean;
  /** The app's state, without opening a session. */
  state: (id: CraftAppId) => CraftSessionInfo;
  /** The tools a ready session has already read. Empty otherwise. */
  tools: (id: CraftAppId) => CraftToolInfo[];
  /**
   * Apps an agent may call: **enabled in the config and holding a ready session**.
   *
   * Deliberately not "every enabled app": listing tools means asking the app, and spawning 17
   * engines because an agent might want one is not a thing this build does. A human presses
   * Connect (or a previous call left the session up), and the tools appear.
   */
  agentApps: () => CraftAgentApp[];
  /** One tool from a ready session, for the route's approval decision. */
  toolFor: (id: CraftAppId, tool: string) => CraftToolInfo | undefined;
  connect: (id: CraftAppId) => Promise<CraftSessionInfo>;
  disconnect: (id: CraftAppId) => void;
  /** Call one tool, opening the session first when the app is enabled. */
  callTool: (id: CraftAppId, tool: string, args?: Record<string, unknown>) => Promise<CraftToolResult>;
  /** Close every session. Wired into shutdown beside the supervised runtimes. */
  disposeAll: () => Promise<void>;
}

interface Session {
  client: CraftClient;
  info: CraftSessionInfo;
  lastUsed: number;
  idle?: ReturnType<typeof setTimeout>;
}

export function createCraftRegistry(deps: CraftSessionDeps): CraftRegistry {
  const now = deps.now ?? (() => Date.now());
  const idleMs = deps.idleMs ?? DEFAULT_CRAFT_IDLE_MS;
  const sessions = new Map<CraftAppId, Session>();

  function fail(reason: string): CraftSessionInfo {
    return { state: 'error', toolCount: 0, lastError: reason };
  }

  function close(id: CraftAppId): void {
    const session = sessions.get(id);
    if (!session) return;
    sessions.delete(id);
    if (session.idle) clearTimeout(session.idle);
    session.client.dispose();
  }

  /** Arm the idle close. Re-armed on every use, so a working session never times out mid-turn. */
  function touch(id: CraftAppId): void {
    const session = sessions.get(id);
    if (!session) return;
    session.lastUsed = now();
    if (session.idle) clearTimeout(session.idle);
    const timer = setTimeout(() => {
      const current = sessions.get(id);
      if (!current) return;
      if (now() - current.lastUsed < idleMs) {
        touch(id);
        return;
      }
      close(id);
    }, idleMs);
    (timer as { unref?: () => void }).unref?.();
    session.idle = timer;
  }

  /**
   * The argv, with a secret value hidden.
   *
   * The token is shown to the panel as `•••••` when the CLI takes its value inline. Where the CLI
   * offers a token *file* the value is a path, which is safe and useful to see.
   */
  function redactedArgv(id: CraftAppId, argv: string[]): string[] {
    const token = craftAppDefinition(id)?.token;
    if (!token || token.fileFlag) return argv;
    const at = argv.indexOf(token.valueFlag);
    if (at === -1 || at + 1 >= argv.length) return argv;
    return [...argv.slice(0, at + 1), '•••••', ...argv.slice(at + 2)];
  }

  /** Build and start one session. Returns the state either way — a refusal is not an exception. */
  async function open(id: CraftAppId): Promise<CraftSessionInfo> {
    const def = craftAppDefinition(id);
    if (!def) return fail('That is not a Craft app this build knows.');

    if (!deps.isEnabled()) {
      return fail(`The Craft integration is off. Set ${CRAFT_ENV_VAR}=1 to use it.`);
    }

    const config = deps.readConfig(id) ?? defaultCraftAppConfig(id, new Date().toISOString());
    const bridge = config.mode === 'bridge' ? deps.instance(id) : undefined;
    if (config.mode === 'bridge' && !bridge) {
      return fail(`${def.name} is not running, or is not publishing a control port. Open it and connect again.`);
    }

    /**
     * A blank grant defaults to the Studio's configured `outputs/` folder.
     *
     * The default is applied **only when the app has no folder grant at all**: a user who set a read
     * root but deliberately left write empty has made a choice, and inventing a write root would be a
     * different one. Bridge mode that refuses roots is skipped, because the running app enforces its
     * own grants and a folder we create would never reach its argv.
     */
    const usesRoots = !(config.mode === 'bridge' && def.bridge?.refusesRoots);
    const readRoots = config.readRoots ?? [];
    const writeRoots = config.writeRoots ?? [];
    const paths = config.paths ?? [];
    const needsDefault =
      usesRoots &&
      ((def.grants.kind === 'read-write-roots' && readRoots.length === 0 && writeRoots.length === 0) ||
        (def.grants.kind === 'paths' && paths.length === 0) ||
        (def.grants.kind === 'workdir' && !config.workdir));
    // Not even looked up when an explicit grant exists: the real dependency creates the folder, and a
    // folder nothing will use is a side effect without a purpose.
    const defaultRoot = needsDefault ? deps.defaultRoot?.(id) : undefined;
    const effectiveReadRoots = def.grants.kind === 'read-write-roots' && defaultRoot ? [defaultRoot] : readRoots;
    const effectiveWriteRoots = def.grants.kind === 'read-write-roots' && defaultRoot ? [defaultRoot] : writeRoots;
    const effectivePaths = def.grants.kind === 'paths' && defaultRoot ? [defaultRoot] : paths;
    const effectiveWorkdir = def.grants.kind === 'workdir' && defaultRoot ? defaultRoot : config.workdir;

    const built = craftArgv(def, {
      mode: config.mode,
      ...(bridge ? { bridgePort: config.bridgePort ?? bridge.port, bridgeToken: bridge.token } : {}),
      readRoots: effectiveReadRoots,
      writeRoots: effectiveWriteRoots,
      paths: effectivePaths,
      ...(effectiveWorkdir ? { workdir: effectiveWorkdir } : {}),
    });
    if (!built.ok) return fail(built.reason);

    const cliPath = config.cliPath?.trim() || deps.locate(id, config);
    if (!cliPath) {
      return fail(`${def.name} is not installed on this machine, so there is no "${def.cli}" to run.`);
    }

    const argv = redactedArgv(id, built.argv);
    const transport = deps.createTransport(cliPath, built.argv);
    const client = deps.createClient(transport);
    const session: Session = {
      client,
      info: { state: 'connecting', toolCount: 0, argv },
      lastUsed: now(),
    };
    sessions.set(id, session);

    try {
      const server = await client.initialize();
      const tools = await client.listTools();
      session.info = {
        state: 'ready',
        toolCount: tools.length,
        ...(server.name ? { serverName: server.name } : {}),
        ...(server.version ? { serverVersion: server.version } : {}),
        argv,
      };
      touch(id);
      return { ...session.info };
    } catch (error) {
      // A session that failed its handshake is closed, not left half-open: the next Connect must
      // start from a clean process rather than reusing a client whose protocol state is unknown.
      close(id);
      const reason = error instanceof Error ? error.message : String(error);
      return fail(`${def.name} did not start: ${reason}`);
    }
  }

  return {
    available: () => deps.isEnabled(),

    state(id) {
      const session = sessions.get(id);
      if (session) return { ...session.info };
      if (!deps.isEnabled()) return fail(`The Craft integration is off. Set ${CRAFT_ENV_VAR}=1 to use it.`);
      return { state: 'idle', toolCount: 0 };
    },

    tools(id) {
      const session = sessions.get(id);
      return session?.info.state === 'ready' ? session.client.tools() : [];
    },

    toolFor(id, tool) {
      const session = sessions.get(id);
      if (session?.info.state !== 'ready') return undefined;
      return session.client.tools().find((entry) => entry.name === tool);
    },

    agentApps() {
      if (!deps.isEnabled()) return [];
      const apps: CraftAgentApp[] = [];
      for (const id of CRAFT_APP_IDS) {
        const config = deps.readConfig(id);
        if (!config?.enabled) continue;
        const session = sessions.get(id);
        if (session?.info.state !== 'ready') continue;
        apps.push({
          id,
          name: craftAppDefinition(id)?.name ?? id,
          allowedTools: config.allowedTools,
          tools: session.client.tools(),
        });
      }
      return apps;
    },

    async connect(id) {
      const session = sessions.get(id);
      if (session?.info.state === 'ready' || session?.info.state === 'connecting') {
        touch(id);
        return { ...session.info };
      }
      return open(id);
    },

    disconnect(id) {
      close(id);
    },

    async callTool(id, tool, args = {}) {
      const startedAt = now();
      /** Report the call without letting a listener fail it — the `onUsage`/`onTool` rule. */
      const report = (ok: boolean, error?: string): void => {
        if (!deps.onCall) return;
        try {
          deps.onCall({ appId: id, tool, ok, durationMs: Math.max(0, now() - startedAt), ...(error ? { error } : {}) });
        } catch {
          // An activity row that cannot be written is not a failed tool call.
        }
      };

      try {
        let session = sessions.get(id);
        if (!session || session.info.state !== 'ready') {
          const state = await open(id);
          if (state.state !== 'ready') throw new Error(state.lastError ?? 'The Craft session is not ready.');
          session = sessions.get(id);
        }
        if (!session) throw new Error('The Craft session is not ready.');
        touch(id);
        const result = await session.client.callTool(tool, args);
        report(!result.isError, result.isError ? 'the app reported an error' : undefined);
        return result;
      } catch (error) {
        report(false, error instanceof Error ? error.message : String(error));
        throw error;
      }
    },

    async disposeAll() {
      for (const id of [...sessions.keys()]) close(id);
    },
  };
}
