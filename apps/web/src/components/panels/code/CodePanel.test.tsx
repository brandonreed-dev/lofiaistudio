import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { CodePanel } from './CodePanel';
import { axeViolations, describeViolations } from '@/test/axe';

/**
 * Harness for the Code panel. `CodeEditor` is stubbed with a textarea so these
 * tests cover the panel's wiring (store, tabs, toolbar, status bar) without
 * pulling CodeMirror into jsdom.
 */
const h = vi.hoisted(() => {
  const store = {
    connected: true,
    root: '/tmp/workspace',
    cwd: '',
    entries: [{ name: 'main.ts', path: 'main.ts', type: 'file', size: 24 }],
    buffers: [
      {
        id: 'a',
        name: 'main.ts',
        path: 'main.ts',
        content: 'const a = 1;\n',
        savedContent: 'const a = 1;\n',
        modified: false,
      },
      {
        id: 'b',
        name: 'util.ts',
        path: 'util.ts',
        content: 'export const b = 2;\n',
        savedContent: 'export const b = 3;\n',
        modified: true,
      },
    ],
    activeBufferId: 'a',
    cursor: { line: 1, column: 1 },
    lastError: null,
    loadWorkspace: vi.fn(async () => {}),
    setWorkspace: vi.fn(async () => {}),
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
  };
  return { store, pushToast: vi.fn(), confirm: vi.fn(async () => true) };
});

vi.mock('@/stores/codeStore', () => ({
  useCodeStore: Object.assign(() => h.store, { getState: () => h.store }),
  getOpenBufferPaths: () => [],
}));

vi.mock('@/stores/orchestrationStore', () => ({
  useOrchestrationStore: () => ({ pushToast: h.pushToast }),
}));

vi.mock('@/components/ui/dialog', () => ({
  useAppDialog: () => ({ dialog: null, confirm: h.confirm }),
}));

vi.mock('@/lib/editor/useIsDark', () => ({ useIsDark: () => true }));

vi.mock('@/lib/editor/languages', () => ({
  languageLabelForPath: (path: string) => (path.endsWith('.ts') ? 'typescript' : 'plain text'),
}));

vi.mock('./CodeEditor', () => ({
  CodeEditor: ({
    bufferKey,
    value,
    onChange,
  }: {
    bufferKey: string;
    value: string;
    onChange: (next: string) => void;
  }) => (
    <textarea
      data-testid="editor"
      data-buffer={bufferKey}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      // The stub has to carry a name too: axe checks the rendered DOM, so an
      // unlabelled stub would report a violation that belongs to the mock rather
      // than the panel.
      aria-label="Code editor"
    />
  ),
}));

const editor = () => screen.getByTestId('editor') as HTMLTextAreaElement;

beforeEach(() => {
  vi.clearAllMocks();
  h.confirm.mockResolvedValue(true);
  h.store.activeBufferId = 'a';
  h.store.buffers[0]!.modified = false;
  h.store.buffers[1]!.modified = true;
});

describe('CodePanel with the CodeMirror editor', () => {
  it('renders the active buffer in the editor with its language and cursor in the status bar', () => {
    render(<CodePanel />);

    expect(editor().dataset.buffer).toBe('a');
    expect(editor().value).toBe('const a = 1;\n');
    expect(screen.getByText(/typescript/)).toBeTruthy();
    expect(screen.getByText(/Ln 1, Col 1/)).toBeTruthy();
  });

  it('routes editor changes into the active store buffer', () => {
    render(<CodePanel />);

    fireEvent.change(editor(), { target: { value: 'const a = 2;\n' } });

    expect(h.store.updateBuffer).toHaveBeenCalledWith('a', 'const a = 2;\n');
  });

  it('switches buffers when another tab is clicked', () => {
    render(<CodePanel />);

    fireEvent.click(screen.getByTitle('util.ts'));

    expect(h.store.setActiveBuffer).toHaveBeenCalledWith('b');
  });

  it('saves every dirty buffer from the Save All action', async () => {
    render(<CodePanel />);

    fireEvent.click(screen.getByText('Save All'));

    await waitFor(() => expect(h.store.saveAll).toHaveBeenCalled());
    await waitFor(() => expect(h.pushToast).toHaveBeenCalledWith('Saved 1 file(s)'));
  });

  it('deletes the active file once the confirmation resolves', async () => {
    render(<CodePanel />);

    fireEvent.click(screen.getByText('Delete'));

    await waitFor(() => expect(h.confirm).toHaveBeenCalled());
    await waitFor(() => expect(h.store.deleteFile).toHaveBeenCalledWith('main.ts'));
  });

  it('rejects new file names containing folder separators', async () => {
    render(<CodePanel />);

    fireEvent.click(screen.getByText('New File'));
    fireEvent.change(screen.getByPlaceholderText('name.ts'), { target: { value: 'nested/bad.ts' } });
    fireEvent.click(screen.getByText('Create'));

    await waitFor(() => expect(h.pushToast).toHaveBeenCalledWith('Enter a valid file name (no folders)'));
    expect(h.store.newFile).not.toHaveBeenCalled();
  });

  it('creates a new file inside the current folder', async () => {
    render(<CodePanel />);

    fireEvent.click(screen.getByText('New File'));
    fireEvent.change(screen.getByPlaceholderText('name.ts'), { target: { value: 'fresh.ts' } });
    fireEvent.click(screen.getByText('Create'));

    await waitFor(() => expect(h.store.newFile).toHaveBeenCalledWith('fresh.ts'));
  });

  it('has no accessibility violations', async () => {
    render(<CodePanel />);

    expect(describeViolations(await axeViolations(document.body))).toBe('');
  });
});
