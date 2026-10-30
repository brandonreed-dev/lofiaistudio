/**
 * `{{path}}` interpolation over a run context.
 *
 * One implementation, two readers: `output.toast` has always resolved `{{nodeId.field}}` against the
 * workflow run's context, and the model nodes now do the same with their prompt — which is what makes
 * a chained workflow possible at all (`summarise`, then `translate the text in {{summary.text}}`).
 *
 * Three rules, all of them the toast's existing behaviour rather than new invention:
 *
 * 1. **An unresolved path leaves the placeholder alone.** A prompt that says `{{nope.field}}` reaches
 *    the model with those characters visible, which is a bug a reader can see and fix — silently
 *    substituting an empty string would produce a plausible prompt that means something else.
 * 2. **`null` and `undefined` count as unresolved**, for the same reason.
 * 3. **Anything else is stringified**, so `{{first.tokens}}` works as well as `{{first.text}}`.
 *
 * A path is dot-separated and walks plain objects only: a template is a reference, not an expression
 * language, and there is no indexing, no functions and no arithmetic.
 */
/**
 * The value at a dotted path, or `undefined` when the path does not resolve.
 *
 * The lookup `resolveTemplate` performs, exposed because a caller sometimes must **not** stringify: a
 * `logic.loop` whose iterable is `{{items}}` needs the array itself, and `String([1,2])` is `"1,2"` —
 * a lossy round-trip that silently turns two items into one.
 */
export function lookupTemplatePath(context: Record<string, unknown>, path: string): unknown {
  const parts = path.trim().split('.');
  let value: unknown = context;
  for (const part of parts) {
    if (value && typeof value === 'object') {
      value = (value as Record<string, unknown>)[part];
    } else {
      return undefined;
    }
  }
  return value;
}

export function resolveTemplate(template: string, context: Record<string, unknown>): string {
  return template.replace(/\{\{([^}]+)\}\}/g, (match, path: string) => {
    const value = lookupTemplatePath(context, path);
    return value != null ? String(value) : match;
  });
}

/**
 * `resolveTemplate` through a whole config value: strings are rendered, arrays and plain objects are
 * walked, and everything else (numbers, booleans, `null`) is returned untouched.
 *
 * For the node configs that are objects rather than a single string — a `skill` node's `input`, an
 * `utility.http` node's `headers` and `body` — where the interesting value is one level down. It uses
 * the same three rules as `resolveTemplate`, so `{"note": "{{n1.text}}"}` behaves exactly like a
 * prompt that says the same thing.
 *
 * A cycle would recurse for ever, which is why this is documented as being for config values: node
 * config arrives from JSON, which cannot contain one.
 */
export function resolveTemplateDeep<T>(value: T, context: Record<string, unknown>): T {
  const walk = (input: unknown): unknown => {
    if (typeof input === 'string') return resolveTemplate(input, context);
    if (Array.isArray(input)) return input.map(walk);
    if (input && typeof input === 'object') {
      return Object.fromEntries(
        Object.entries(input as Record<string, unknown>).map(([key, entry]) => [key, walk(entry)]),
      );
    }
    return input;
  };
  return walk(value) as T;
}
