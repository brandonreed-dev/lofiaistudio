import { useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import type { ToolCallInfo } from '@lofiaistudio/shared';

/** Collapsible status summary for tool calls attached to a message. */
export function ToolCallIndicator({ toolCalls }: { toolCalls?: ToolCallInfo[] }) {
  const [expanded, setExpanded] = useState(false);
  if (!toolCalls || toolCalls.length === 0) return null;

  const completed = toolCalls.filter(t => t.status === 'completed').length;
  const failed = toolCalls.filter(t => t.status === 'failed').length;
  const running = toolCalls.filter(t => t.status === 'running').length;

  return (
    <div style={{ marginTop: 6, fontSize: 11, color: 'var(--text-2)' }}>
      <button
        onClick={() => setExpanded(!expanded)}
        style={{
          display: 'inline-flex', alignItems: 'center', gap: 4,
          border: 'none', background: 'none', cursor: 'pointer',
          color: 'var(--text-2)', fontSize: 11, padding: 0,
        }}
      >
        {expanded ? <ChevronDown size={10} /> : <ChevronRight size={10} />}
        <span>Tools: {completed} completed{failed > 0 ? `, ${failed} failed` : ''}{running > 0 ? `, ${running} running` : ''}</span>
      </button>
      {expanded && (
        <div style={{ marginTop: 4, display: 'flex', flexDirection: 'column', gap: 2 }}>
          {toolCalls.map((tc, i) => (
            <div key={i} style={{
              display: 'flex', alignItems: 'center', gap: 4,
              padding: '2px 6px', borderRadius: 4, background: 'var(--bg-2)',
            }}>
              <span style={{
                width: 6, height: 6, borderRadius: '50%',
                background: tc.status === 'completed' ? 'var(--green)' : tc.status === 'failed' ? 'var(--red)' : 'var(--amber)',
              }} />
              <span>{tc.name}</span>
              {tc.durationMs && <span style={{ marginLeft: 'auto', color: 'var(--text-3)' }}>{tc.durationMs}ms</span>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
