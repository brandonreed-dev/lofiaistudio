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

/**
 * Body of `GET /api/code/workspaces`.
 *
 * A workspace is a root the Code panel can browse. They are **project-attributed**: the three
 * storage sources belong to `Internal` (they are Studio-wide outputs), and a project that models a
 * checkout (the `LoFi AI Studio` reference project) has its repository as a second kind of root.
 *
 * `servesMedia` is the difference that matters in the UI: storage roots sit under the
 * `/api/files/:sourceId` mount, so their entries carry a `mediaUrl` and preview inline; repository
 * files do not, so the panel says so instead of pointing an `<img>` at a URL that would 404.
 */
export interface CodeWorkspace {
  /** `storage:<sourceId>` or `repo:<projectId>`. */
  id: string;
  label: string;
  kind: 'storage' | 'repo';
  /** The `projects` row the workspace belongs to. */
  projectId: string;
  /** Absolute path on disk. */
  root: string;
  servesMedia: boolean;
  /** Why a workspace is listed but limited (a repo with no media mount, a missing checkout). */
  note?: string;
}

/** What `GET /api/code/workspaces` answers. */
export interface CodeWorkspaceList {
  workspaces: CodeWorkspace[];
  /** The id `GET /api/code/tree` uses when the caller names none. */
  defaultWorkspaceId: string;
}

// ============================================
// Storage (the Storage panel's browsing contract)
// ============================================

/**
 * One directory the Storage panel can browse.
 *
 * `exists` is the honest half: a source whose directory is missing is still
 * listed (so the panel can say which runtime has not written anything yet)
 * rather than silently disappearing. The static `/api/files/:sourceId` mount is
 * registered under exactly the same condition, which is what makes a file's
 * preview URL safe to build from this.
 */
export interface StorageSource {
  id: string;
  label: string;
  /** Absolute path on disk. */
  path: string;
  exists: boolean;
  /**
   * The `projects` row the source belongs to.
   *
   * The three Studio output directories are attributed to `Internal` — they are written by the
   * runtimes, not by a project — so the Storage panel's scope picker narrows the source strip by a
   * real field rather than by a guess.
   */
  projectId: string;
}

/**
 * One entry in a storage directory.
 *
 * `path` is absolute (the delete/read routes take it) and `relativePath` is
 * `/`-separated and relative to the source root — which is what the media URL
 * and the cross-panel handoffs are built from, so a client never has to reason
 * about the host's path separator.
 */
export interface StorageFileInfo {
  name: string;
  /** Absolute path on disk. */
  path: string;
  /** Path relative to the source root, `/`-separated. */
  relativePath: string;
  size: number;
  modifiedAt: string;
  type: 'file' | 'directory';
  extension: string;
  mimeCategory: FileCategory;
  /**
   * The URL the file is served at, present **only when the server can actually
   * serve it** — i.e. when the source directory exists, because the static
   * `/api/files/:sourceId` mount is registered under exactly that condition.
   *
   * The server decides this rather than the client guessing, so a panel can render
   * an image or a player instead of pointing one at a URL that would 404 (the same
   * contract `CodeFileEntry` carries, for the same reason).
   */
  mediaUrl?: string;
}

/**
 * Body of `GET /api/storage/list/:sourceId`.
 *
 * `error` is present (with an empty `files`) when the source root does not
 * exist — a listing that returned nothing without saying why would look like an
 * empty folder.
 */
export interface StorageDirectoryResponse {
  source: string;
  path: string;
  files: StorageFileInfo[];
  error?: string;
}

/**
 * Per-source totals, from `GET /api/storage/stats`.
 *
 * The walk is bounded, and `truncated` says so: a directory that has collected
 * tens of thousands of renders must not turn one request into a stall, and a
 * total that silently stopped counting is worse than one that admits it did.
 */
export interface StorageSourceStats {
  id: string;
  label: string;
  path: string;
  exists: boolean;
  files: number;
  directories: number;
  bytes: number;
  truncated: boolean;
}
