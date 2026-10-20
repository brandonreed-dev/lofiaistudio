/**
 * File categories, and the workspace-listing contract the Code panel consumes.
 *
 * Two panels classify files by extension — Storage (its filter chips and the
 * preview branch) and Code (editable text vs. a media preview, and which panel a
 * file can be opened in) — and they must not disagree about what `.glb` is. The
 * classifier itself lives on the server (`services/outputMimeTypes.getFileCategory`)
 * because the server already needs it for the static mounts; this module is the
 * union both sides speak, and the shape the routes return.
 */

/**
 * How a file's extension is classified.
 *
 * `json` is deliberately separate from `text`: it is the one category the Code
 * panel has real tooling for (Format, Minify, Problems, Outline, Tree).
 * `other` means "no preview and no editor" — a binary the panel can only offer
 * to download.
 */
export type FileCategory = 'image' | 'video' | 'audio' | 'model3d' | 'json' | 'text' | 'other';

/**
 * One workspace entry, as `GET /api/code/tree` and `GET /api/code/files` return it.
 *
 * `path` is workspace-relative and always `/`-separated, so a client never has to
 * reason about the host's path separator. `mediaUrl` is present **only when the
 * server can actually serve the file as media** — that is, when it sits under the
 * static outputs mount — which is what lets the panel show a rendered preview
 * instead of guessing a URL that would 404.
 */
export interface CodeFileEntry {
  name: string;
  path: string;
  type: 'dir' | 'file';
  category: FileCategory;
  size?: number;
  modifiedAt?: string;
  mediaUrl?: string;
}

/** A tree entry: a directory carries its already-filtered children. */
export interface CodeTreeEntry extends CodeFileEntry {
  children?: CodeTreeEntry[];
}

/**
 * Body of `GET /api/code/tree`.
 *
 * `truncated` is true when one of the walk's caps stopped it, because a listing
 * that silently stops is indistinguishable from a folder that is genuinely empty.
 */
export interface CodeTreeResponse {
  root: string;
  entries: CodeTreeEntry[];
  truncated: boolean;
}
