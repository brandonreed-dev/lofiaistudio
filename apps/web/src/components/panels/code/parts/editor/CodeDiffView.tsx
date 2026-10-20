import { useMemo } from 'react';
import { useCodeStore } from '@/stores/codeStore';
import { diffLines } from '../../codeEditorHelpers';
import type { DiffLine } from '../../types';

/** One diff row: a sign, the text, and the background the design gives it. */
function DiffRow({ line }: { line: DiffLine }) {
  const sign = line.kind === 'add' ? '+' : line.kind === 'remove' ? '-' : ' ';
  const tone =
    line.kind === 'add'
      ? 'bg-[color-mix(in_srgb,var(--green)_18%,transparent)]'
      : line.kind === 'remove'
        ? 'bg-[color-mix(in_srgb,var(--red)_16%,transparent)]'
        : '';
  return (
    <div className={`whitespace-pre px-3.5 ${tone}`}>
      {sign} {line.text}
    </div>
  );
}

/**
 * `± Changes` — the active buffer against its last saved version.
 *
 * A real line diff (`diffLines`), and honest about its own limits: a file too large to
 * diff says so instead of showing a coarse approximation that would claim to be
 * complete, and an unchanged buffer says there is nothing to show.
 */
export function CodeDiffView() {
  const buffer = useCodeStore((s) => s.buffers.find((b) => b.id === s.activeBufferId) ?? null);
  const lines = useMemo(() => (buffer ? diffLines(buffer.savedContent, buffer.content) : []), [buffer]);

  if (!buffer) return null;

  if (lines === null) {
    return (
      <div className="flex flex-1 items-center justify-center p-6 text-center text-[13px] text-[var(--text-2)]">
        This file is too large to diff line by line (the diff is capped at 1500 lines).
        <br />
        The unsaved marker in the status bar still tells you it has changed.
      </div>
    );
  }

  if (lines.every((line) => line.kind === 'same')) {
    return (
      <div className="flex flex-1 items-center justify-center p-6 text-center text-[13px] text-[var(--text-2)]">
        No unsaved changes in {buffer.name}.
      </div>
    );
  }

  const added = lines.filter((line) => line.kind === 'add').length;
  const removed = lines.filter((line) => line.kind === 'remove').length;

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-[var(--bg-1)]">
      <div className="shrink-0 border-b border-[var(--border)] px-3.5 py-1.5 text-[11px] text-[var(--text-3)]">
        {added} added · {removed} removed · compared with the last saved version
      </div>
      <div className="min-h-0 flex-1 overflow-auto py-2 font-mono text-[12.5px] leading-5">
        {lines.map((line, index) => (
          <DiffRow key={`${index}-${line.kind}`} line={line} />
        ))}
      </div>
    </div>
  );
}
