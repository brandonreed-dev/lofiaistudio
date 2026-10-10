import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { X } from 'lucide-react';
import { axeViolations, describeViolations } from './axe';

/* eslint-disable jsx-a11y/label-has-associated-control, jsx-a11y/alt-text --
   This file renders deliberately inaccessible markup to prove the axe helper
   detects it. The violations are the point of the file. */

/**
 * These tests exist to prove the helper *can* fail.
 *
 * An accessibility assertion that silently returns "no violations" — because
 * axe never ran, or because the rule was accidentally disabled — is worse than
 * having no assertion at all. Each case below pins one rule to a real DOM shape.
 *
 * Note the division of labour with `eslint-plugin-jsx-a11y`, which these cases
 * also document: the linter owns *static* shapes (a label that is not
 * associated, a clickable div with no key handler) and axe owns what needs a
 * rendered tree (a button whose only child is an icon, an image with no alt).
 * Neither tool subsumes the other.
 */
describe('axe helper', () => {
  it('passes a properly labelled control', async () => {
    const { container } = render(
      <button type="button" aria-label="Close">
        <X size={16} />
      </button>,
    );

    expect(describeViolations(await axeViolations(container))).toBe('');
  });

  it('catches an icon-only button with no accessible name', async () => {
    // This is the shape `eslint-plugin-jsx-a11y` misses — its
    // `control-has-associated-label` rule reports nothing here — and the reason
    // the runtime half of the a11y tooling exists.
    const { container } = render(
      <button type="button">
        <X size={16} />
      </button>,
    );

    const reported = describeViolations(await axeViolations(container));

    expect(reported).toContain('button-name');
    expect(reported).toContain('button');
  });

  it('catches a label that is not associated with its control', async () => {
    const { container } = render(
      <div>
        <label>Room name</label>
        <input type="text" />
      </div>,
    );

    expect(describeViolations(await axeViolations(container))).toContain('label');
  });

  it('passes once the label is associated', async () => {
    const { container } = render(
      <div>
        <label htmlFor="room-name">Room name</label>
        <input id="room-name" type="text" />
      </div>,
    );

    expect(describeViolations(await axeViolations(container))).toBe('');
  });

  it('catches an image with no alternative text', async () => {
    // Static analysis catches this too (`jsx-a11y/alt-text`); it is here to pin
    // a second, independent axe rule so a broken `run()` cannot look clean.
    const { container } = render(<img src="avatar.png" />);

    expect(describeViolations(await axeViolations(container))).toContain('image-alt');
  });

  it('formats every violation with its rule, impact and selector', async () => {
    const { container } = render(
      <button type="button">
        <X size={16} />
      </button>,
    );

    const reported = describeViolations(await axeViolations(container));

    expect(reported).toContain('[critical]');
    expect(reported).toContain('button-name');
    expect(reported.split('\n').length).toBeGreaterThan(1);
  });
});
