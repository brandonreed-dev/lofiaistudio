/**
 * Pure prompt helpers for the image panel: the empty state's starter ideas, the
 * style chips, the filename Download and Save-to-Storage agree on, and the
 * normalisation the ✦ Enhance reply goes through before it replaces the prompt.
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
 * claims an image was generated, saved or seen before.
 */
export const EXAMPLE_PROMPTS: readonly PromptExample[] = [
  {
    title: 'Cozy cabin in a snowy forest',
    detail: 'Warm lights, soft film grain, golden hour',
    prompt: 'Cozy cabin in a snowy forest, warm lights, soft film grain, golden hour',
  },
  {
    title: 'Retro-futuristic city skyline',
    detail: 'Neon, rain, ultra-wide cinematic',
    prompt: 'Retro-futuristic city skyline, neon, rain, ultra-wide cinematic',
  },
  {
    title: 'Portrait of a fox in armor',
    detail: 'Detailed, painterly, dramatic lighting',
    prompt: 'Portrait of a fox in armor, detailed, painterly, dramatic lighting',
  },
  {
    title: 'Isometric home lab',
    detail: 'Soft shadows, pastel, 3D render',
    prompt: 'Isometric home lab, soft shadows, pastel, 3D render',
  },
];

/** The style chips that append to the prompt. */
export const STYLE_PRESETS: readonly string[] = [
  'Photoreal',
  'Cinematic',
  'Anime',
  'Watercolor',
  '3D render',
  'Pixel art',
];

/**
 * Appends a style to the prompt once. A style already present as a comma-
 * separated part is a no-op, so tapping the same chip twice cannot pile up
 * `, cinematic, cinematic`.
 */
export function applyStyle(prompt: string, style: string): string {
  const base = prompt.replace(/[\s,]+$/, '');
  const token = style.toLowerCase();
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
 * A file-safe name for an image, shared by Download and Save to Storage so the
 * two never disagree about what the file is called.
 */
export function imageFilename(image: { id: string; prompt: string }): string {
  const slug = image.prompt
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return `${slug || 'image'}-${image.id.slice(0, 8)}.png`;
}

const LEAD_IN = /^\s*(?:here(?:'s| is)[^:\n]*|enhanced prompt|prompt)\s*[:\-–]\s*/i;
const QUOTES = /^[`"'\u2018\u2019\u201c\u201d]+|[`"'\u2018\u2019\u201c\u201d]+$/g;

/**
 * Cleans up a text-model reply so it can replace the prompt box verbatim: drops
 * a "Here is your prompt:" style lead-in, unwraps surrounding quotes or
 * backticks, keeps only the first paragraph and collapses the whitespace.
 */
export function normalizeEnhancedPrompt(text: string): string {
  let value = text.trim();
  for (let pass = 0; pass < 2 && LEAD_IN.test(value); pass += 1) {
    value = value.replace(LEAD_IN, '');
  }
  value = value.replace(QUOTES, '');
  const [firstParagraph = ''] = value.split(/\n\s*\n/);
  return firstParagraph
    .replace(/\s+/g, ' ')
    .replace(/[\s,]+$/, '')
    .trim();
}
