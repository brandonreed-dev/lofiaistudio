import { useState, useEffect, useCallback } from 'react';
import type { RuntimeStatus } from '@lofiaistudio/shared';
import { Activity } from 'lucide-react';
import { api } from '@/lib/api';

// ─── System Health Panel ────────────────────────────────────────────────────────

function RuntimeStatusDot({ connected }: { connected: boolean }) {
  return (
    <span
      className="mr-1.5 inline-block h-2 w-2 shrink-0 rounded-full"
      style={{
        background: connected ? '#28a745' : '#dc3545',
        boxShadow: connected ? '0 0 6px rgba(40, 167, 69, 0.6)' : 'none',
      }}
    />
  );
}

const RUNTIME_LABELS: Record<string, string> = {
  ollama: 'Ollama (LLM)',
  'llama-cpp': 'Llama.cpp',
  comfyui: 'ComfyUI (Image)',
  unsloth: 'Unsloth',
  'qwen3-asr': 'Qwen3 ASR',
  'qwen3-tts': 'Qwen3 TTS',
};

export function SystemHealthPanel() {
  const [runtimes, setRuntimes] = useState<RuntimeStatus[]>([]);
  const [expanded, setExpanded] = useState(true);
  const [loading, setLoading] = useState(false);

  const fetchStatus = useCallback(async () => {
    setLoading(true);
    try {
      setRuntimes(await api<RuntimeStatus[]>('/api/runtimes'));
    } catch {
      // ignore
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    fetchStatus();
    const interval = setInterval(fetchStatus, 30000);
    return () => clearInterval(interval);
  }, [fetchStatus]);

  const connected = runtimes.filter((r) => r.connected).length;
  const totalModels = runtimes.reduce((sum, r) => sum + (r.models?.length ?? 0), 0);

  return (
    <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors h-fit">
      <div className="flex items-center justify-between gap-2.5 border-b border-[var(--border-c)] px-4 py-3.5">
        {/* The heading toggles the panel; the refresh control beside it must not. */}
        <button
          type="button"
          className="flex cursor-pointer items-center gap-2 text-left text-sm font-semibold [&_svg]:text-[var(--text-2)]"
          onClick={() => setExpanded(!expanded)}
          aria-expanded={expanded}
        >
          <Activity size={14} /> System Health
        </button>
        <div className="flex items-center gap-1.5">
          <span className="text-[11px] text-[var(--text-3)]">
            {loading ? '...' : `${connected}/${runtimes.length}`}
          </span>
          <button
            className="relative flex h-8 w-8 cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--text-1)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)] text-xs"
            title="Refresh"
            onClick={() => fetchStatus()}
          >
            &#x21bb;
          </button>
        </div>
      </div>
      {expanded && (
        <div className="px-3 py-2">
          {/* Summary */}
          <div className="mb-2.5 flex gap-2.5 text-[11px]">
            <span className="text-[var(--text-2)]">
              <span className="font-semibold text-[#28a745]">{connected}</span> connected
            </span>
            <span className="text-[var(--text-3)]">·</span>
            <span className="text-[var(--text-2)]">
              <span className="font-semibold">{totalModels}</span> models
            </span>
          </div>
          {/* Runtime list */}
          {runtimes.length === 0 && (
            <div className="py-1 text-[11px] text-[var(--text-3)]">No runtimes discovered.</div>
          )}
          <div className="flex flex-col gap-1">
            {runtimes.map((rt) => (
              <div
                key={rt.type}
                className="flex items-center gap-1.5 rounded px-1.5 py-[5px] text-[11.5px]"
                style={{
                  background: rt.connected ? 'rgba(40,167,69,0.06)' : 'rgba(220,53,69,0.06)',
                }}
              >
                <RuntimeStatusDot connected={rt.connected} />
                <span className="min-w-0 flex-1 font-medium">{RUNTIME_LABELS[rt.type] ?? rt.type}</span>
                <span className="whitespace-nowrap text-[10px] text-[var(--text-3)]">
                  {rt.models?.length ?? 0} models
                </span>
                <span
                  className="whitespace-nowrap text-[9px] font-semibold uppercase"
                  style={{
                    color: rt.connected ? '#28a745' : '#dc3545',
                  }}
                >
                  {rt.connected ? 'UP' : 'DOWN'}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
