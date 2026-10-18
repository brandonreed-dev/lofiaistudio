import { describe, expect, it } from 'vitest';
import { EXAMPLE_PROMPTS, model3dFilename } from './model3dPromptHelpers';

describe('EXAMPLE_PROMPTS', () => {
  it('offers four starter ideas with a title, a hint and a usable prompt', () => {
    expect(EXAMPLE_PROMPTS).toHaveLength(4);
    for (const example of EXAMPLE_PROMPTS) {
      expect(example.title.length).toBeGreaterThan(0);
      expect(example.detail.length).toBeGreaterThan(0);
      // The prompt is what the composer receives, so it must not be the title alone.
      expect(example.prompt.toLowerCase()).toContain(example.title.split(' ')[0].toLowerCase());
    }
  });
});

describe('model3dFilename', () => {
  it('slugs the prompt and uses the model id as the suffix', () => {
    expect(model3dFilename({ id: 'abcdef1234567890', prompt: 'A Stylized Vase!', params: { format: 'glb' } })).toBe(
      'a-stylized-vase-abcdef12.glb',
    );
  });

  it('follows the format the run actually produced', () => {
    expect(model3dFilename({ id: 'id0000000000', prompt: 'rock', params: { format: 'ply' } })).toBe(
      'rock-id000000.ply',
    );
  });

  it('falls back to glb when the params carry no format', () => {
    expect(model3dFilename({ id: 'id0000000000', prompt: '', params: {} })).toBe('model-id000000.glb');
    expect(model3dFilename({ id: 'id0000000000', prompt: '   ' })).toBe('model-id000000.glb');
  });

  it('keeps the name file-safe', () => {
    const name = model3dFilename({ id: 'x1234567890', prompt: 'Vase/with: bad\\chars*', params: { format: 'obj' } });
    expect(name).toBe('vase-with-bad-chars-x1234567.obj');
  });
});
