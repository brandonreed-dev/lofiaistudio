import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { join, relative, sep } from 'path';
import { homedir } from 'os';
import { resolveComfyUIUserWorkflowsDir } from './comfyuiPaths.js';
import { DEFAULT_COMFY_WORKFLOWS } from './comfyDefaultWorkflows.js';
import { createLogger } from '../services/logger.js';

const log = createLogger('comfyui-workflows');

/**
 * Library of saved ComfyUI workflows usable for image, video, and 3D
 * generation.
 *
 * Two sources are scanned:
 *  - Studio-managed: `<configDir>/workflows/comfyui/` — survives ComfyUI
 *    reinstalls; this is where imports and the bundled defaults live, and the
 *    only source that can be deleted through the API.
 *  - ComfyUI-native: `<comfyui-root>/user/default/workflows/` — the JSONs
 *    ComfyUI's own UI saves (read-only to the Studio).
 *
 * ComfyUI's UI "Save" produces a UI-format graph (`nodes`/`links` arrays);
 * `/prompt` consumes API-format (`{id: {class_type, inputs}}`). Both are
 * accepted — UI graphs are converted to API format on read (best effort).
 *
 * Generation params are injected into a workflow by matching node
 * `class_type` (never node ids), so any ComfyUI image/video/3D workflow works
 * without modifications.
 */

/** ComfyUI `/prompt` format: node id → { class_type, inputs }. */
export interface ComfyApiWorkflow {
  [nodeId: string]: {
    class_type: string;
    inputs: Record<string, unknown>;
    _meta?: { title?: string };
  };
}

/** ComfyUI UI-format graph (the "Save"/"Export" default). */
interface ComfyUiWorkflow {
  nodes: Array<{
    id: number;
    type: string;
    inputs?: Array<{
      name: string;
      link?: number | null;
      widget?: unknown;
      value?: unknown;
    }>;
    widgets_values?: unknown[];
  }>;
  links?: Array<[number, number, number, number, number, string]>;
}

export type ComfyWorkflowFormat = 'api' | 'ui' | 'unknown';

export interface ComfyWorkflowInfo {
  /** URL-safe id: `<source>/<relative path without extension>`. */
  id: string;
  name: string;
  source: 'studio' | 'comfyui';
  format: ComfyWorkflowFormat;
  nodeCount: number;
  updatedAt: string;
}

/** Values injected into a workflow before queueing it on ComfyUI. */
export interface ComfyWorkflowOverrides {
  /** Checkpoint / UNET filename for loader nodes. */
  checkpoint?: string;
  /** Uploaded ComfyUI input filename for `LoadImage` nodes. */
  imageFilename?: string;
  seed?: number;
  steps?: number;
  cfgScale?: number;
  sampler?: string;
  scheduler?: string;
  /** First/second `CLIPTextEncode` receive prompt / negativePrompt. */
  prompt?: string;
  negativePrompt?: string | null;
  width?: number;
  height?: number;
  batchSize?: number;
  /** Denoise strength for the img2img path (`KSampler.denoise` / `VAEEncode`). */
  denoise?: number;
  /** Frame count for video latent nodes (`Wan22ImageToVideoLatent.length`, …). */
  frames?: number;
  /** Frame rate for video output nodes (`CreateVideo.fps`, `VHS_VideoCombine.frame_rate`). */
  fps?: number;
  /** Text-encoder filename for `CLIPLoader` nodes (Wan's UMT5). */
  clipName?: string;
  /** VAE filename for `VAELoader` nodes. */
  vaeName?: string;
  /** Model-sampling shift for `ModelSamplingSD3`/`ModelSamplingAuraFlow` nodes. */
  shift?: number;
  /**
   * Hunyuan3D mesh density. Drives `VAEDecodeHunyuan3D.octree_resolution`
   * only — deliberately *not* `EmptyLatentHunyuan3Dv2.resolution`, which is
   * the diffusion latent size (4096 in Stock Hunyuan graphs) and unrelated to
   * voxel density; clobbering it with an octree value silently destroys
   * generation quality.
   */
  octreeResolution?: number;
  /** Iso-surface threshold for `VoxelToMesh` (higher = tighter surface). */
  meshThreshold?: number;
}

function studioWorkflowsDir(): string {
  const configDir =
    process.env.LOFIAISTUDIO_CONFIG_DIR ?? join(homedir(), '.lofiaistudio');
  return join(configDir, 'workflows', 'comfyui');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Detects whether a parsed workflow JSON is API-format, UI-format, or junk. */
export function detectWorkflowFormat(parsed: unknown): ComfyWorkflowFormat {
  if (!isRecord(parsed)) return 'unknown';
  // API format: values are nodes with class_type.
  const values = Object.values(parsed);
  if (values.length > 0 && values.every((v) => isRecord(v) && typeof v.class_type === 'string')) {
    return 'api';
  }
  // UI format: { nodes: [{ id, type }], links: [...] }.
  if (Array.isArray(parsed.nodes) && parsed.nodes.length > 0) {
    const nodes = parsed.nodes as Array<Record<string, unknown>>;
    if (nodes.every((n) => typeof n.id === 'number' && typeof n.type === 'string')) {
      return 'ui';
    }
  }
  return 'unknown';
}

/**
 * Converts a ComfyUI UI-format graph into API format.
 *
 * Each node input is either a link (reference to another node's output slot)
 * or a widget value. Links are resolved through the graph's `links` table:
 * `[linkId, originNodeId, originSlot, targetNodeId, targetSlot, type]`.
 * Widget values come from the input's `value`/`widget`, falling back to the
 * node's positional `widgets_values` array.
 */
export function uiToApi(ui: ComfyUiWorkflow): ComfyApiWorkflow {
  const links = new Map<number, { nodeId: number; slot: number }>();
  for (const link of ui.links ?? []) {
    const [linkId, originNode, originSlot, , , type] = link;
    // Skip stale links (origin deleted in the UI) — ComfyUI rejects them.
    if (type === 'undefined') continue;
    links.set(linkId, { nodeId: originNode, slot: originSlot });
  }

  const api: ComfyApiWorkflow = {};
  for (const node of ui.nodes) {
    if (/^Reroute|^Note$|^MarkdownNote$/.test(node.type)) {
      // UI-helper nodes have no API representation.
      continue;
    }
    const inputs: Record<string, unknown> = {};
    const widgets = [...(node.widgets_values ?? [])];
    let widgetIndex = 0;

    for (const input of node.inputs ?? []) {
      if (typeof input.link === 'number' && links.has(input.link)) {
        const resolved = links.get(input.link)!;
        inputs[input.name] = [String(resolved.nodeId), resolved.slot];
      } else if (input.value !== undefined) {
        inputs[input.name] = input.value;
        if (widgetIndex < widgets.length && widgets[widgetIndex] === input.value) widgetIndex += 1;
      } else if (widgetIndex < widgets.length) {
        inputs[input.name] = widgets[widgetIndex];
        widgetIndex += 1;
      }
    }
    // Leftover widget values for nodes that don't mirror them in `inputs`
    // (e.g. seed controls) — append positionally.
    while (widgetIndex < widgets.length) {
      inputs[`widget_${widgetIndex}`] = widgets[widgetIndex];
      widgetIndex += 1;
    }

    api[String(node.id)] = { class_type: node.type, inputs };
  }
  return api;
}

const NODE_ID_KEYS = ['ckpt_name', 'unet_name'] as const;
const CHECKPOINT_LOADER_CLASSES = new Set([
  'ImageOnlyCheckpointLoader',
  'CheckpointLoaderSimple',
  'CheckpointLoader',
  'UNETLoader',
]);

/**
 * Writes a generation value into a node's declared widget input.
 *
 * Only touches inputs the node already declares (`undefined` = not a widget for
 * this node) and skips linked inputs (arrays) so a custom graph's own wiring
 * survives injection. Used by the video cases, whose node packs vary far more
 * than the image/3D ones; the older image/3D cases keep their unconditional
 * writes for backwards compatibility.
 */
function setWidget(
  node: ComfyApiWorkflow[string],
  key: string,
  value: number | string | undefined,
): void {
  if (value === undefined) return;
  const current = node.inputs[key];
  if (current === undefined || Array.isArray(current)) return;
  node.inputs[key] = value;
}

/**
 * Injects generation values into an API-format workflow, matching nodes by
 * `class_type` so any ComfyUI 3D workflow works. Only known inputs are
 * touched; everything else (including unknown custom nodes) is preserved.
 * Mutates and returns `workflow`.
 */
export function applyWorkflowOverrides(
  workflow: ComfyApiWorkflow,
  overrides: ComfyWorkflowOverrides,
): ComfyApiWorkflow {
  let promptEncoded = 0; // 0 = not yet, 1 = positive done, 2 = both done
  let seedSet = false;

  for (const node of Object.values(workflow)) {
    switch (node.class_type) {
      case 'KSampler':
      case 'KSamplerAdvanced': {
        if (overrides.seed !== undefined && !seedSet) {
          node.inputs.seed = overrides.seed;
          seedSet = true;
        }
        if (overrides.steps !== undefined) node.inputs.steps = overrides.steps;
        if (overrides.cfgScale !== undefined) node.inputs.cfg = overrides.cfgScale;
        if (overrides.sampler !== undefined) node.inputs.sampler_name = overrides.sampler;
        if (overrides.scheduler !== undefined) node.inputs.scheduler = overrides.scheduler;
        if (overrides.denoise !== undefined) node.inputs.denoise = overrides.denoise;
        break;
      }
      case 'LoadImage': {
        if (overrides.imageFilename) node.inputs.image = overrides.imageFilename;
        break;
      }
      case 'EmptyLatentImage':
      case 'EmptySD3LatentImage':
      case 'EmptyLatentImageSDXL': {
        if (overrides.width !== undefined) node.inputs.width = overrides.width;
        if (overrides.height !== undefined) node.inputs.height = overrides.height;
        if (overrides.batchSize !== undefined) node.inputs.batch_size = overrides.batchSize;
        break;
      }
      case 'VAEEncode': {
        // `strength` lives on some VAEEncode-adjacent nodes; pass through only
        // when the node already declares the input so custom graphs aren't polluted.
        if (overrides.denoise !== undefined && 'strength' in node.inputs) {
          node.inputs.strength = overrides.denoise;
        }
        break;
      }
      case 'CLIPTextEncode':
      case 'CLIPTextEncodeSDXL': {
        // First text-encode node = positive prompt, second = negative.
        if (overrides.prompt !== undefined && promptEncoded === 0) {
          node.inputs.text = overrides.prompt;
          promptEncoded = 1;
        } else if (overrides.negativePrompt && promptEncoded === 1) {
          node.inputs.text = overrides.negativePrompt;
          promptEncoded = 2;
        }
        break;
      }
      case 'EmptyLatentHunyuan3Dv2':
        // Intentionally left untouched: `resolution` is the diffusion latent
        // size (typically 4096), not mesh density. See ComfyWorkflowOverrides.
        break;
      case 'VAEDecodeHunyuan3D': {
        if (overrides.octreeResolution !== undefined) {
          node.inputs.octree_resolution = overrides.octreeResolution;
        }
        break;
      }
      case 'VoxelToMesh':
      case 'VoxelToMeshBasic': {
        if (overrides.meshThreshold !== undefined) {
          node.inputs.threshold = overrides.meshThreshold;
        }
        break;
      }
      // ── Video nodes (Wan / Mochi / VHS-style graphs) ──────────────────
      case 'Wan22ImageToVideoLatent':
      case 'WanImageToVideo':
      case 'WanFunInpaintToVideo':
      case 'EmptyHunyuanLatentVideo':
      case 'EmptyLatentVideo':
      case 'EmptyMochiLatentVideo': {
        // `length` is the frame count for every video latent node. Width/height
        // are injected only when the node declares them as widgets.
        setWidget(node, 'width', overrides.width);
        setWidget(node, 'height', overrides.height);
        setWidget(node, 'length', overrides.frames);
        setWidget(node, 'batch_size', overrides.batchSize);
        break;
      }
      case 'CreateVideo': {
        setWidget(node, 'fps', overrides.fps);
        break;
      }
      case 'SaveWEBM': {
        setWidget(node, 'fps', overrides.fps);
        break;
      }
      case 'VHS_VideoCombine': {
        // Frame rate is named `frame_rate` here; the frame count is optional
        // (older versions use `frame_count`, newer ones `length`).
        setWidget(node, 'frame_rate', overrides.fps);
        setWidget(node, 'frame_count', overrides.frames);
        setWidget(node, 'length', overrides.frames);
        break;
      }
      case 'CLIPLoader':
      case 'CLIPLoaderGGUF': {
        setWidget(node, 'clip_name', overrides.clipName);
        break;
      }
      case 'VAELoader': {
        setWidget(node, 'vae_name', overrides.vaeName);
        break;
      }
      case 'ModelSamplingSD3':
      case 'ModelSamplingAuraFlow':
      case 'ModelSamplingFlux': {
        setWidget(node, 'shift', overrides.shift);
        break;
      }
      default: {
        if (CHECKPOINT_LOADER_CLASSES.has(node.class_type)) {
          for (const key of NODE_ID_KEYS) {
            if (overrides.checkpoint !== undefined && key in node.inputs) {
              node.inputs[key] = overrides.checkpoint;
            }
          }
        }
        break;
      }
    }
  }
  return workflow;
}

/** Best-effort display name from a workflow file path. */
function nameFromPath(relativePath: string): string {
  const base = relativePath.split(sep).join('/').split('/').pop() ?? relativePath;
  return base.replace(/\.json$/i, '');
}

function toId(source: 'studio' | 'comfyui', relativePath: string): string {
  return `${source}/${relativePath.split(sep).join('/').replace(/\.json$/i, '')}`;
}

function summarize(parsed: unknown): { format: ComfyWorkflowFormat; nodeCount: number } {
  const format = detectWorkflowFormat(parsed);
  if (format === 'api' && isRecord(parsed)) {
    return { format, nodeCount: Object.keys(parsed).length };
  }
  if (format === 'ui' && isRecord(parsed) && Array.isArray(parsed.nodes)) {
    return { format, nodeCount: parsed.nodes.length };
  }
  return { format, nodeCount: 0 };
}

function scanDir(root: string, source: 'studio' | 'comfyui'): ComfyWorkflowInfo[] {
  if (!existsSync(root)) return [];
  const results: ComfyWorkflowInfo[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
        continue;
      }
      if (!entry.name.toLowerCase().endsWith('.json')) continue;
      try {
        const parsed: unknown = JSON.parse(readFileSync(full, 'utf-8'));
        const { format, nodeCount } = summarize(parsed);
        if (format === 'unknown') continue;
        results.push({
          id: toId(source, relative(root, full)),
          name: nameFromPath(relative(root, full)),
          source,
          format,
          nodeCount,
          updatedAt: new Date().toISOString(),
        });
      } catch {
        // Unparsable JSON — skip rather than break the whole listing.
      }
    }
  };
  walk(root);
  return results;
}

export interface ComfyWorkflowLibraryOptions {
  /** Overrides for tests (defaults resolve from env / home). */
  studioDir?: string;
  comfyWorkflowsDir?: string;
}

export class ComfyWorkflowLibrary {
  private readonly studioDir: string;
  private readonly comfyDir: string;
  private seeded = false;

  constructor(options: ComfyWorkflowLibraryOptions = {}) {
    this.studioDir = options.studioDir ?? studioWorkflowsDir();
    this.comfyDir = options.comfyWorkflowsDir ?? resolveComfyUIUserWorkflowsDir();
  }

  /** Writes bundled default workflows into the Studio dir (once). */
  ensureSeeded(): void {
    if (this.seeded) return;
    try {
      mkdirSync(this.studioDir, { recursive: true });
      for (const entry of DEFAULT_COMFY_WORKFLOWS) {
        const target = join(this.studioDir, `${entry.name}.json`);
        if (!existsSync(target)) {
          writeFileSync(target, JSON.stringify(entry.workflow, null, 2));
        }
      }
      this.seeded = true;
    } catch (error) {
      // Seeding is best-effort; listing still works without it.
      log.warn({ err: error }, 'Failed to seed default ComfyUI workflows:');
    }
  }

  /** Lists workflows from both sources (Studio first, seeded on demand). */
  listWorkflows(): ComfyWorkflowInfo[] {
    this.ensureSeeded();
    const studio = scanDir(this.studioDir, 'studio');
    const comfy = scanDir(this.comfyDir, 'comfyui');
    // Skip ComfyUI-native entries whose name matches a Studio workflow to
    // avoid confusing duplicates (the Studio copy wins).
    const studioNames = new Set(studio.map((w) => w.name.toLowerCase()));
    return [...studio, ...comfy.filter((w) => !studioNames.has(w.name.toLowerCase()))];
  }

  /**
   * Loads a workflow by id and returns it in API format, converting UI-format
   * graphs on the fly.
   */
  readWorkflow(id: string): ComfyApiWorkflow {
    const workflow = this.listWorkflows().find((w) => w.id === id);
    if (!workflow) {
      throw new Error(`ComfyUI workflow not found: ${id}`);
    }
    const path = this.pathForId(workflow);
    const parsed: unknown = JSON.parse(readFileSync(path, 'utf-8'));
    const format = detectWorkflowFormat(parsed);
    if (format === 'api') return parsed as ComfyApiWorkflow;
    if (format === 'ui') return uiToApi(parsed as ComfyUiWorkflow);
    throw new Error(
      `Workflow '${workflow.name}' is not a valid ComfyUI workflow (use the API-format "Export (API)" JSON)`,
    );
  }

  /** Imports a workflow (API or UI format) into the Studio-managed directory. */
  importWorkflow(name: string, json: unknown): ComfyWorkflowInfo {
    const format = detectWorkflowFormat(json);
    if (format === 'unknown') {
      throw new Error('Not a recognizable ComfyUI workflow (expected API or UI format JSON)');
    }
    const safeName = name.trim().replace(/[^a-zA-Z0-9._ -]/g, '_') || 'imported_workflow';
    const api: ComfyApiWorkflow =
      format === 'ui' ? uiToApi(json as ComfyUiWorkflow) : (json as ComfyApiWorkflow);
    mkdirSync(this.studioDir, { recursive: true });
    const target = join(this.studioDir, `${safeName}.json`);
    writeFileSync(target, JSON.stringify(api, null, 2));
    return {
      id: toId('studio', `${safeName}.json`),
      name: safeName,
      source: 'studio',
      format: 'api',
      nodeCount: Object.keys(api).length,
      updatedAt: new Date().toISOString(),
    };
  }

  /** Deletes a Studio-managed workflow (ComfyUI-native ones are read-only). */
  deleteWorkflow(id: string): boolean {
    if (!id.startsWith('studio/')) {
      throw new Error('Only Studio-managed workflows can be deleted');
    }
    const path = this.pathForId({ id, source: 'studio' });
    if (!existsSync(path)) return false;
    rmSync(path);
    return true;
  }

  /** Resolves a workflow id to its absolute file path (validated). */
  private pathForId(workflow: { id: string; source: 'studio' | 'comfyui' }): string {
    const rel = workflow.id.split('/').slice(1).join('/');
    // Path-traversal guard: the relative part may not escape the source dir.
    const base = workflow.source === 'studio' ? this.studioDir : this.comfyDir;
    const resolved = join(base, ...rel.split('/'));
    if (!resolved.startsWith(base)) {
      throw new Error(`Invalid workflow id: ${workflow.id}`);
    }
    return `${resolved}.json`;
  }
}

/** Shared instance for routes and adapters. */
export const comfyWorkflowLibrary = new ComfyWorkflowLibrary();
