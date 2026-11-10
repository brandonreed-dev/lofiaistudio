/**
 * The Craft suite: every desktop app whose CLI serves an MCP server, and the exact
 * argv it takes to start one.
 *
 * **Why this module exists.** Each Craft app ships `<app>-cli` with a `mcp` subcommand
 * that speaks JSON-RPC 2.0 over stdio — headless, or bridged to the running desktop app.
 * That is the whole integration: LoFi AI Studio becomes an MCP *client*. But the flag
 * vocabulary is **not** uniform, and the differences are not cosmetic:
 *
 * | App | Bridge flag | Token | File grants |
 * | --- | --- | --- | --- |
 * | PhotoCraft | `--bridge <port>` | `--control-token-file` | `--automation-read-root` / `-write-root` |
 * | FigCraft | `--attach` | — | `--automation-*` |
 * | FilmCraft | `--bridge 127.0.0.1:<port>` | — | — |
 * | SoundCraft · DesignCraft · DeckCraft | `--connect <port>` | — | `--automation-*` |
 * | VectorCraft · CADCraft · WordCraft · LightCraft | `--connect <host:port>` | — | mixed / none |
 * | TextureCraft · MaterialCraft | `--bridge <port>` | `--token` | `--read-root` / `--write-root` |
 * | SolidCraft | `--connect 127.0.0.1:<port>` | `--token` | `--allow-path` (one direction) |
 * | Craft Anything | **none** | — | **none** — `--restricted` / `--project` instead |
 *
 * So this is a **table of verified contracts**, not one formula with a dialect switch.
 * Every field below was read from that binary's own `<cli> mcp --help` on an installed
 * 0.22.0 suite — `craftApps.contract.test.ts` re-reads those help pages when the apps are
 * installed, because a table of a third party's flags rots the moment they rename one and
 * nothing else here would notice.
 *
 * **Why no new dependency.** The transport is newline-delimited JSON-RPC over a pipe. The
 * repo has chosen a dependency-free protocol module over a package every time it had the
 * choice (`adapters/sse.ts`, `adapters/wav.ts`, `services/social/xClient.ts` and its
 * RFC 5849 signer), and an injected line transport is what makes every branch testable
 * without spawning a process.
 *
 * **Why the config lives here and the argv is a pure function.** The UI must render the
 * fields a given app can *actually* take — a "Write root" box for CADCraft (no grants) or
 * for SolidCraft (one direction) would be a control that cannot act, which
 * `docs/refactor/06-conventions.md` §8 forbids. `craftPermissionFields()` is therefore the
 * single answer, and the validator refuses a stored config the app cannot honour.
 *
 * Deliberately absent: **document extensions** (a file-type hand-off nothing reads yet, and
 * only some apps name theirs in `--help` — a half-filled table is worse than none), and
 * **`solvecraft`** (the binary prints *"deprecated … use solidcraft-cli"*, so listing it
 * would offer a second connection to one app).
 */

import type { CraftAppConfig } from './types/craft.js';

/** Which family an app belongs to. Both ship the same `mcp` subcommand; the suite is display-only. */
export type CraftSuite = 'artcraft' | 'craft-tools';

/** What an app edits — the row's subtitle, and nothing else. */
export type CraftDomain =
  | 'image'
  | 'vector'
  | 'audio'
  | 'video'
  | 'layout'
  | 'document'
  | 'presentation'
  | 'spreadsheet'
  | 'cad'
  | 'effects'
  | 'lighting'
  | 'pdf'
  | '3d'
  | 'texture'
  | 'material'
  | 'investigation';

/** How a bridge address is spelled. `'port'` is a bare number; `'address'` is `host:port`. */
export type CraftPortShape = 'port' | 'address';

/** The bridge contract, or `null` for an app whose CLI has no bridge at all. */
export interface CraftBridgeContract {
  /** `--bridge`, `--attach` or `--connect` — whatever this CLI prints. */
  flag: string;
  port: CraftPortShape;
  /** The port the CLI reaches for when none is given, when its help states one. */
  defaultPort?: number;
  /**
   * True where the CLI's own help says the roots are refused or conflict with the bridge
   * ("Refuses the automation roots", "they conflict with --connect"). The builder then omits
   * them in bridge mode: the running app enforces its own grants, and passing ours would be
   * an argv the CLI rejects.
   */
  refusesRoots: boolean;
}

/**
 * What kind of file access an app accepts.
 *
 * - `read-write-roots` — a read root and a write root, per direction.
 * - `paths` — one direction only (`--allow-path`), so the UI must not promise a split.
 * - `workdir` — a single working folder (`--library`, `--project`).
 * - `none` — the app's own settings decide; a grant field here would write nothing.
 */
export type CraftGrantKind = 'read-write-roots' | 'paths' | 'workdir' | 'none';

export interface CraftGrantContract {
  kind: CraftGrantKind;
  readFlag?: string;
  writeFlag?: string;
  pathFlag?: string;
  workdirFlag?: string;
  /** Whether the same flag may be given more than once. */
  repeatable: boolean;
}

/** The token flag, when the CLI takes one. `fileFlag` is preferred: argv is visible in the process table. */
export interface CraftTokenContract {
  valueFlag: string;
  fileFlag?: string;
}

export interface CraftAppDefinition {
  id: CraftAppId;
  name: string;
  suite: CraftSuite;
  /** Executable stem — `photocraft-cli`. The platform suffix is added by discovery. */
  cli: string;
  /** Desktop executable stem, and the folder stem most apps write their settings into. */
  binary: string;
  /** Folder under each platform's program directory, POSIX-separated. */
  installDir: string;
  /**
   * The folder under the platform's *config* directory holding `instance.json`
   * (`{ pid, port, token }`) while the desktop app runs with a control port.
   *
   * Only set where it was observed on a real install — discovery falls back to a
   * case-insensitive match on `binary`, so a missing value degrades rather than lies.
   */
  instanceDir?: string;
  domain: CraftDomain;
  bridge: CraftBridgeContract | null;
  token: CraftTokenContract | null;
  grants: CraftGrantContract;
  /** Emitted to force headless where the CLI otherwise defaults to attaching to a port. */
  headlessFlag?: string;
  /** One sentence a reader needs to understand the odd ones. Shown in the docs, not the UI. */
  note?: string;
}

/** The launch a caller is asking for. Everything but the mode is optional. */
export interface CraftLaunchConfig {
  mode: 'headless' | 'bridge';
  bridgePort?: number;
  /** Never logged, never returned, and never placed on a command line where a file flag exists. */
  bridgeToken?: string;
  readRoots?: readonly string[];
  writeRoots?: readonly string[];
  paths?: readonly string[];
  workdir?: string;
}

/**
 * The result of building an argv.
 *
 * A **result object, not a throw** — the `imapActions` rule: this failure is expected
 * (a caller asked for a bridge an app does not have), so it names the reason a row can
 * display instead of taking a request down. `omitted` names the grant flags left out
 * because the mode cannot carry them, which is what the panel's caption explains.
 */
export type CraftArgvResult =
  { ok: true; argv: string[]; mode: 'headless' | 'bridge'; omitted: string[] } | { ok: false; reason: string };

/**
 * Every app, in the order the directory lists them.
 *
 * Ordered by suite, then by how central the app is to a Studio workflow — the list is what
 * the panel renders, so the order is a display decision made once rather than per component.
 */
export const CRAFT_APP_IDS = [
  // ── ArtCraft ────────────────────────────────────────────────────────────────
  'photocraft',
  'figcraft',
  'soundcraft',
  'filmcraft',
  'vectorcraft',
  'designcraft',
  'effectcraft',
  'lightcraft',
  'pdfcraft',
  'deckcraft',
  'gridcraft',
  'wordcraft',
  'cadcraft',
  // ── The sibling Craft tools ─────────────────────────────────────────────────
  'texturecraft',
  'materialcraft',
  'solidcraft',
  'craft-anything',
] as const;

export type CraftAppId = (typeof CRAFT_APP_IDS)[number];

/** Shared by every ArtCraft-suite row: the same read/write root pair, spelled the same way. */
const ART_ROOTS: CraftGrantContract = {
  kind: 'read-write-roots',
  readFlag: '--automation-read-root',
  writeFlag: '--automation-write-root',
  repeatable: false,
};

/**
 * The contracts.
 *
 * A total `Record`, so adding an id without a row is a compile error rather than a row that
 * silently renders nothing — the `STUDIO_OPERATIONS` / `RUNTIME_SERVICES` shape.
 *
 * `grants: { kind: 'none' }` is not an oversight on FilmCraft, CADCraft, GridCraft or
 * Craft Anything: each one's printed `mcp --help` named no file-grant flag, and inventing one
 * would put a control in the panel that the CLI refuses. The `note` says so where it could
 * surprise a reader.
 */
export const CRAFT_APPS: Record<CraftAppId, CraftAppDefinition> = {
  photocraft: {
    id: 'photocraft',
    name: 'PhotoCraft',
    suite: 'artcraft',
    cli: 'photocraft-cli',
    binary: 'photocraft',
    installDir: 'ArtCraft/PhotoCraft',
    instanceDir: 'Photocraft',
    domain: 'image',
    bridge: { flag: '--bridge', port: 'port', refusesRoots: true },
    token: { valueFlag: '--control-token', fileFlag: '--control-token-file' },
    grants: ART_ROOTS,
    note: 'The only app whose `instance.json` was confirmed on a real install; its bridge also takes `--control-token-file`, which keeps the token off the command line.',
  },
  figcraft: {
    id: 'figcraft',
    name: 'FigCraft',
    suite: 'artcraft',
    cli: 'figcraft-cli',
    binary: 'figcraft',
    installDir: 'ArtCraft/FigCraft',
    domain: 'vector',
    bridge: { flag: '--attach', port: 'port', refusesRoots: true },
    token: null,
    grants: ART_ROOTS,
    note: 'Spells the bridge `--attach`, not `--bridge` — the one app in the suite that does.',
  },
  soundcraft: {
    id: 'soundcraft',
    name: 'SoundCraft',
    suite: 'artcraft',
    cli: 'soundcraft-cli',
    binary: 'soundcraft',
    installDir: 'ArtCraft/SoundCraft',
    domain: 'audio',
    bridge: { flag: '--connect', port: 'port', refusesRoots: true },
    token: null,
    grants: { ...ART_ROOTS, repeatable: true },
    note: 'Its help is the one that states the roots may be given more than once, so this row is `repeatable`.',
  },
  filmcraft: {
    id: 'filmcraft',
    name: 'FilmCraft',
    suite: 'artcraft',
    cli: 'filmcraft-cli',
    binary: 'filmcraft',
    installDir: 'ArtCraft/FilmCraft',
    instanceDir: 'FilmCraft',
    domain: 'video',
    bridge: { flag: '--bridge', port: 'address', refusesRoots: true },
    token: null,
    grants: { kind: 'none', repeatable: false },
    note: 'The printed usage summary named the bridge and no file-grant flag, so this row offers no roots rather than one the CLI might refuse.',
  },
  vectorcraft: {
    id: 'vectorcraft',
    name: 'VectorCraft',
    suite: 'artcraft',
    cli: 'vectorcraft-cli',
    binary: 'vectorcraft',
    installDir: 'ArtCraft/VectorCraft',
    domain: 'vector',
    bridge: { flag: '--connect', port: 'address', defaultPort: 7979, refusesRoots: true },
    token: null,
    grants: { ...ART_ROOTS, repeatable: true },
    headlessFlag: '--headless',
    note: 'Defaults to attaching to 127.0.0.1:7979, so `--headless` must be passed explicitly for a headless session.',
  },
  designcraft: {
    id: 'designcraft',
    name: 'DesignCraft',
    suite: 'artcraft',
    cli: 'designcraft-cli',
    binary: 'designcraft',
    installDir: 'ArtCraft/DesignCraft',
    domain: 'layout',
    bridge: { flag: '--connect', port: 'port', refusesRoots: true },
    token: null,
    grants: { ...ART_ROOTS, repeatable: true },
  },
  effectcraft: {
    id: 'effectcraft',
    name: 'EffectCraft',
    suite: 'artcraft',
    cli: 'effectcraft-cli',
    binary: 'effectcraft',
    installDir: 'ArtCraft/EffectCraft',
    domain: 'effects',
    bridge: { flag: '--bridge', port: 'port', refusesRoots: true },
    token: null,
    grants: { ...ART_ROOTS, repeatable: true },
    note: 'Accepts `--bridge PORT` and `--autosave`; the bridge is the mode this client uses.',
  },
  lightcraft: {
    id: 'lightcraft',
    name: 'LightCraft',
    suite: 'artcraft',
    cli: 'lightcraft-cli',
    binary: 'lightcraft',
    installDir: 'ArtCraft/LightCraft',
    domain: 'image',
    bridge: { flag: '--connect', port: 'address', defaultPort: 7980, refusesRoots: true },
    token: null,
    grants: { kind: 'workdir', workdirFlag: '--library', repeatable: false },
    note: 'A photo library is its workspace: `--library DIR` is the only file grant, and it applies to a headless session only.',
  },
  pdfcraft: {
    id: 'pdfcraft',
    name: 'PdfCraft',
    suite: 'artcraft',
    cli: 'pdfcraft-cli',
    binary: 'pdfcraft',
    installDir: 'ArtCraft/PdfCraft',
    domain: 'pdf',
    bridge: null,
    token: null,
    grants: ART_ROOTS,
    note: 'Prints no bridge flag, so only a headless session is offered. Its `--root DIR` is an extra input root and is not passed.',
  },
  deckcraft: {
    id: 'deckcraft',
    name: 'DeckCraft',
    suite: 'artcraft',
    cli: 'deckcraft-cli',
    binary: 'deckcraft',
    installDir: 'ArtCraft/DeckCraft',
    domain: 'presentation',
    bridge: { flag: '--connect', port: 'port', refusesRoots: true },
    token: null,
    grants: { ...ART_ROOTS, repeatable: true },
  },
  gridcraft: {
    id: 'gridcraft',
    name: 'GridCraft',
    suite: 'artcraft',
    cli: 'gridcraft-cli',
    binary: 'gridcraft',
    installDir: 'ArtCraft/GridCraft',
    domain: 'spreadsheet',
    bridge: { flag: '--connect', port: 'port', refusesRoots: true },
    token: null,
    grants: { kind: 'none', repeatable: false },
    note: 'Opens a workbook with `--in FILE` or `--sample NAME`; it prints no file-grant flag, so a roots field here would write nothing.',
  },
  wordcraft: {
    id: 'wordcraft',
    name: 'WordCraft',
    suite: 'artcraft',
    cli: 'wordcraft-cli',
    binary: 'wordcraft',
    installDir: 'ArtCraft/WordCraft',
    domain: 'document',
    bridge: { flag: '--connect', port: 'address', refusesRoots: true },
    token: null,
    grants: ART_ROOTS,
  },
  cadcraft: {
    id: 'cadcraft',
    name: 'CADCraft',
    suite: 'artcraft',
    cli: 'cadcraft-cli',
    binary: 'cadcraft',
    installDir: 'ArtCraft/CADCraft',
    domain: 'cad',
    bridge: { flag: '--connect', port: 'address', refusesRoots: true },
    token: null,
    grants: { kind: 'none', repeatable: false },
    note: 'Bridge-only, with no file-grant flag. It also has `--lazy`/`--launch`; we pass neither, because `--launch` would start the app on our behalf.',
  },
  texturecraft: {
    id: 'texturecraft',
    name: 'TextureCraft',
    suite: 'craft-tools',
    cli: 'texturecraft-cli',
    binary: 'texturecraft',
    installDir: 'TextureCraft',
    domain: 'texture',
    bridge: { flag: '--bridge', port: 'port', refusesRoots: false },
    token: { valueFlag: '--token' },
    grants: { kind: 'read-write-roots', readFlag: '--read-root', writeFlag: '--write-root', repeatable: false },
    note: 'Spells the roots `--read-root`/`--write-root`; its help says `--automation-*` are the same flags, so either spelling works.',
  },
  materialcraft: {
    id: 'materialcraft',
    name: 'MaterialCraft',
    suite: 'craft-tools',
    cli: 'materialcraft-cli',
    binary: 'materialcraft',
    installDir: 'MaterialCraft',
    domain: 'material',
    bridge: { flag: '--bridge', port: 'port', refusesRoots: false },
    token: { valueFlag: '--token' },
    grants: { kind: 'read-write-roots', readFlag: '--read-root', writeFlag: '--write-root', repeatable: false },
    note: 'Same flag vocabulary as TextureCraft: `--bridge`, `--token`, `--read-root`/`--write-root`.',
  },
  solidcraft: {
    id: 'solidcraft',
    name: 'SolidCraft',
    suite: 'craft-tools',
    cli: 'solidcraft-cli',
    binary: 'solidcraft',
    installDir: 'SolidCraft',
    domain: '3d',
    bridge: { flag: '--connect', port: 'address', refusesRoots: false },
    token: { valueFlag: '--token' },
    grants: { kind: 'paths', pathFlag: '--allow-path', repeatable: true },
    headlessFlag: '--headless',
    note: '`--allow-path DIR` grants both directions at once, which is why this row has paths rather than read/write roots. The CLI also takes `--allow-any-path`; this client never emits it.',
  },
  'craft-anything': {
    id: 'craft-anything',
    name: 'Craft Anything',
    suite: 'craft-tools',
    cli: 'craft-anything-cli',
    binary: 'craft-anything',
    installDir: 'Craft Anything',
    domain: 'investigation',
    bridge: null,
    token: null,
    grants: { kind: 'workdir', workdirFlag: '--project', repeatable: false },
    note: 'No bridge: it runs a headless MCP server only. File access is governed by `--restricted`/`--clean-room`/`--project`, and `--allow-run` is never passed — that would let its tools act without asking.',
  },
};

/** The row for an id, or `undefined` for one this build does not know. */
export function craftAppDefinition(id: string): CraftAppDefinition | undefined {
  return (CRAFT_APPS as Record<string, CraftAppDefinition>)[id];
}

/** True for a string the id union knows — the guard a route uses on a path parameter. */
export function isCraftAppId(value: unknown): value is CraftAppId {
  return typeof value === 'string' && (CRAFT_APP_IDS as readonly string[]).includes(value);
}

/** `photocraft` + `doc_new` → `c_photocraft_doc_new`. Lower-case alphanumerics and `_` only. */
export function craftToolName(appId: string, tool: string): string {
  return `c_${craftSlug(appId)}_${craftSlug(tool)}`;
}

function craftSlug(value: string): string {
  return value
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .toLowerCase();
}

/**
 * Whether a tool call must be approved by a human.
 *
 * Read from the tool's **own MCP annotations**, which is the declaration that already exists —
 * the same rule `agentTools/toolPolicy.ts` applies to a skill's `method` and a studio
 * operation's `writes`, rather than a second list written here.
 *
 * **An unannotated tool is a write.** A server that ships no `annotations` has told us
 * nothing, and treating silence as "safe to run" is how an unattended run rewrites a
 * document — the "an absent method is a POST" precedent from `httpSkillExecutor`.
 */
export function craftToolNeedsApproval(tool: {
  annotations?: { readOnlyHint?: boolean; destructiveHint?: boolean } | undefined;
}): boolean {
  const annotations = tool.annotations;
  if (!annotations) return true;
  if (annotations.destructiveHint === true) return true;
  return annotations.readOnlyHint !== true;
}

/** The grant a config may carry, as the panel names it. */
export type CraftPermissionFieldId = 'readRoots' | 'writeRoots' | 'paths' | 'workdir';

export interface CraftPermissionField {
  id: CraftPermissionFieldId;
  label: string;
  hint: string;
  /** The exact flag the value reaches the CLI under — shown verbatim, never paraphrased. */
  flag: string;
  multiple: boolean;
}

/**
 * The grant fields a given app can actually take.
 *
 * The `emailSignInOptions(provider)` shape: the panel renders this list and nothing else, so a
 * "Write root" box cannot appear for an app whose CLI has no such flag. An empty array is a
 * real answer — it means the app's own settings decide — and `craftGrantSummary` is the
 * sentence that explains it.
 */
export function craftPermissionFields(def: CraftAppDefinition): CraftPermissionField[] {
  const { grants } = def;
  switch (grants.kind) {
    case 'read-write-roots':
      return [
        {
          id: 'readRoots',
          label: 'Folders it may read',
          hint: 'A folder left out grants no read access at all.',
          flag: grants.readFlag ?? '',
          multiple: grants.repeatable,
        },
        {
          id: 'writeRoots',
          label: 'Folders it may write',
          hint: 'A folder left out grants no write access at all.',
          flag: grants.writeFlag ?? '',
          multiple: grants.repeatable,
        },
      ];
    case 'paths':
      return [
        {
          id: 'paths',
          label: 'Folders it may reach',
          hint: 'This app grants read and write together — one folder, both directions.',
          flag: grants.pathFlag ?? '',
          multiple: true,
        },
      ];
    case 'workdir':
      return [
        {
          id: 'workdir',
          label: 'Working folder',
          hint: 'One folder, opened as the app’s own workspace.',
          flag: grants.workdirFlag ?? '',
          multiple: false,
        },
      ];
    case 'none':
      return [];
  }
}

/** One sentence for the footer when an app has no grant fields, and one when it does. */
export function craftGrantSummary(def: CraftAppDefinition): string {
  switch (def.grants.kind) {
    case 'read-write-roots':
      return `${def.name} is confined to the folders granted here — a direction left out grants none of its access.`;
    case 'paths':
      return `${def.name} is confined to the folders granted here, and each one grants both reading and writing.`;
    case 'workdir':
      return `${def.name} works inside one folder only.`;
    case 'none':
      return `${def.name} prints no file-grant flag: it reads and writes only what its own settings allow, so there is nothing to grant here.`;
  }
}

/**
 * A syntactic check on one folder grant.
 *
 * It cannot answer "is this inside the Studio's data directory" — that needs a resolved path,
 * so the server adds it (`services/craft/craftRoots.ts`) with the same reasoning as
 * `resolveInsideSource`. What is here is the part that needs no filesystem: a blank value, a
 * traversal, and a drive root, which is the setting that turns a narrow grant into an
 * arbitrary file read.
 */
export function craftRootProblem(root: unknown): string | undefined {
  if (typeof root !== 'string') return 'A folder must be text.';
  const value = root.trim();
  if (!value) return 'Enter a folder.';
  if (value.includes('\0')) return 'A folder cannot contain a null character.';
  if (value.split(/[\\/]+/).includes('..')) return 'A folder cannot contain “..” — give the resolved path.';
  if (/^[a-zA-Z]:[\\/]*$/.test(value) || value === '/' || value === '\\') {
    return 'A drive root is too broad — name a folder inside it.';
  }
  return undefined;
}

/**
 * The argv that starts one app's MCP server.
 *
 * **Total and never throwing**: every combination of mode and config produces either an argv
 * or a reason, so a route can display the refusal instead of a 500 (the `imapActions` rule).
 *
 * Three rules it keeps, each because getting it wrong is silent:
 *
 * 1. **The mode is always explicit.** `VectorCraft` and `LightCraft` default to attaching to a
 *    port, so a headless request passes `--headless` where the CLI has the flag and never
 *    relies on the app's own default.
 * 2. **A token is only sent where the mode takes one.** PhotoCraft's own help says its token
 *    flags "require `--bridge`", and the headless engines need none — so a headless session
 *    cannot leak a token it was never asked for. Where the CLI offers a token *file*, phase 1
 *    writes one and passes `--control-token-file`: argv is readable from the process table.
 * 3. **Grants are omitted in bridge mode where the CLI refuses them**, and the omission is
 *    reported rather than silently dropped — `omitted` is what the editor's caption renders.
 */
export function craftArgv(def: CraftAppDefinition, config: CraftLaunchConfig): CraftArgvResult {
  const omitted: string[] = [];

  if (config.mode === 'bridge') {
    const bridge = def.bridge;
    if (!bridge) {
      return { ok: false, reason: `${def.name} has no bridge mode — it can only run headless.` };
    }

    const port = config.bridgePort ?? bridge.defaultPort;
    if (port === undefined) {
      return { ok: false, reason: `${def.name} needs the port its app is listening on.` };
    }
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      return { ok: false, reason: 'A bridge port must be a whole number between 1 and 65535.' };
    }

    const argv = ['mcp', bridge.flag, bridge.port === 'port' ? String(port) : `127.0.0.1:${port}`];

    if (def.token) {
      if (!config.bridgeToken) {
        return { ok: false, reason: `${def.name} needs its control token to bridge to the running app.` };
      }
      argv.push(def.token.fileFlag ?? def.token.valueFlag, config.bridgeToken);
    }

    // The running app enforces its own grants. Where its CLI refuses ours, the omission is
    // reported rather than dropped silently; where it accepts them alongside the bridge, they
    // are passed through.
    if (bridge.refusesRoots) {
      if (hasGrantValues(config)) omitted.push(...grantFlags(def));
    } else {
      pushGrants(argv, def, config);
    }

    return { ok: true, argv, mode: 'bridge', omitted };
  }

  const argv = ['mcp'];
  if (def.headlessFlag) argv.push(def.headlessFlag);
  pushGrants(argv, def, config);

  return { ok: true, argv, mode: 'headless', omitted };
}

/** Append the app's grant flags for whichever kind its contract declares. */
function pushGrants(argv: string[], def: CraftAppDefinition, config: CraftLaunchConfig): void {
  const { grants } = def;
  switch (grants.kind) {
    case 'read-write-roots': {
      for (const root of config.readRoots ?? []) {
        if (grants.readFlag) argv.push(grants.readFlag, root);
      }
      for (const root of config.writeRoots ?? []) {
        if (grants.writeFlag) argv.push(grants.writeFlag, root);
      }
      break;
    }
    case 'paths': {
      for (const path of config.paths ?? []) {
        if (grants.pathFlag) argv.push(grants.pathFlag, path);
      }
      break;
    }
    case 'workdir': {
      if (config.workdir && grants.workdirFlag) argv.push(grants.workdirFlag, config.workdir);
      break;
    }
    case 'none':
      break;
  }
}

/** Whether the caller actually asked for a grant, so an omission is worth reporting. */
function hasGrantValues(config: CraftLaunchConfig): boolean {
  return Boolean(
    (config.readRoots?.length ?? 0) ||
    (config.writeRoots?.length ?? 0) ||
    (config.paths?.length ?? 0) ||
    config.workdir,
  );
}

/** The grant flags an app's contract declares, for the omission note. */
function grantFlags(def: CraftAppDefinition): string[] {
  const { grants } = def;
  return [grants.readFlag, grants.writeFlag, grants.pathFlag, grants.workdirFlag].filter(
    (flag): flag is string => typeof flag === 'string' && flag.length > 0,
  );
}

/**
 * What is wrong with a stored config for this app, or `undefined`.
 *
 * Judged against **the app's own contract**, which is the point: a write root on CADCraft, two
 * read roots on PhotoCraft, or a bridge on PdfCraft is refused here with a sentence naming the
 * field, rather than stored and tolerated until the argv is built. The panel derives its fields
 * from `craftPermissionFields`, so this refusal is what keeps that derivation honest.
 *
 * Takes a loose record — the stored row or a request body — because the caller has not parsed it
 * yet (the `projectAttributionProblem` shape).
 */
export function craftAppConfigProblem(def: CraftAppDefinition, record: Record<string, unknown>): string | undefined {
  if ('enabled' in record && typeof record.enabled !== 'boolean') {
    return 'enabled must be true or false.';
  }
  if ('cliPath' in record && record.cliPath !== undefined && typeof record.cliPath !== 'string') {
    return 'cliPath must be text.';
  }
  if ('bridgePort' in record && record.bridgePort !== undefined) {
    const port = record.bridgePort;
    if (typeof port !== 'number' || !Number.isInteger(port) || port < 1 || port > 65535) {
      return 'bridgePort must be a whole number between 1 and 65535.';
    }
  }
  if ('mode' in record && record.mode !== undefined) {
    if (record.mode !== 'headless' && record.mode !== 'bridge') {
      return "mode must be 'headless' or 'bridge'.";
    }
    if (record.mode === 'bridge' && !def.bridge) {
      return `${def.name} has no bridge mode.`;
    }
  }
  if ('allowedTools' in record && record.allowedTools !== undefined) {
    if (record.allowedTools !== 'read-only' && record.allowedTools !== 'all') {
      return "allowedTools must be 'read-only' or 'all'.";
    }
  }

  const accepted = new Set<CraftPermissionFieldId>(craftPermissionFields(def).map((field) => field.id));
  const plural: Record<CraftPermissionFieldId, string> = {
    readRoots: 'read roots',
    writeRoots: 'write roots',
    paths: 'allowed paths',
    workdir: 'working folder',
  };
  const singular: Record<CraftPermissionFieldId, string> = {
    readRoots: 'read root',
    writeRoots: 'write root',
    paths: 'allowed path',
    workdir: 'working folder',
  };

  for (const id of ['readRoots', 'writeRoots', 'paths', 'workdir'] as const) {
    if (!(id in record) || record[id] === undefined) continue;
    const value = record[id];
    // An empty list grants nothing, so it reads as "not set" rather than as a field the app must
    // accept — which is what lets one stored shape serve all 17 contracts.
    if (Array.isArray(value) && value.length === 0) continue;
    if (!accepted.has(id)) {
      return `${def.name} takes no ${plural[id]} — ${craftGrantSummary(def)}`;
    }
    if (id === 'workdir') {
      const problem = craftRootProblem(value);
      if (problem) return `workdir: ${problem}`;
      continue;
    }
    if (!Array.isArray(value)) return `${id} must be a list of folders.`;
    if (!def.grants.repeatable && value.length > 1) {
      return `${def.name} takes a single ${singular[id]}.`;
    }
    for (const entry of value) {
      const problem = craftRootProblem(entry);
      if (problem) return `${id}: ${problem}`;
    }
  }

  return undefined;
}

/**
 * The config an app starts from.
 *
 * `enabled: false` because nothing should be spawned by merely opening the panel, and
 * `allowedTools: 'read-only'` because that is the only claim a tool's annotations have earned.
 * The grant arrays are empty on purpose: an omitted root denies that direction, which is both
 * the safe default and the behaviour each CLI documents.
 */
export function defaultCraftAppConfig(id: CraftAppId, now: string): CraftAppConfig {
  return {
    id,
    enabled: false,
    mode: 'headless',
    readRoots: [],
    writeRoots: [],
    paths: [],
    allowedTools: 'read-only',
    createdAt: now,
    updatedAt: now,
  };
}
