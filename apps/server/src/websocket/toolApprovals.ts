import type { RawData, WebSocket } from 'ws';
import type { AgentApprovalRequest } from '../agentTools/runner.js';

/**
 * The one place a held tool call can be answered.
 *
 * `agentTools/toolPolicy.ts` decides *what* needs asking; this decides *how* it is answered, and it
 * answers **no** wherever it cannot answer yes:
 *
 * | Situation | Answer |
 * | --- | --- |
 * | `tool_approval` with `approved: true` for this request and call | yes, once |
 * | an explicit skip, a duplicate click, or a decision for another call | no |
 * | no reply within {@link TOOL_APPROVAL_TIMEOUT_MS} | no |
 * | the socket closes, the run aborts, the broker is disposed | no |
 * | the `approval_request` could not be sent at all | no |
 *
 * A held call is a promise the UI may never answer — a closed tab is the ordinary case, not the
 * exception — so nothing here can strand the loop: `approve()` always resolves, and it resolves `false`
 * unless a human said yes.
 */

/** How long a held call waits for a decision. Long enough to read the card, short enough to end a run. */
export const TOOL_APPROVAL_TIMEOUT_MS = 5 * 60_000;

export interface ToolApprovalBrokerOptions {
  /** The chat request whose calls this broker answers; frames for other requests are ignored. */
  requestId: string;
  /** The socket's abort signal: a Stop or a closed tab releases every held call. */
  signal?: AbortSignal;
  /** Overridable so a test does not have to wait five minutes to see the timeout. */
  timeoutMs?: number;
  /**
   * Every decision, for the activity log.
   *
   * Deliberately not "on approved": a row is what proves a write was *asked about* as well as one that
   * was allowed, and a skip nobody logged is indistinguishable from a call that was never held.
   */
  onDecision?: (request: AgentApprovalRequest, approved: boolean, reason: string) => void;
}

export interface ToolApprovalBroker {
  /** Ask, and resolve `true` only on an explicit grant. Never rejects. */
  approve: (request: AgentApprovalRequest) => Promise<boolean>;
  /** Answer every held call with a no and stop listening. Safe to call twice. */
  dispose: () => void;
}

/** Opens a broker for one chat request. */
export function createApprovalBroker(ws: WebSocket, options: ToolApprovalBrokerOptions): ToolApprovalBroker {
  const timeoutMs = options.timeoutMs ?? TOOL_APPROVAL_TIMEOUT_MS;
  /** Held calls, by call id, with the function that settles each one. */
  const pending = new Map<string, (approved: boolean, reason: string) => void>();
  let disposed = false;

  /** Settle one call, at most once: a second click, a timeout and a close must not all answer. */
  const settle = (callId: string, approved: boolean, reason: string) => {
    const finish = pending.get(callId);
    if (!finish) return;
    pending.delete(callId);
    finish(approved, reason);
  };

  const failAll = (reason: string) => {
    for (const callId of [...pending.keys()]) settle(callId, false, reason);
  };

  const onFrame = (raw: RawData) => {
    let frame: Record<string, unknown>;
    try {
      frame = JSON.parse(String(raw)) as Record<string, unknown>;
    } catch {
      // Another protocol's frame; the shared socket carries several.
      return;
    }
    if (frame.type !== 'tool_approval') return;
    if (frame.requestId !== options.requestId) return;
    const callId = String(frame.callId ?? '');
    if (!pending.has(callId)) return;
    const approved = frame.approved === true;
    settle(callId, approved, approved ? 'Approved.' : 'Skipped by the user.');
  };

  const onClose = () => failAll('The connection closed, so the call was skipped.');
  const onAbort = () => failAll('The run was stopped, so the call was skipped.');

  ws.on('message', onFrame);
  ws.on('close', onClose);
  options.signal?.addEventListener('abort', onAbort);

  return {
    approve: (request) => {
      if (disposed) return Promise.resolve(false);
      return new Promise<boolean>((resolve) => {
        const timer = setTimeout(
          () => settle(request.callId, false, 'No answer in time, so the call was skipped.'),
          timeoutMs,
        );
        pending.set(request.callId, (approved, reason) => {
          clearTimeout(timer);
          try {
            options.onDecision?.(request, approved, reason);
          } catch {
            // A logging failure must not decide anything.
          }
          resolve(approved);
        });
        try {
          ws.send(
            JSON.stringify({
              type: 'approval_request',
              requestId: options.requestId,
              callId: request.callId,
              name: request.name,
              kind: request.kind,
              reason: request.reason,
            }),
          );
        } catch {
          // The socket is already gone; nothing can answer a request that never arrived.
          settle(request.callId, false, 'The request could not be delivered, so the call was skipped.');
        }
      });
    },

    dispose: () => {
      disposed = true;
      failAll('The run ended, so the call was skipped.');
      ws.off('message', onFrame);
      ws.off('close', onClose);
      options.signal?.removeEventListener('abort', onAbort);
    },
  };
}
