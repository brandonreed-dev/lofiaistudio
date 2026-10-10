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
      '@typescript-eslint/no-unused-vars': [
        'warn',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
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
