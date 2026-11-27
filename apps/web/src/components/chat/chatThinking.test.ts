import { describe, expect, it } from 'vitest';
import { splitThinking } from './chatThinking';

describe('splitThinking', () => {
  it('separates a closed thinking block from the answer', () => {
    expect(splitThinking('<think>\nweigh the options\n</think>\nGo with blue.')).toEqual({
      thinking: 'weigh the options',
      answer: 'Go with blue.',
      open: false,
    });
  });

  it('keeps an unclosed block open for the stream', () => {
    expect(splitThinking('<think>still deciding')).toEqual({
      thinking: 'still deciding',
      answer: '',
      open: true,
    });
  });

  it('joins several blocks and leaves the answer untouched', () => {
    expect(splitThinking('<think>one</think>first <think>two</think>second')).toEqual({
      thinking: 'one\ntwo',
      answer: 'first second',
      open: false,
    });
  });

  it('returns the whole text as the answer when there is no thinking', () => {
    expect(splitThinking('plain reply')).toEqual({ thinking: '', answer: 'plain reply', open: false });
  });
});
