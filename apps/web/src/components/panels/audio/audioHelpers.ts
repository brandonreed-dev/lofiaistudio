import type { AudioDevice, AudioModel, ExecutionMode, ProviderId, TranscriptSegment } from '@lofiaistudio/shared';
import type { AudioResult, SynthesisResult, TranscriptionResult } from '@/stores/audioStore';

/**
 * Pure presentation rules for the audio panel.
 *
 * Everything here is a decision the components would otherwise repeat inline:
 * how a duration reads, how an old result is dated, whether a runtime pill may
 * claim a compute device, what a transcript's rows and its export are. Keeping
 * them here means the generator card, the history row and the export button
 * cannot drift from one another, and each rule is unit-tested without a render.
 */

// ============================================
// Formatting
// ============================================

/**
 * `m:ss` for a duration in seconds — the panel's one duration format.
 *
 * Rounds rather than truncates (a 4.6 s clip reads `0:05`, matching what the
 * audio element's own readout does), and guards non-finite input so a result
 * whose engine reported no duration shows `0:00` instead of `NaN:NaN`.
 */
export function formatAudioDuration(seconds: number | undefined): string {
  if (seconds === undefined || !Number.isFinite(seconds)) return '0:00';
  const total = Math.max(0, Math.round(seconds));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

/** `HH:MM:SS,mmm` — the SubRip timestamp format, for a `.srt` export. */
function srtTime(seconds: number): string {
  const total = Math.max(0, seconds);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = Math.floor(total % 60);
  const millis = Math.round((total - Math.floor(total)) * 1000);
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')},${String(millis).padStart(3, '0')}`;
}

/**
 * How a history row is dated: `Today`, `Yesterday`, the weekday within the last
 * week, then `M/D`.
 *
 * Computed from **local** calendar days, so a result recorded at 00:30 still
 * reads "Yesterday" at 00:10 the next morning instead of "0 hours ago", and a
 * DST boundary cannot shift the bucket (the comparison is between local
 * midnights, not elapsed milliseconds). `now` is injectable so the rule is
 * testable without freezing the clock.
 */
export function dayBucket(timestamp: Date, now: Date = new Date()): string {
  const startOfDay = (value: Date) => new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime();
  const days = Math.round((startOfDay(now) - startOfDay(timestamp)) / 86_400_000);

  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days < 7) return timestamp.toLocaleDateString(undefined, { weekday: 'short' });
  return `${timestamp.getMonth() + 1}/${timestamp.getDate()}`;
}

/** Human label for the ONNX compute device (`AudioParams.device`). */
export function deviceLabel(device: AudioDevice | undefined): string {
  switch (device) {
    case 'gpu':
      return 'GPU';
    case 'auto':
      return 'Auto';
    case 'webgpu':
      return 'WebGPU';
    case 'dml':
      return 'DirectML';
    case 'cuda':
      return 'CUDA';
    case 'coreml':
      return 'CoreML';
    default:
      return 'CPU';
  }
}

/**
 * The header pill's text.
 *
 * The compute device is shown **only for the runtime that reads it**: the
 * built-in transformers.js engine runs ONNX sessions locally, so its device is
 * real information, while every other runtime ignores `params.device` entirely.
 * Printing "CPU" beside a Qwen3 model would advertise a setting that is not in
 * play, which is worse than saying nothing.
 */
export function runtimePillLabel(
  modelName: string | null,
  device: AudioDevice | undefined,
  runtime: string | null,
): string {
  if (!modelName) return 'No model selected';
  return runtime === 'transformers' ? `${modelName} · ${deviceLabel(device)}` : modelName;
}

/**
 * The run row's mode caption.
 *
 * `local` is the studio's whole premise, so it says so; a cloud execution mode
 * must not keep claiming nothing leaves the machine.
 */
export function runModeCopy(executionMode: ExecutionMode): string {
  return executionMode === 'local'
    ? 'Mode: local · nothing leaves this machine'
    : 'Mode: cloud · audio is sent to the selected provider';
}

// ============================================
// Prompt samples
// ============================================

/**
 * Starter texts for the text-to-speech box. Deliberately about *this* app, so a
 * first-time user hears something recognisable rather than lorem ipsum.
 */
export const SAMPLE_PROMPTS: { label: string; text: string }[] = [
  {
    label: 'Sample: welcome',
    text: 'Welcome to LoFi AI Studio. Everything you hear was generated on this machine.',
  },
  {
    label: 'Sample: status update',
    text: 'Heads up: your Runtime Health Check workflow finished successfully with no issues.',
  },
];

// ============================================
// Result presentation
// ============================================

/**
 * A result's title: the source file for a transcription, the spoken text for a
 * synthesis.
 *
 * A synthesis has no name of its own — the text *is* what was produced — so the
 * card and the history row both title it with the text and truncate visually,
 * rather than inventing a label like "Generated audio 3".
 */
export function resultTitle(result: AudioResult): string {
  return result.type === 'transcription' ? result.data.audioFileName : result.data.text;
}

/**
 * A result's second line in the history list.
 *
 * A transcription shows what was said; a synthesis shows how it was made
 * (`model · 1.2×`), because repeating the title's text on the next line would
 * say nothing new.
 */
export function resultSubtitle(result: AudioResult): string {
  return result.type === 'transcription' ? result.data.text : resultMeta(result);
}

/**
 * `model · duration` (speech) or `model · speed×` (spoken).
 *
 * Falls back through what is actually recorded: a result captured before the
 * model was stored shows its voice, then a neutral placeholder — never a
 * guessed model name.
 */
export function resultMeta(result: AudioResult): string {
  if (result.type === 'transcription') {
    const model = result.data.modelName ?? 'model unknown';
    return `${model} · ${formatAudioDuration(result.data.duration)}`;
  }
  const { modelName, voice, speed } = result.data;
  const label = modelName ?? voice ?? 'model unknown';
  return speed === undefined ? label : `${label} · ${speed.toFixed(1)}×`;
}

// ============================================
// Providers
// ============================================

/**
 * Providers offered for one direction.
 *
 * Every runtime that already has a model of this kind, **plus** the built-in
 * transformers.js engine, which is compiled into the app and downloads its ONNX
 * models on demand — without it a fresh install could never select the built-in
 * engine (it has no model yet, so it would not appear).
 */
export function audioProviderOptions(models: AudioModel[]): ProviderId[] {
  return Array.from(new Set<string>([...models.map((model) => model.runtime), 'transformers'])) as ProviderId[];
}

// ============================================
// Transcripts
// ============================================

export interface TranscriptLine {
  /** `m:ss` offset, or `null` when the engine reported no timing for this row. */
  at: string | null;
  text: string;
}

/**
 * A transcript as display rows.
 *
 * When the engine reported segments the rows are timestamped; otherwise the text
 * is split on blank lines so a multi-paragraph transcript still reads as
 * paragraphs, with `at: null` and no timestamp shown. One code path either way —
 * the card never asks which engine ran.
 */
export function transcriptLines(result: TranscriptionResult): TranscriptLine[] {
  const segments = result.segments ?? [];
  if (segments.length > 0) {
    return segments.map((segment) => ({ at: formatAudioDuration(segment.start), text: segment.text }));
  }
  const paragraphs = result.text
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean);
  return (paragraphs.length > 0 ? paragraphs : [result.text]).map((text) => ({ at: null, text }));
}

export interface TranscriptExport {
  filename: string;
  content: string;
  /** The button's label — `SRT` once timing exists, `TXT` until then. */
  label: string;
}

/** `transcript-3f2a1b`-style base name, from the source file when there is one. */
function exportBaseName(result: TranscriptionResult): string {
  const withoutExtension = result.audioFileName.replace(/\.[^./\\]+$/, '');
  return withoutExtension || `transcript-${result.id.slice(0, 8)}`;
}

/** Segments as a SubRip document. */
function toSrt(segments: TranscriptSegment[]): string {
  return segments
    .map((segment, index) => `${index + 1}\n${srtTime(segment.start)} --> ${srtTime(segment.end)}\n${segment.text}`)
    .join('\n\n')
    .concat('\n');
}

/**
 * The transcript's downloadable form, and what to call the button.
 *
 * The label travels with the content so the two cannot disagree: a `.srt` is
 * only offered when there are real timestamps to put in it, and the button
 * becomes "SRT" on its own the day an engine starts reporting segments.
 */
export function transcriptExport(result: TranscriptionResult): TranscriptExport {
  const segments = result.segments ?? [];
  if (segments.length > 0) {
    return { filename: `${exportBaseName(result)}.srt`, content: toSrt(segments), label: 'SRT' };
  }
  return { filename: `${exportBaseName(result)}.txt`, content: result.text, label: 'TXT' };
}

/** A synthesis's downloadable filename. */
export function synthesisFilename(result: SynthesisResult): string {
  return `speech-${result.id.slice(0, 8)}.wav`;
}
