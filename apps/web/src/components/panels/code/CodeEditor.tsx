import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef } from 'react';
import { Compartment, EditorState, type Extension } from '@codemirror/state';
import {
  EditorView,
  drawSelection,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightSpecialChars,
  keymap,
  lineNumbers,
  rectangularSelection,
} from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { bracketMatching, foldGutter, indentOnInput, indentUnit } from '@codemirror/language';
import { closeBrackets, closeBracketsKeymap, completionKeymap } from '@codemirror/autocomplete';
import { highlightSelectionMatches, openSearchPanel, search, searchKeymap } from '@codemirror/search';
import { loadLanguage } from '@/lib/editor/languages';
import { editorTheme } from '@/lib/editor/theme';

export interface CodeEditorHandle {
  focus: () => void;
  /** Open CodeMirror's own search panel (`Mod-f` inside the editor does the same). */
  openSearch: () => void;
  /** Put the caret on a 1-based line and scroll it into view (Problems, Outline). */
  goToLine: (line: number) => void;
}

export interface CodeEditorProps {
  /** Buffer identity — changing it swaps to that buffer's preserved state. */
  bufferKey: string;
  /** Store content for the active buffer (source of truth for save/status). */
  value: string;
  /** Workspace path, used to resolve the syntax language. */
  path: string;
  /** Follows the app's `.dark` class. */
  isDark: boolean;
  /** Editor font size in px; the toolbar steps it and the store persists it. */
  fontSize: number;
  onChange: (value: string) => void;
  onCursor: (line: number, column: number, selectionLength: number) => void;
  onSave: () => void;
}

type EditorCallbacks = Pick<
  CodeEditorProps,
  'value' | 'path' | 'isDark' | 'fontSize' | 'onChange' | 'onCursor' | 'onSave'
>;

// Module-scoped compartments: a single editor instance swaps its state between
// buffers, so theme/language reconfigure must target the same key every time.
const themeCompartment = new Compartment();
const languageCompartment = new Compartment();

function cursorOf(state: EditorState): { line: number; column: number; selectionLength: number } {
  const head = state.selection.main.head;
  const line = state.doc.lineAt(head);
  const { from, to } = state.selection.main;
  return { line: line.number, column: head - line.from + 1, selectionLength: to - from };
}

/**
 * Extensions shared by every buffer. Callbacks are resolved lazily through
 * `getCallbacks` so a re-render doesn't have to rebuild (and therefore reset)
 * the editor state.
 */
function buildExtensions(getCallbacks: () => EditorCallbacks): Extension[] {
  return [
    lineNumbers(),
    highlightActiveLineGutter(),
    highlightSpecialChars(),
    history(),
    foldGutter(),
    drawSelection(),
    rectangularSelection(),
    indentOnInput(),
    bracketMatching(),
    closeBrackets(),
    highlightActiveLine(),
    highlightSelectionMatches(),
    indentUnit.of('  '),
    // `search()` is what `searchKeymap`'s Mod-f opens; configuring it up front means
    // the first Ctrl+F does not have to reconfigure the editor to install it.
    search({ top: true }),
    keymap.of([
      {
        key: 'Mod-s',
        preventDefault: true,
        run: () => {
          getCallbacks().onSave();
          return true;
        },
      },
      indentWithTab,
      ...closeBracketsKeymap,
      ...defaultKeymap,
      ...historyKeymap,
      ...searchKeymap,
      ...completionKeymap,
    ]),
    themeCompartment.of(editorTheme(getCallbacks().isDark, { fontSize: getCallbacks().fontSize })),
    languageCompartment.of([]),
    EditorView.updateListener.of((update) => {
      const callbacks = getCallbacks();
      if (update.docChanged) callbacks.onChange(update.state.doc.toString());
      if (update.docChanged || update.selectionSet) {
        const { line, column, selectionLength } = cursorOf(update.state);
        callbacks.onCursor(line, column, selectionLength);
      }
    }),
  ];
}

/**
 * CodeMirror 6 host for the Code panel.
 *
 * Owns a single `EditorView` and keeps one `EditorState` per buffer, so undo
 * history, selection and scroll position survive tab switches. The store
 * remains the source of truth for save/dirty state; the editor reports changes
 * through `onChange` and reconciles external rewrites (e.g. a reopened file)
 * without clobbering in-flight typing.
 */
export const CodeEditor = forwardRef<CodeEditorHandle, CodeEditorProps>(function CodeEditor(props, ref) {
  const { bufferKey, value, isDark, fontSize } = props;
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const statesRef = useRef(new Map<string, EditorState>());
  const currentKeyRef = useRef<string | null>(null);
  const lastEmittedRef = useRef('');
  const requestRef = useRef(0);
  const propsRef = useRef(props);

  useEffect(() => {
    propsRef.current = props;
  });

  const getCallbacks = useCallback((): EditorCallbacks => ({ ...propsRef.current }), []);

  useImperativeHandle(
    ref,
    () => ({
      focus: () => viewRef.current?.focus(),
      openSearch: () => {
        const view = viewRef.current;
        if (!view) return;
        view.focus();
        openSearchPanel(view);
      },
      goToLine: (line: number) => {
        const view = viewRef.current;
        if (!view) return;
        const doc = view.state.doc;
        const target = doc.line(Math.min(Math.max(1, Math.round(line)), doc.lines));
        view.dispatch({
          selection: { anchor: target.from, head: target.from },
          effects: EditorView.scrollIntoView(target.from, { y: 'center' }),
        });
        view.focus();
      },
    }),
    [],
  );

  const loadLanguageFor = useCallback((view: EditorView, key: string) => {
    const requestId = ++requestRef.current;
    void loadLanguage(propsRef.current.path).then((language) => {
      if (requestId !== requestRef.current) return;
      if (currentKeyRef.current !== key || viewRef.current !== view) return;
      view.dispatch({ effects: languageCompartment.reconfigure(language ?? []) });
    });
  }, []);

  // Create the one and only EditorView for this panel instance.
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const initialKey = propsRef.current.bufferKey;
    const state = EditorState.create({
      doc: propsRef.current.value,
      extensions: buildExtensions(getCallbacks),
    });
    const view = new EditorView({ state, parent: host });
    viewRef.current = view;
    currentKeyRef.current = initialKey;
    lastEmittedRef.current = propsRef.current.value;
    loadLanguageFor(view, initialKey);
    const { line, column, selectionLength } = cursorOf(state);
    propsRef.current.onCursor(line, column, selectionLength);

    return () => {
      view.destroy();
      viewRef.current = null;
      currentKeyRef.current = null;
    };
  }, [getCallbacks, loadLanguageFor]);

  // Swap to the incoming buffer, preserving the outgoing buffer's state.
  useEffect(() => {
    const view = viewRef.current;
    const previousKey = currentKeyRef.current;
    if (!view || previousKey === null || previousKey === bufferKey) return;

    statesRef.current.set(previousKey, view.state);
    const cached = statesRef.current.get(bufferKey);
    const next =
      cached ??
      EditorState.create({
        doc: propsRef.current.value,
        extensions: buildExtensions(getCallbacks),
      });

    view.setState(next);
    currentKeyRef.current = bufferKey;
    lastEmittedRef.current = next.doc.toString();
    loadLanguageFor(view, bufferKey);
    const { line, column, selectionLength } = cursorOf(next);
    propsRef.current.onCursor(line, column, selectionLength);
    view.focus();
  }, [bufferKey, getCallbacks, loadLanguageFor]);

  // Reconcile content replaced outside the editor (e.g. a reopened file).
  useEffect(() => {
    const view = viewRef.current;
    if (!view || currentKeyRef.current !== bufferKey) return;
    const current = view.state.doc.toString();
    if (current === value) return;
    lastEmittedRef.current = value;
    view.dispatch({ changes: { from: 0, to: current.length, insert: value } });
  }, [value, bufferKey]);

  useEffect(() => {
    viewRef.current?.dispatch({ effects: themeCompartment.reconfigure(editorTheme(isDark, { fontSize })) });
  }, [isDark, fontSize]);

  return <div className="code-editor" data-testid="code-editor" ref={hostRef} />;
});
