import { beforeEach, describe, expect, it } from 'vitest';
import { apiOk, http, installMsw } from '@/test/msw';
import { installMemoryStorage } from '@/stores/shared/testStorage';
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

installMsw(
  http.post('/api/inbox/messages/:id/summarize', async ({ request }) => {
    bodies.push(await request.json());
    return apiOk({ messageId: 'm1', bullets: [], actionItems: [], deadlines: [], generatedAt: 'x' });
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
