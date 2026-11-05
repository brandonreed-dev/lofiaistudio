import { ensureBuiltInProjects, needsBuiltInFlag } from '@lofiaistudio/shared';
import { projectRepository } from '../repositories/index.js';

/**
 * Guarantee the two built-in projects the scope rules depend on.
 *
 * `Internal` and the `LoFi AI Studio` reference project are named as constants by the shared scope
 * rules (`projects.ts`), the storage source table and the Code panel's workspace list — so they have
 * to exist on every install, not only on one whose first boot seeded them. The seed runs when the
 * collection is empty; an install created before project scoping existed therefore has `projects`
 * rows but may be missing one of these two (and none of them carries `builtIn`).
 *
 * Two rules, both borrowed from `ensureBuiltInRoles`:
 *
 * 1. **Add-only.** An existing row is never replaced, so a user who renamed, archived or duplicated
 *    Internal keeps that decision; the id is what the scope rules match, not the name.
 * 2. **The flag is a stamp, not a migration.** A row that is already there gets `builtIn: true` if it
 *    is missing, and nothing else about it changes.
 *
 * Called from the projects router's middleware for the same reason the roles router does it there:
 * every reader of the collection is behind that route (`useCollection('projects')` is the only way
 * the web learns about a project), and a middleware cannot be skipped by a caller that forgot.
 */
export function applyBuiltInProjects(now: string = new Date().toISOString()) {
  const stored = projectRepository.list();

  for (const project of ensureBuiltInProjects(stored, now)) {
    projectRepository.add(project);
  }

  for (const project of stored) {
    if (needsBuiltInFlag(project)) projectRepository.update(project.id, { builtIn: true });
  }

  return projectRepository.list();
}
