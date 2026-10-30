import { webSocketUrl } from './wsUrl';

/**
 * The one place a Studio WebSocket is opened.
 *
 * Three call sites — the chat stream, the group-chat stream and the model download
 * events — each hand-rolled the same sequence: open `/ws`, send one JSON frame on open,
 * read frames off `onmessage`, hand back an idempotent `dispose`. Two of the three
 * parsed frames unguarded, so anything that was not JSON threw inside the handler.
 *
 * The *meaning* of a frame stays with the caller: the protocols differ (`chat`,
 * `group_chat`, `download_*` / `model_status`).
 */
export interface StudioSocketOptions {
  /** JSON frame to send as soon as the socket opens. */
  frame?: unknown;
  /** Message passed to `onError` when the transport fails. */
  errorMessage: string;
  /** Called with each parsed frame; frames that are not JSON are dropped. */
  onMessage: (frame: Record<string, unknown>) => void;
  /** Called once the socket is open, before `frame` is sent — with the socket, for later frames. */
  onOpen?: (socket: WebSocket) => void;
  onError?: (message: string) => void;
  onClose?: () => void;
}

export interface StudioSocketHandle {
  /** The underlying socket, for callers that own reconnect logic. */
  socket: WebSocket;
  /** Closes the socket once; safe to call repeatedly. */
  dispose: () => void;
}

/** Opens a Studio WebSocket and wires the handlers described above. */
export function openStudioSocket(options: StudioSocketOptions): StudioSocketHandle {
  const socket = new WebSocket(webSocketUrl());

  socket.onopen = () => {
    options.onOpen?.(socket);
    if (options.frame !== undefined) socket.send(JSON.stringify(options.frame));
  };

  socket.onmessage = (event) => {
    let frame: Record<string, unknown>;
    try {
      frame = JSON.parse(String(event.data)) as Record<string, unknown>;
    } catch {
      // Not part of any Studio protocol — ignore rather than break the handler.
      return;
    }
    options.onMessage(frame);
  };

  socket.onerror = () => {
    options.onError?.(options.errorMessage);
  };

  socket.onclose = () => {
    options.onClose?.();
  };

  let disposed = false;
  return {
    socket,
    dispose: () => {
      if (disposed) return;
      disposed = true;
      try {
        socket.close();
      } catch {
        // Socket already closed.
      }
    },
  };
}
