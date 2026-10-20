/**
 * Panel-local types for the Code panel.
 *
 * `CodeFileNode` (the tree entry) is not redeclared here — it *is* the shared
 * `CodeTreeEntry`, so the route contract and the store cannot drift.
 */

/** The right-hand panel's tabs. `null` means the panel is collapsed. */
export type CodeRightTab = 'assistant' | 'outline' | 'tree';

/**
 * What the editor area is showing.
 *
 * `diff` and `preview` are alternatives to the editor rather than overlays, because
 * each one replaces the whole surface (the design's `± Changes` and the media
 * preview card), and an overlay would leave the editor's DOM mounted underneath.
 */
export type CodeViewMode = 'editor' | 'diff' | 'preview';

/** A problem the panel can point at in the active buffer. */
export interface CodeDiagnostic {
  /** 1-based line number in the buffer. */
  line: number;
  /** 1-based column. */
  column: number;
  /** The parser's own wording, with the position clause stripped. */
  message: string;
}

/** How an assistant reply can be written into the buffer. */
export type CodeApplyMode = 'replace' | 'prepend';

/** One turn in the assistant conversation. */
export interface CodeAssistantMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  /** The file the turn was about, so a reply stays attributable after a tab switch. */
  fileName?: string;
  /** Present when the reply is meant to be applied to the buffer. */
  apply?: CodeApplyMode;
  /** True when this is a refusal or a failure rather than an answer. */
  error?: boolean;
}

/** A quick action in the assistant's starter row. */
export interface CodeQuickAction {
  id: string;
  label: string;
  /** The instruction sent to the model. */
  instruction: string;
  /** How the reply is written into the buffer; absent means "answer only". */
  apply?: CodeApplyMode;
}

/** One row of the outline, pointing at a line in the active buffer. */
export interface OutlineEntry {
  label: string;
  /** A shape hint (`{3}`, `[2]`, `H2`, `def`) — empty when there is nothing to say. */
  detail: string;
  /** 1-based line. */
  line: number;
  /** Nesting depth, 0 for top level. */
  depth: number;
}

/** One row of a line diff. */
export interface DiffLine {
  kind: 'same' | 'add' | 'remove';
  text: string;
}

/** A node in the JSON tree view. */
export interface JsonTreeNode {
  /** The key (or index) this node hangs under. */
  key: string;
  /** Container kinds render as `<details>`; values render as a leaf row. */
  kind: 'object' | 'array' | 'value';
  /** The value as displayed for a leaf, or the `{n}` / `[n]` hint for a container. */
  preview: string;
  children: JsonTreeNode[];
}
