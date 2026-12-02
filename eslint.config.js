// @ts-check
import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import globals from 'globals';
import tseslint from 'typescript-eslint';

/**
 * Perception firewall (see docs/DESIGN.md 3.5): the agent side must never import
 * the browser or the runner. This replaces the dependency-cruiser rule.
 */
const firewall = {
  files: [
    'packages/core/src/agent/**/*.ts',
    'packages/core/src/providers/**/*.ts',
    'packages/core/src/report/**/*.ts',
  ],
  rules: {
    'no-restricted-imports': [
      'error',
      {
        patterns: [
          {
            group: ['playwright', 'playwright/*', '@playwright/*', 'playwright-core'],
            message: 'Agent code must not touch the browser (perception firewall).',
          },
          {
            group: ['@guidepup/*', 'axe-core', '@axe-core/*'],
            message: 'Agent code must not touch the screen reader or DOM tools directly.',
          },
          {
            group: ['**/runner', '**/runner/*', '**/runner/**'],
            message: 'Agent code talks to the runner only through the types in types.ts.',
          },
        ],
      },
    ],
  },
};

export default tseslint.config(
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '**/out/**',
      '**/.next/**',
      '**/coverage/**',
      '**/next-env.d.ts',
      '.earshot/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommendedTypeChecked,
  {
    languageOptions: {
      globals: { ...globals.node },
      parserOptions: {
        projectService: {
          allowDefaultProject: ['*.js', '*.mjs'],
        },
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      '@typescript-eslint/consistent-type-imports': 'error',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
    },
  },
  {
    files: ['**/*.js', '**/*.mjs'],
    ...tseslint.configs.disableTypeChecked,
  },
  {
    files: ['apps/dashboard/**/*.{ts,tsx}'],
    languageOptions: { globals: { ...globals.browser } },
  },
  firewall,
  prettier,
);
