import { describe, expect, it } from 'vitest';
import {
  craftCliCandidates,
  craftCliFileName,
  craftConfigDir,
  craftInstanceDirs,
  craftProgramDirs,
  discoverCraftCli,
  readCraftInstance,
  type CraftDiscoveryDeps,
} from './craftDiscovery.js';

/**
 * Discovery, over a described machine.
 *
 * The paths are where a real install puts things — the ArtCraft launcher installs per-machine under
 * `%ProgramFiles%`, and a per-user install lands under `%LOCALAPPDATA%\Programs` — so a regression
 * here reads as "the Studio cannot see an app that is plainly installed".
 */

const windowsEnv = {
  PROGRAMFILES: 'C:\\Program Files',
  PROGRAMW6432: 'C:\\Program Files',
  'PROGRAMFILES(X86)': 'C:\\Program Files (x86)',
  LOCALAPPDATA: 'C:\\Users\\brand\\AppData\\Local',
  APPDATA: 'C:\\Users\\brand\\AppData\\Roaming',
  USERPROFILE: 'C:\\Users\\brand',
  PATH: 'C:\\Tools;C:\\Windows\\system32',
} as NodeJS.ProcessEnv;

function machine(overrides: Partial<CraftDiscoveryDeps> = {}): CraftDiscoveryDeps {
  return { env: windowsEnv, platform: 'win32', homeDir: 'C:\\Users\\brand', ...overrides };
}

describe('craftCliFileName', () => {
  it('adds the .exe suffix only on Windows', () => {
    expect(craftCliFileName('photocraft', 'win32')).toBe('photocraft-cli.exe');
    expect(craftCliFileName('photocraft', 'linux')).toBe('photocraft-cli');
    expect(craftCliFileName('photocraft', 'darwin')).toBe('photocraft-cli');
  });

  it('falls back to the id for an app this build does not know', () => {
    // The route rejects an unknown id before this is reached; the fallback keeps the function total.
    expect(craftCliFileName('mystery', 'win32')).toBe('mystery-cli.exe');
  });
});

describe('craftProgramDirs', () => {
  it('looks in Program Files, both flavours, and a per-user Programs folder', () => {
    const dirs = craftProgramDirs(machine());

    expect(dirs).toContain('C:\\Program Files');
    expect(dirs).toContain('C:\\Program Files (x86)');
    expect(dirs).toContain('C:\\Users\\brand\\AppData\\Local\\Programs');
    expect(dirs).toContain('C:\\Users\\brand\\AppData\\Local');
  });

  it('uses the platform conventions elsewhere', () => {
    expect(craftProgramDirs({ platform: 'darwin', homeDir: '/Users/me' })).toEqual([
      '/Applications',
      '/Users/me/Applications',
    ]);
    expect(craftProgramDirs({ platform: 'linux', env: {}, homeDir: '/home/me' })).toEqual([
      '/opt',
      '/usr/local',
      '/home/me/.local',
    ]);
  });

  it('survives an environment with none of the variables set', () => {
    expect(craftProgramDirs({ platform: 'win32', env: {}, homeDir: '' })).toEqual([]);
  });
});

describe('craftCliCandidates', () => {
  it('tries the install folder first, then PATH', () => {
    const candidates = craftCliCandidates('photocraft', machine());

    expect(candidates[0]).toBe('C:\\Program Files\\ArtCraft\\PhotoCraft\\photocraft-cli.exe');
    expect(candidates).toContain(
      'C:\\Users\\brand\\AppData\\Local\\Programs\\ArtCraft\\PhotoCraft\\photocraft-cli.exe',
    );
    expect(candidates.at(-2)).toBe('C:\\Tools\\photocraft-cli.exe');
    expect(candidates.at(-1)).toBe('C:\\Windows\\system32\\photocraft-cli.exe');
  });

  it('joins a multi-segment install folder with the platform separator', () => {
    const [first] = craftCliCandidates('craft-anything', machine());
    expect(first).toMatch(/Craft Anything[\\/]craft-anything-cli\.exe$/);
  });

  it('returns nothing for an app this build does not know', () => {
    expect(craftCliCandidates('mystery', machine())).toEqual([]);
  });
});

describe('discoverCraftCli', () => {
  it('returns the first candidate that exists', () => {
    const found = discoverCraftCli('figcraft', machine({ exists: (path) => path.includes('FigCraft') }));

    expect(found).toContain('ArtCraft\\FigCraft\\figcraft-cli.exe');
  });

  it('reports no install when nothing exists', () => {
    expect(discoverCraftCli('figcraft', machine({ exists: () => false }))).toBeUndefined();
  });

  it('does not consult the filesystem when no probe is given', () => {
    // The default is `() => false`, not `existsSync`: a unit test must never read the real disk.
    expect(discoverCraftCli('figcraft', machine())).toBeUndefined();
  });
});

describe('craftConfigDir and instance folders', () => {
  it('uses APPDATA on Windows, Application Support on macOS and XDG elsewhere', () => {
    expect(craftConfigDir(machine())).toBe('C:\\Users\\brand\\AppData\\Roaming');
    expect(craftConfigDir({ platform: 'darwin', env: {}, homeDir: '/Users/me' })).toBe(
      '/Users/me/Library/Application Support',
    );
    expect(craftConfigDir({ platform: 'linux', env: {}, homeDir: '/home/me' })).toBe('/home/me/.config');
    expect(craftConfigDir({ platform: 'linux', env: { XDG_CONFIG_HOME: '/cfg' }, homeDir: '/home/me' })).toBe('/cfg');
  });

  it('starts with the folder observed on a real install', () => {
    expect(craftInstanceDirs('photocraft', machine())).toEqual(['C:\\Users\\brand\\AppData\\Roaming\\Photocraft']);
  });

  it('does not add a second entry for the same folder in another case', () => {
    const dirs = craftInstanceDirs('filmcraft', machine({ listDir: () => ['FilMcraft', 'Photocraft'] }));

    expect(dirs).toHaveLength(1);
    expect(dirs[0]).toBe('C:\\Users\\brand\\AppData\\Roaming\\FilmCraft');
  });

  it('falls back to the folder name for an app with no recorded instanceDir', () => {
    const dirs = craftInstanceDirs(
      'soundcraft',
      machine({ listDir: (dir) => (dir.endsWith('Roaming') ? ['SoundCraft', 'unrelated'] : []) }),
    );

    expect(dirs).toContain('C:\\Users\\brand\\AppData\\Roaming\\SoundCraft');
  });

  it('returns nothing for an app this build does not know', () => {
    expect(craftInstanceDirs('mystery', machine())).toEqual([]);
  });
});

describe('readCraftInstance', () => {
  const at = 'C:\\Users\\brand\\AppData\\Roaming\\Photocraft\\instance.json';

  it('reads the port and token a running app publishes', () => {
    const instance = readCraftInstance(
      'photocraft',
      machine({
        readFile: (path) => (path === at ? JSON.stringify({ pid: 292200, port: 50886, token: 'abc' }) : undefined),
      }),
    );

    expect(instance).toEqual({ port: 50886, token: 'abc', pid: 292200 });
  });

  it('treats a half-written file as no instance', () => {
    for (const raw of ['', '{', 'null', '[]', '{"port":0,"token":"x"}', '{"port":"50886","token":"x"}']) {
      expect(readCraftInstance('photocraft', machine({ readFile: () => raw })), raw).toBeUndefined();
    }
  });

  it('requires a token: a port alone is not a bridge', () => {
    expect(readCraftInstance('photocraft', machine({ readFile: () => '{"port":50886}' }))).toBeUndefined();
  });

  it('treats an unreadable file as no instance', () => {
    // A case-variant spelling is the *same* Windows folder, so there is at most one candidate —
    // an unreadable one is simply "no instance" rather than a second folder to try.
    expect(readCraftInstance('photocraft', machine({ readFile: () => undefined }))).toBeUndefined();
  });

  it('returns nothing without a reader, so no test touches a real profile', () => {
    expect(readCraftInstance('photocraft', machine())).toBeUndefined();
  });
});
