import js from '@eslint/js';
import globals from 'globals';
import eslintConfigPrettier from 'eslint-config-prettier';

export default [
  {
    ignores: [
      'dist/**',
      'dist-downloads/**',
      '.tmp-downloads/**',
      'node_modules/**',
      'coverage/**',
      'vendor/**',
      'playwright-report/**',
      'test-results/**',
      'services/**',
      'android/**',
    ],
  },
  js.configs.recommended,
  {
    files: ['src/**/*.js', 'public/**/*.js'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: {
        ...globals.browser,
      },
    },
  },
  {
    files: ['tests/**/*.js', 'tests/**/*.mjs', '*.config.js', '*.config.mjs', 'scripts/**/*.mjs'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: {
        ...globals.node,
      },
    },
  },
  {
    files: ['tests/e2e/**/*.mjs'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: {
        ...globals.node,
        ...globals.browser,
      },
    },
  },
  {
    files: ['**/*.js', '**/*.mjs'],
    rules: {
      eqeqeq: ['error', 'always'],
      'no-var': 'error',
      'prefer-const': 'error',
      curly: ['error', 'all'],
      'no-eval': 'error',
      'no-implied-eval': 'error',
      'no-new-func': 'error',
      'no-alert': 'error',
      'no-restricted-properties': [
        'error',
        {
          property: 'innerHTML',
          message: 'Use textContent, createElement, or replaceChildren instead of innerHTML.',
        },
        {
          property: 'outerHTML',
          message: 'Use textContent, createElement, or replaceChildren instead of outerHTML.',
        },
        {
          property: 'insertAdjacentHTML',
          message: 'Use safe DOM creation APIs instead of insertAdjacentHTML.',
        },
        {
          object: 'document',
          property: 'write',
          message: 'Do not use document.write.',
        },
      ],
      complexity: ['warn', 15],
      'max-depth': ['warn', 4],
      'no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
    },
  },
  eslintConfigPrettier,
];
