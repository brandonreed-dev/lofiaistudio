import { useCodeStore } from '@/stores/codeStore';
import { jsonTree } from '../../codeEditorHelpers';
import type { JsonTreeNode } from '../../types';

/** One node: a container renders as `<details>`, a leaf as a row. */
function TreeNode({ node, depth }: { node: JsonTreeNode; depth: number }) {
  if (node.kind === 'value') {
    return (
      <div className="flex gap-2 py-0.5 font-mono text-[12px]" style={{ paddingLeft: 10 + depth * 12 }}>
        <span className="text-[var(--accent)]">{node.key}</span>
        <span className="text-[var(--text-2)]">{node.preview}</span>
      </div>
    );
  }

  return (
    <details open={depth < 2} className="font-mono text-[12px]" style={{ marginLeft: depth === 0 ? 10 : 12 }}>
      <summary className="cursor-pointer py-0.5">
        <span className="text-[var(--accent)]">{node.key}</span>{' '}
        <span className="text-[var(--text-3)]">{node.preview}</span>
      </summary>
      {node.children.length === 0 ? (
        <div className="py-0.5 pl-3 text-[11px] text-[var(--text-3)]">(not expanded — the tree is capped)</div>
      ) : (
        node.children.map((child) => <TreeNode key={`${node.key}-${child.key}`} node={child} depth={depth + 1} />)
      )}
    </details>
  );
}

/**
 * The Tree tab: the parsed JSON as collapsible nodes.
 *
 * JSON only, because that is what it can parse; an invalid buffer says so and points at
 * the Problems panel, which is where the fix is. The node budget is capped
 * (`jsonTree`) so a huge run record cannot render thousands of collapsed elements.
 */
export function CodeTreePanel() {
  const buffer = useCodeStore((s) => s.buffers.find((b) => b.id === s.activeBufferId) ?? null);

  if (!buffer) return <div className="px-3.5 py-3 text-xs text-[var(--text-3)]">Open a file to see its tree.</div>;

  if (buffer.category !== 'json') {
    return (
      <div className="px-3.5 py-3 text-xs text-[var(--text-3)]">
        The tree view reads JSON. {buffer.name} is {buffer.category}.
      </div>
    );
  }

  const tree = jsonTree(buffer.content);
  if (!tree) {
    return (
      <div className="px-3.5 py-3 text-xs text-[var(--text-3)]">
        {buffer.name} does not parse — see Problems for the line.
      </div>
    );
  }

  return (
    <div className="min-h-0 flex-1 overflow-auto py-2">
      <TreeNode node={tree} depth={0} />
    </div>
  );
}
