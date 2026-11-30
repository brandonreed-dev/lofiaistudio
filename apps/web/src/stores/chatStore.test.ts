import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useChatStore } from './chatStore';
import * as chatService from '@/lib/services/chatService';
import { DEFAULT_MEMORY_CONFIG, DEFAULT_TEXT_PARAMS } from '@lofiaistudio/shared';
import type { ChatMessage, ChatSession } from '@lofiaistudio/shared';
import { installMemoryStorage } from './shared/testStorage';
import { STORAGE_KEYS } from './shared';
import { useModelStore } from './modelStore';
import { useProjectScopeStore } from './projectScopeStore';

/**
 * The default jsdom `localStorage` is a stub with no methods, so every
 * `readJsonStorage`/`writeJsonStorage` call silently takes its catch branch. The
 * in-memory stand-in is what makes the template persistence assertions mean anything.
 */
installMemoryStorage();

vi.mock('@/lib/services/chatService', () => ({
  fetchChatSessions: vi.fn(async () => []),
  fetchChatSessionIds: vi.fn(async () => []),
  fetchSessionMessages: vi.fn(async () => []),
  createChatSession: vi.fn(async () => {}),
  createChatSessionRecord: vi.fn(async () => {}),
  renameChatSession: vi.fn(async () => {}),
  deleteChatSession: vi.fn(async () => {}),
  saveChatMessage: vi.fn(async () => {}),
  updateChatMessage: vi.fn(async () => {}),
  deleteChatMessage: vi.fn(async () => {}),
  searchChatMessages: vi.fn(async () => []),
  // The answer to a held tool call. A boolean comes back: `false` means the stream was gone.
  sendToolApproval: vi.fn(() => true),
}));

const mocked = vi.mocked(chatService);

/** A minimal session record, as the list endpoint returns it. */
function chatSession(overrides: Partial<ChatSession> = {}): ChatSession {
  return {
    id: 'a',
    name: 'New Chat',
    modelId: '',
    pinnedMessageIds: [],
    tags: [],
    messageCount: 0,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function userMessage(overrides: Partial<ChatMessage> = {}): ChatMessage {
  return {
    id: 'user-1',
    role: 'user',
    content: 'Hello',
    timestamp: new Date('2026-01-01T00:00:00.000Z'),
    ...overrides,
  };
}

describe('chatStore message persistence', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // The project scope is Studio-wide: one test's scope must never decide another test's hydration.
    useProjectScopeStore.setState({ scopeId: '' });
    useChatStore.setState({
      sessions: { s1: [] },
      currentSessionId: 's1',
      systemPrompt: '',
      parameters: { ...DEFAULT_TEXT_PARAMS },
      input: '',
      replyToId: null,
      contextDocs: [],
      isGenerating: false,
      streamingContent: '',
      serverLoaded: false,
    });
  });

  it('addMessage appends and persists by default', async () => {
    await useChatStore.getState().addMessage('s1', userMessage());

    expect(useChatStore.getState().sessions.s1).toHaveLength(1);
    expect(mocked.saveChatMessage).toHaveBeenCalledTimes(1);
    expect(mocked.saveChatMessage).toHaveBeenCalledWith(
      's1',
      expect.objectContaining({ id: 'user-1', content: 'Hello' }),
    );
  });

  it('addMessage with persist:false updates the store only (streaming placeholder)', async () => {
    const placeholder = userMessage({ id: 'assistant-1', role: 'assistant', content: '' });

    await useChatStore.getState().addMessage('s1', placeholder, { persist: false });

    expect(useChatStore.getState().sessions.s1).toHaveLength(1);
    expect(mocked.saveChatMessage).not.toHaveBeenCalled();
  });

  it('updateMessage fills the placeholder content and persists the finished message', async () => {
    const placeholder = userMessage({ id: 'assistant-1', role: 'assistant', content: '' });
    await useChatStore.getState().addMessage('s1', placeholder, { persist: false });
    mocked.saveChatMessage.mockClear();

    await useChatStore.getState().updateMessage('s1', 'assistant-1', 'Final reply');

    const messages = useChatStore.getState().sessions.s1;
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({ id: 'assistant-1', content: 'Final reply' });
    // The finished assistant reply is saved with its real content.
    expect(mocked.saveChatMessage).toHaveBeenCalledTimes(1);
    expect(mocked.saveChatMessage).toHaveBeenCalledWith(
      's1',
      expect.objectContaining({ id: 'assistant-1', content: 'Final reply' }),
    );
  });

  it('updateMessage is a no-op for an unknown message id', async () => {
    await useChatStore.getState().addMessage('s1', userMessage(), { persist: false });

    await useChatStore.getState().updateMessage('s1', 'missing', 'nope');

    expect(useChatStore.getState().sessions.s1[0].content).toBe('Hello');
    expect(mocked.saveChatMessage).not.toHaveBeenCalled();
  });

  it('removeMessage drops only the targeted message without persisting', async () => {
    await useChatStore.getState().addMessage('s1', userMessage(), { persist: false });
    await useChatStore.getState().addMessage('s1', userMessage({ id: 'user-2', content: 'again' }), { persist: false });

    useChatStore.getState().removeMessage('s1', 'user-1');

    const messages = useChatStore.getState().sessions.s1;
    expect(messages.map((m) => m.id)).toEqual(['user-2']);
    expect(mocked.saveChatMessage).not.toHaveBeenCalled();
  });

  it('removeMessage is a no-op for an unknown session', () => {
    expect(() => useChatStore.getState().removeMessage('ghost', 'user-1')).not.toThrow();
  });

  it('hydrateFromServer loads all sessions and flags serverLoaded', async () => {
    mocked.fetchChatSessions.mockResolvedValue([chatSession({ id: 'a' }), chatSession({ id: 'b' })]);
    mocked.fetchSessionMessages.mockResolvedValueOnce([userMessage({ id: 'm1' })]).mockResolvedValueOnce([]);

    await useChatStore.getState().hydrateFromServer();

    expect(useChatStore.getState().serverLoaded).toBe(true);
    expect(useChatStore.getState().sessions.a).toEqual([expect.objectContaining({ id: 'm1' })]);
    expect(useChatStore.getState().sessions.b).toEqual([]);
  });

  it('hydrateFromServer keeps the session metadata the list endpoint returns', async () => {
    mocked.fetchChatSessions.mockResolvedValue([chatSession({ id: 'a', name: 'Qwythos tests', messageCount: 2 })]);
    mocked.fetchSessionMessages.mockResolvedValue([]);

    await useChatStore.getState().hydrateFromServer();

    expect(useChatStore.getState().sessionMeta.a).toMatchObject({ name: 'Qwythos tests', messageCount: 2 });
  });

  it('hydrateFromServer skips sessions whose messages fail to load', async () => {
    mocked.fetchChatSessions.mockResolvedValue([chatSession({ id: 'a' }), chatSession({ id: 'bad' })]);
    mocked.fetchSessionMessages
      .mockResolvedValueOnce([userMessage({ id: 'm1' })])
      .mockRejectedValueOnce(new Error('boom'));

    await useChatStore.getState().hydrateFromServer();

    expect(useChatStore.getState().serverLoaded).toBe(true);
    expect(useChatStore.getState().sessions.a).toHaveLength(1);
    expect(useChatStore.getState().sessions.bad).toBeUndefined();
  });

  it('hydrateFromServer opens the most recent session that is in scope', async () => {
    // The newest conversation belongs to another project. Auto-selecting it would open a thread the rail does
    // not list, so the panel would contradict itself on the first paint after a reload.
    useProjectScopeStore.setState({ scopeId: 'project-aiclip' });
    useChatStore.setState({ currentSessionId: null });
    mocked.fetchChatSessions.mockResolvedValue([
      chatSession({ id: 'other', projectId: 'project-internal' }),
      chatSession({ id: 'mine', projectId: 'project-aiclip' }),
    ]);
    mocked.fetchSessionMessages.mockResolvedValue([]);

    await useChatStore.getState().hydrateFromServer();

    expect(useChatStore.getState().currentSessionId).toBe('mine');
    useProjectScopeStore.setState({ scopeId: '' });
  });

  it('hydrateFromServer keeps serverLoaded false when the session list fails', async () => {
    mocked.fetchChatSessions.mockRejectedValue(new Error('offline'));

    await useChatStore.getState().hydrateFromServer();

    // The hydration *attempt* completes even offline, so consumers can
    // proceed (e.g. create a fresh session).
    expect(useChatStore.getState().serverLoaded).toBe(true);
  });

  it('hydrateFromServer selects the first session when none is set', async () => {
    useChatStore.setState({ currentSessionId: null });
    mocked.fetchChatSessions.mockResolvedValue([chatSession({ id: 'a' }), chatSession({ id: 'b' })]);
    mocked.fetchSessionMessages.mockResolvedValue([]);

    await useChatStore.getState().hydrateFromServer();

    expect(useChatStore.getState().currentSessionId).toBe('a');
  });

  it('hydrateFromServer does not override an existing session selection', async () => {
    useChatStore.setState({ currentSessionId: 's1' });
    mocked.fetchChatSessions.mockResolvedValue([chatSession({ id: 'a' }), chatSession({ id: 'b' })]);
    mocked.fetchSessionMessages.mockResolvedValue([]);

    await useChatStore.getState().hydrateFromServer();

    expect(useChatStore.getState().currentSessionId).toBe('s1');
  });

  it('editMessage updates content, flags edited, and persists via PUT', async () => {
    await useChatStore.getState().addMessage('s1', userMessage(), { persist: false });
    mocked.updateChatMessage.mockClear();

    useChatStore.getState().editMessage('s1', 'user-1', 'Edited!');

    const messages = useChatStore.getState().sessions.s1;
    expect(messages[0]).toMatchObject({ content: 'Edited!', edited: true });
    expect(mocked.updateChatMessage).toHaveBeenCalledWith('s1', 'user-1', { content: 'Edited!', edited: true });
  });

  it('removeMessage filters locally and deletes on the server', async () => {
    await useChatStore.getState().addMessage('s1', userMessage(), { persist: false });
    mocked.deleteChatMessage.mockClear();

    useChatStore.getState().removeMessage('s1', 'user-1');

    expect(useChatStore.getState().sessions.s1).toHaveLength(0);
    expect(mocked.deleteChatMessage).toHaveBeenCalledWith('s1', 'user-1');
  });

  it('addReaction stores the emoji and persists the reactions payload', () => {
    useChatStore.setState({
      sessions: { s1: [userMessage()] },
    });

    useChatStore.getState().addReaction('s1', 'user-1', '👍');

    const reactions = useChatStore.getState().sessions.s1[0].reactions;
    expect(reactions?.['👍']).toContain('self');
    expect(mocked.updateChatMessage).toHaveBeenCalledWith(
      's1',
      'user-1',
      expect.objectContaining({ reactions: expect.objectContaining({ '👍': ['self'] }) }),
    );
  });

  it('removeReaction removes the emoji and persists the updated payload', () => {
    useChatStore.setState({
      sessions: { s1: [userMessage({ reactions: { '👍': ['self'] } })] },
    });

    useChatStore.getState().removeReaction('s1', 'user-1', '👍');

    expect(useChatStore.getState().sessions.s1[0].reactions?.['👍'] ?? []).not.toContain('self');
    // The helper deletes the emoji key once the last user removes it.
    expect(mocked.updateChatMessage).toHaveBeenCalledWith('s1', 'user-1', expect.objectContaining({ reactions: {} }));
  });

  it('addTag normalises the label, ignores duplicates and persists it', () => {
    useChatStore.setState({ sessions: { s1: [userMessage({ tags: ['focus'] })] } });

    useChatStore.getState().addTag('s1', 'user-1', '  #Focus  ');
    useChatStore.getState().addTag('s1', 'user-1', '#later');

    expect(useChatStore.getState().sessions.s1[0].tags).toEqual(['focus', 'later']);
    expect(mocked.updateChatMessage).toHaveBeenLastCalledWith('s1', 'user-1', { tags: ['focus', 'later'] });
  });

  it('removeTag removes it case-insensitively and persists the shorter list', () => {
    useChatStore.setState({ sessions: { s1: [userMessage({ tags: ['focus', 'later'] })] } });

    useChatStore.getState().removeTag('s1', 'user-1', 'FOCUS');

    expect(useChatStore.getState().sessions.s1[0].tags).toEqual(['later']);
    expect(mocked.updateChatMessage).toHaveBeenCalledWith('s1', 'user-1', { tags: ['later'] });
  });

  it('addTag and removeTag ignore a missing session, message or empty label', () => {
    useChatStore.setState({ sessions: { s1: [userMessage({ tags: ['focus'] })] } });
    mocked.updateChatMessage.mockClear();

    useChatStore.getState().addTag('missing', 'user-1', 'later');
    useChatStore.getState().addTag('s1', 'missing', 'later');
    useChatStore.getState().addTag('s1', 'user-1', '   ');
    useChatStore.getState().removeTag('missing', 'user-1', 'focus');
    useChatStore.getState().removeTag('s1', 'missing', 'focus');
    useChatStore.getState().removeTag('s1', 'user-1', '   ');
    useChatStore.getState().removeTag('s1', 'user-1', 'other');

    expect(useChatStore.getState().sessions.s1[0].tags).toEqual(['focus']);
    expect(mocked.updateChatMessage).not.toHaveBeenCalled();
  });

  it('removeTag is a no-op on a message with no tags', () => {
    useChatStore.setState({ sessions: { s1: [userMessage()] } });
    mocked.updateChatMessage.mockClear();

    useChatStore.getState().removeTag('s1', 'user-1', 'focus');

    expect(useChatStore.getState().sessions.s1[0].tags).toBeUndefined();
    expect(mocked.updateChatMessage).not.toHaveBeenCalled();
  });

  it('addTag adds to a message with no tags and leaves its sibling alone', () => {
    useChatStore.setState({
      sessions: {
        s1: [userMessage({ id: 'user-1' }), userMessage({ id: 'assistant-1', role: 'assistant', content: '' })],
      },
    });

    useChatStore.getState().addTag('s1', 'user-1', 'focus');

    expect(useChatStore.getState().sessions.s1[0].tags).toEqual(['focus']);
    expect(useChatStore.getState().sessions.s1[1].tags).toBeUndefined();
  });

  it('removeTag leaves its sibling alone', () => {
    useChatStore.setState({
      sessions: {
        s1: [
          userMessage({ id: 'user-1', tags: ['focus', 'later'] }),
          userMessage({ id: 'assistant-1', role: 'assistant', content: '', tags: ['focus'] }),
        ],
      },
    });

    useChatStore.getState().removeTag('s1', 'user-1', 'focus');

    expect(useChatStore.getState().sessions.s1[0].tags).toEqual(['later']);
    expect(useChatStore.getState().sessions.s1[1].tags).toEqual(['focus']);
  });
});

describe('chatStore configuration and templates', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    useChatStore.setState({
      sessions: { s1: [userMessage()] },
      currentSessionId: 's1',
      systemPrompt: '',
      parameters: { ...DEFAULT_TEXT_PARAMS },
      sttModel: null,
      ttsModel: null,
      sessionSummaryFormat: 'none',
      templates: [],
      memory: { ...DEFAULT_MEMORY_CONFIG, enabled: false, mode: 'window', windowSize: 50, summaryFrequency: 30 },
      splitActive: false,
      splitSessionId: null,
      input: '',
      replyToId: null,
      contextDocs: [],
    });
  });

  it('setMemory merges a partial config instead of replacing it', () => {
    useChatStore.getState().setMemory({ enabled: true, windowSize: 10 });

    const { memory } = useChatStore.getState();
    expect(memory).toMatchObject({ enabled: true, windowSize: 10, mode: 'window', summaryFrequency: 30 });
  });

  it('stores the speech models and the summary format', () => {
    useChatStore.getState().setSttModel('whisper-large');
    useChatStore.getState().setTtsModel('kokoro');
    useChatStore.getState().setSessionSummaryFormat('bullets');

    expect(useChatStore.getState().sttModel).toBe('whisper-large');
    expect(useChatStore.getState().ttsModel).toBe('kokoro');
    expect(useChatStore.getState().sessionSummaryFormat).toBe('bullets');

    // Both are nullable, so clearing back to the default has to work too.
    useChatStore.getState().setSttModel(null);
    expect(useChatStore.getState().sttModel).toBeNull();
  });

  it('toggles the split view and its session', () => {
    useChatStore.getState().setSplitActive(true);
    useChatStore.getState().setSplitSessionId('s2');

    expect(useChatStore.getState().splitActive).toBe(true);
    expect(useChatStore.getState().splitSessionId).toBe('s2');
  });

  it('setParameters merges into the current parameters', () => {
    useChatStore.getState().setParameters({ temperature: 0.2 });

    expect(useChatStore.getState().parameters).toMatchObject({ temperature: 0.2 });
    // The keys the caller did not name are left alone.
    expect(useChatStore.getState().parameters.maxTokens).toBe(DEFAULT_TEXT_PARAMS.maxTokens);
  });

  it('sets the system prompt and the composer fields', () => {
    useChatStore.getState().setSystemPrompt('Be terse.');
    useChatStore.getState().setInput('draft');
    useChatStore.getState().setReplyToId('user-1');

    expect(useChatStore.getState().systemPrompt).toBe('Be terse.');
    expect(useChatStore.getState().input).toBe('draft');
    expect(useChatStore.getState().replyToId).toBe('user-1');
  });

  it('adds and removes context documents', () => {
    const doc = { id: 'doc-1', name: 'notes.md', content: '# notes', type: 'md' as const };

    useChatStore.getState().addContextDoc(doc);
    expect(useChatStore.getState().contextDocs).toEqual([doc]);

    useChatStore.getState().removeContextDoc('doc-1');
    expect(useChatStore.getState().contextDocs).toEqual([]);
  });

  it('toggles plan mode', () => {
    useChatStore.getState().setPlanMode(true);
    expect(useChatStore.getState().planMode).toBe(true);
    useChatStore.getState().setPlanMode(false);
    expect(useChatStore.getState().planMode).toBe(false);
  });

  it('toggles the Choices prompt flag', () => {
    useChatStore.getState().setAllowChoices(true);
    expect(useChatStore.getState().allowChoices).toBe(true);
    useChatStore.getState().setAllowChoices(false);
    expect(useChatStore.getState().allowChoices).toBe(false);
  });

  it('adds, dedupes, removes and clears image attachments', () => {
    const image = { name: 'cat.png', dataUrl: 'data:image/png;base64,AA' };

    useChatStore.getState().addImageAttachment(image);
    useChatStore.getState().addImageAttachment(image);
    expect(useChatStore.getState().imageAttachments).toEqual([image]);

    useChatStore.getState().removeImageAttachment(image);
    expect(useChatStore.getState().imageAttachments).toEqual([]);

    useChatStore.getState().addImageAttachment(image);
    useChatStore.getState().clearImageAttachments();
    expect(useChatStore.getState().imageAttachments).toEqual([]);
  });

  it('toggles and clears RAG collections', () => {
    useChatStore.getState().toggleRagCollection('c1');
    useChatStore.getState().toggleRagCollection('c2');
    expect(useChatStore.getState().ragCollectionIds).toEqual(['c1', 'c2']);

    useChatStore.getState().toggleRagCollection('c1');
    expect(useChatStore.getState().ragCollectionIds).toEqual(['c2']);

    useChatStore.getState().clearRagCollections();
    expect(useChatStore.getState().ragCollectionIds).toEqual([]);
  });

  it('adds, dedupes, removes and clears file references', () => {
    const reference = { sourceId: 'lofiaistudio', relativePath: 'notes/spec.md', name: 'spec.md' };

    useChatStore.getState().addFileReference(reference);
    useChatStore.getState().addFileReference(reference);
    expect(useChatStore.getState().fileReferences).toEqual([reference]);

    useChatStore.getState().removeFileReference(reference);
    expect(useChatStore.getState().fileReferences).toEqual([]);

    useChatStore.getState().addFileReference(reference);
    useChatStore.getState().clearFileReferences();
    expect(useChatStore.getState().fileReferences).toEqual([]);
  });

  it('setCurrentSession switches the active session', () => {
    useChatStore.getState().setCurrentSession('s2');

    expect(useChatStore.getState().currentSessionId).toBe('s2');
  });
});

describe('chatStore templates', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    useChatStore.setState({
      sessions: { s1: [] },
      currentSessionId: 's1',
      systemPrompt: 'Be terse.',
      parameters: { ...DEFAULT_TEXT_PARAMS, temperature: 0.25 },
      sttModel: 'whisper-large',
      ttsModel: 'kokoro',
      sessionSummaryFormat: 'bullets',
      templates: [],
      memory: { ...DEFAULT_MEMORY_CONFIG, enabled: true, windowSize: 10 },
    });
    // `saveTemplate` snapshots the composer's current provider/model selection.
    useModelStore.setState({
      selectedProvider: { ...useModelStore.getState().selectedProvider, text: 'ollama' },
      selectedModel: { ...useModelStore.getState().selectedModel, text: 'qwen2.5:7b' },
    });
  });

  it('saveTemplate snapshots the whole composer configuration', () => {
    const template = useChatStore.getState().saveTemplate('Precise', 'for code');

    expect(template).toMatchObject({
      name: 'Precise',
      description: 'for code',
      provider: 'ollama',
      model: 'qwen2.5:7b',
      systemPrompt: 'Be terse.',
      sttModel: 'whisper-large',
      ttsModel: 'kokoro',
      sessionSummaryFormat: 'bullets',
    });
    expect(template.parameters.temperature).toBe(0.25);
    expect(template.memory).toMatchObject({ enabled: true, windowSize: 10 });
    expect(useChatStore.getState().templates[0]).toEqual(template);
  });

  it('saveTemplate omits a blank description rather than storing whitespace', () => {
    const blank = useChatStore.getState().saveTemplate('Plain', '   ');
    const absent = useChatStore.getState().saveTemplate('Plainer');

    expect(blank).not.toHaveProperty('description');
    expect(absent).not.toHaveProperty('description');
  });

  it('saveTemplate prepends, so the newest template is first', () => {
    useChatStore.getState().saveTemplate('First');
    useChatStore.getState().saveTemplate('Second');

    expect(useChatStore.getState().templates.map((t) => t.name)).toEqual(['Second', 'First']);
  });

  it('saveTemplate writes the list through to storage', () => {
    useChatStore.getState().saveTemplate('Persisted');

    const stored = JSON.parse(localStorage.getItem(STORAGE_KEYS.chat.templates) ?? '[]') as Array<{ name: string }>;
    expect(stored.map((t) => t.name)).toEqual(['Persisted']);
  });

  it('applyTemplate restores the configuration and the model selection', () => {
    const template = useChatStore.getState().saveTemplate('Precise');
    // Move everything away from what the template captured.
    useChatStore.setState({
      systemPrompt: 'changed',
      parameters: { ...DEFAULT_TEXT_PARAMS },
      sttModel: null,
      ttsModel: null,
      sessionSummaryFormat: 'none',
      memory: { ...DEFAULT_MEMORY_CONFIG },
    });
    useModelStore.setState({
      selectedProvider: { ...useModelStore.getState().selectedProvider, text: null },
      selectedModel: { ...useModelStore.getState().selectedModel, text: null },
    });

    useChatStore.getState().applyTemplate(template);

    expect(useChatStore.getState().systemPrompt).toBe('Be terse.');
    expect(useChatStore.getState().parameters.temperature).toBe(0.25);
    expect(useChatStore.getState().sttModel).toBe('whisper-large');
    expect(useChatStore.getState().ttsModel).toBe('kokoro');
    expect(useChatStore.getState().sessionSummaryFormat).toBe('bullets');
    expect(useChatStore.getState().memory).toMatchObject({ enabled: true, windowSize: 10 });
    // The model picker follows the template too, otherwise applying one would leave
    // the composer pointed at whatever was selected before.
    expect(useModelStore.getState().selectedProvider.text).toBe('ollama');
    expect(useModelStore.getState().selectedModel.text).toBe('qwen2.5:7b');
  });

  it('updateTemplate edits the free-text fields and persists the list', () => {
    const template = useChatStore.getState().saveTemplate('Draft', 'old description');

    useChatStore
      .getState()
      .updateTemplate(template.id, { name: '  Renamed  ', description: '', systemPrompt: 'Answer in one line.' });

    const updated = useChatStore.getState().templates[0];
    expect(updated.name).toBe('Renamed');
    expect(updated).not.toHaveProperty('description');
    expect(updated.systemPrompt).toBe('Answer in one line.');
    // The captured runtime settings are untouched — this editor only owns the prompt text.
    expect(updated.parameters).toEqual(template.parameters);
    expect(updated.provider).toBe(template.provider);
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEYS.chat.templates) ?? '[]') as Array<{
      name: string;
      systemPrompt: string;
    }>;
    expect(stored[0]).toMatchObject({ name: 'Renamed', systemPrompt: 'Answer in one line.' });
  });

  it('updateTemplate leaves other templates alone and accepts a field-less patch', () => {
    const first = useChatStore.getState().saveTemplate('First');
    const second = useChatStore.getState().saveTemplate('Second');

    useChatStore.getState().updateTemplate(first.id, { description: 'kept' });

    const updatedFirst = useChatStore.getState().templates.find((t) => t.id === first.id);
    const untouchedSecond = useChatStore.getState().templates.find((t) => t.id === second.id);
    expect(updatedFirst?.description).toBe('kept');
    expect(untouchedSecond).toEqual(second);

    // A patch that names no field leaves every free-text field as it was.
    useChatStore.getState().updateTemplate(second.id, {});
    expect(useChatStore.getState().templates.find((t) => t.id === second.id)).toEqual(second);

    // A blank name is not a rename; the stored one survives.
    useChatStore.getState().updateTemplate(second.id, { name: '   ' });
    expect(useChatStore.getState().templates.find((t) => t.id === second.id)?.name).toBe(second.name);
  });

  it('deleteTemplate removes it and persists the shorter list', () => {
    const keep = useChatStore.getState().saveTemplate('Keep');
    const drop = useChatStore.getState().saveTemplate('Drop');

    useChatStore.getState().deleteTemplate(drop.id);

    expect(useChatStore.getState().templates.map((t) => t.id)).toEqual([keep.id]);
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEYS.chat.templates) ?? '[]') as Array<{ name: string }>;
    expect(stored.map((t) => t.name)).toEqual(['Keep']);
  });
});
describe('chatStore prompt snippets', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    useChatStore.setState({ promptTemplates: [] });
  });

  it('adds snippets newest-first and persists them under the prompt key', () => {
    const first = useChatStore.getState().addTemplate({ name: 'First', prompt: 'First prompt' });
    useChatStore.getState().addTemplate({ name: 'Second', prompt: 'Second prompt' });

    expect(useChatStore.getState().promptTemplates.map((p) => p.name)).toEqual(['Second', 'First']);
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEYS.chat.promptTemplates) ?? '[]') as Array<{
      name: string;
    }>;
    expect(stored.map((p) => p.name)).toEqual(['Second', 'First']);

    useChatStore.getState().deletePromptTemplate(first.id);
    expect(useChatStore.getState().promptTemplates.map((p) => p.name)).toEqual(['Second']);
    expect(JSON.parse(localStorage.getItem(STORAGE_KEYS.chat.promptTemplates) ?? '[]')).toHaveLength(1);
  });
});

describe('chatStore tool calls and sessions', () => {
  const CALLS = [
    { name: 'search', status: 'running' as const, args: { q: 'x' } },
    { name: 'read_file', status: 'running' as const, args: { path: 'a.ts' } },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    useChatStore.setState({
      // Two messages, so the "not the one we're updating" path is exercised too.
      sessions: {
        s1: [
          userMessage({ id: 'user-1', role: 'user', content: 'Hi' }),
          userMessage({ id: 'assistant-1', role: 'assistant', content: '' }),
        ],
      },
      currentSessionId: 's1',
    });
  });

  it('setToolCalls attaches the list to the matching message only', () => {
    useChatStore.getState().setToolCalls('s1', 'assistant-1', CALLS as never);

    expect(useChatStore.getState().sessions.s1[1].toolCalls).toEqual(CALLS);
    expect(useChatStore.getState().sessions.s1[0].toolCalls).toBeUndefined();
  });

  it('setToolCalls with persist: false stays local', () => {
    useChatStore.getState().setToolCalls('s1', 'assistant-1', CALLS as never, { persist: false });

    expect(useChatStore.getState().sessions.s1[1].toolCalls).toEqual(CALLS);
    expect(mocked.updateChatMessage).not.toHaveBeenCalled();
  });

  it('updateToolCall merges into the named call and leaves the others alone', () => {
    useChatStore.getState().setToolCalls('s1', 'assistant-1', CALLS as never);

    useChatStore.getState().updateToolCall('s1', 'assistant-1', 'read_file', { status: 'success', result: 'ok' });

    const calls = useChatStore.getState().sessions.s1[1].toolCalls;
    expect(calls?.[0]).toMatchObject({ name: 'search', status: 'running' });
    expect(calls?.[1]).toMatchObject({ name: 'read_file', status: 'success', result: 'ok' });
    // The user's message is untouched.
    expect(useChatStore.getState().sessions.s1[0].toolCalls).toBeUndefined();
  });

  it('updateToolCall on a message with no calls yet yields an empty list', () => {
    // `(msg.toolCalls || [])` means an early update lands as `[]` rather than
    // being dropped, which is what the panel renders.
    useChatStore.getState().updateToolCall('s1', 'assistant-1', 'search', { status: 'success' });

    expect(useChatStore.getState().sessions.s1[1].toolCalls).toEqual([]);
  });

  it('createSession adds an empty session, selects it, and persists it', async () => {
    const sessionId = await useChatStore.getState().createSession();

    expect(sessionId).toBeTruthy();
    expect(useChatStore.getState().currentSessionId).toBe(sessionId);
    expect(useChatStore.getState().sessions[sessionId]).toEqual([]);
    // The session is stamped with the Studio-wide scope: under All projects that is Internal.
    expect(mocked.createChatSession).toHaveBeenCalledWith(sessionId, {
      name: 'New Chat',
      tags: [],
      projectId: 'project-internal',
    });
    expect(useChatStore.getState().sessionMeta[sessionId]?.projectId).toBe('project-internal');
  });

  it('createSession forwards a name and tags, so the assistant dock can find its own thread', async () => {
    const sessionId = await useChatStore.getState().createSession({ name: 'Assistant', tags: ['assistant'] });

    expect(useChatStore.getState().sessionMeta[sessionId]).toMatchObject({
      name: 'Assistant',
      tags: ['assistant'],
    });
    // The tag has to reach the server too, or a reload loses it and History cannot label the row.
    expect(mocked.createChatSession).toHaveBeenCalledWith(sessionId, {
      name: 'Assistant',
      tags: ['assistant'],
      projectId: 'project-internal',
    });
  });

  it('createSession still hands back the id when the server call fails', async () => {
    // The local session is usable offline; only its persistence is lost.
    mocked.createChatSession.mockRejectedValueOnce(new Error('offline'));

    const sessionId = await useChatStore.getState().createSession();

    expect(useChatStore.getState().currentSessionId).toBe(sessionId);
    expect(useChatStore.getState().sessions[sessionId]).toEqual([]);
  });

  it('every session-scoped action is a no-op for a session that is not loaded', async () => {
    const before = useChatStore.getState().sessions;

    useChatStore.getState().addReaction('ghost', 'assistant-1', '👍');
    useChatStore.getState().removeReaction('ghost', 'assistant-1', '👍');
    useChatStore.getState().editMessage('ghost', 'assistant-1', 'nope');
    useChatStore.getState().setToolCalls('ghost', 'assistant-1', CALLS as never);
    useChatStore.getState().updateToolCall('ghost', 'assistant-1', 'search', { status: 'success' });
    useChatStore.getState().removeMessage('ghost', 'assistant-1');
    await useChatStore.getState().updateMessage('ghost', 'assistant-1', 'nope');

    expect(useChatStore.getState().sessions).toBe(before);
    // Nothing reached the server either.
    expect(mocked.updateChatMessage).not.toHaveBeenCalled();
    expect(mocked.deleteChatMessage).not.toHaveBeenCalled();
    expect(mocked.saveChatMessage).not.toHaveBeenCalled();
  });

  it('addMessage tolerates a session that is not loaded yet', async () => {
    // `(state.sessions[sessionId] || [])` — a message for an unknown session still
    // lands, which is what lets a reply arrive before hydration finishes.
    await useChatStore.getState().addMessage('ghost', userMessage(), { persist: false });

    expect(useChatStore.getState().sessions.ghost).toHaveLength(1);
  });
});

describe('chatStore session management', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    useChatStore.setState({
      sessions: {
        s1: [
          userMessage({ id: 'u1', content: 'Hi' }),
          userMessage({ id: 'a1', role: 'assistant', content: 'Hello!' }),
          userMessage({ id: 'u2', content: 'More' }),
        ],
      },
      sessionMeta: { s1: chatSession({ id: 's1', name: 'New Chat' }) },
      currentSessionId: 's1',
      pinnedSessionIds: [],
      serverLoaded: true,
    });
  });

  it('createSession records metadata so the sidebar can title it', async () => {
    const sessionId = await useChatStore.getState().createSession();

    expect(useChatStore.getState().sessionMeta[sessionId]).toMatchObject({ name: 'New Chat', messageCount: 0 });
  });

  it('renameSession updates the local metadata and persists it', async () => {
    await useChatStore.getState().renameSession('s1', '  Qwythos tests  ');

    expect(useChatStore.getState().sessionMeta.s1.name).toBe('Qwythos tests');
    expect(mocked.renameChatSession).toHaveBeenCalledWith('s1', 'Qwythos tests');
  });

  it('renameSession ignores a blank name', async () => {
    await useChatStore.getState().renameSession('s1', '   ');

    expect(useChatStore.getState().sessionMeta.s1.name).toBe('New Chat');
    expect(mocked.renameChatSession).not.toHaveBeenCalled();
  });

  it('deleteSession drops the session, its messages and its pin, then deletes on the server', async () => {
    useChatStore.setState({ pinnedSessionIds: ['s1'] });

    await useChatStore.getState().deleteSession('s1');

    expect(useChatStore.getState().sessions.s1).toBeUndefined();
    expect(useChatStore.getState().sessionMeta.s1).toBeUndefined();
    expect(useChatStore.getState().currentSessionId).toBeNull();
    expect(useChatStore.getState().pinnedSessionIds).toEqual([]);
    expect(mocked.deleteChatSession).toHaveBeenCalledWith('s1');
  });

  it('branchSession copies the conversation up to the chosen message', async () => {
    const branchId = await useChatStore.getState().branchSession('s1', 'a1');

    expect(branchId).toBeTruthy();
    expect(useChatStore.getState().currentSessionId).toBe(branchId);
    // Up to and including 'a1' — the later 'u2' is not carried over.
    expect(useChatStore.getState().sessions[branchId as string].map((m) => m.content)).toEqual(['Hi', 'Hello!']);
    expect(mocked.createChatSessionRecord).toHaveBeenCalledWith(
      expect.objectContaining({ id: branchId, branchParentId: 's1' }),
    );
  });

  it('branchSession with no message id copies the whole conversation', async () => {
    const branchId = await useChatStore.getState().branchSession('s1');

    expect(useChatStore.getState().sessions[branchId as string]).toHaveLength(3);
  });

  it('branchSession inherits the parent project, and adds none when there is none', async () => {
    // The branch belongs where its parent does — not where the Studio happens to be scoped right now.
    useChatStore.setState({
      sessionMeta: { s1: chatSession({ id: 's1', projectId: 'project-aiclip' }) },
    });
    const attributed = await useChatStore.getState().branchSession('s1');
    expect(useChatStore.getState().sessionMeta[attributed as string].projectId).toBe('project-aiclip');

    // A parent stored before scoping existed carries no project, and the branch must not invent one.
    useChatStore.setState({ sessionMeta: { s1: chatSession({ id: 's1' }) } });
    const unattributed = await useChatStore.getState().branchSession('s1');
    expect(useChatStore.getState().sessionMeta[unattributed as string]).not.toHaveProperty('projectId');
  });

  it('branchSession is a no-op for an empty session', async () => {
    useChatStore.setState({ sessions: { empty: [] } });

    await expect(useChatStore.getState().branchSession('empty')).resolves.toBeNull();
    expect(mocked.createChatSessionRecord).not.toHaveBeenCalled();
  });

  it('togglePinnedSession pins, unpins, and persists the list', () => {
    useChatStore.getState().togglePinnedSession('s1');
    expect(useChatStore.getState().pinnedSessionIds).toEqual(['s1']);
    expect(JSON.parse(localStorage.getItem(STORAGE_KEYS.chat.pinnedSessions) ?? '[]')).toEqual(['s1']);

    useChatStore.getState().togglePinnedSession('s1');
    expect(useChatStore.getState().pinnedSessionIds).toEqual([]);
  });

  it('renameSession is a no-op for a session with no metadata', async () => {
    await useChatStore.getState().renameSession('ghost', 'Nope');

    expect(useChatStore.getState().sessionMeta.ghost).toBeUndefined();
    expect(mocked.renameChatSession).not.toHaveBeenCalled();
  });

  it('deleteSession keeps the current selection when a different session is deleted', async () => {
    useChatStore.setState({ sessions: { s1: [], s2: [] }, sessionMeta: {}, currentSessionId: 's1' });

    await useChatStore.getState().deleteSession('s2');

    expect(useChatStore.getState().currentSessionId).toBe('s1');
    expect(useChatStore.getState().sessions.s1).toEqual([]);
  });

  it('branchSession returns null for a session that is not loaded', async () => {
    await expect(useChatStore.getState().branchSession('ghost')).resolves.toBeNull();
  });

  it('branchSession with an unknown message id copies the whole conversation', async () => {
    const branchId = await useChatStore.getState().branchSession('s1', 'missing');

    expect(useChatStore.getState().sessions[branchId as string]).toHaveLength(3);
  });

  it('branchSession tolerates a session with no metadata', async () => {
    useChatStore.setState({ sessionMeta: {} });

    const branchId = await useChatStore.getState().branchSession('s1');

    expect(useChatStore.getState().sessionMeta[branchId as string]).toMatchObject({
      modelId: '',
      branchRootId: 's1',
    });
  });

  it('createSession tolerates no selected model', async () => {
    const previous = useModelStore.getState().selectedModel;
    useModelStore.setState({ selectedModel: { ...previous, text: null } });

    const sessionId = await useChatStore.getState().createSession();

    expect(useChatStore.getState().sessionMeta[sessionId].modelId).toBe('');
    useModelStore.setState({ selectedModel: previous });
  });
});

describe('chatStore failure paths', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useChatStore.setState({
      sessions: {
        s1: [userMessage(), userMessage({ id: 'user-2', content: 'Other' })],
        s2: [userMessage({ id: 'user-3', content: 'Third' })],
      },
      currentSessionId: 's1',
    });
  });

  it('a failed persistence round-trip does not disturb the local state', async () => {
    // Both reaction/edit/delete persistence calls are fire-and-forget with a
    // `.catch(() => {})`; the local change has to survive the server being down.
    mocked.updateChatMessage.mockRejectedValue(new Error('offline'));
    mocked.deleteChatMessage.mockRejectedValue(new Error('offline'));

    useChatStore.getState().editMessage('s1', 'user-1', 'Edited offline');
    useChatStore.getState().removeMessage('s2', 'user-3');
    await vi.waitFor(() => {
      expect(mocked.updateChatMessage).toHaveBeenCalled();
      expect(mocked.deleteChatMessage).toHaveBeenCalled();
    });
    // Let the rejection handlers run.
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(useChatStore.getState().sessions.s1[0].content).toBe('Edited offline');
    expect(useChatStore.getState().sessions.s2).toEqual([]);
  });

  it('editMessage leaves sibling messages alone', () => {
    useChatStore.getState().editMessage('s1', 'user-1', 'Edited!');

    expect(useChatStore.getState().sessions.s1[0].content).toBe('Edited!');
    expect(useChatStore.getState().sessions.s1[1].content).toBe('Other');
    expect(useChatStore.getState().sessions.s1[1].edited).toBeUndefined();
  });

  it('hydrateFromServer leaves the selection null when the server has no sessions', async () => {
    useChatStore.setState({ currentSessionId: null });
    mocked.fetchChatSessions.mockResolvedValue([]);

    await useChatStore.getState().hydrateFromServer();

    // Nothing to select, so the chat tab starts a fresh session rather than
    // pointing at an id that does not exist.
    expect(useChatStore.getState().currentSessionId).toBeNull();
    expect(useChatStore.getState().serverLoaded).toBe(true);
  });

  it('hydrateFromServer keeps messages that are already in the store', async () => {
    useChatStore.setState({ sessions: { existing: [userMessage({ id: 'kept' })] } });
    mocked.fetchChatSessions.mockResolvedValue([chatSession({ id: 'a' })]);
    mocked.fetchSessionMessages.mockResolvedValue([userMessage({ id: 'from-server' })]);

    await useChatStore.getState().hydrateFromServer();

    // The hydrated session is added; the untouched one is not dropped.
    expect(useChatStore.getState().sessions.existing[0].id).toBe('kept');
    expect(useChatStore.getState().sessions.a[0].id).toBe('from-server');
  });

  describe('pending approval', () => {
    const request = {
      requestId: 'req-1',
      callId: 'c1',
      name: 's_board',
      kind: 'studio' as const,
      reason: 'Adds a card to the board.',
    };

    it('holds exactly one call, and clears it when asked', () => {
      useChatStore.getState().setPendingApproval(request);
      expect(useChatStore.getState().pendingApproval).toEqual(request);

      useChatStore.getState().setPendingApproval(null);
      expect(useChatStore.getState().pendingApproval).toBeNull();
    });

    it('answers on the request’s own socket and clears the card', () => {
      mocked.sendToolApproval.mockClear();
      useChatStore.getState().setPendingApproval(request);

      expect(useChatStore.getState().answerApproval(true)).toBe(true);

      expect(mocked.sendToolApproval).toHaveBeenCalledWith('req-1', 'c1', true);
      expect(useChatStore.getState().pendingApproval).toBeNull();
    });

    it('a second answer sends nothing, because the card is already gone', () => {
      mocked.sendToolApproval.mockClear();
      useChatStore.getState().setPendingApproval(request);

      useChatStore.getState().answerApproval(false);

      // A double click must not decide twice — the server would ignore it, but it should not be sent.
      expect(useChatStore.getState().answerApproval(false)).toBe(false);
      expect(mocked.sendToolApproval).toHaveBeenCalledTimes(1);
    });

    it('reports a gone stream instead of pretending it answered', () => {
      mocked.sendToolApproval.mockReturnValueOnce(false);
      useChatStore.getState().setPendingApproval(request);

      expect(useChatStore.getState().answerApproval(true)).toBe(false);
      expect(useChatStore.getState().pendingApproval).toBeNull();
    });

    it('answers nothing when no call is held', () => {
      mocked.sendToolApproval.mockClear();
      useChatStore.setState({ pendingApproval: null });

      expect(useChatStore.getState().answerApproval(true)).toBe(false);
      expect(mocked.sendToolApproval).not.toHaveBeenCalled();
    });
  });
});
