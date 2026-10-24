import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';
import jsxA11y from 'eslint-plugin-jsx-a11y';
import prettier from 'eslint-config-prettier';

/**
 * jsx-a11y rules for the flat config, derived from the plugin's own
 * `recommended` preset so the option objects stay in sync with it.
 *
 * Two deliberate changes:
 *  - every enabled rule is downgraded to `warn`, because the measured backlog
 *    when this landed was 159 jsx-a11y violations (221 warnings in total, the
 *    other 62 being pre-existing `no-unused-vars`/`exhaustive-deps`) and CI
 *    lint is blocking;
 *  - `control-has-associated-label` is switched *on*. The preset leaves it off
 *    (it is noisy), but it is the class this track exists for: controls with no
 *    accessible name. Its `ignoreElements`/`ignoreRoles` options are preserved,
 *    so it reports unlabelled *controls* rather than re-reporting every plain
 *    input. Note it only found 6 — it does **not** catch
 *    `<button><Icon /></button>`, which is the bulk of the problem. That is why
 *    the runtime half in `apps/web/src/test/axe.ts` exists: axe's `button-name`
 *    rule is what actually enumerates the icon-only buttons.
 */
const a11yRules = Object.fromEntries(
  Object.entries(jsxA11y.flatConfigs.recommended.rules).map(([rule, value]) => {
    const [severity, ...options] = Array.isArray(value) ? value : [value];
    const forcedOn = rule === 'jsx-a11y/control-has-associated-label';
    return [rule, [forcedOn ? 'warn' : severity === 'off' ? 'off' : 'warn', ...options]];
  }),
);

/*
 * The rule is syntactic: it looks for a literal `<input>`/`<select>`/
 * `<textarea>`. Once the app's controls are the `Input`/`Select`/`Textarea`
 * primitives, a label that *wraps* one looks unassociated to the rule even
 * though the DOM association is correct — the migration introduced 21 such
 * false positives. Naming them as control components is what the option is for.
 */
a11yRules['jsx-a11y/label-has-associated-control'] = [
  'warn',
  {
    controlComponents: ['Input', 'Select', 'Textarea'],
    labelComponents: [],
    labelAttributes: [],
    assert: 'either',
    depth: 2,
  },
];

/*
 * Two jsx-a11y rules do not fit this app. Each would otherwise need 6-11
 * scattered `eslint-disable` comments all saying the same thing, so the
 * reasoning lives here once.
 *
 *  - `no-autofocus`: every occurrence is a control the user just opened — a
 *    dialog's primary field, or an inline rename/edit box. Focusing it is the
 *    behaviour the user asked for. The rule's concern is focus moving
 *    unexpectedly *on page load*, which does not apply to an SPA where the user
 *    initiated the action.
 *  - `media-has-caption`: the `<audio>`/`<video>` elements here play generated
 *    output. There is no caption track to attach because the content did not
 *    exist until the model produced it, so the rule cannot be satisfied.
 */
a11yRules['jsx-a11y/no-autofocus'] = 'off';
a11yRules['jsx-a11y/media-has-caption'] = 'off';

/*
 * `control-has-associated-label` is the one rule whose *options* needed a
 * correction. The plugin's own rule default ignores `td`/`th`; the recommended
 * preset's option object omits them, so a table cell whose content is an
 * expression (`<td>{skill.name}</td>`) was reported as an unlabelled control.
 * A cell is not a control, and the two tables here already carry real
 * `<th scope="col">` headers — so the plugin's default is restored rather than
 * two cells being given redundant `aria-label`s that would override the values
 * they contain.
 */
a11yRules['jsx-a11y/control-has-associated-label'] = [
  'warn',
  {
    ignoreElements: ['audio', 'canvas', 'embed', 'input', 'textarea', 'tr', 'td', 'th', 'video'],
    ignoreRoles: ['grid', 'listbox', 'menu', 'menubar', 'radiogroup', 'row', 'tablist', 'toolbar', 'tree', 'treegrid'],
    depth: 3,
  },
];

/**
 * ESLint flat config (ESLint 9 + typescript-eslint 8).
 *
 * Mirrors the rules the previous `.eslintrc.cjs` enforced, so the migration is
 * behaviour-preserving: recommended JS + TS rule sets, the React Hooks rules, and
 * `no-explicit-any` off with unused vars downgraded to warnings.
 *
 * `eslint-config-prettier` is applied last so formatting concerns belong to
 * Prettier alone and the two tools cannot disagree.
 */
export default tseslint.config(
  {
    ignores: [
      '**/dist/**',
      '**/build/**',
      '**/coverage/**',
      '**/node_modules/**',
      '**/*.config.js',
      '**/*.config.cjs',
      '**/*.config.mjs',
      '**/*.config.ts',
    ],
  },

  js.configs.recommended,
  ...tseslint.configs.recommended,

  {
    files: ['**/*.{ts,tsx}'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: { ...globals.browser, ...globals.node },
    },
    plugins: { 'react-hooks': reactHooks },
    rules: {
      ...reactHooks.configs.recommended.rules,
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-unused-vars': ['warn', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      // Naming conventions, tuned to this codebase: camelCase/PascalCase for the
      // identifiers we own, but *property* names are exempt because they routinely
      // mirror external schemas — ComfyUI node class names (`VAELoader`),
      // HuggingFace fields (`pipeline_tag`), model-viewer's kebab-case attributes
      // (`camera-orbit`) and `3d` as a modality key. Test wrappers additionally
      // need PascalCase object-literal methods (`Wrapper`, `CodeEditor`).
      '@typescript-eslint/naming-convention': [
        'warn',
        {
          selector: 'default',
          format: ['camelCase'],
          leadingUnderscore: 'allow',
          trailingUnderscore: 'allow',
        },
        {
          selector: 'variable',
          format: ['camelCase', 'UPPER_CASE', 'PascalCase'],
          leadingUnderscore: 'allow',
          trailingUnderscore: 'allow',
        },
        { selector: 'function', format: ['camelCase', 'PascalCase'] },
        { selector: 'typeLike', format: ['PascalCase'] },
        { selector: 'enumMember', format: ['UPPER_CASE', 'PascalCase'] },
        { selector: 'parameter', format: ['camelCase'], leadingUnderscore: 'allow' },
        { selector: 'import', format: ['camelCase', 'PascalCase'] },
        { selector: 'objectLiteralMethod', format: ['camelCase', 'PascalCase'] },
        { selector: 'property', format: null },
        { selector: 'typeProperty', format: null },
        { selector: 'objectLiteralProperty', format: null },
      ],
    },
  },

  // Accessibility linting, JSX only. This is the enforcement half of the a11y
  // track: it catches the unlabelled-control and unassociated-label classes at
  // author time, so the fix cannot silently regress.
  //
  // See `apps/web/src/test/axe.ts` for the runtime half — axe-core runs against
  // rendered components and catches what static analysis cannot (contrast,
  // duplicate ids, ARIA misuse).
  {
    files: ['**/*.tsx'],
    plugins: { 'jsx-a11y': jsxA11y },
    rules: a11yRules,
  },

  // Tests import `describe`/`it`/`expect` from vitest explicitly, so no extra
  // globals are needed — only the node environment for setup files.
  {
    files: ['**/*.test.{ts,tsx}', '**/test/**/*.{ts,tsx}'],
    languageOptions: { globals: { ...globals.node } },
  },

  prettier,
);
