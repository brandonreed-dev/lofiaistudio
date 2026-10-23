import { useCallback, useEffect, useRef, useState } from 'react';
import type { RuntimeLogLine, RuntimeLogPage, RuntimeServiceId } from '@lofiaistudio/shared';
import { api } from '@/lib/api';

/** How often the tail asks for new lines. */
export const LOG_POLL_MS = 2_000;
/** Lines kept in the browser, on top of the server's own bound. */
const MAX_LINES = 500;

/**
 * The Logs tab's live tail.
 *
 * A **cursor poll**, and the tab says so ("polls every 2 s") rather than implying a stream:
 * there is no WebSocket frame for runtime output, and adding one would be a contract change
 * for a feature that a two-second poll serves.
 *
 * The buffer is the server's, and it is in memory only — cleared by a restart, never written
 * to disk. `clear()` therefore clears **this view**, and the caption says so rather than
 * suggesting the runtime's own output was deleted.
 */
export function useRuntimeLogs(
  service: RuntimeServiceId | null,
  options: { enabled?: boolean } = {},
): {
  lines: RuntimeLogLine[];
  live: boolean;
  setLive: (live: boolean) => void;
  clear: () => void;
  error: string | undefined;
} {
  const enabled = options.enabled ?? true;
  const [lines, setLines] = useState<RuntimeLogLine[]>([]);
  const [live, setLive] = useState(true);
  const [error, setError] = useState<string | undefined>(undefined);
  /** The server-side cursor; a ref because a poll must not restart on every new line. */
  const cursor = useRef(0);

  // A different service is a different buffer: start from the top of its own.
  useEffect(() => {
    cursor.current = 0;
    setLines([]);
    setError(undefined);
  }, [service]);

  useEffect(() => {
    // Nothing polls while the tab is closed: a tail nobody is reading is a load with no
    // reader, and the buffer is the server's, so there is nothing to lose by waiting.
    if (!service || !live || !enabled) return;
    let cancelled = false;

    const tick = async () => {
      try {
        const page = await api<RuntimeLogPage>(`/api/runtimes/${service}/logs?since=${cursor.current}`);
        if (cancelled || page.lines.length === 0) return;
        cursor.current = page.nextSince;
        setLines((current) => [...current, ...page.lines].slice(-MAX_LINES));
        setError(undefined);
      } catch (caught) {
        if (!cancelled) setError(caught instanceof Error ? caught.message : 'Could not read the log tail.');
      }
    };

    void tick();
    const timer = setInterval(() => void tick(), LOG_POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [service, live, enabled]);

  const clear = useCallback(() => setLines([]), []);

  return { lines, live, setLive, clear, error };
}
