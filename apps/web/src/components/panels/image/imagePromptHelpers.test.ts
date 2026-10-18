import { describe, expect, it } from 'vitest';
import {
  applyStyle,
  EXAMPLE_PROMPTS,
  imageFilename,
  normalizeEnhancedPrompt,
  STYLE_PRESETS,
} from './imagePromptHelpers';

describe('example prompts', () => {
  it('every example carries a title, a detail and a usable prompt', () => {
    expect(EXAMPLE_PROMPTS.length).toBeGreaterThan(0);
    for (const example of EXAMPLE_PROMPTS) {
      expect(example.title.length).toBeGreaterThan(0);
      expect(example.detail.length).toBeGreaterThan(0);
      expect(example.prompt.length).toBeGreaterThan(example.title.length);
    }
  });

  it('offers at least one style chip', () => {
    expect(STYLE_PRESETS.length).toBeGreaterThan(0);
  });
});

describe('applyStyle', () => {
  it('appends the style in lower case', () => {
    expect(applyStyle('a red fox', 'Cinematic')).toBe('a red fox, cinematic');
  });

  it('does not duplicate a style that is already there', () => {
    const once = applyStyle('a red fox', 'Cinematic');
    expect(applyStyle(once, 'Cinematic')).toBe(once);
  });

  it('trims a trailing comma or space before appending', () => {
    expect(applyStyle('a red fox,  ', 'Anime')).toBe('a red fox, anime');
  });

  it('starts the prompt when it is empty', () => {
    expect(applyStyle('', 'Photoreal')).toBe('photoreal');
  });
});

describe('imageFilename', () => {
  it('slugs the prompt and suffixes the image id', () => {
    expect(imageFilename({ id: 'abcdef1234567890', prompt: 'A Red Fox, In Armor!' })).toBe(
      'a-red-fox-in-armor-abcdef12.png',
    );
  });

  it('falls back to "image" for a prompt with nothing usable', () => {
    expect(imageFilename({ id: 'zzzzzzzz', prompt: '!!!' })).toBe('image-zzzzzzzz.png');
  });
});

describe('normalizeEnhancedPrompt', () => {
  it('drops a "Here is your prompt:" lead-in', () => {
    expect(normalizeEnhancedPrompt("Here's your prompt: a red fox in snow")).toBe('a red fox in snow');
  });

  it('unwraps quotes and backticks', () => {
    expect(normalizeEnhancedPrompt('"a red fox"')).toBe('a red fox');
    expect(normalizeEnhancedPrompt('`a red fox`')).toBe('a red fox');
  });

  it('keeps only the first paragraph', () => {
    expect(normalizeEnhancedPrompt('a red fox\n\nLet me know if you want changes.')).toBe('a red fox');
  });

  it('collapses whitespace and a trailing comma', () => {
    expect(normalizeEnhancedPrompt('a   red\nfox,  ')).toBe('a red fox');
  });

  it('leaves a clean prompt untouched', () => {
    expect(normalizeEnhancedPrompt('a red fox, soft light')).toBe('a red fox, soft light');
  });
});
