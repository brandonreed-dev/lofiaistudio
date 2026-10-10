import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';
import prettier from 'eslint-config-prettier';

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

  // Tests import `describe`/`it`/`expect` from vitest explicitly, so no extra
  // globals are needed — only the node environment for setup files.
  {
    files: ['**/*.test.{ts,tsx}', '**/test/**/*.{ts,tsx}'],
    languageOptions: { globals: { ...globals.node } },
  },

  prettier,
);
