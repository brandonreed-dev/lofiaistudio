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
export function resolveTemplate(template: string, context: Record<string, unknown>): string {
  return template.replace(/\{\{([^}]+)\}\}/g, (match, path: string) => {
    const parts = path.trim().split('.');
    let value: unknown = context;
    for (const part of parts) {
      if (value && typeof value === 'object') {
        value = (value as Record<string, unknown>)[part];
      } else {
        return match;
      }
    }
    return value != null ? String(value) : match;
  });
}
