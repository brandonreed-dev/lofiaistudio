import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import type { ChatMessage, ChatSession } from '@lofiaistudio/shared';
import { ChatThread } from './ChatThread';

beforeAll(() => {
  Element.prototype.scrollIntoView = () => {};
});

const { chat, stream } = vi.hoisted(() => ({
  chat: {
    sessions: {} as Record<string, ChatMessage[]>,
    currentSessionId: 's1' as string | null,
    sessionMeta: {} as Record<string, ChatSession>,
    input: '',
    setInput: vi.fn(),
    replyToId: null as string | null,
    setReplyToId: vi.fn(),
    contextDocs: [] as { id: string; name: string; content: string; type: 'txt' }[],
    addContextDoc: vi.fn(),
    removeContextDoc: vi.fn(),
    fileReferences: [] as { sourceId: string; relativePath: string; name: string }[],
    addFileReference: vi.fn(),
    removeFileReference: vi.fn(),
    imageAttachments: [] as { name: string; dataUrl: string }[],
    addImageAttachment: vi.fn(),
    removeImageAttachment: vi.fn(),
    planMode: false,
    setPlanMode: vi.fn(),
    allowChoices: false,
    setAllowChoices: vi.fn(),
    ragCollectionIds: [] as string[],
    toggleRagCollection: vi.fn(),
    streamingContent: '',
    editMessage: vi.fn(),
    removeMessage: vi.fn(),
    addTag: vi.fn(),
    removeTag: vi.fn(),
    createSession: vi.fn(),
    branchSession: vi.fn(async () => 'branch-1'),
    sttModel: null as string | null,
    ttsModel: null as string | null,
    promptTemplates: [] as { id: string; name: string; prompt: string; createdAt: string }[],
    addTemplate: vi.fn(),
    deletePromptTemplate: vi.fn(),
  },
  stream: { isGenerating: false, loadingModel: undefined as undefined, submit: vi.fn(), retry: vi.fn() },
}));

vi.mock('@/stores/chatStore', () => ({
  useChatStore: (selector: (state: typeof chat) => unknown) => selector(chat),
}));

const { modelState } = vi.hoisted(() => ({
  modelState: { selectedModel: { text: 'gemma4:e4b' }, selectedProvider: { text: 'ollama' } },
}));
vi.mock('@/stores', () => {
  const useModelStore = Object.assign((selector: (state: unknown) => unknown) => selector(modelState), {
    getState: () => modelState,
  });
  return { useModelStore };
});

vi.mock('@/lib/queries/collections', () => ({ useCollection: () => ({ data: [] }) }));
vi.mock('../hooks/useChatStream', () => ({ useChatStream: () => stream }));

vi.mock('@/components/chat/ChatMessage', () => ({
  ChatMessage: ({
    message,
    onRetry,
    onBranch,
    onEdit,
    onDelete,
    onAddTag,
    onRemoveTag,
    onChoose,
  }: {
    message: ChatMessage;
    onRetry?: (id: string) => void;
    onBranch?: (id: string) => void;
    onEdit?: (id: string, content: string) => void;
    onDelete?: (id: string) => void;
    onAddTag?: (id: string, tag: string) => void;
    onRemoveTag?: (id: string, tag: string) => void;
    onChoose?: (id: string, choice: string) => void;
  }) => (
    <div>
      MSG:{message.content}
      {onRetry && <button onClick={() => onRetry(message.id)}>retry-{message.id}</button>}
      {onBranch && <button onClick={() => onBranch(message.id)}>branch-{message.id}</button>}
      {onEdit && <button onClick={() => onEdit(message.id, 'edited')}>edit-{message.id}</button>}
      {onDelete && <button onClick={() => onDelete(message.id)}>delete-{message.id}</button>}
      {onAddTag && <button onClick={() => onAddTag(message.id, 'focus')}>tag-{message.id}</button>}
      {onRemoveTag && <button onClick={() => onRemoveTag(message.id, 'focus')}>untag-{message.id}</button>}
      {onChoose && <button onClick={() => onChoose(message.id, 'Option A')}>choose-{message.id}</button>}
    </div>
  ),
}));

vi.mock('@/components/chat/ChatInput', () => ({
  ChatInput: ({
    value,
    onChange,
    onSubmit,
    promptMenu,
    onClearConversation,
    onFileUpload,
  }: {
    value: string;
    onChange: (value: string) => void;
    onSubmit: () => void;
    promptMenu?: React.ReactNode;
    onClearConversation?: () => void;
    onFileUpload?: (files: FileList) => void;
  }) => (
    <div>
      <input aria-label="composer" value={value} onChange={(e) => onChange(e.target.value)} />
      <button onClick={onSubmit}>send</button>
      {promptMenu}
      <button onClick={onClearConversation}>clear</button>
      <button onClick={() => onFileUpload?.({ 0: new File(['hello'], 'note.txt'), length: 1 } as unknown as FileList)}>
        attach-txt
      </button>
      <button onClick={() => onFileUpload?.({ 0: new File(['%PDF'], 'doc.pdf'), length: 1 } as unknown as FileList)}>
        attach-pdf
      </button>
      <button onClick={() => onFileUpload?.(undefined as unknown as FileList)}>attach-none</button>
    </div>
  ),
}));

function message(overrides: Partial<ChatMessage> = {}): ChatMessage {
  return { id: 'm1', role: 'user', content: 'hi', timestamp: new Date(), ...overrides };
}

function session(overrides: Partial<ChatSession> = {}): ChatSession {
  return {
    id: 's1',
    name: 'New Chat',
    modelId: '',
    pinnedMessageIds: [],
    tags: [],
    messageCount: 1,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    ...overrides,
  };
}

function renderThread(overrides: Partial<Parameters<typeof ChatThread>[0]> = {}) {
  const props = { onOpenParams: vi.fn(), onOpenPrompts: vi.fn(), ...overrides };
  render(<ChatThread {...props} />);
  return props;
}

describe('ChatThread', () => {
  beforeEach(() => {
    chat.sessions = { s1: [] };
    chat.currentSessionId = 's1';
    chat.sessionMeta = { s1: session() };
    chat.input = '';
    chat.replyToId = null;
    chat.contextDocs = [];
    chat.fileReferences = [];
    chat.imageAttachments = [];
    chat.promptTemplates = [];
    vi.clearAllMocks();
  });

  it('shows the hero empty state with suggested prompts', () => {
    renderThread();

    expect(screen.getByText('What are we working on?')).toBeTruthy();
    expect(screen.getByText('Everything stays on this machine.')).toBeTruthy();
    expect(screen.getByText('Suggested prompts')).toBeTruthy();
    expect(screen.getAllByTestId('suggested-prompt')).toHaveLength(4);
  });

  it('fills the composer from a suggested prompt', () => {
    renderThread();

    fireEvent.click(screen.getByRole('button', { name: /Summarize a document/ }));

    expect(chat.setInput).toHaveBeenCalledWith(expect.stringContaining('Summarize the following document'));
  });

  it('titles the thread from the first user message and counts the messages', () => {
    chat.sessions = { s1: [message({ content: 'Hello World' })] };
    renderThread();

    expect(screen.getByText('Hello World')).toBeTruthy();
    expect(screen.getByText('1 message')).toBeTruthy();
  });

  it('opens the parameters drawer from the model chip', () => {
    const props = renderThread();

    const chip = screen.getByRole('button', { name: /Model and parameters/ });
    expect(chip.textContent).toContain('gemma4:e4b');
    expect(chip.textContent).toContain('ollama');

    fireEvent.click(chip);

    expect(props.onOpenParams).toHaveBeenCalledTimes(1);
  });

  it('forwards retry and branch from a message', () => {
    chat.sessions = { s1: [message({ id: 'u1', content: 'hi' })] };
    renderThread();

    fireEvent.click(screen.getByText('retry-u1'));
    fireEvent.click(screen.getByText('branch-u1'));

    expect(stream.retry).toHaveBeenCalledWith('u1');
    expect(chat.branchSession).toHaveBeenCalledWith('s1', 'u1');
  });

  it('wires the composer submit and prompt menu', () => {
    const props = renderThread();

    fireEvent.click(screen.getByText('send'));
    fireEvent.click(screen.getByRole('button', { name: 'Prompts' }));
    fireEvent.click(screen.getByRole('button', { name: /Manage prompts/ }));

    expect(stream.submit).toHaveBeenCalledTimes(1);
    expect(props.onOpenPrompts).toHaveBeenCalledTimes(1);
  });

  it('fills the composer from the prompt menu', () => {
    chat.promptTemplates = [{ id: 'p1', name: 'Summarize', prompt: 'Summarize this', createdAt: '' }];
    renderThread();

    fireEvent.click(screen.getByRole('button', { name: 'Prompts' }));
    fireEvent.click(
      within(screen.getByRole('dialog', { name: 'Prompts' })).getByRole('button', { name: /^Summarize/ }),
    );

    expect(chat.setInput).toHaveBeenCalledWith('Summarize this');
  });

  it('renders and removes an image attachment chip', () => {
    chat.imageAttachments = [{ name: 'cat.png', dataUrl: 'data:image/png;base64,AA' }];
    renderThread();

    expect(screen.getByAltText('cat.png')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Remove image cat.png' }));

    expect(chat.removeImageAttachment).toHaveBeenCalledWith({ name: 'cat.png', dataUrl: 'data:image/png;base64,AA' });
  });

  it('renders and removes a file reference chip', () => {
    chat.fileReferences = [{ sourceId: 'lofiaistudio', relativePath: 'notes/spec.md', name: 'spec.md' }];
    renderThread();

    expect(screen.getByText('notes/spec.md')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Remove reference spec.md' }));

    expect(chat.removeFileReference).toHaveBeenCalledWith({
      sourceId: 'lofiaistudio',
      relativePath: 'notes/spec.md',
      name: 'spec.md',
    });
  });

  it('renders and removes a context document chip', () => {
    chat.contextDocs = [{ id: 'd1', name: 'spec.md', content: 'x', type: 'txt' }];
    renderThread();

    expect(screen.getByText('spec.md')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Remove spec.md' }));

    expect(chat.removeContextDoc).toHaveBeenCalledWith('d1');
  });

  it('shows the reply banner and can cancel it', () => {
    chat.replyToId = 'm1';
    renderThread();

    expect(screen.getByText('Replying to message…')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel reply' }));

    expect(chat.setReplyToId).toHaveBeenCalledWith(null);
  });

  it('falls back to "New Chat" with no session selected', () => {
    chat.currentSessionId = null;
    chat.sessions = {};
    renderThread();

    expect(screen.getByText('New Chat')).toBeTruthy();
  });

  it('falls back to "New Chat" when the selected session has no metadata', () => {
    chat.sessionMeta = {};
    renderThread();

    expect(screen.getByText('New Chat')).toBeTruthy();
  });

  it('wires the message edit, delete and tag actions', () => {
    chat.sessions = { s1: [message({ id: 'u1', content: 'hi' })] };
    renderThread();

    fireEvent.click(screen.getByText('edit-u1'));
    fireEvent.click(screen.getByText('delete-u1'));
    fireEvent.click(screen.getByText('tag-u1'));

    expect(chat.editMessage).toHaveBeenCalledWith('s1', 'u1', 'edited');
    expect(chat.removeMessage).toHaveBeenCalledWith('s1', 'u1');
    expect(chat.addTag).toHaveBeenCalledWith('s1', 'u1', 'focus');
  });

  it('sends a chosen option as the next turn', () => {
    chat.sessions = { s1: [message({ id: 'a1', content: 'Pick one', tags: [] })] };
    renderThread();

    fireEvent.click(screen.getByText('choose-a1'));

    expect(chat.setInput).toHaveBeenCalledWith('Option A');
    expect(stream.submit).toHaveBeenCalledTimes(1);
  });

  it('removes an existing tag', () => {
    chat.sessions = { s1: [message({ id: 'u1', content: 'hi', tags: ['focus'] })] };
    renderThread();

    fireEvent.click(screen.getByText('untag-u1'));

    expect(chat.removeTag).toHaveBeenCalledWith('s1', 'u1', 'focus');
  });

  it('starts a fresh session from the composer clear command', () => {
    renderThread();

    fireEvent.click(screen.getByText('clear'));

    expect(chat.createSession).toHaveBeenCalledTimes(1);
    expect(chat.setInput).toHaveBeenCalledWith('');
  });

  it('attaches a text file as a context document', async () => {
    renderThread();

    fireEvent.click(screen.getByText('attach-txt'));

    await waitFor(() =>
      expect(chat.addContextDoc).toHaveBeenCalledWith(expect.objectContaining({ name: 'note.txt', type: 'txt' })),
    );
  });

  it('attaches a PDF as a placeholder context document', async () => {
    renderThread();

    fireEvent.click(screen.getByText('attach-pdf'));

    await waitFor(() =>
      expect(chat.addContextDoc).toHaveBeenCalledWith(expect.objectContaining({ name: 'doc.pdf', type: 'pdf' })),
    );
  });

  it('ignores an attach with no files', () => {
    renderThread();

    fireEvent.click(screen.getByText('attach-none'));

    expect(chat.addContextDoc).not.toHaveBeenCalled();
  });
});
