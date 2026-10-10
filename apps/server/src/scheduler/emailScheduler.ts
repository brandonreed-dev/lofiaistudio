/**
 * emailScheduler.ts
 *
 * Sends scheduled email when its time comes.
 *
 * `EmailSendService.processDueScheduledEmails` existed from the start but was
 * never called from anywhere, so "Send later" stored the message and nothing
 * ever sent it. The tick lives here rather than in `startTaskScheduler` because
 * that scheduler runs *workflows*; keeping them apart means neither can break
 * the other, and this timer is unref'd like every other background timer.
 */

import { emailSendService, emailSyncService } from '../services/email/index.js';
import { createLogger } from '../services/logger.js';

const log = createLogger('scheduler');

/** Checked every 30s: fine-grained enough for a human-selected send time. */
const TICK_MS = 30_000;

/** Start sending due scheduled email. Returns the stop function. */
export function startEmailScheduler(): () => void {
  const tick = async () => {
    try {
      const sent = await emailSendService.processDueScheduledEmails((accountId) =>
        emailSyncService.getEmailAccount(accountId),
      );
      if (sent > 0) log.info(`Scheduled email sent: ${sent}`);
    } catch (error) {
      // A failed tick must not kill the interval: the next one retries.
      log.error({ err: error }, 'Scheduled email tick failed:');
    }
  };

  const timer = setInterval(() => void tick(), TICK_MS);
  timer.unref?.();
  // Catch anything already due (e.g. the server was off over the send time).
  void tick();

  return () => clearInterval(timer);
}
