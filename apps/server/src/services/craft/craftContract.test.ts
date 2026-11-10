import { execFile } from 'node:child_process';
import { statSync } from 'node:fs';
import { promisify } from 'node:util';
import { describe, expect, it } from 'vitest';
import { CRAFT_APP_IDS, craftAppDefinition } from '@lofiaistudio/shared';
import { discoverCraftCli, type CraftDiscoveryDeps } from './craftDiscovery.js';

const run = promisify(execFile);

/**
 * The catalogue against the installed binaries — the sprint's anti-rot check (D11).
 *
 * The flag vocabulary in `packages/shared/src/craftApps.ts` was read from each CLI's own
 * `mcp --help`. That is a **third party's** API, so the day ArtCraft renames `--attach` the only
 * symptom would be an empty tool list and a puzzled user. This suite re-reads those help pages and
 * asserts every flag the catalogue claims is still printed.
 *
 * **Opt-in** (`CRAFT_CONTRACT=1`) because it executes installed third-party programs: a normal
 * `npm test` must not spawn anything it was not asked to. An app that is not installed is skipped
 * rather than failed — a machine with three of the seventeen is a normal machine.
 *
 * It also builds its **own** discovery deps instead of importing `services/craft/index.ts`: that
 * barrel pulls in the repositories, which open the SQLite store at import — the hazard
 * `16-security-audit.md` B-9 recorded. A suite that reads `--help` has no business opening a
 * database.
 *
 * ```sh
 * CRAFT_CONTRACT=1 npm test -w @lofiaistudio/server -- src/services/craft/craftContract.test.ts
 * ```
 */

const ENABLED = process.env['CRAFT_CONTRACT'] === '1';

/** Only `exists` is needed to locate a CLI — no reader, no directory listing, no store. */
const discoveryDeps: CraftDiscoveryDeps = {
  exists: (path) => {
    try {
      return statSync(path).isFile();
    } catch {
      return false;
    }
  },
};

/** One `execFile`, from both streams: these CLIs are not consistent about which one they use. */
async function runHelp(cliPath: string, args: string[]): Promise<string> {
  try {
    const { stdout, stderr } = await run(cliPath, args, {
      windowsHide: true,
      timeout: 20_000,
      maxBuffer: 2 * 1024 * 1024,
    });
    return `${stdout}\n${stderr}`;
  } catch (error) {
    // A non-zero exit still prints the usage in most of these CLIs.
    const executed = error as { stdout?: string; stderr?: string };
    return `${executed.stdout ?? ''}\n${executed.stderr ?? ''}`;
  }
}

/**
 * True when the text is a refusal, not a help page.
 *
 * Three of the seventeen reject `<subcommand> --help` outright (`unknown option`), and their flags
 * are printed by the top-level `--help` instead. That is a difference in *how* they document
 * themselves, not in what they accept, so the probe asks both ways rather than failing on it.
 */
function looksRefused(text: string): boolean {
  const lines = text.split(/\r?\n/).filter((line) => line.trim().length > 0);
  if (!/unknown option|unrecognized|invalid option|usage error/i.test(text)) return false;
  // A refusal is one line ("materialcraft-cli: unknown option `--help' for `mcp'"); a help page
  // that merely mentions a bad option is dozens, and must not be mistaken for one.
  return lines.length <= 3;
}

/** The help text for an app: the subcommand's page, or the top-level usage that lists it. */
async function helpFor(cliPath: string): Promise<string> {
  const subcommand = await runHelp(cliPath, ['mcp', '--help']);
  if (!looksRefused(subcommand)) return subcommand;
  return runHelp(cliPath, ['--help']);
}

/** Every flag string the catalogue attributes to an app. */
function claimedFlags(appId: string): string[] {
  const def = craftAppDefinition(appId);
  if (!def) return [];
  const flags = [
    def.bridge?.flag,
    def.token?.valueFlag,
    def.token?.fileFlag,
    def.grants.readFlag,
    def.grants.writeFlag,
    def.grants.pathFlag,
    def.grants.workdirFlag,
    def.headlessFlag,
  ].filter((flag): flag is string => typeof flag === 'string' && flag.length > 0);
  return [...new Set(flags)];
}

describe.skipIf(!ENABLED)('the catalogue still matches the installed CLIs', () => {
  for (const appId of CRAFT_APP_IDS) {
    it(`${appId}: every flag the catalogue claims is still printed`, async () => {
      const cliPath = discoverCraftCli(appId, discoveryDeps);
      if (!cliPath) {
        // Not installed here. The panel shows the same thing; there is nothing to verify.
        return;
      }

      const help = await helpFor(cliPath);
      expect(help, `${appId}: no help text mentioned mcp`).toMatch(/\bmcp\b/);

      for (const flag of claimedFlags(appId)) {
        expect(help, `${appId} no longer prints ${flag} — update craftApps.ts`).toContain(flag);
      }
    }, 30_000);
  }
});
