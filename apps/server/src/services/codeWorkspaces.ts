import { dirname } from 'path';
import { LOFIAISTUDIO_PROJECT_ID } from '@lofiaistudio/shared';
import type { CodeWorkspaceDefinition } from '../routes/api/code.js';
import { bundleDir } from './bundleDir.js';
import { storageSources } from './storageSources.js';

/**
 * The roots the Code panel can browse, with the project each belongs to.
 *
 * Two kinds, and the difference is not cosmetic:
 *
 * - **Storage roots** (`storage:<sourceId>`) are the directories the Storage panel lists, attributed
 *   to `Internal` because a runtime writes them, not a project. They sit under the
 *   `/api/files/:sourceId` mount, so their entries carry a `mediaUrl` and preview inline.
 * - **The repository** (`repo:lofiaistudio`) is this checkout, attributed to the `LoFi AI Studio`
 *   project that models it. Its files are **not** served by the media mount, so `servesMedia: false`
 *   and the panel says "not served" instead of pointing an `<img>` at a URL that would 404.
 *
 * The repository root is derived from the seed bundle's location (`dirname(bundleDir())`) rather than
 * by walking up for a `package.json`: that is the same resolution `bundleDir` already performs for the
 * shipped content, and a `package.json` walk finds `apps/server/package.json` first — a workspace
 * manifest, not the repository.
 */
export function codeWorkspaces(): CodeWorkspaceDefinition[] {
  const storage: CodeWorkspaceDefinition[] = storageSources().map((source) => ({
    id: `storage:${source.id}`,
    label: source.label,
    kind: 'storage',
    projectId: source.projectId,
    root: source.path,
    servesMedia: true,
  }));

  const repository = repositoryRoot();
  const repo: CodeWorkspaceDefinition[] = repository
    ? [
        {
          id: `repo:${LOFIAISTUDIO_PROJECT_ID}`,
          label: 'LoFi AI Studio (repository)',
          kind: 'repo',
          projectId: LOFIAISTUDIO_PROJECT_ID,
          root: repository,
          servesMedia: false,
          note: 'Repository files are not served by the media mount, so they open in the editor instead of previewing.',
        },
      ]
    : [];

  return [...storage, ...repo];
}

/** This checkout's root, or `null` when the Studio is running without one (a packaged install). */
export function repositoryRoot(): string | null {
  const bundle = bundleDir();
  return bundle ? dirname(bundle) : null;
}
