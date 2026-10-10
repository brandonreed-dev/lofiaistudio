import type { ModelDownloadJob, ModelStatusServerEvent } from '@lofiaistudio/shared';
import { openStudioSocket } from '@/lib/services/ws';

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
    const handle = openStudioSocket({
      errorMessage: 'Unable to connect to the local model event stream.',

      onOpen: () => {
        downloadSocketRetry = 0;
      },

      onMessage: (message) => {
        const frame = message as DownloadPayload;
        if (
          (frame.type === 'download_progress' ||
            frame.type === 'download_complete' ||
            frame.type === 'download_error') &&
          frame.payload
        ) {
          onJob(frame.payload);
          return;
        }
        if (frame.type === 'model_status' && onModelStatus) {
          const status = message as unknown as ModelStatusServerEvent;
          if (status.payload?.modelId) onModelStatus(status.payload);
        }
      },

      onClose: () => {
        downloadSocket = null;
        downloadSocketRetry = Math.min(downloadSocketRetry + 1, 5);
        setTimeout(connect, 1000 * 2 ** downloadSocketRetry);
      },
    });

    downloadSocket = handle.socket;
  };
  connect();
}
