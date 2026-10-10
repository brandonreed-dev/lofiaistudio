import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { axeViolations, describeViolations } from '@/test/axe';
import { Field } from './field';
import { Input, Select, Textarea } from './input';

/* eslint-disable jsx-a11y/label-has-associated-control --
   One case renders the bare, unassociated markup on purpose, to show the
   primitive's axe result differs from it. */

describe('Input / Textarea / Select', () => {
  it('gives an input inside a Field an accessible name', () => {
    render(
      <Field label="Room name">
        <Input defaultValue="" />
      </Field>,
    );

    // The point of the primitive: `getByLabelText` only resolves when the
    // label's `htmlFor` and the control's `id` actually match.
    expect(screen.getByLabelText('Room name')).toBeTruthy();
  });

  it('gives a textarea and a select inside a Field an accessible name', () => {
    render(
      <>
        <Field label="Description">
          <Textarea defaultValue="" />
        </Field>
        <Field label="Provider">
          <Select defaultValue="">
            <option value="">None</option>
          </Select>
        </Field>
      </>,
    );

    expect(screen.getByLabelText('Description')).toBeTruthy();
    expect(screen.getByLabelText('Provider')).toBeTruthy();
  });

  it('passes an axe check that the bare markup fails', async () => {
    const { unmount } = render(
      <div>
        <label>Bare</label>
        <input type="text" />
      </div>,
    );
    expect(describeViolations(await axeViolations(document.body))).toContain('label');
    unmount();

    render(
      <Field label="Associated">
        <Input defaultValue="" />
      </Field>,
    );
    expect(describeViolations(await axeViolations(document.body))).toBe('');
  });

  it('honours an explicit id and a matching Field htmlFor', () => {
    render(
      <Field label="Endpoint" htmlFor="endpoint-url">
        <Input id="endpoint-url" defaultValue="" />
      </Field>,
    );

    expect(screen.getByLabelText('Endpoint').id).toBe('endpoint-url');
  });

  it('lets the Field own the id, so the label is never orphaned', () => {
    render(
      <Field label="Host">
        <Input id="explicit-host" defaultValue="" />
      </Field>,
    );

    // A control's own id would leave the label pointing at the Field's
    // generated id instead — an orphaned label is worse than an ignored prop.
    // Pass `htmlFor` to the Field as well when a specific id is needed.
    const input = screen.getByLabelText('Host');

    expect(input.id).not.toBe('explicit-host');
    expect(input.id).not.toBe('');
  });

  it('leaves a control outside a Field without an id', () => {
    render(<Input placeholder="loose" />);

    expect(screen.getByPlaceholderText('loose').id).toBe('');
  });

  it('renders the focus treatment instead of a bare outline-none', () => {
    render(<Input placeholder="styled" />);

    const className = screen.getByPlaceholderText('styled').className;

    expect(className).toContain('focus-visible:ring-2');
    expect(className).toContain('focus-visible:ring-ring');
    expect(className).not.toMatch(/(^|\s)outline-none(\s|$)/);
  });

  it('lets a caller override the base width without duplicating classes', () => {
    render(<Input placeholder="sized" className="w-[180px]" />);

    const className = screen.getByPlaceholderText('sized').className;

    // tailwind-merge drops the base `w-full` rather than leaving both.
    expect(className).toContain('w-[180px]');
    expect(className).not.toContain('w-full');
  });

  it('forwards arbitrary input props', () => {
    render(<Input type="number" min={1} max={9} defaultValue={5} placeholder="num" />);

    const input = screen.getByPlaceholderText('num') as HTMLInputElement;
    expect(input.type).toBe('number');
    expect(input.min).toBe('1');
    expect(input.max).toBe('9');
  });
});
