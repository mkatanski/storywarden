import js from '@eslint/js';
import nx from '@nx/eslint-plugin';
import eslintConfigPrettier from 'eslint-config-prettier/flat';
import { defineConfig } from 'eslint/config';
import tseslint from 'typescript-eslint';
import { buildLayerConfigs } from './eslint/layers.mjs';
import { localPlugin } from './eslint/no-type-import-injection.mjs';

export default defineConfig(
  // Registers the @nx plugin and ignores .nx/.
  ...nx.configs['flat/base'],
  {
    ignores: ['**/dist/', '**/out-tsc/', 'coverage/', '.worktrees/', '.codex-dm-data/']
  },
  {
    files: ['**/*.{ts,tsx,mts}'],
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
    // Which project may import which: docs/architecture/nest-nx-target.md, section 1.4. Every
    // project has one scope: tag and one type: tag in its package.json; tools/architecture pins
    // that every tag meets a constraint. The rule also reports cycles between projects.
    files: ['{apps,libs,tools}/**/src/**/*.{ts,tsx}'],
    rules: {
      '@nx/enforce-module-boundaries': [
        'error',
        {
          depConstraints: [
            // What kind of project may depend on what kind.
            {
              sourceTag: 'type:app',
              onlyDependOnLibsWithTags: ['type:feature', 'type:core', 'type:shared']
            },
            {
              sourceTag: 'type:e2e',
              onlyDependOnLibsWithTags: ['type:feature', 'type:core', 'type:shared']
            },
            {
              sourceTag: 'type:feature',
              onlyDependOnLibsWithTags: ['type:feature', 'type:core', 'type:shared', 'type:plugin']
            },
            { sourceTag: 'type:plugin', onlyDependOnLibsWithTags: ['type:feature', 'type:shared'] },
            { sourceTag: 'type:core', onlyDependOnLibsWithTags: ['type:core', 'type:shared'] },
            { sourceTag: 'type:shared', onlyDependOnLibsWithTags: ['type:shared'] },
            { sourceTag: 'type:tooling', onlyDependOnLibsWithTags: [] },

            // Which context may depend on which. The graph stays acyclic: audit <- rules <-
            // characters <- {combat, checks, campaigns} <- narrative <- game-systems <- play.
            { sourceTag: 'scope:audit', onlyDependOnLibsWithTags: ['scope:core', 'scope:shared'] },
            {
              sourceTag: 'scope:rules',
              onlyDependOnLibsWithTags: ['scope:audit', 'scope:core', 'scope:shared']
            },
            {
              sourceTag: 'scope:characters',
              onlyDependOnLibsWithTags: ['scope:audit', 'scope:rules', 'scope:core', 'scope:shared']
            },
            {
              sourceTag: 'scope:combat',
              onlyDependOnLibsWithTags: [
                'scope:characters',
                'scope:audit',
                'scope:core',
                'scope:shared'
              ]
            },
            {
              sourceTag: 'scope:checks',
              onlyDependOnLibsWithTags: [
                'scope:characters',
                'scope:audit',
                'scope:core',
                'scope:shared'
              ]
            },
            {
              sourceTag: 'scope:campaigns',
              onlyDependOnLibsWithTags: [
                'scope:characters',
                'scope:audit',
                'scope:core',
                'scope:shared'
              ]
            },
            {
              sourceTag: 'scope:narrative',
              onlyDependOnLibsWithTags: [
                'scope:characters',
                'scope:audit',
                'scope:campaigns',
                'scope:core',
                'scope:shared'
              ]
            },
            {
              sourceTag: 'scope:game-systems',
              onlyDependOnLibsWithTags: [
                'scope:characters',
                'scope:combat',
                'scope:checks',
                'scope:narrative',
                'scope:rules',
                'scope:plugins',
                'scope:core',
                'scope:shared'
              ]
            },
            {
              sourceTag: 'scope:play',
              onlyDependOnLibsWithTags: ['type:feature', 'scope:core', 'scope:shared']
            },
            {
              sourceTag: 'scope:plugins',
              onlyDependOnLibsWithTags: ['scope:characters', 'scope:rules', 'scope:shared']
            },
            { sourceTag: 'scope:core', onlyDependOnLibsWithTags: ['scope:shared'] },
            { sourceTag: 'scope:shared', onlyDependOnLibsWithTags: [] },
            { sourceTag: 'scope:tooling', onlyDependOnLibsWithTags: [] },

            // Apps. The MCP server is the composition root of its process.
            { sourceTag: 'scope:tui', onlyDependOnLibsWithTags: ['scope:play', 'scope:shared'] },
            {
              sourceTag: 'scope:mcp-server',
              onlyDependOnLibsWithTags: ['type:feature', 'scope:core', 'scope:shared']
            },
            {
              sourceTag: 'scope:module-check',
              onlyDependOnLibsWithTags: ['scope:game-systems', 'scope:core', 'scope:shared']
            }
          ]
        }
      ]
    }
  },
  // The layer rule inside a library (section 1.6), and test support only in specs and testing/.
  ...buildLayerConfigs(),
  {
    // Keep production code reviewable: short functions, and files split by responsibility.
    files: ['{apps,libs}/**/src/**/*.{ts,tsx}'],
    ignores: ['**/*.spec.{ts,tsx}', '**/src/testing/**', 'apps/*-e2e/**'],
    rules: {
      'max-lines-per-function': ['error', { max: 150, skipBlankLines: true, skipComments: true }],
      'max-lines': ['error', { max: 400, skipBlankLines: true, skipComments: true }]
    }
  },
  {
    files: ['**/*.{js,mjs,cjs}'],
    extends: [js.configs.recommended]
  },
  eslintConfigPrettier
);
