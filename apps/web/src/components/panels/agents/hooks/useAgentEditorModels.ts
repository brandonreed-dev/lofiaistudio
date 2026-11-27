import { useMemo } from 'react';
import { useAllModels } from '@/lib/queries/models';
import { JAYNE_AGENT_MODEL } from '@lofiaistudio/shared';

/**
 * The model options the editor's Brain and Voice sections offer.
 *
 * The shared drawer built these inline; they move here because the agent form now
 * lives in the panel, and the two rules they encode are worth keeping in one place:
 * the default text model is always offered even before any runtime has reported its
 * models, and the two audio defaults (a TTS and an STT) are always offered so a
 * fresh agent can be given a voice without installing anything.
 */
export interface EditorModelOption {
  id: string;
  name: string;
  runtime: string;
  status: string;
  /** Audio models only: which direction the model serves. */
  type?: 'stt' | 'tts';
}

export interface AgentEditorModels {
  text: EditorModelOption[];
  tts: EditorModelOption[];
  stt: EditorModelOption[];
}

/** Dedupe by id, first entry winning, so a default never appears twice. */
function dedupe(options: EditorModelOption[]): EditorModelOption[] {
  return [...new Map(options.map((option) => [option.id, option])).values()];
}

export function useAgentEditorModels(): AgentEditorModels {
  const models = useAllModels();

  return useMemo(() => {
    const text = dedupe([
      { id: JAYNE_AGENT_MODEL, name: JAYNE_AGENT_MODEL, runtime: 'ollama', status: 'available' },
      ...models.text.map((model) => ({
        id: model.id,
        name: model.name || model.id,
        runtime: model.runtime,
        status: model.status,
      })),
    ]);
    const audio = dedupe([
      { id: 'Qwen3-TTS', name: 'Qwen3-TTS', runtime: 'qwen3-tts', status: 'available', type: 'tts' as const },
      { id: 'Qwen3-ASR', name: 'Qwen3-ASR', runtime: 'qwen3-asr', status: 'available', type: 'stt' as const },
      ...models.audio.map((model) => ({
        id: model.id,
        name: model.name || model.id,
        runtime: model.runtime,
        status: model.status,
        // `AudioModel` carries the direction; a non-audio entry in this list has none.
        ...(model.modality === 'audio' ? { type: model.type } : {}),
      })),
    ]);
    return {
      text,
      // Every installed TTS/STT model, not only Qwen3: the provider list is what the Audio panel
      // offers, and an agent's voice picker must be able to name a llama.cpp or transformers model.
      tts: audio.filter((option) => option.type === 'tts'),
      stt: audio.filter((option) => option.type === 'stt'),
    };
  }, [models.audio, models.text]);
}
