import { useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import type { ToolCallInfo } from '@lofiaistudio/shared';

/** Collapsible status summary for tool calls attached to a message. */
export function ToolCallIndicator({ toolCalls }: { toolCalls?: ToolCallInfo[] }) {
  const [expanded, setExpanded] = useState(false);
  if (!toolCalls || toolCalls.length === 0) return null;

  const completed = toolCalls.filter((t) => t.status === 'completed').length;
  const failed = toolCalls.filter((t) => t.status === 'failed').length;
  const running = toolCalls.filter((t) => t.status === 'running').length;
  // A skipped call is neither: nothing ran, and nobody was stopped by an error. It gets its own count
  // so a reply that was held and declined cannot read as a success.
  const skipped = toolCalls.filter((t) => t.status === 'skipped').length;

  return (
    <div className="mt-1.5 text-[11px] text-[var(--text-2)]">
      <button
        onClick={() => setExpanded(!expanded)}
        className="inline-flex cursor-pointer items-center gap-1 border-none bg-transparent p-0 text-[11px] text-[var(--text-2)]"
      >
        {expanded ? <ChevronDown size={10} /> : <ChevronRight size={10} />}
        <span>
          Tools: {completed} completed{failed > 0 ? `, ${failed} failed` : ''}
          {skipped > 0 ? `, ${skipped} skipped` : ''}
          {running > 0 ? `, ${running} running` : ''}
        </span>
      </button>
      {expanded && (
        <div className="mt-1 flex flex-col gap-0.5">
          {toolCalls.map((tc, i) => (
            <div key={i} className="flex items-center gap-1 rounded bg-[var(--bg-2)] px-1.5 py-0.5">
              <span
                className="h-1.5 w-1.5 rounded-full"
                style={{
                  background:
                    tc.status === 'completed'
                      ? 'var(--green)'
                      : tc.status === 'failed'
                        ? 'var(--red)'
                        : tc.status === 'skipped'
                          ? 'var(--text-3)'
                          : 'var(--amber)',
                }}
              />
              <span>{tc.name}</span>
              {tc.status === 'skipped' && <span className="text-[var(--text-3)]">skipped</span>}
              {tc.durationMs && <span className="ml-auto text-[var(--text-3)]">{tc.durationMs}ms</span>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
