import type { ModelDownloadJob, ModelStatusServerEvent } from '@lofiaistudio/shared';
import { getAuthToken } from '@/lib/authToken';

/**
 * Live model events over the app WebSocket. Extracted from `modelStore` so
 * connection/retry logic is not a store concern. Carries both download job
 * updates and runtime model load/unload lifecycle (`model_status`) frames.
 */

let downloadSocket: WebSocket | null = null;
let downloadSocketRetry = 0;

type DownloadPayload = { type?: string; payload?: ModelDownloadJob };

/** Opens (once) a WebSocket to /ws and pushes download job updates to `onJob`. */
export function initDownloadEvents(
  onJob: (job: ModelDownloadJob) => void,
  onModelStatus?: (event: ModelStatusServerEvent['payload']) => void,
): void {
  if (typeof window === 'undefined' || downloadSocket) return;
  const connect = () => {
    const protocol = window.location.protocol === 'https:' ? 'wss' : 'ws';
    const token = getAuthToken();
    const query = token ? `?token=${encodeURIComponent(token)}` : '';
    downloadSocket = new WebSocket(`${protocol}://${window.location.host}/ws${query}`);
    downloadSocket.onopen = () => {
      downloadSocketRetry = 0;
    };
    downloadSocket.onmessage = (event) => {
      try {
        const message = JSON.parse(event.data) as DownloadPayload;
        if (
          (message.type === 'download_progress' || message.type === 'download_complete' || message.type === 'download_error')
          && message.payload
        ) {
          onJob(message.payload);
          return;
        }
        if (message.type === 'model_status' && onModelStatus) {
          const status = message as unknown as ModelStatusServerEvent;
          if (status.payload?.modelId) onModelStatus(status.payload);
        }
      } catch {
        // Ignore non-JSON / unrelated WS traffic.
      }
    };
    downloadSocket.onclose = () => {
      downloadSocket = null;
      downloadSocketRetry = Math.min(downloadSocketRetry + 1, 5);
      setTimeout(connect, 1000 * 2 ** downloadSocketRetry);
    };
  };
  connect();
}
