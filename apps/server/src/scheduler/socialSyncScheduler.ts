import { startBackgroundTask } from '../services/backgroundTask.js';
import { dueAccounts, SOCIAL_SYNC_INTERVAL_MS, syncAccount } from '../services/social/socialSyncService.js';
import { socialAccountRepository } from '../services/repositories/index.js';
import { createLogger } from '../services/logger.js';

const log = createLogger('social-sync');

/**
 * The periodic inbound pass.
 *
 * Every fifteen minutes it visits the accounts that are **due** — enabled, and not synced within the
 * interval — so a paused account is never polled behind the user's back, and a manual *Sync* is not
 * immediately repeated. `dueAccounts` is the pure rule; this file is only the timer.
 *
 * Its own interval rather than the queue's minute: publishing is a deadline and reading a feed is not,
 * and a slow mailbox must not delay a post that is due.
 */
export function startSocialSyncScheduler(): () => void {
  return startBackgroundTask({
    label: 'Social sync',
    // The same constant the due-rule compares against, so there is one interval, not two.
    intervalMs: SOCIAL_SYNC_INTERVAL_MS,
    run: async () => {
      for (const account of dueAccounts(socialAccountRepository.list())) {
        try {
          const result = await syncAccount(account);
          if (!result.ok) log.warn(`Sync for ${account.name} failed: ${result.error ?? 'unknown'}`);
        } catch (error) {
          // `syncAccount` records its own failures, so reaching here means something outside it broke.
          log.warn({ err: error }, `Sync for ${account.name} could not run`);
        }
      }
    },
  });
}
