import js from '@eslint/js';
import nx from '@nx/eslint-plugin';
import eslintConfigPrettier from 'eslint-config-prettier/flat';
import { defineConfig } from 'eslint/config';
import tseslint from 'typescript-eslint';
import { buildBoundaryConfigs } from './eslint/boundaries.mjs';
import { localPlugin } from './eslint/no-type-import-injection.mjs';

export default defineConfig(
  // Registers the @nx plugin and ignores .nx/.
  ...nx.configs['flat/base'],
  {
    ignores: ['**/dist/', 'coverage/', '.worktrees/', '.codex-dm-data/']
  },
  {
    files: ['**/*.{ts,tsx}'],
    extends: [js.configs.recommended, tseslint.configs.strictTypeChecked],
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname
      }
    },
    plugins: { local: localPlugin },
    rules: {
      // Nest modules are empty classes that carry @Module; the owner allows this one option.
      '@typescript-eslint/no-extraneous-class': ['error', { allowWithDecorator: true }],
      'local/no-type-import-injection': 'error',
      // Same options as strictTypeChecked, except numbers are allowed in template strings.
      '@typescript-eslint/restrict-template-expressions': [
        'error',
        {
          allowAny: false,
          allowBoolean: false,
          allowNever: false,
          allowNullish: false,
          allowNumber: true,
          allowRegExp: false
        }
      ]
    }
  },
  {
    // Keep production code reviewable: short functions, and files split by responsibility.
    files: ['src/**/*.{ts,tsx}'],
    rules: {
      'max-lines-per-function': ['error', { max: 150, skipBlankLines: true, skipComments: true }],
      'max-lines': ['error', { max: 400, skipBlankLines: true, skipComments: true }]
    }
  },
  // Import boundaries between top-level folders of src/ and between domains.
  ...buildBoundaryConfigs({ severity: 'error', requireDomainIndex: true }),
  {
    files: ['**/*.{js,mjs,cjs}'],
    extends: [js.configs.recommended]
  },
  eslintConfigPrettier
);
