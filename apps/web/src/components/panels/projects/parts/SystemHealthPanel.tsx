import { useState, useEffect, useCallback } from 'react';
import type { RuntimeStatus } from '@lofiaistudio/shared';
import { Activity } from 'lucide-react';

// ─── System Health Panel ────────────────────────────────────────────────────────

function RuntimeStatusDot({ connected }: { connected: boolean }) {
  return (
    <span
      style={{
        display: 'inline-block',
        width: 8,
        height: 8,
        borderRadius: '50%',
        background: connected ? '#28a745' : '#dc3545',
        boxShadow: connected ? '0 0 6px rgba(40, 167, 69, 0.6)' : 'none',
        marginRight: 6,
        flexShrink: 0,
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
  a1111: 'A1111',
  svd: 'SVD',
  animatediff: 'AnimateDiff',
};

export function SystemHealthPanel() {
  const [runtimes, setRuntimes] = useState<RuntimeStatus[]>([]);
  const [expanded, setExpanded] = useState(true);
  const [loading, setLoading] = useState(false);

  const fetchStatus = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/runtimes');
      const json = await res.json();
      if (json.success && Array.isArray(json.data)) {
        setRuntimes(json.data as RuntimeStatus[]);
      }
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
    <div className="orch-card" style={{ height: 'fit-content' }}>
      <div
        className="orch-card-header"
        style={{ cursor: 'pointer' }}
        onClick={() => setExpanded(!expanded)}
      >
        <div className="orch-card-title">
          <Activity size={14} /> System Health
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span style={{ fontSize: 11, color: 'var(--text-3)' }}>
            {loading ? '...' : `${connected}/${runtimes.length}`}
          </span>
          <button
            className="orch-icon-btn"
            title="Refresh"
            onClick={(e) => { e.stopPropagation(); fetchStatus(); }}
            style={{ fontSize: 12 }}
          >
            &#x21bb;
          </button>
        </div>
      </div>
      {expanded && (
        <div className="orch-card-body" style={{ padding: '8px 12px' }}>
          {/* Summary */}
          <div style={{ display: 'flex', gap: 10, marginBottom: 10, fontSize: 11 }}>
            <span style={{ color: 'var(--text-2)' }}>
              <span style={{ color: '#28a745', fontWeight: 600 }}>{connected}</span> connected
            </span>
            <span style={{ color: 'var(--text-3)' }}>·</span>
            <span style={{ color: 'var(--text-2)' }}>
              <span style={{ fontWeight: 600 }}>{totalModels}</span> models
            </span>
          </div>
          {/* Runtime list */}
          {runtimes.length === 0 && (
            <div style={{ fontSize: 11, color: 'var(--text-3)', padding: '4px 0' }}>
              No runtimes discovered.
            </div>
          )}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {runtimes.map((rt) => (
              <div
                key={rt.type}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  padding: '5px 6px',
                  borderRadius: 4,
                  background: rt.connected ? 'rgba(40,167,69,0.06)' : 'rgba(220,53,69,0.06)',
                  fontSize: 11.5,
                }}
              >
                <RuntimeStatusDot connected={rt.connected} />
                <span style={{ fontWeight: 500, flex: 1, minWidth: 0 }}>
                  {RUNTIME_LABELS[rt.type] ?? rt.type}
                </span>
                <span style={{ color: 'var(--text-3)', fontSize: 10, whiteSpace: 'nowrap' }}>
                  {rt.models?.length ?? 0} models
                </span>
                <span
                  style={{
                    fontSize: 9,
                    fontWeight: 600,
                    textTransform: 'uppercase',
                    color: rt.connected ? '#28a745' : '#dc3545',
                    whiteSpace: 'nowrap',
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
