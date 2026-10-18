import { useMemo } from 'react';
import { RUNTIME_LABELS, type RuntimeType } from '@lofiaistudio/shared';
import { useConnectRuntimes, useRuntimes } from '@/lib/queries/runtimes';
import { useAudioStore } from '@/stores/audioStore';
import { runtimePillLabel } from '../audioHelpers';
import { useAudioModelLists } from './useAudioModels';

export interface AudioRuntimeState {
  /** The pill's text: `model · device` for the ONNX engine, the model otherwise. */
  label: string;
  /** Human name of the runtime serving the active direction, for the tooltip. */
  providerLabel: string;
  connected: boolean;
  reconnecting: boolean;
  reconnect: () => void;
}

/**
 * The runtime the active direction is about to use, read from the shared runtime
 * cache (`/api/runtimes`) — the same source the Servers page and the Image panel
 * read, so the panels cannot disagree.
 *
 * The label names the model that will actually run. The two directions keep
 * independent selections, so switching STT→TTS changes the pill rather than
 * leaving the previous model on screen. The compute device appears only for the
 * built-in transformers.js engine, which is the only runtime that reads it (see
 * `runtimePillLabel`).
 *
 * `reconnect` calls `POST /api/runtimes/connect`, which re-probes the configured
 * runtimes. It does **not** launch a server process, which is why the button that
 * calls it says "Reconnect", not "Start".
 */
export function useAudioRuntime(): AudioRuntimeState {
  const mode = useAudioStore((s) => s.mode);
  const sttProvider = useAudioStore((s) => s.sttProvider);
  const ttsProvider = useAudioStore((s) => s.ttsProvider);
  const device = useAudioStore((s) => s.params.device);
  const { activeSttModel, activeTtsModel } = useAudioModelLists();
  const { data: runtimes = [] } = useRuntimes();
  const connect = useConnectRuntimes();

  const model = mode === 'stt' ? activeSttModel : activeTtsModel;
  const provider = (mode === 'stt' ? sttProvider : ttsProvider) ?? model?.runtime ?? null;

  const connected = useMemo(
    () => Boolean(runtimes.find((status) => status.type === provider)?.connected),
    [runtimes, provider],
  );

  return {
    label: runtimePillLabel(model?.name ?? null, device, provider),
    providerLabel: provider ? (RUNTIME_LABELS[provider as RuntimeType] ?? provider) : 'No runtime',
    connected,
    reconnecting: connect.isPending,
    reconnect: () => connect.mutate(),
  };
}
