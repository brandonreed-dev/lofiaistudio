import { run, type Result, type RunOptions } from 'axe-core';

/**
 * axe-core is the one way these tests check *rendered* accessibility.
 *
 * It complements `eslint-plugin-jsx-a11y`, which is static and cannot see
 * everything: the linter's `control-has-associated-label` rule does not flag
 * `<button><Icon /></button>`, so the icon-only buttons — the largest single
 * class of problem in this app — are invisible to it. axe's `button-name` rule
 * does catch them.
 *
 * Usage:
 *
 * ```ts
 * const { container } = render(<Thing />);
 * expect(describeViolations(await axeViolations(container))).toBe('');
 * ```
 *
 * The two-step form is deliberate: `expect(violations).toEqual([])` reports
 * "expected [Object] to equal []", whereas this prints the rule, the impact and
 * the offending selector for each violation.
 *
 * ## Portalled content
 *
 * **Pass `document.body`, not the render container, for anything that portals.**
 * Every Radix dialog renders through `Dialog.Portal` into `document.body`, so
 * `render(<SomeDialog />).container` is an almost-empty div. Running axe against
 * it reports *no violations* — a silently-passing assertion, which is worse than
 * none. Measured: `CreateRoomDialog` is `clean` when scoped to its container and
 * `button-name` when scoped to `document.body`.
 *
 * `document.body` is safe for non-portalled components too, so when in doubt use
 * it. Note that Testing Library's auto-cleanup only runs *between* tests, so
 * render one component per test or earlier DOM will be included in the scan.
 *
 * ## What this catches that the linter does not
 *
 * Measured against real components, axe's `button-name` and `label` rules found
 * unlabelled icon-only buttons and a placeholder-only textarea, neither of which
 * `eslint-plugin-jsx-a11y` reports. Conversely the linter catches clickable
 * `div`s with no key handler, which axe does not flag at all. Both are needed.
 *
 * ## jsdom has no CSS
 *
 * Nothing in these tests applies a stylesheet, so a class like `hidden` or
 * `sr-only` does **not** actually hide anything. axe will therefore report
 * elements that a browser would skip — a visually-hidden file input, for
 * instance. That is a test-environment artifact rather than a real violation,
 * but the cheapest resolution is usually to give the element a name anyway:
 * it is correct regardless, and it keeps the assertion honest instead of
 * suppressing the rule.
 */

/**
 * Rules that cannot produce a meaningful result under jsdom, which has no
 * layout, paint or cascade resolution:
 *
 * - `color-contrast` needs computed colours from a real render.
 * - `region` is a whole-page rule; these tests render one component.
 *
 * Anything else stays on, so adding an assertion is meaningful by default.
 */
const JSDOM_CANNOT_RUN: RunOptions['rules'] = {
  'color-contrast': { enabled: false },
  region: { enabled: false },
};

/** Runs axe against `container` and returns its violations (empty when clean). */
export async function axeViolations(container: Element, options: RunOptions = {}): Promise<Result[]> {
  const results = await run(container, {
    ...options,
    rules: { ...JSDOM_CANNOT_RUN, ...options.rules },
  });
  return results.violations;
}

/** Renders violations as a readable, diffable string; `''` when there are none. */
export function describeViolations(violations: Result[]): string {
  if (violations.length === 0) return '';
  return violations
    .map((violation) => {
      const nodes = violation.nodes.map((node) => `        ${node.target.join(' ')}`).join('\n');
      return `    ${violation.id} [${violation.impact ?? 'unknown'}] ${violation.help}\n${nodes}`;
    })
    .join('\n\n');
}
