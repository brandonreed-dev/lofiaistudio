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

export interface AudioParams {
  language?: string;
  translate?: boolean;
  voice?: string;
  speed?: number;
  pitch?: number;
  outputFormat?: 'mp3' | 'wav' | 'ogg';
}

export interface Model3DGenerationParams {
  steps?: number;
  cfgScale?: number;
  seed?: number;
  format?: 'glb' | 'obj' | 'ply' | 'splat';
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
