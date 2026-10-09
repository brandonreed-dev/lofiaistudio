import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

/**
 * Side-effect module: point the Studio store at a throwaway directory.
 *
 * **Import this before anything that resolves paths** (routes, `app.js`,
 * `db/index.js`). ESM hoists and evaluates imports before the importing module's
 * own statements, so a `process.env.LOFIAISTUDIO_CONFIG_DIR = …` line written in
 * a test body — or in `beforeAll` — runs *after* `db/index.ts` has already
 * captured `dbPath()`. Tests that statically import the route tree therefore
 * used to read and mutate the developer's real `~/.lofiaistudio` store (which is
 * how stray `runtime.text.completed` activity entries ended up in it).
 *
 * Because the env var is set here at module scope and this module is imported
 * first, the tmp dir is in place before any path is resolved.
 */
export const isolatedStoreDir = mkdtempSync(join(tmpdir(), 'lofiai-store-'));

process.env.LOFIAISTUDIO_CONFIG_DIR = isolatedStoreDir;
