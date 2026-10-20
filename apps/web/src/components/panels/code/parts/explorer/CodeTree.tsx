import { useCodeStore } from '@/stores/codeStore';
import type { CodeFileNode } from '@/stores/codeStore';
import { CodeTreeRow } from './CodeTreeRow';

interface CodeTreeProps {
  entries: CodeFileNode[];
  depth?: number;
  /** True while a filter is active: every folder renders open. */
  forceOpen: boolean;
  onOpen: (path: string) => void;
  onDelete: (path: string, name: string) => void;
  onCreateFile: (dir: string) => void;
}

/**
 * The explorer tree.
 *
 * Subscribes to the store directly (rule 1 of the panel pattern) rather than being
 * threaded the expansion set and the active buffer through props — every row needs
 * both, and prop-drilling them through a recursive component is the shape this repo
 * moved away from.
 */
export function CodeTree({ entries, depth = 0, forceOpen, onOpen, onDelete, onCreateFile }: CodeTreeProps) {
  const expanded = useCodeStore((s) => s.expanded);
  const toggleDir = useCodeStore((s) => s.toggleDir);
  const activeBufferId = useCodeStore((s) => s.activeBufferId);
  const buffers = useCodeStore((s) => s.buffers);

  const activePath = buffers.find((b) => b.id === activeBufferId)?.path;
  const dirtyPaths = new Set(buffers.filter((b) => b.modified).map((b) => b.path));

  return (
    <>
      {entries.map((entry) => (
        <div key={entry.path}>
          <CodeTreeRow
            entry={entry}
            depth={depth}
            expanded={expanded.includes(entry.path)}
            forceOpen={forceOpen}
            active={entry.type === 'file' && entry.path === activePath}
            dirty={dirtyPaths.has(entry.path)}
            onToggle={() => toggleDir(entry.path)}
            onOpen={() => onOpen(entry.path)}
            onDelete={() => onDelete(entry.path, entry.name)}
            onCreateFile={onCreateFile}
          />
          {entry.type === 'dir' &&
            (expanded.includes(entry.path) || forceOpen) &&
            (entry.children?.length ?? 0) > 0 && (
              <CodeTree
                entries={entry.children ?? []}
                depth={depth + 1}
                forceOpen={forceOpen}
                onOpen={onOpen}
                onDelete={onDelete}
                onCreateFile={onCreateFile}
              />
            )}
        </div>
      ))}
    </>
  );
}
