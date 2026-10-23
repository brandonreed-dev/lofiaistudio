import { useState } from 'react';
import { Copy, Pause, Play, Trash2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { btnGhost, btnSecondary } from '../shared/buttons';
import type { RuntimeLogLevel } from '@lofiaistudio/shared';
import type { useRuntimeLogs } from '../../hooks/useRuntimeLogs';

const LEVEL_COLOURS: Record<RuntimeLogLevel, string> = {
  info: 'var(--text-1)',
  warn: 'var(--amber)',
  error: 'var(--red)',
};

/**
 * The captured output.
 *
 * Three honesties are built in, and each is a caption rather than a promise:
 *
 * - the tail **polls** ("polls every 2 s"), because there is no runtime-log WebSocket frame;
 * - the buffer is **in memory only** — cleared by a server restart, never written to disk;
 * - `Clear` clears **this view**, not the runtime's output.
 */
export function ServerLogsTab({
  logs,
  serviceLabel,
}: {
  logs: ReturnType<typeof useRuntimeLogs>;
  serviceLabel: string;
}) {
  const [level, setLevel] = useState<'all' | RuntimeLogLevel>('all');
  const [query, setQuery] = useState('');

  const visible = logs.lines.filter((line) => {
    if (level !== 'all' && line.level !== level) return false;
    return query === '' || line.text.toLowerCase().includes(query.toLowerCase());
  });

  const copy = () => {
    void navigator.clipboard?.writeText(visible.map((line) => line.text).join('\n'));
  };

  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        {(['all', 'warn', 'error'] as const).map((option) => (
          <button
            key={option}
            type="button"
            aria-pressed={level === option}
            onClick={() => setLevel(option)}
            className={cn(btnSecondary, level === option && 'border-[var(--accent)] text-[var(--accent)]')}
          >
            {option === 'all' ? 'All' : option === 'warn' ? 'Warnings+' : 'Errors'}
          </button>
        ))}
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search output…"
          aria-label="Search output"
          className="h-8 w-[200px] rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 text-[12.5px] focus:border-[var(--accent)] focus:outline-none"
        />
        <span className="flex-1" />
        <button type="button" className={btnGhost} onClick={() => logs.setLive(!logs.live)}>
          {logs.live ? <Pause size={13} /> : <Play size={13} />} {logs.live ? 'Pause' : 'Resume'}
        </button>
        <button type="button" className={btnGhost} onClick={copy}>
          <Copy size={13} /> Copy
        </button>
        <button type="button" className={btnGhost} onClick={logs.clear}>
          <Trash2 size={13} /> Clear view
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-auto rounded-xl bg-[#0d0e14] p-3 font-mono text-[12px] leading-[1.7] text-[#cdd1e6]">
        {visible.length === 0 ? (
          <div className="text-[#8b90ab]">
            {logs.lines.length === 0
              ? `No output captured for ${serviceLabel} yet. Studio captures it only while it owns the process.`
              : 'No lines match this filter.'}
          </div>
        ) : (
          visible.map((line) => (
            <div key={line.seq} style={{ color: LEVEL_COLOURS[line.level] }}>
              <span className="text-[#6b7190]">{new Date(line.at).toLocaleTimeString()} </span>
              {line.text}
            </div>
          ))
        )}
      </div>

      <p className="text-[11.5px] text-[var(--text-3)]">
        {logs.live ? '● live · polls every 2 s' : 'paused'} · {visible.length} of {logs.lines.length} lines · in memory
        only, cleared by a server restart
        {logs.error ? ` · ${logs.error}` : ''}
      </p>
    </div>
  );
}
