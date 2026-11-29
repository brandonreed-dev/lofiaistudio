import { craftAppDefinition, type CraftAppId } from '@lofiaistudio/shared';
import { outputsDir } from '../paths.js';

/**
 * Where a root-taking Craft app writes when its own folder grant is blank.
 *
 * The Studio's generated-media root is `outputs/`, which is also the `lofiaistudio` Storage source
 * and the Code panel's first workspace. Putting a Craft app's documents there means they appear in
 * those panels without a second path to remember.
 *
 * `outputs/` itself is the default. The resolved grant guard protects the **data and database**
 * roots — the SQLite store, the encryption key and `.env` — and a grant to `outputs/` contains
 * neither. The folder is created on open by the real session dependency, so a CLI that refuses a
 * missing output directory does not turn the default into a failure.
 *
 * `undefined` for an app whose contract takes no folder grant — a default it cannot accept would be
 * a field that writes nothing.
 */
export function craftDefaultRoot(id: CraftAppId): string | undefined {
  const def = craftAppDefinition(id);
  if (!def || def.grants.kind === 'none') return undefined;
  return outputsDir();
}
