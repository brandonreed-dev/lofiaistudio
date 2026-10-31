/**
 * What a GGUF file **is**, decided from its own header rather than from which folder it was dropped in.
 *
 * The models directory is a person's folder, not a schema: the same directory accumulates chat models,
 * embedding models, multimodal projectors, draft heads and — as one install proved — diffusion models
 * saved by another tool. Two facts from the header separate them, and both are cheap to read
 * (`parseGgufFacts` walks the key/value block only):
 *
 * | Fact | Separates |
 * | --- | --- |
 * | `general.architecture` | which family the weights belong to |
 * | `<arch>.context_length` / `<arch>.block_count` | a **language model** from a file that only borrowed the container |
 *
 * So a `wan` file (three metadata keys, no context length) and a `qwen-image` file (no architecture at
 * all) are `unknown`, not chat models that fail mysteriously at load — and an embedding model is offered
 * to the vector index instead of to the chat picker.
 *
 * Pure and total, so the rule can be tested against a real folder's worth of files without a runtime.
 */

/** What a file in a models directory can be. */
export type GgufRole = 'chat' | 'embedding' | 'projector' | 'draft' | 'unknown';

export interface GgufFacts {
  /** The file's name on disk — the only evidence when the header cannot be read. */
  fileName: string;
  /** `general.architecture`, when the header parsed. */
  architecture?: string | undefined;
  /**
   * True when the header carries `<arch>.context_length` or `<arch>.block_count`.
   *
   * A language model describes its context window and its block count; a diffusion model saved in the
   * GGUF container does not. Absent means "not measured", which is treated as `false`.
   */
  hasLanguageModelKeys?: boolean | undefined;
  /**
   * True when the header was actually walked. Absent means "read fine".
   *
   * A file that could not be parsed is a different case from one that parsed and described no language
   * model: the first is a partial download or not a GGUF, and saying so is more useful than guessing at a
   * diffusion model.
   */
  parsed?: boolean | undefined;
}

export interface GgufVerdict {
  role: GgufRole;
  /** One sentence the panel can show verbatim. */
  reason: string;
  /** For a projector or draft head: the model it belongs to, by name (before matching). */
  parentHint?: string | undefined;
}

/**
 * Architectures that produce embeddings rather than completions.
 *
 * Encoder families — a GGUF with one of these has pooling and no causal head, so `createContext()` +
 * `LlamaChatSession` cannot answer with it. Kept here (not in the adapter) because the same list decides
 * what the vector index may offer.
 */
const EMBEDDING_ARCHITECTURES: ReadonlySet<string> = new Set([
  'bert',
  'modern-bert',
  'nomic-bert',
  'nomic-bert-moe',
  'neo-bert',
  'jina-bert-v2',
  'jina-bert-v3',
  'eurobert',
  'gemma-embedding',
  'gemma-embedding2',
  'llama-embed',
]);

/** `mmproj-<model>.gguf` — the convention llama.cpp's own tooling writes. */
const PROJECTOR_PREFIX = /^mmproj[-_]/i;
/** `mtp-<model>.gguf` — draft heads, as shipped for the Gemma 4 MTP models. */
const DRAFT_PREFIX = /^mtp[-_]/i;

/** Quantisation tokens, stripped before two names are compared. */
const QUANT_TOKEN = /(iq[1-4]\w*|q[2-8][\w_]*|f16|bf16|fp16|f32)/gi;

/**
 * The model name implied by a `mmproj-…` / `mtp-…` file name.
 *
 * A trailing `-2` is a duplicate download (`mtp-gemma-4-E4B-it-Q4_0-2.gguf` beside `…-Q4_0.gguf`), which
 * still belongs to the same model — so it is stripped along with the extension.
 */
function hintFrom(fileName: string, prefix: RegExp): string | undefined {
  if (!prefix.test(fileName)) return undefined;
  return fileName
    .replace(prefix, '')
    .replace(/\.gguf$/i, '')
    .replace(/-\d+$/, '');
}

/** A file name reduced to what identifies the model: no quantisation, no separators. */
function normaliseName(name: string): string {
  return name
    .replace(/\.gguf$/i, '')
    .replace(QUANT_TOKEN, ' ')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * True when `hint` names the same model as `candidate`.
 *
 * Deliberately loose in one direction and strict in the other: a projector is named after the model it
 * belongs to (`mmproj-Qwythos-9B-v2-BF16`), while the weights carry their own quantisation
 * (`gemma-4-E4B-it-qat-UD-Q4_K_XL`). So both sides lose their quant tokens and then either may prefix the
 * other — but a one-word coincidence (`b`) must not pair them, hence the length guard.
 */
/**
 * True when `hint` names the same model as `candidate`.
 *
 * Deliberately loose in one direction and strict in the other: a projector is named after the model it
 * belongs to (`mmproj-Qwythos-9B-v2-BF16`), while the weights carry their own quantisation
 * (`gemma-4-E4B-it-qat-UD-Q4_K_XL`). So both sides lose their quant tokens and then either may prefix the
 * other — but a one-word coincidence (`a`) must not pair them, hence the length guard.
 */
export function matchesParent(hint: string, candidate: string): boolean {
  const a = normaliseName(hint);
  const b = normaliseName(candidate);
  if (a.length < 3 || b.length < 3) return false;
  return a === b || a.startsWith(b) || b.startsWith(a);
}

/** The verdict for one file. Total: every input lands on exactly one role. */
export function classifyGguf(facts: GgufFacts): GgufVerdict {
  const { fileName, architecture } = facts;
  const arch = architecture?.toLowerCase();

  // Projector first: `clip` is an architecture the engine knows and still cannot load on its own, and the
  // name is the fallback when the header is unreadable.
  const projectorHint = hintFrom(fileName, PROJECTOR_PREFIX);
  if (arch === 'clip' || projectorHint !== undefined) {
    return {
      role: 'projector',
      reason:
        'A multimodal projector (mmproj). It is loaded alongside a model, not instead of one — ' +
        'llama-server does that with --mmproj; node-llama-cpp has no projector support.',
      ...(projectorHint !== undefined ? { parentHint: projectorHint } : {}),
    };
  }

  // A draft head next: it *is* a language-model-shaped file, so it would otherwise read as chat.
  const draftHint = hintFrom(fileName, DRAFT_PREFIX);
  if ((arch !== undefined && /assistant$/.test(arch)) || draftHint !== undefined) {
    return {
      role: 'draft',
      reason:
        'A draft head (MTP): it predicts ahead of a main model and needs that model\u2019s context, ' +
        'which node-llama-cpp does not expose.',
      ...(draftHint !== undefined ? { parentHint: draftHint } : {}),
    };
  }

  if (arch && EMBEDDING_ARCHITECTURES.has(arch)) {
    return { role: 'embedding', reason: 'An embedding model: the vector index can use it, chat cannot.' };
  }

  if (arch && facts.hasLanguageModelKeys) {
    return { role: 'chat', reason: 'A language model.' };
  }

  if (facts.parsed === false) {
    return {
      role: 'unknown',
      reason: 'Its header could not be read — a partial download, or not a GGUF file at all.',
    };
  }

  return {
    role: 'unknown',
    reason: arch
      ? `Declares architecture \u201c${arch}\u201d but no context length or block count \u2014 not a llama.cpp ` +
        'language model. A diffusion model belongs to the image or video runtime, not here.'
      : 'No general.architecture in its header \u2014 not a llama.cpp language model ' +
        '(a diffusion or another tool\u2019s GGUF).',
  };
}
