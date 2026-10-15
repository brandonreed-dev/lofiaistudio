import type { RuntimeStatus } from '@lofiaistudio/shared';
import { RefreshCw, X } from 'lucide-react';
import { useRuntimes, useConnectRuntimes } from '@/lib/queries/runtimes';

/**
 * The editor's System health popover.
 *
 * Replaces the old `SystemHealthPanel`, which hand-rolled its own `useState` +
 * `setInterval` cache for `/api/runtimes`. Runtime status is server state, so it
 * now reads the shared react-query cache (`useRuntimes`) and refresh goes through
 * `useConnectRuntimes` — the same endpoint the shell hydrates from, so the panel
 * and the Servers page can never disagree.
 *
 * The counts are the real ones: "N connected" and the total model count come from
 * the runtimes the server reported, not the mock's hard-coded 3/7.
 */

const RUNTIME_LABELS: Record<string, string> = {
  ollama: 'Ollama (LLM)',
  'llama-cpp': 'Llama.cpp',
  transformers: 'transformers',
  comfyui: 'ComfyUI (Image)',
  unsloth: 'Unsloth',
  'qwen3-asr': 'Qwen3 ASR',
  'qwen3-tts': 'Qwen3 TTS',
};

function runtimeLabel(runtime: RuntimeStatus): string {
  return RUNTIME_LABELS[runtime.type] ?? runtime.type;
}

export function EditorHealthPopover({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { data: runtimes = [], isFetching } = useRuntimes();
  const connect = useConnectRuntimes();

  if (!open) return null;

  const connected = runtimes.filter((runtime) => runtime.connected).length;
  const totalModels = runtimes.reduce((sum, runtime) => sum + (runtime.models?.length ?? 0), 0);

  return (
    <div
      role="dialog"
      aria-label="System health"
      data-testid="editor-health"
      className="absolute right-3.5 top-3.5 z-20 w-[300px] overflow-hidden rounded-[14px] border border-[var(--border-c)] bg-[var(--bg-1)] shadow-[var(--shadow-lg)]"
    >
      <div className="flex items-center gap-2 border-b border-[var(--border-c)] px-3.5 py-2.5">
        <b className="flex-1 text-[13px] font-semibold">System health</b>
        <span className="text-[11px] text-[var(--text-3)]">
          {connected} connected · {totalModels} models
        </span>
        <button
          type="button"
          title="Refresh runtimes"
          aria-label="Refresh runtimes"
          onClick={() => connect.mutate()}
          className="grid h-6 w-6 cursor-pointer place-items-center rounded-md text-[var(--text-3)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]"
        >
          <RefreshCw size={12} className={isFetching || connect.isPending ? 'spin' : ''} />
        </button>
        <button
          type="button"
          title="Close"
          aria-label="Close system health"
          onClick={onClose}
          className="grid h-6 w-6 cursor-pointer place-items-center rounded-md text-[var(--text-3)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]"
        >
          <X size={12} />
        </button>
      </div>

      {runtimes.length === 0 ? (
        <p className="px-3.5 py-3 text-[12.5px] text-[var(--text-3)]">No runtimes discovered.</p>
      ) : (
        <div className="py-1">
          {runtimes.map((runtime) => (
            <div key={runtime.type} className="flex items-center gap-2 px-3.5 py-1.5 text-[12.5px]">
              <span
                aria-hidden
                className="h-2 w-2 shrink-0 rounded-full"
                style={{ background: runtime.connected ? 'var(--green)' : 'var(--red)' }}
              />
              <span className="min-w-0 flex-1 truncate">{runtimeLabel(runtime)}</span>
              <span className="whitespace-nowrap text-[11px] text-[var(--text-3)]">
                {runtime.models?.length ?? 0} models
              </span>
              <span
                className="rounded-full px-2 py-0.5 text-[10px] font-bold"
                style={{
                  background: runtime.connected ? 'var(--green)' : 'var(--red)',
                  color: 'white',
                }}
              >
                {runtime.connected ? 'UP' : 'DOWN'}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
