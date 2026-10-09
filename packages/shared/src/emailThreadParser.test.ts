import { describe, expect, it } from 'vitest';
import { parseEmailThread } from './emailThreadParser.js';

/**
 * Characterization tests for the email thread parser.
 *
 * The parser was byte-identical in `apps/server/src/services/email/` and
 * `apps/web/src/lib/` and had **no** test coverage, so its behaviour is pinned
 * here before it is relied on from both sides of the app.
 *
 * Note (pre-existing behaviour, deliberately not changed here): `splitByAttribution`
 * computes a `meta` string for each attribution range (`cleanAttributionMeta` /
 * `extractOutlookMeta`) but the turns it emits hardcode `meta: null`, so
 * `EmailThreadTurn.meta` is always null in practice. Fixing that would change
 * what the inbox renders, so it is out of scope for a consolidation step.
 */
describe('parseEmailThread', () => {
  it('returns a single empty turn for an empty body', () => {
    for (const body of [undefined, null, '', '   \n  ']) {
      expect(parseEmailThread(body)).toEqual([{ level: 0, bodyHtml: '', bodyText: '', meta: null }]);
    }
  });

  it('returns a single level-0 turn when there is nothing to split on', () => {
    const turns = parseEmailThread('Just a plain reply with no quoted history.');

    expect(turns).toHaveLength(1);
    expect(turns[0].level).toBe(0);
    expect(turns[0].bodyText).toBe('Just a plain reply with no quoted history.');
    expect(turns[0].meta).toBeNull();
  });

  it('splits on an "On … wrote:" attribution line and increments the level', () => {
    const body = [
      'Sounds good, let us ship it.',
      '',
      'On Mon, Jun 5, 2024 at 10:30 AM John Doe <john@example.com> wrote:',
      '> Earlier question?',
    ].join('\n');

    const turns = parseEmailThread(body);

    expect(turns.map((turn) => turn.level)).toEqual([0, 1]);
    expect(turns[0].bodyText).toBe('Sounds good, let us ship it.');
    expect(turns[1].bodyText).toBe('> Earlier question?');
    // See the file header: the computed attribution meta is discarded today.
    expect(turns.map((turn) => turn.meta)).toEqual([null, null]);
  });

  it('splits on an "Original Message" separator', () => {
    const body = ['My reply.', '', '-----Original Message-----', 'From: someone', 'Old body'].join('\n');

    const turns = parseEmailThread(body);

    expect(turns.length).toBeGreaterThanOrEqual(2);
    expect(turns[0].bodyText).toBe('My reply.');
    expect(turns[1].bodyText).toContain('Old body');
  });

  it('strips HTML tags into bodyText for an HTML body', () => {
    const turns = parseEmailThread('<p>Hello <b>there</b></p><p>Second line</p>', true);

    expect(turns).toHaveLength(1);
    expect(turns[0].bodyText).toContain('Hello');
    expect(turns[0].bodyText).toContain('there');
    expect(turns[0].bodyText).not.toContain('<');
    // The raw HTML is preserved for rendering.
    expect(turns[0].bodyHtml).toContain('<b>there</b>');
  });

  it('converts newlines to <br> for a plain-text body', () => {
    const turns = parseEmailThread('line one\nline two');

    expect(turns[0].bodyHtml).toBe('line one<br>line two');
    expect(turns[0].bodyText).toBe('line one\nline two');
  });
});
