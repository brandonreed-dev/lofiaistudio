/**
 * emailScheduler.ts
 *
 * Sends scheduled email when its time comes.
 *
 * `EmailSendService.processDueScheduledEmails` existed from the start but was
 * never called from anywhere, so "Send later" stored the message and nothing
 * ever sent it. The tick lives here rather than in `startTaskScheduler` because
 * that scheduler runs *workflows*; keeping them apart means neither can break
 * the other.
 *
 * The interval itself is `startBackgroundTask`'s now — one implementation of
 * "unref it, run once immediately, log a failed tick and survive it"
 * (`docs/refactor/05-duplication.md` §8). This module supplies only the work.
 */

import { startBackgroundTask } from '../services/backgroundTask.js';
import { emailSendService, emailSyncService } from '../services/email/index.js';
import { createLogger } from '../services/logger.js';

const log = createLogger('scheduler');

/** Checked every 30s: fine-grained enough for a human-selected send time. */
const TICK_MS = 30_000;

/** Start sending due scheduled email. Returns the stop function. */
export function startEmailScheduler(): () => void {
  return startBackgroundTask({
    label: 'Scheduled email',
    intervalMs: TICK_MS,
    run: async () => {
      const sent = await emailSendService.processDueScheduledEmails((accountId) =>
        emailSyncService.getEmailAccount(accountId),
      );
      if (sent > 0) log.info(`Scheduled email sent: ${sent}`);
    },
  });
}
