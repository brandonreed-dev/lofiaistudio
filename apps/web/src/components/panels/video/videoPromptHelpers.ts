/**
 * Pure prompt helpers for the video panel: the empty state's starter ideas, the
 * motion chips, and the filename Download and Save-to-Storage agree on.
 */

export interface PromptExample {
  title: string;
  /** The one-line hint under the title. */
  detail: string;
  /** What clicking the card puts in the prompt box. */
  prompt: string;
}

/**
 * Starter ideas for the empty state. These are examples, not data: nothing here
 * claims a clip was generated, saved or seen before.
 */
export const EXAMPLE_PROMPTS: readonly PromptExample[] = [
  {
    title: 'A paper boat drifting down a rainy street',
    detail: 'Neon reflections, handheld, cinematic',
    prompt: 'A paper boat drifting down a rainy street, neon reflections, handheld, cinematic',
  },
  {
    title: 'Timelapse of clouds over mountains',
    detail: 'Golden hour, wide angle, smooth motion',
    prompt: 'Timelapse of clouds over mountains, golden hour, wide angle, smooth motion',
  },
  {
    title: 'A fox walking through snowy woods',
    detail: 'Soft light, shallow depth of field',
    prompt: 'A fox walking through snowy woods, soft light, shallow depth of field',
  },
  {
    title: 'Retro computer booting up in a dark room',
    detail: 'CRT glow, slow zoom in',
    prompt: 'Retro computer booting up in a dark room, CRT glow, slow zoom in',
  },
];

/** The camera-motion chips that append to the prompt. */
export const MOTION_PRESETS: readonly string[] = ['Pan left', 'Zoom in', 'Orbit', 'Static camera', 'Slow motion'];

/**
 * Appends a camera motion to the prompt once. A motion already present as a
 * comma-separated part is a no-op, so tapping the same chip twice cannot pile up
 * `, orbit, orbit`.
 */
export function applyMotion(prompt: string, motion: string): string {
  const base = prompt.replace(/[\s,]+$/, '');
  const token = motion.toLowerCase();
  if (
    base
      .toLowerCase()
      .split(',')
      .some((part) => part.trim() === token)
  )
    return base;
  return base ? `${base}, ${token}` : token;
}

/**
 * A file-safe name for a clip, shared by Download and Save to Storage so the two
 * never disagree about what the file is called.
 */
export function videoFilename(video: { id: string; prompt: string }): string {
  const slug = video.prompt
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return `${slug || 'video'}-${video.id.slice(0, 8)}.mp4`;
}
