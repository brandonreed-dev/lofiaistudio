import { describe, expect, it } from 'vitest';
import { extractChoices } from './chatChoices';

describe('extractChoices', () => {
  it('pulls a choices block out of the reply and leaves the prose', () => {
    const parsed = extractChoices(
      ['Which direction should I take?', '```choices', 'A warm palette', 'A cool palette', '```'].join('\n'),
    );

    expect(parsed.choices).toEqual(['A warm palette', 'A cool palette']);
    expect(parsed.content).toBe('Which direction should I take?');
  });

  it('accepts list markers, trims them, and caps the card at five options', () => {
    const parsed = extractChoices(
      ['```choices', '- one', '* two', '3. three', '4) four', 'five', 'six', '```'].join('\n'),
    );

    expect(parsed.choices).toEqual(['one', 'two', 'three', 'four', 'five']);
  });

  it('leaves an ordinary reply untouched', () => {
    const content = 'Here is a normal answer with `inline` code.';
    expect(extractChoices(content)).toEqual({ choices: [], content });
  });
});
