import { beforeEach, describe, expect, it } from 'vitest';
import { apiOk, http, installMsw } from '@/test/msw';
import { installMemoryStorage } from '@/stores/shared/testStorage';
import { queryClient } from '@/lib/queryClient';
import { inboxKeys } from '@/lib/queries/inbox';
import { useChatStore } from './chatStore';
import { useModelStore } from './modelStore';
import { useInboxStore } from './inboxStore';

installMemoryStorage();

/**
 * The Inbox's AI calls carry the shared text selection.
 *
 * This is what makes the model pill more than decoration: without it the server
 * would always fall back to its own default model, and changing the model in the
 * Inbox would silently do nothing.
 */
const bodies: unknown[] = [];

const summary = { totalUnread: 2, totalStarred: 1, accounts: [] };

let summaryCalls = 0;
let readCalls = 0;

installMsw(
  http.post('/api/inbox/messages/:id/summarize', async ({ request }) => {
    bodies.push(await request.json());
    return apiOk({ messageId: 'm1', bullets: [], actionItems: [], deadlines: [], generatedAt: 'x' });
  }),
  http.get('/api/inbox/summary', () => {
    summaryCalls += 1;
    return apiOk(summary);
  }),
  http.post('/api/inbox/messages/:id/read', () => {
    readCalls += 1;
    return apiOk({ ok: true });
  }),
);

const NO_SELECTION = { text: null, image: null, audio: null, video: null, '3d': null };

describe('inboxStore AI selection', () => {
  beforeEach(() => {
    bodies.length = 0;
    useModelStore.setState({
      selectedModel: { ...NO_SELECTION, text: 'gemma4:e4b' },
      selectedProvider: { ...NO_SELECTION, text: 'ollama' },
    });
    useChatStore.setState({ parameters: { temperature: 0.4 } });
  });

  it('sends the chosen model and parameters with a summarize request', async () => {
    await useInboxStore.getState().summarizeMessage('m1');

    expect(bodies).toEqual([{ modelId: 'gemma4:e4b', params: { temperature: 0.4 } }]);
  });

  it('omits the model when none is chosen, so the server default still applies', async () => {
    useModelStore.setState({ selectedModel: { ...NO_SELECTION } });

    await useInboxStore.getState().summarizeMessage('m1');

    expect(bodies).toEqual([{ params: { temperature: 0.4 } }]);
  });
});

/**
 * The sidebar's Inbox badge reads `useInboxSummary()`, while the panel's rail
 * reads `inboxStore.summary`. Both have to agree, or a message you just read
 * keeps counting against you in the sidebar.
 */
describe('inboxStore unread summary', () => {
  beforeEach(() => {
    summaryCalls = 0;
    readCalls = 0;
    useInboxStore.setState({ summary: null, messages: {} });
    queryClient.removeQueries({ queryKey: inboxKeys.summary });
  });

  it('publishes the summary to the shared query the sidebar badge reads', async () => {
    await useInboxStore.getState().loadSummary();

    expect(useInboxStore.getState().summary).toMatchObject({ totalUnread: 2 });
    expect(queryClient.getQueryData(inboxKeys.summary)).toMatchObject({ totalUnread: 2 });
  });

  it('refreshes the summary after a read-state change so the badge cannot go stale', async () => {
    await useInboxStore.getState().markRead('m1', true);

    expect(readCalls).toBe(1);
    expect(summaryCalls).toBe(1);
    expect(queryClient.getQueryData(inboxKeys.summary)).toMatchObject({ totalUnread: 2 });
  });
});
