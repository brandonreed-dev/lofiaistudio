import type { Model3DGenerationParams } from '@lofiaistudio/shared';

/**
 * Pure prompt helpers for the 3D panel: the empty state's starter ideas and the
 * filename Download and Save-to-Storage agree on.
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
 * claims a model was generated, saved or seen before. Each one describes a shape
 * and a material rather than naming a runtime feature, because the flow
 * (text-to-3D vs image-to-3D) is decided by whether a reference image is
 * attached, not by the prompt.
 */
export const EXAMPLE_PROMPTS: readonly PromptExample[] = [
  {
    title: 'A stylized ceramic vase with blue glaze',
    detail: 'Rounded body, glossy glaze, studio lighting',
    prompt: 'A stylized ceramic vase with a blue glaze, rounded body, glossy finish, studio lighting',
  },
  {
    title: 'A low-poly boulder with a mossy top',
    detail: 'Faceted rock, moss patch, soft shadow',
    prompt: 'A low-poly boulder with a mossy top, faceted rock, soft shadow',
  },
  {
    title: 'A cute round robot mascot',
    detail: 'Chunky limbs, matte plastic, friendly',
    prompt: 'A cute round robot mascot, chunky limbs, matte plastic body, friendly expression',
  },
  {
    title: 'A twisted metal knot sculpture',
    detail: 'Polished steel, smooth curves, reflective',
    prompt: 'A twisted metal knot sculpture, polished steel, smooth curves, reflective surface',
  },
];

/**
 * A file-safe name for a mesh, shared by Download and Save to Storage so the two
 * never disagree about what the file is called. The extension follows the format
 * the run actually produced, so a `.ply` download is not mislabelled `.glb`.
 */
export function model3dFilename(model: { id: string; prompt: string; params?: Model3DGenerationParams }): string {
  const slug = model.prompt
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  const extension = (model.params?.format ?? 'glb').toLowerCase();
  return `${slug || 'model'}-${model.id.slice(0, 8)}.${extension}`;
}
