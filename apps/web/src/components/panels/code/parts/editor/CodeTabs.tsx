import { X } from 'lucide-react';
import { useCodeStore } from '@/stores/codeStore';
import { useWheelScroll } from '@/lib/useWheelScroll';
import { iconForEntry } from '../explorer/codeIcons';
import type { CodeBufferActions } from '../../hooks/useCodeBuffers';

/**
 * The open-file tab strip.
 *
 * Each tab is two sibling buttons inside a row (select, close) rather than a button
 * with a nested control, which is what keeps the markup free of nested interactive
 * elements. Closing a modified buffer asks first — see `useCodeBuffers`.
 */
export function CodeTabs({ actions }: { actions: CodeBufferActions }) {
  const buffers = useCodeStore((s) => s.buffers);
  const activeBufferId = useCodeStore((s) => s.activeBufferId);
  const setActiveBuffer = useCodeStore((s) => s.setActiveBuffer);
  const scrollRef = useWheelScroll<HTMLDivElement>('x');

  if (buffers.length === 0) return null;

  return (
    <div
      ref={scrollRef}
      className="flex shrink-0 items-stretch overflow-x-auto overscroll-x-contain border-b border-[var(--border)] bg-[var(--bg-1)]"
    >
      {buffers.map((buffer) => {
        const active = buffer.id === activeBufferId;
        const Icon = iconForEntry({ type: 'file', category: buffer.category, name: buffer.name });
        return (
          <div
            key={buffer.id}
            className={`flex shrink-0 items-center border-r border-[var(--border)] ${
              active ? 'bg-[var(--bg-2)] shadow-[inset_0_-2px_var(--accent)]' : ''
            }`}
          >
            <button
              type="button"
              className={`flex cursor-pointer items-center gap-1.5 py-2 pl-3 pr-1.5 text-[12.5px] transition-colors ${
                active ? 'text-[var(--text-0)]' : 'text-[var(--text-2)] hover:text-[var(--text-0)]'
              }`}
              onClick={() => setActiveBuffer(buffer.id)}
              title={buffer.path}
              aria-current={active ? 'true' : undefined}
            >
              <Icon size={12} className="shrink-0 text-[var(--text-3)]" />
              <span className="max-w-[180px] truncate">{buffer.name}</span>
              {buffer.modified && (
                <span className="h-1.5 w-1.5 rounded-full bg-[var(--accent)]" aria-label="Unsaved changes" />
              )}
            </button>
            <button
              type="button"
              className="mr-2 inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded text-[var(--text-3)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]"
              onClick={() => void actions.requestClose(buffer.id)}
              title={`Close ${buffer.name}`}
              aria-label={`Close ${buffer.name}`}
            >
              <X size={11} />
            </button>
          </div>
        );
      })}
    </div>
  );
}
