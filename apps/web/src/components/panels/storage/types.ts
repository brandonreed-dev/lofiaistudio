import type { FileCategory, StorageFileInfo, VectorFileState } from '@lofiaistudio/shared';

/**
 * The panel's tabs.
 *
 * `vectors` is the Vector indices view — real collections backed by the server's SQLite vector
 * index (`docs/vectors.md`), not the mock's three vendor databases.
 */
export type StoragePanelTab = 'files' | 'vectors';

/** The accent a KPI card is drawn in. Each maps to a theme token. */
export type StorageKpiTone = 'accent' | 'green' | 'blue' | 'amber' | 'muted';

/**
 * One measured figure.
 *
 * `caption` is not decoration: every figure here has a coverage rule (which
 * directory it measured, how many of how many), and a number without one is a
 * number nobody can act on.
 */
export interface StorageKpi {
  id: string;
  label: string;
  value: string;
  caption: string;
  tone: StorageKpiTone;
}

/** One directory's totals, from the listing the panel already has. */
export interface FolderStats {
  files: number;
  directories: number;
  bytes: number;
}

/**
 * What an entry can do, derived once from its own fields.
 *
 * The card, the row and the ⋯ menu all read this, so a control that cannot act is
 * never rendered — a folder has no download, and a `.safetensors` has no panel to
 * open it in.
 */
export interface StorageEntryCapabilities {
  /** Navigate into the folder (only for directories). */
  openFolder: boolean;
  /** Open the detail rail. */
  inspect: boolean;
  download: boolean;
  /** The panel this file can be handed to, when it has one. */
  handoff?: { view: 'image' | 'video' | '3d'; label: string };
}

/** A category pill's identity. */
export interface StorageCategoryMeta {
  label: string;
  /** Short label for a narrow column, e.g. "3D" for `model3d`. */
  short: string;
  tone: StorageKpiTone;
}

export type { FileCategory, StorageFileInfo };

/**
 * The handlers a grid card and a list row both need.
 *
 * Built once by the root so the two renderings of the same dataset cannot drift, and
 * so the card and the row do not each re-derive "what does this entry do" — that is
 * `capabilitiesFor`, called inside each part from the file itself.
 */
export interface StorageEntryHandlers {
  /** The bulk checkbox. */
  onToggleCheck: (file: StorageFileInfo) => void;
  /** The name button: navigates into a folder, or opens the detail rail. */
  onPrimary: (file: StorageFileInfo) => void;
  onDownload: (file: StorageFileInfo) => void;
  onCopyPath: (file: StorageFileInfo) => void;
  onHandoff: (file: StorageFileInfo) => void;
  onDelete: (file: StorageFileInfo) => void;
  /** True while this entry's bulk checkbox is ticked. */
  isChecked: (file: StorageFileInfo) => boolean;
  /** True while the detail rail is showing this entry. */
  isSelected: (file: StorageFileInfo) => boolean;
  /**
   * This file's vector-index state, or `undefined` when it is not indexed.
   *
   * A lookup rather than a prop per file: the map comes from one read of the folder, and a card
   * that had to be handed its own state would need the grid to thread it through.
   */
  vectorState: (file: StorageFileInfo) => VectorFileState | undefined;
}
