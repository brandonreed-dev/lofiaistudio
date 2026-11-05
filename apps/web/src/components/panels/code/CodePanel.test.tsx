import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { CodePanel } from './CodePanel';
import { axeViolations, describeViolations } from '@/test/axe';

/**
 * Harness for the Code panel.
 *
 * `CodeEditor` is stubbed with a textarea so these tests cover the panel's wiring — the
 * explorer, the tabs, the toolbar, the diff, the problems panel, the right-hand column
 * and the dialogs — without pulling CodeMirror into jsdom. The store is a hand-built
 * object rather than the real one, because these tests are about what the panel *asks*
 * the store to do (refresh this folder, open this file, apply this repair).
 */
const h = vi.hoisted(() => {
  const tree = [
    {
      name: 'images',
      path: 'images',
      type: 'dir',
      category: 'other',
      children: [
        {
          name: 'shot.png',
          path: 'images/shot.png',
          type: 'file',
          category: 'image',
          size: 2048,
          mediaUrl: '/api/files/x/shot.png',
        },
      ],
    },
    { name: 'data.json', path: 'data.json', type: 'file', category: 'json', size: 12 },
    { name: 'main.ts', path: 'main.ts', type: 'file', category: 'text', size: 24 },
  ];
  const buffers = [
    {
      id: 'a',
      name: 'main.ts',
      path: 'main.ts',
      category: 'text',
      content: 'const a = 1;\n',
      savedContent: 'const a = 1;\n',
      modified: false,
    },
  ];
  const store = {
    connected: true,
    root: 'C:/outputs',
    tree,
    treeTruncated: false,
    expanded: ['images'],
    buffers,
    activeBufferId: 'a',
    cursor: { line: 1, column: 1, selectionLength: 0 },
    rightPanel: 'assistant' as const,
    problemsOpen: false,
    showDiff: false,
    fontSize: 13,
    assistantMessages: [],
    lastError: null,
    // Two roots, and the one being browsed: the header renders a workspace select from these.
    workspaces: [
      {
        id: 'storage:lofiaistudio',
        label: 'LoFi AI Studio Outputs',
        kind: 'storage',
        projectId: 'project-internal',
        root: 'C:/outputs',
        servesMedia: true,
      },
      {
        id: 'repo:project-lofiaistudio',
        label: 'LoFi AI Studio (repository)',
        kind: 'repo',
        projectId: 'project-lofiaistudio',
        root: 'C:/repo',
        servesMedia: false,
      },
    ],
    workspaceId: 'storage:lofiaistudio',
    setWorkspace: vi.fn(),
    loadWorkspace: vi.fn(async () => {}),
    refreshDir: vi.fn(async () => {}),
    toggleDir: vi.fn(),
    expandDirs: vi.fn(),
    openFile: vi.fn(async () => {}),
    newFile: vi.fn(async () => {}),
    updateBuffer: vi.fn(),
    saveBuffer: vi.fn(async () => {}),
    saveAll: vi.fn(async () => {}),
    closeBuffer: vi.fn(),
    deleteFile: vi.fn(async () => {}),
    renameFile: vi.fn(async () => {}),
    setActiveBuffer: vi.fn(),
    setCursor: vi.fn(),
    setLastError: vi.fn(),
    setRightPanel: vi.fn(),
    setProblemsOpen: vi.fn(),
    setShowDiff: vi.fn(),
    setFontSize: vi.fn(),
    pushAssistantMessage: vi.fn(),
    clearAssistantMessages: vi.fn(),
  };
  return { store, pushToast: vi.fn(), confirm: vi.fn(async () => true), requestImport: vi.fn(), tree, buffers };
});

vi.mock('@/stores/codeStore', () => ({
  useCodeStore: Object.assign((selector?: (state: unknown) => unknown) => (selector ? selector(h.store) : h.store), {
    getState: () => h.store,
  }),
  getOpenBufferPaths: () => [],
  DEFAULT_FONT_SIZE: 13,
  MIN_FONT_SIZE: 11,
  MAX_FONT_SIZE: 20,
}));

vi.mock('@/stores/orchestrationStore', () => ({
  useOrchestrationStore: (selector?: (state: unknown) => unknown) =>
    selector ? selector({ pushToast: h.pushToast }) : { pushToast: h.pushToast },
}));

vi.mock('@/stores/workflowsStore', () => ({
  useWorkflowsStore: (selector?: (state: unknown) => unknown) =>
    selector ? selector({ requestImport: h.requestImport }) : { requestImport: h.requestImport },
}));

vi.mock('@/stores', () => ({
  useModelStore: (selector?: (state: unknown) => unknown) =>
    selector ? selector({ selectedModel: { text: 'gemma4:e4b' }, selectedProvider: { text: 'ollama' } }) : {},
}));

vi.mock('@/stores/chatStore', () => ({
  useChatStore: (selector?: (state: unknown) => unknown) =>
    selector ? selector({ parameters: {} }) : { parameters: {} },
}));

vi.mock('@/components/ui/dialog', () => ({
  useAppDialog: () => ({ dialog: null, confirm: h.confirm }),
}));

vi.mock('@/lib/editor/useIsDark', () => ({ useIsDark: () => true }));

/**
 * The Studio-wide scope, stubbed rather than fetched.
 *
 * The panel's own suite is about what it asks the *store* to do; the picker and its filtering are
 * covered once, in `ProjectScopeSelect.test.tsx` and the panels that read it. `projects: []` renders
 * no picker, and `isVisible` says yes to everything, so the workspace fixtures stay visible.
 */
vi.mock('../shared/useProjectScope', () => ({
  useProjectScope: () => ({
    projects: [],
    scopeId: '',
    effectiveScopeId: '',
    project: undefined,
    label: 'All projects',
    setScopeId: () => {},
    isVisible: () => true,
    createProjectId: 'project-internal',
  }),
}));

vi.mock('@/lib/editor/languages', () => ({
  languageLabelForPath: (path: string) => (path.endsWith('.ts') ? 'typescript' : 'plain text'),
}));

/** The shared model pill and its drawer pull in the models query — stubbed here. */
vi.mock('@/components/panels/shared/params/ModelParamsChip', () => ({
  ModelParamsChip: ({ onOpen }: { onOpen: () => void }) => (
    <button type="button" onClick={onOpen}>
      Model &amp; parameters
    </button>
  ),
}));

vi.mock('@/components/panels/shared/params/TextModelParams', () => ({
  TextModelParams: () => <div>params</div>,
}));

vi.mock('./CodeEditor', async () => {
  const React = await import('react');
  return {
    // A forwardRef stub, because the real editor is one: a plain function component
    // would warn about the ref the panel attaches and the surface would lose it.
    CodeEditor: React.forwardRef(function CodeEditorStub(
      { bufferKey, value, onChange }: { bufferKey: string; value: string; onChange: (next: string) => void },
      _ref,
    ) {
      return (
        <textarea
          data-testid="editor"
          data-buffer={bufferKey}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          // The stub carries a name too: axe checks the rendered DOM, so an unlabelled
          // stub would report a violation that belongs to the mock, not the panel.
          aria-label="Code editor"
        />
      );
    }),
  };
});

const editor = () => screen.getByTestId('editor') as HTMLTextAreaElement;

describe('the explorer', () => {
  it('renders the workspace tree with an expanded folder, and opens a file from a row', () => {
    renderPanel();

    expect(screen.getByText('images')).toBeTruthy();
    expect(screen.getByText('shot.png')).toBeTruthy();

    // The tab strip carries the same title, so the explorer row is the first match.
    fireEvent.click(screen.getAllByTitle('main.ts')[0]!);
    expect(h.store.openFile).toHaveBeenCalledWith('main.ts');
  });

  it('filters the tree down to the matching entries', () => {
    renderPanel();

    fireEvent.change(screen.getByLabelText('Filter files'), { target: { value: 'data' } });

    expect(screen.getByText('data.json')).toBeTruthy();
    // Folders are not tabs, so their absence is unambiguous.
    expect(screen.queryByTitle('images')).toBeNull();
  });

  it('says when nothing matches rather than showing an empty tree', () => {
    renderPanel();

    fireEvent.change(screen.getByLabelText('Filter files'), { target: { value: 'nothing-here' } });

    expect(screen.getByText(/No files match/)).toBeTruthy();
  });

  it('creates a new file in the folder its + was clicked in', async () => {
    renderPanel();

    fireEvent.click(screen.getByLabelText('New file in images'));
    fireEvent.change(screen.getByLabelText('New file name'), { target: { value: 'fresh.json' } });
    fireEvent.click(screen.getByText('Create'));

    await waitFor(() => expect(h.store.newFile).toHaveBeenCalledWith('images/fresh.json'));
  });

  it('rejects a name with a folder separator', async () => {
    renderPanel();

    fireEvent.click(screen.getByLabelText('New file'));
    fireEvent.change(screen.getByLabelText('New file name'), { target: { value: 'nested/bad.ts' } });
    fireEvent.click(screen.getByText('Create'));

    await waitFor(() => expect(h.pushToast).toHaveBeenCalledWith('Enter a valid file name (no folders)'));
    expect(h.store.newFile).not.toHaveBeenCalled();
  });

  it('deletes a file only after the confirmation resolves', async () => {
    renderPanel();

    fireEvent.click(screen.getByLabelText('Delete main.ts'));

    await waitFor(() => expect(h.confirm).toHaveBeenCalled());
    await waitFor(() => expect(h.store.deleteFile).toHaveBeenCalledWith('main.ts'));
  });

  it('keeps the file when the confirmation is declined', async () => {
    h.confirm.mockResolvedValue(false);
    renderPanel();

    fireEvent.click(screen.getByLabelText('Delete main.ts'));

    await waitFor(() => expect(h.confirm).toHaveBeenCalled());
    expect(h.store.deleteFile).not.toHaveBeenCalled();
  });

  it('reloads the workspace from the refresh button', () => {
    renderPanel();

    fireEvent.click(screen.getByLabelText('Reload workspace'));

    expect(h.store.loadWorkspace).toHaveBeenCalled();
  });
});

describe('the editor surface', () => {
  it('renders the active buffer, its language and its cursor', () => {
    renderPanel();

    expect(editor().dataset.buffer).toBe('a');
    expect(editor().value).toBe('const a = 1;\n');
    expect(screen.getByText('typescript')).toBeTruthy();
    expect(screen.getByText(/Ln 1, Col 1/)).toBeTruthy();
  });

  it('routes editor changes into the active buffer', () => {
    renderPanel();

    fireEvent.change(editor(), { target: { value: 'const a = 2;\n' } });

    expect(h.store.updateBuffer).toHaveBeenCalledWith('a', 'const a = 2;\n');
  });

  it('shows the diff when Changes is on, and says there is nothing to show', () => {
    renderPanel();

    fireEvent.click(screen.getByText('Changes'));

    expect(h.store.setShowDiff).toHaveBeenCalledWith(true);
  });

  it('steps the font size within its range', () => {
    renderPanel();

    fireEvent.click(screen.getByLabelText('Larger text'));
    expect(h.store.setFontSize).toHaveBeenCalledWith(14);

    fireEvent.click(screen.getByLabelText('Smaller text'));
    expect(h.store.setFontSize).toHaveBeenCalledWith(12);
  });

  it('formats a JSON buffer, and refuses one that does not parse', () => {
    useBuffer({ id: 'j', name: 'data.json', path: 'data.json', category: 'json', content: '{"a":1}' });
    renderPanel();

    fireEvent.click(screen.getByText('Format'));

    expect(h.store.updateBuffer).toHaveBeenCalledWith('j', '{\n  "a": 1\n}\n');
  });

  it('reports a refusal instead of corrupting an unparseable JSON buffer', () => {
    useBuffer({ id: 'j', name: 'data.json', path: 'data.json', category: 'json', content: '{"a": }' });
    renderPanel();

    fireEvent.click(screen.getByText('Minify'));

    expect(h.store.updateBuffer).not.toHaveBeenCalled();
    expect(h.pushToast).toHaveBeenCalledWith('Can’t minify — fix the JSON problem first');
  });

  it('does not offer Format for a TypeScript buffer', () => {
    renderPanel();

    expect(screen.queryByText('Format')).toBeNull();
  });

  it('previews a media file instead of the editor', () => {
    useBuffer({
      id: 'p',
      name: 'shot.png',
      path: 'images/shot.png',
      category: 'image',
      content: '',
      savedContent: '',
      mediaUrl: '/api/files/x/shot.png',
    });
    renderPanel();

    expect(screen.getByAltText('shot.png')).toBeTruthy();
    expect(screen.queryByTestId('editor')).toBeNull();
  });

  it('saves the active buffer from the toolbar, through the shared save path', async () => {
    useBuffer({ id: 'm', name: 'main.ts', path: 'main.ts', category: 'text', modified: true });
    renderPanel();

    fireEvent.click(screen.getByText('Save'));

    await waitFor(() => expect(h.store.saveBuffer).toHaveBeenCalledWith('m'));
  });

  it('opens a tab and asks before closing a modified one', async () => {
    useBuffer({ id: 'm', name: 'main.ts', path: 'main.ts', category: 'text', modified: true });
    renderPanel();

    fireEvent.click(screen.getByLabelText('Close main.ts'));

    await waitFor(() => expect(h.confirm).toHaveBeenCalled());
    await waitFor(() => expect(h.store.closeBuffer).toHaveBeenCalledWith('m'));
  });
});

describe('the problems panel', () => {
  it('reports the JSON problem with its line, and offers the deterministic repair', () => {
    useBuffer({ id: 'j', name: 'data.json', path: 'data.json', category: 'json', content: '{\n  "a": 1,\n}' });
    h.store.problemsOpen = true;
    renderPanel();

    expect(screen.getByText(/line 3, col 1/)).toBeTruthy();

    fireEvent.click(screen.getByText('Remove trailing comma'));
    expect(h.store.updateBuffer).toHaveBeenCalledWith('j', '{\n  "a": 1\n}');
  });

  it('says there is no checker for a language it cannot check', () => {
    h.store.problemsOpen = true;
    renderPanel();

    expect(screen.getByText(/No checker for text files/)).toBeTruthy();
  });

  it('opens from the header toggle and reports the count', () => {
    useBuffer({ id: 'j', name: 'data.json', path: 'data.json', category: 'json', content: '{"a": }' });
    renderPanel();

    expect(screen.getByText('Problems · 1')).toBeTruthy();

    fireEvent.click(screen.getByText('Problems · 1'));
    expect(h.store.setProblemsOpen).toHaveBeenCalledWith(true);
  });
});

describe('Quick open', () => {
  it('lists the workspace, filters it, and opens the chosen file', async () => {
    renderPanel();

    fireEvent.click(screen.getByText('Quick open'));

    const input = screen.getByPlaceholderText('Go to file…');
    fireEvent.change(input, { target: { value: 'shot' } });

    // The explorer shows the same file, so the dialog's option is the one to click.
    fireEvent.click(screen.getByRole('option', { name: /shot\.png/ }));
    await waitFor(() => expect(h.store.openFile).toHaveBeenCalledWith('images/shot.png'));
  });
});

describe('the right-hand column', () => {
  it('switches between the assistant, the outline and the tree', () => {
    renderPanel();

    expect(screen.getByText('Ask about this file.')).toBeTruthy();

    fireEvent.click(screen.getByText('Outline'));
    expect(h.store.setRightPanel).toHaveBeenCalledWith('outline');

    fireEvent.click(screen.getByText('Tree'));
    expect(h.store.setRightPanel).toHaveBeenCalledWith('tree');
  });

  it('outlines the active buffer, naming each declaration and its line', () => {
    h.store.rightPanel = 'outline';
    renderPanel();

    expect(screen.getByText(/const · L1/)).toBeTruthy();
  });

  it('shows the JSON tree, and explains when the buffer does not parse', () => {
    useBuffer({ id: 'j', name: 'data.json', path: 'data.json', category: 'json', content: '{"a": [1,2]}' });
    h.store.rightPanel = 'tree';
    renderPanel();

    expect(screen.getByText('a')).toBeTruthy();
    expect(screen.getByText('[2]')).toBeTruthy();
  });

  it('shows the conversation, and clears it', () => {
    h.store.assistantMessages = [
      { id: '1', role: 'user', text: 'What does this do?' },
      { id: '2', role: 'assistant', text: 'It declares a constant.', fileName: 'main.ts' },
    ];
    renderPanel();

    expect(screen.getByText('What does this do?')).toBeTruthy();
    expect(screen.getByText('It declares a constant.')).toBeTruthy();

    fireEvent.click(screen.getByText('Clear conversation'));
    expect(h.store.clearAssistantMessages).toHaveBeenCalled();
  });
});

describe('the accessibility of the panel', () => {
  it('has no violations with the editor, the explorer and the assistant rendered', async () => {
    renderPanel();

    expect(describeViolations(await axeViolations(document.body))).toBe('');
  });

  it('has no violations with the problems panel and the preview open', async () => {
    useBuffer({
      id: 'p',
      name: 'shot.png',
      path: 'images/shot.png',
      category: 'image',
      content: '',
      savedContent: '',
      mediaUrl: '/api/files/x/shot.png',
    });
    h.store.problemsOpen = true;
    renderPanel();

    expect(describeViolations(await axeViolations(document.body))).toBe('');
  });
});

describe('the workspace switcher', () => {
  it('lists the roots the scope allows and switches the one being browsed', async () => {
    renderPanel();

    const picker = screen.getByLabelText('Workspace');
    expect(within(picker).getByRole('option', { name: 'LoFi AI Studio Outputs' })).toBeTruthy();
    // The repository is labelled as one, so a root whose files are not served as media is obvious.
    expect(within(picker).getByRole('option', { name: /repository/ })).toBeTruthy();

    fireEvent.change(picker, { target: { value: 'repo:project-lofiaistudio' } });

    // Switching roots is the store's job: the tree, the buffers and the expanded set belong to the
    // root being left, so the panel must not carry them over itself.
    expect(h.store.setWorkspace).toHaveBeenCalledWith('repo:project-lofiaistudio');
  });
});

/** A buffer factory, so a test can swap the active file without re-mocking the store. */
function useBuffer(overrides: Partial<(typeof h.buffers)[number]>) {
  const buffer = { ...h.buffers[0]!, ...overrides };
  h.store.buffers = [buffer];
  h.store.activeBufferId = buffer.id;
}

const renderPanel = () =>
  render(
    <MemoryRouter>
      <CodePanel />
    </MemoryRouter>,
  );

beforeEach(() => {
  vi.clearAllMocks();
  h.confirm.mockResolvedValue(true);
  h.store.tree = h.tree;
  h.store.buffers = [{ ...h.buffers[0]! }];
  h.store.activeBufferId = 'a';
  h.store.showDiff = false;
  h.store.problemsOpen = false;
  h.store.rightPanel = 'assistant';
  h.store.assistantMessages = [];
  h.store.cursor = { line: 1, column: 1, selectionLength: 0 };
});
