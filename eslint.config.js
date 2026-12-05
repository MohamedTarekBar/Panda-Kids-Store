import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import globals from 'globals';
import unusedImports from 'eslint-plugin-unused-imports';
import reactHooks from 'eslint-plugin-react-hooks';

/** Lint the two apps and the shared scripts. The superseded Angular/Fastify builds under
 *  legacy/ keep their own toolchain and are not part of the shipped project. */
export default tseslint.config(
  {
    ignores: ['**/node_modules/**', '**/dist/**', 'legacy/**', 'deploy/**', 'apps/web/public/**', 'e2e/test-results/**', 'e2e/playwright-report/**', '**/*.min.js', 'scripts/*.py'],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.{ts,tsx}'],
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
    plugins: { 'unused-imports': unusedImports, 'react-hooks': reactHooks },
    rules: {
      'no-unused-vars': 'off',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrors: 'none' }],
      'unused-imports/no-unused-imports': 'error',
      // Debt is visible on purpose: the target is zero. Remove entries file by file.
      '@typescript-eslint/no-explicit-any': 'warn',
      '@typescript-eslint/no-require-imports': 'off',
      'no-empty': ['error', { allowEmptyCatch: true }],
      quotes: ['error', 'single', { avoidEscape: true, allowTemplateLiterals: true }],
      semi: ['error', 'always'],
      'prefer-const': 'error',
      eqeqeq: ['error', 'smart'],
      'react-hooks/exhaustive-deps': 'warn',
      'no-control-regex': 'off',
      'no-useless-assignment': 'warn',
    },
  },
  { files: ['**/*.{js,mjs}'], languageOptions: { globals: globals.node } },
);
