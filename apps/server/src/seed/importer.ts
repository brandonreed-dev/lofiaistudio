import { randomUUID } from 'node:crypto';
import type { ActivityEvent } from '@lofiaistudio/shared';
import { createLogger } from '../services/logger.js';
import { activityRepository } from '../services/repositories/index.js';
import { readBundle } from './bundleLoader.js';
import { reconcileBundle, type SeedReport } from './seedReconciler.js';

const log = createLogger('bundle');

/**
 * The boot pass: read the bundle, reconcile it, and log what happened where a person will see it.
 *
 * Two activity rows at most, and neither is noise:
 *
 * - one **per invalid file**, because a skipped default is otherwise invisible — the file sits in
 *   the repository looking correct while nothing loaded it;
 * - one **summary row** when something was imported or updated, so a Studio that gained defaults
 *   says so once. A boot that changed nothing writes no row at all, which is the difference between
 *   a log and a heartbeat.
 *
 * A failure here can never stop the boot: the reconciler reports rather than throws, and the read is
 * the only thing that touches the filesystem.
 */
export function importSeedBundle(now = new Date().toISOString()): SeedReport {
  const content = readBundle(now);
  // No bundle: touch nothing at all. An install that ships no defaults must not write a seed
  // record, an activity row or a log line on every boot.
  if (!content.dir) return { at: now, dir: null, results: [], issues: [], changed: false };

  const report = reconcileBundle(content, now);

  for (const issue of report.issues) {
    addSeedActivity({
      type: 'seed.file.invalid',
      title: 'A default file was skipped',
      message: `${issue.file}: ${issue.message}`,
      tone: 'amber',
      status: 'warning',
      createdAt: now,
    });
  }

  if (report.changed) {
    const imported = report.results.filter((result) => result.outcome === 'imported').length;
    const updated = report.results.filter((result) => result.outcome === 'updated').length;
    const parts = [
      imported ? `${imported} imported` : '',
      updated ? `${updated} updated` : '',
      report.issues.length ? `${report.issues.length} skipped` : '',
    ].filter(Boolean);

    addSeedActivity({
      type: 'seed.bundle.applied',
      title: 'Default skills and workflows updated',
      message: parts.join(', ') + (report.dir ? ` from ${report.dir}` : ''),
      tone: 'cyan',
      status: 'info',
      createdAt: now,
    });
    log.info(`seed bundle: ${parts.join(', ')}`);
  }

  return report;
}

/** One activity row, written through the repository the panel reads. */
function addSeedActivity(event: Omit<ActivityEvent, 'id' | 'entityType'>): void {
  try {
    activityRepository.add({ id: randomUUID(), entityType: 'workspace', ...event } as ActivityEvent);
  } catch (error) {
    // The report is the record; a failed log line must not fail the import.
    log.warn(`could not record the seed activity row: ${error instanceof Error ? error.message : String(error)}`);
  }
}
