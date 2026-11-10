import { posix, win32 } from 'node:path';
import { craftAppDefinition, type CraftAppDefinition } from '@lofiaistudio/shared';

/**
 * Where an app's CLI and its running instance can be found.
 *
 * **Nothing here spawns anything.** It answers two questions — "is there a `<app>-cli` on this
 * machine, and where?" and "is the desktop app publishing a control port right now?" — so the
 * registry can turn either answer into a sentence the panel shows.
 *
 * The filesystem is injected (`exists`, `readFile`, `listDir`), which lets a test describe a Windows
 * layout, a missing install and a half-written `instance.json` without owning any of them.
 *
 * **Only PhotoCraft's config folder is confirmed on a real install** (`%APPDATA%\Photocraft`). For
 * the rest `instanceDir` is absent and the lookup falls back to a case-insensitive match on the
 * binary name — and a miss is reported as "no instance", not as a bridge that cannot work.
 */

export interface CraftDiscoveryDeps {
  env?: NodeJS.ProcessEnv;
  platform?: NodeJS.Platform;
  /** True for an existing *file* — the CLI must be a file, not a folder of the same name. */
  exists?: (path: string) => boolean;
  readFile?: (path: string) => string | undefined;
  /** Directory entries, for the case-insensitive config-folder fallback. */
  listDir?: (dir: string) => string[];
  /** The user's home directory, for `~`-based config roots. */
  homeDir?: string;
}

/** One running instance, as its own `instance.json` describes it. */
export interface CraftInstance {
  port: number;
  token: string;
  pid?: number;
}

function platformOf(deps: CraftDiscoveryDeps): NodeJS.Platform {
  return deps.platform ?? process.platform;
}

/**
 * The path flavour of the platform being described, **not** of the host.
 *
 * `path.join` uses the host's separator, so a test that describes a macOS machine on Windows would
 * otherwise produce `\Users\me\Library\…` and the assertion would be measuring the test host. This
 * also keeps the real behaviour right: on a POSIX host `win32.join` is never used.
 */
function pathsFor(deps: CraftDiscoveryDeps): typeof win32 {
  return platformOf(deps) === 'win32' ? win32 : posix;
}

function envOf(deps: CraftDiscoveryDeps): NodeJS.ProcessEnv {
  return deps.env ?? process.env;
}

/** The executable's file name. Windows needs the suffix; nothing else wants one. */
export function craftCliFileName(app: CraftAppDefinition | string, platform: NodeJS.Platform): string {
  const def = typeof app === 'string' ? craftAppDefinition(app) : app;
  const stem = def?.cli ?? `${String(app)}-cli`;
  return platform === 'win32' ? `${stem}.exe` : stem;
}

/**
 * The folders a per-machine install lands in, in the order worth trying.
 *
 * `LOCALAPPDATA\Programs` is where a per-user install goes on Windows — the ArtCraft launcher
 * installs per-machine, but a user who installed "just for me" would otherwise be invisible.
 */
export function craftProgramDirs(deps: CraftDiscoveryDeps = {}): string[] {
  const env = envOf(deps);
  const platform = platformOf(deps);
  const path = pathsFor(deps);
  const home = deps.homeDir ?? env['USERPROFILE'] ?? env['HOME'] ?? '';

  if (platform === 'win32') {
    const dirs: string[] = [];
    for (const key of ['PROGRAMFILES', 'PROGRAMW6432', 'PROGRAMFILES(X86)']) {
      const base = env[key];
      if (base && !dirs.includes(base)) dirs.push(base);
    }
    // A per-user install goes one level deeper; per-machine installs do not have a `Programs`.
    const local = env['LOCALAPPDATA'];
    if (local) dirs.push(path.join(local, 'Programs'), local);
    return dirs;
  }
  if (platform === 'darwin') return ['/Applications', path.join(home, 'Applications')];
  return ['/opt', '/usr/local', path.join(home, '.local')];
}

/** Every absolute path the CLI could be at, most specific first. */
export function craftCliCandidates(appId: string, deps: CraftDiscoveryDeps = {}): string[] {
  const def = craftAppDefinition(appId);
  if (!def) return [];
  const platform = platformOf(deps);
  const path = pathsFor(deps);
  const env = envOf(deps);
  const fileName = craftCliFileName(def, platform);

  const installed = craftProgramDirs(deps).map((base) => path.join(base, ...def.installDir.split('/'), fileName));
  // A CLI on PATH is a real install too (a package manager, or a user who put it there).
  const onPath = (env['PATH'] ?? '')
    .split(path.delimiter)
    .filter((entry) => entry.trim().length > 0)
    .map((entry) => path.join(entry, fileName));

  return [...installed, ...onPath];
}

/** The CLI's path, or `undefined` when this machine has no such app. */
export function discoverCraftCli(appId: string, deps: CraftDiscoveryDeps = {}): string | undefined {
  const exists = deps.exists ?? (() => false);
  return craftCliCandidates(appId, deps).find((candidate) => exists(candidate));
}

/** Where a desktop app keeps its settings (and therefore its `instance.json`). */
export function craftConfigDir(deps: CraftDiscoveryDeps = {}): string {
  const env = envOf(deps);
  const platform = platformOf(deps);
  const path = pathsFor(deps);
  const home = deps.homeDir ?? env['USERPROFILE'] ?? env['HOME'] ?? '';

  if (platform === 'win32') return env['APPDATA'] ?? path.join(home, 'AppData', 'Roaming');
  if (platform === 'darwin') return path.join(home, 'Library', 'Application Support');
  return env['XDG_CONFIG_HOME'] ?? path.join(home, '.config');
}

/**
 * The folders that could hold this app's `instance.json`.
 *
 * `instanceDir` (where it was observed) first, then a case-insensitive match on the binary name —
 * the config folders on Windows are not consistently cased (`Photocraft`, `FilmCraft`), so guessing
 * one spelling would miss half of them. The dedupe is case-insensitive too: on Windows the two
 * spellings are the same folder, and reading it twice would only be slower.
 */
export function craftInstanceDirs(appId: string, deps: CraftDiscoveryDeps = {}): string[] {
  const def = craftAppDefinition(appId);
  if (!def) return [];
  const path = pathsFor(deps);
  const root = craftConfigDir(deps);
  const dirs: string[] = [];
  const seen = new Set<string>();

  const add = (candidate: string): void => {
    const key = candidate.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    dirs.push(candidate);
  };

  if (def.instanceDir) add(path.join(root, def.instanceDir));

  const listDir = deps.listDir;
  if (listDir) {
    const wanted = def.binary.toLowerCase();
    for (const entry of listDir(root)) {
      if (entry.toLowerCase() !== wanted) continue;
      add(path.join(root, entry));
    }
  }
  return dirs;
}

/**
 * The running app's control port and token, or `undefined`.
 *
 * The token is **never** returned to a browser: it is read here so the child process can be handed
 * it, and the route that lists apps reports `bridgeAvailable` and nothing else.
 *
 * A malformed or half-written `instance.json` is "no instance" rather than a broken bridge — the
 * file is written by another program and may be read while it is still in flux.
 */
export function readCraftInstance(appId: string, deps: CraftDiscoveryDeps = {}): CraftInstance | undefined {
  const readFile = deps.readFile;
  if (!readFile) return undefined;

  for (const dir of craftInstanceDirs(appId, deps)) {
    const raw = readFile(pathsFor(deps).join(dir, 'instance.json'));
    if (!raw) continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      continue;
    }
    if (typeof parsed !== 'object' || parsed === null) continue;
    const record = parsed as Record<string, unknown>;
    const port = record['port'];
    const token = record['token'];
    if (typeof port !== 'number' || !Number.isInteger(port) || port < 1 || port > 65535) continue;
    if (typeof token !== 'string' || token.trim().length === 0) continue;
    const pid = record['pid'];
    return {
      port,
      token: token.trim(),
      ...(typeof pid === 'number' && Number.isInteger(pid) ? { pid } : {}),
    };
  }
  return undefined;
}
