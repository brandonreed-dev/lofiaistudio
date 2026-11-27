// ============================================
// Generation Parameters
// ============================================

export interface TextGenerationParams {
  temperature?: number;
  topP?: number;
  topK?: number;
  repeatPenalty?: number;
  /** Min-p sampling threshold (Unsloth / llama-server extension). */
  minP?: number;
  maxTokens?: number;
  seed?: number;
  stop?: string[];
  /**
   * Context window size in tokens, for local engines that allocate one (the bundled llama-cpp
   * engine, Ollama). Absent means "the engine's own default". The server clamps the value to the
   * loaded model's declared `<arch>.context_length`; an agent's own `Agent.contextLength` wins
   * over this field when that agent answers.
   */
  contextLength?: number;
}

export interface ImageGenerationParams {
  steps?: number;
  cfgScale?: number;
  sampler?: string;
  scheduler?: string;
  seed?: number;
  width?: number;
  height?: number;
  batchSize?: number;
  clipSkip?: number;
  vae?: string;
  strength?: number;
  hiresFix?: boolean;
  hiresUpscaler?: string;
  denoisingStrength?: number;
  /**
   * A saved ComfyUI API-format workflow to execute instead of the runtime's
   * built-in template (see `ComfyWorkflowLibrary` server-side). Generation
   * params are injected into matching nodes by `class_type`.
   */
  workflowId?: string;
}

export interface VideoGenerationParams {
  steps?: number;
  cfgScale?: number;
  sampler?: string;
  scheduler?: string;
  width?: number;
  height?: number;
  frames?: number;
  fps?: number;
  seed?: number;
  /**
   * A saved ComfyUI API-format workflow to execute instead of the runtime's
   * built-in Wan template (see `ComfyWorkflowLibrary` server-side). Generation
   * params are injected into matching nodes by `class_type`.
   */
  workflowId?: string;
}

/**
 * Compute device for local ONNX speech engines (the built-in transformers.js
 * runtime, see `TransformersAudioAdapter`).
 *
 * `cpu` always works, `gpu` asks for an accelerator (DirectML / CUDA / CoreML /
 * WebGPU) and falls back to CPU when the platform cannot provide one, and
 * `auto` lets the runtime prefer an accelerator while keeping CPU available.
 * Values the runtime cannot honour are ignored server-side instead of failing
 * the request, so a stale value can never break speech generation.
 */
export type AudioDevice = 'auto' | 'gpu' | 'cpu' | 'webgpu' | 'dml' | 'cuda' | 'coreml';

export interface AudioParams {
  language?: string;
  translate?: boolean;
  voice?: string;
  speed?: number;
  pitch?: number;
  outputFormat?: 'mp3' | 'wav' | 'ogg';
  /** ONNX session device; only the built-in transformers.js engine reads it. */
  device?: AudioDevice;
}

/**
 * One timed span of a transcription.
 *
 * Optional everywhere and **never produced by this build**: the local STT
 * adapter contract is `transcribe(): { text, duration }` (see `AudioAdapter`),
 * so no engine reports word- or segment-level timing. The type exists so the
 * panel can render timestamped transcript rows and export a real `.srt` the day
 * an engine starts emitting them — the UI branches on the data being present,
 * not on which engine ran, so nothing has to be rewritten when that happens.
 *
 * Offsets are **seconds from the start of the audio**, matching the `duration`
 * already carried on a result.
 */
export interface TranscriptSegment {
  start: number;
  end: number;
  text: string;
}

/**
 * Output formats the 3D routes can ask a runtime for.
 *
 * The list is what ComfyUI's `Save3DModel` widget accepts (`glb`, `obj`, `stl`,
 * `ply`, `splat`), and it matches `MODEL_3D_EXTENSIONS` server-side, so a format
 * the panel offers is always one the Storage panel can also preview/classify.
 */
export type Model3DFormat = 'glb' | 'obj' | 'ply' | 'stl' | 'splat';

export interface Model3DGenerationParams {
  steps?: number;
  cfgScale?: number;
  seed?: number;
  format?: Model3DFormat;
  textureResolution?: number;
  batchSize?: number;
  guidanceScale?: number;
  octreeResolution?: number;
  /** `VoxelToMesh.threshold` — iso-surface cutoff for Hunyuan3D meshes. */
  meshThreshold?: number;
  denoisingStrength?: number;
  /**
   * A saved ComfyUI API-format workflow to execute instead of the runtime's
   * built-in template (see `ComfyWorkflowLibrary` server-side). Generation
   * params are injected into matching nodes by `class_type`.
   */
  workflowId?: string;
}
