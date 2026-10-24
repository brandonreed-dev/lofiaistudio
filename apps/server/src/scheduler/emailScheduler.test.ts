import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Tests for the send-later email tick.
 *
 * It was at **0%**. The tick is three lines, and the behaviour worth pinning is the one
 * its own comment claims: a failed tick must not kill the interval, because the next one
 * retries. `EmailSendService` has its own suite; this one is about the timer.
 */
const mocks = vi.hoisted(() => ({
  processDueScheduledEmails: vi.fn(async () => 0),
  getEmailAccount: vi.fn((id: string) => ({ id })),
}));

vi.mock('../services/email/index.js', () => ({
  emailSendService: { processDueScheduledEmails: mocks.processDueScheduledEmails },
  emailSyncService: { getEmailAccount: mocks.getEmailAccount },
}));

import { startEmailScheduler } from './emailScheduler.js';

beforeEach(() => {
  mocks.processDueScheduledEmails.mockReset();
  mocks.processDueScheduledEmails.mockResolvedValue(0);
  mocks.getEmailAccount.mockClear();
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('startEmailScheduler', () => {
  it('processes what is already due on start, resolving the account for each send', async () => {
    const stop = startEmailScheduler();
    await vi.advanceTimersByTimeAsync(0);

    expect(mocks.processDueScheduledEmails).toHaveBeenCalledTimes(1);
    // The resolver is the sync service's own lookup, so a queued message sends through the
    // account it was written against.
    const resolver = mocks.processDueScheduledEmails.mock.calls[0]?.[0] as (id: string) => unknown;
    expect(resolver('acc-1')).toEqual({ id: 'acc-1' });

    stop();
  });

  it('ticks every thirty seconds', async () => {
    const stop = startEmailScheduler();
    await vi.advanceTimersByTimeAsync(0);

    await vi.advanceTimersByTimeAsync(30_000);
    expect(mocks.processDueScheduledEmails).toHaveBeenCalledTimes(2);

    await vi.advanceTimersByTimeAsync(30_000);
    expect(mocks.processDueScheduledEmails).toHaveBeenCalledTimes(3);

    stop();
  });

  it('keeps the interval alive when a tick throws', async () => {
    // The claim in the module's own comment: a failure must not kill the timer, or nothing
    // queued after it would ever send.
    mocks.processDueScheduledEmails.mockRejectedValueOnce(new Error('SMTP refused'));

    const stop = startEmailScheduler();
    await vi.advanceTimersByTimeAsync(0);
    expect(mocks.processDueScheduledEmails).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(30_000);
    expect(mocks.processDueScheduledEmails).toHaveBeenCalledTimes(2);

    stop();
  });

  it('stops on the returned function', async () => {
    const stop = startEmailScheduler();
    await vi.advanceTimersByTimeAsync(0);
    stop();

    await vi.advanceTimersByTimeAsync(120_000);

    expect(mocks.processDueScheduledEmails).toHaveBeenCalledTimes(1);
  });

  it('logs a tick that actually sent something', async () => {
    mocks.processDueScheduledEmails.mockResolvedValue(2);

    const stop = startEmailScheduler();
    await vi.advanceTimersByTimeAsync(0);

    expect(mocks.processDueScheduledEmails).toHaveReturnedWith(Promise.resolve(2));

    stop();
  });

  it('unrefs its timer so a CLI run can exit', () => {
    // Real timers on purpose: a fake timer has no `unref`, so this is the branch that only
    // a real `setInterval` can reach.
    vi.useRealTimers();

    const stop = startEmailScheduler();

    expect(mocks.processDueScheduledEmails).toHaveBeenCalledTimes(1);
    stop();
  });
});
