import { startBackgroundTask } from '../services/backgroundTask.js';
import { duePosts, publishPost } from '../services/social/socialPublishService.js';
import { socialPostRepository } from '../services/repositories/index.js';
import { createLogger } from '../services/logger.js';
import { SOCIAL_QUEUE_TICK_MS } from '@lofiaistudio/shared';

const log = createLogger('social-queue');

/**
 * The Socials queue: publishes what has come due.
 *
 * The same shape as the send-later email tick, because it is the same problem — a one-shot queue
 * with a stored instant, where the server may well have been off when it arrived. It is
 * `startBackgroundTask`'s interval (extracted in this pass), so `unref()`, the immediate first run
 * and "a failed tick is logged, not fatal" are shared rather than re-implemented.
 *
 * **Two rules it keeps.**
 *
 *  - **Which posts are due is a rule, not a timer detail**, so it lives in `duePosts` where it can
 *    be unit-tested: a post must be `scheduled`, carry a parseable `scheduledAt`, and have reached
 *    it. A malformed timestamp fails closed rather than publishing on every tick.
 *  - **One post's failure cannot stop the queue.** Each publish is caught separately: a network
 *    being down at 09:00 must not swallow the post due at 09:01.
 */
export function startSocialScheduler(): () => void {
  return startBackgroundTask({
    label: 'Social queue',
    // The published constant, so the interval the docs quote and the interval the timer uses are one
    // value rather than two that agree by luck.
    intervalMs: SOCIAL_QUEUE_TICK_MS,
    run: async () => {
      const due = duePosts(socialPostRepository.list());

      for (const post of due) {
        try {
          const published = await publishPost(post);
          log.info(`Published ${postLabel(published)}`);
        } catch (error) {
          // A refusal ("already published", "already in flight") is expected and not an error to
          // shout about; a real failure is logged so the row's status is not the only evidence.
          log.warn({ err: error }, `Post ${post.id} could not be published`);
        }
      }
    },
  });
}

/** `name (status)` for the log line, tolerating a nameless row. */
function postLabel(post: { id: string; name?: string; status: string }): string {
  return `${post.name || post.id} (${post.status})`;
}
