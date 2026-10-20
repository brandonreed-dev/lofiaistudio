import { Box, File as FileIcon, FileCode, FileImage, FileJson, FileText, Film, Folder, Music } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { CodeFileNode } from '@/stores/codeStore';

/**
 * The icon for an entry, from the category the **server** classified.
 *
 * Reading `category` rather than re-deriving it from the extension is what keeps the
 * explorer, the Storage panel and the preview branch agreeing about what a file is.
 */
export function iconForEntry(entry: Pick<CodeFileNode, 'type' | 'category' | 'name'>): LucideIcon {
  if (entry.type === 'dir') return Folder;
  switch (entry.category) {
    case 'json':
      return FileJson;
    case 'image':
      return FileImage;
    case 'video':
      return Film;
    case 'audio':
      return Music;
    case 'model3d':
      return Box;
    case 'text':
      return /\.(ts|tsx|js|jsx|py|css|html|sh|rs|go)$/i.test(entry.name) ? FileCode : FileText;
    default:
      return FileIcon;
  }
}

/** Colour for the icon, so a folder and a mesh do not look alike. */
export function iconColorForEntry(entry: Pick<CodeFileNode, 'type' | 'category'>): string {
  if (entry.type === 'dir') return 'var(--amber)';
  if (entry.category === 'image' || entry.category === 'video' || entry.category === 'model3d') {
    return 'var(--accent)';
  }
  return 'var(--text-2)';
}
