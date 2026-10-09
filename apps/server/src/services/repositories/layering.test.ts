import { readFileSync, readdirSync, statSync } from 'fs';
import { dirname, join, sep } from 'path';
import { fileURLToPath } from 'url';
import { describe, expect, it } from 'vitest';

/**
 * Architecture guard for the repository layer.
 *
 * Step 5 put `services/repositories` between the rest of the server and the
 * store: routes, services, agent tools, the WebSocket layer and the scheduler
 * name a domain repository, and `dbOperations` stays an implementation detail of
 * `db/index.ts`. Nothing in the type system enforces that, so it is pinned here —
 * an import of the store from a route is the one way the rule can rot silently.
 */
const SRC = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** Files allowed to import the store: the store itself and the layer around it. */
const ALLOWED = [`db${sep}index.ts`, `services${sep}repositories${sep}`];

function sources(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...sources(full));
    else if (full.endsWith('.ts')) out.push(full);
  }
  return out;
}

/** Every `import { … } from '…/db/index.js'` statement in a file. */
const IMPORT_FROM_STORE = /^import\s*(?:type\s*)?\{([^}]*)\}\s*from\s*'[^']*db\/index\.js';/gm;

describe('repository layering', () => {
  it('reaches the store only through services/repositories', () => {
    const offenders: string[] = [];

    for (const file of sources(SRC)) {
      const relative = file.slice(SRC.length + 1);
      // Tests and fixtures drive the store directly on purpose.
      if (relative.endsWith('.test.ts') || relative.startsWith(`test-utils${sep}`)) continue;
      if (ALLOWED.some((prefix) => relative.startsWith(prefix))) continue;

      for (const match of readFileSync(file, 'utf8').matchAll(IMPORT_FROM_STORE)) {
        if (/\bdbOperations\b/.test(match[1])) offenders.push(relative.split(sep).join('/'));
      }
    }

    expect(offenders).toEqual([]);
  });

  it('exposes a repository for every collection the store defines', () => {
    const store = readFileSync(join(SRC, 'db', 'index.ts'), 'utf8');
    const union = /export type CollectionName =([\s\S]*?);/.exec(store)?.[1] ?? '';
    const names = [...union.matchAll(/'(\w+)'/g)].map((match) => match[1]);
    // Guard the guard: a renamed type would otherwise make this pass vacuously.
    expect(names.length).toBeGreaterThan(20);

    const barrel = readFileSync(join(SRC, 'services', 'repositories', 'index.ts'), 'utf8');
    expect(names.filter((name) => !barrel.includes(`'${name}'`))).toEqual([]);
  });
});
