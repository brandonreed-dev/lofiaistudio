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

  it('splits an HTML reply on its blockquote, keeping the raw HTML per turn', () => {
    // Outlook and most web clients quote with <blockquote> rather than a `>` prefix, which is
    // why the HTML path needs its own splitter.
    const body = '<p>My answer</p><blockquote><p>The original question</p></blockquote>';

    const turns = parseEmailThread(body, true);

    expect(turns).toHaveLength(2);
    expect(turns[0]).toMatchObject({ level: 0, meta: null });
    expect(turns[0].bodyText).toBe('My answer');
    expect(turns[1]).toMatchObject({ level: 1, meta: 'Quote level 1' });
    expect(turns[1].bodyHtml).toContain('The original question');
  });

  it('splits a plain-text reply on its quote prefixes', () => {
    // No `On … wrote:` line — some clients only prefix the history.
    const body = ['My answer.', '> Their question.', '>> An older question.'].join('\n');

    const turns = parseEmailThread(body);

    expect(turns.map((turn) => turn.level)).toEqual([0, 1, 2]);
    expect(turns[0].bodyText).toBe('My answer.');
    expect(turns[1].bodyText).toBe('Their question.');
    expect(turns[1].meta).toBe('Quote level 1');
    expect(turns[2].bodyText).toBe('An older question.');

    // Known limitation, pinned rather than silently accepted: the prefix regex counts only
    // adjacent markers, so a space-separated `> >` reads as one level and keeps the inner
    // marker in the text. Nested quotes from clients that insert that space are therefore one
    // level deep here.
    expect(parseEmailThread(['A.', '> > B.'].join('\n')).map((turn) => turn.level)).toEqual([0, 1]);
  });

  it('splits an Outlook From/Sent header block', () => {
    const body = [
      'My answer.',
      '',
      'From: John Doe <john@example.com>',
      'Sent: Monday, June 5, 2024 10:30 AM',
      'To: me@example.com',
      'Subject: Re: hello',
      '',
      'The original question.',
    ].join('\n');

    const turns = parseEmailThread(body);

    expect(turns.length).toBeGreaterThanOrEqual(2);
    expect(turns[0].bodyText).toBe('My answer.');
    expect(turns[turns.length - 1]?.bodyText).toContain('The original question.');
  });

  it('reads an attribution with an address and a date without throwing', () => {
    // `cleanAttributionMeta` computes a "Name · date" string for this shape and the turn then
    // discards it (see the file header). The value is unobservable today, so this pins that the
    // path runs and still yields the same two turns.
    const body = ['Approved.', '', 'On Mon, Jun 5, 2024 at 10:30 AM Jo <jo@x.com> wrote:', 'Old'].join('\n');

    expect(parseEmailThread(body).map((turn) => turn.level)).toEqual([0, 1]);
  });

  it('reads a short attribution without inventing a meta', () => {
    // Under ten characters, `cleanAttributionMeta` answers null; the turn still splits.
    expect(parseEmailThread(['Ok.', '', 'On X wrote:', 'Old'].join('\n')).map((turn) => turn.level)).toEqual([0, 1]);
  });
});

/**
 * Deliberately not covered, and why (recorded so the pin is a decision, not a gap):
 *
 * - `extractOutlookMeta`'s `if (from)` and `if (sent)` branches. The only caller is
 *   `splitByAttribution`, which runs it on text matched by `OUTLOOK_HDR_RE` — and that pattern
 *   requires **both** a `From:` and a `Sent:` line, so neither branch can be reached from the
 *   parser. `if (from && sent)` and the final `'Original message'` default are the reachable pair.
 * - `EmailThreadTurn.meta` for an attribution turn: the computed value is discarded, so the
 *   string `cleanAttributionMeta` returns is unobservable (see this file's header).
 */
