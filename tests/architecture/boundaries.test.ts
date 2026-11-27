import path from 'node:path';
import { Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import { describe, it } from 'vitest';
import { PLUGINS, buildBoundaryConfigs } from '../../eslint/boundaries.mjs';
import { expect } from '../support/expect.js';

/**
 * Pins the import boundary patterns in `eslint/boundaries.mjs`: a pattern with a typo would match
 * nothing and let every violation through silently.
 */

const linter = new Linter();
const parserConfig: Linter.Config = {
  files: ['**/*.{ts,tsx}'],
  languageOptions: { parser: tseslint.parser }
};
const configs: Linter.Config[] = [
  parserConfig,
  ...buildBoundaryConfigs({ severity: 'error', requireDomainIndex: true })
];
// A second, hypothetical plugin, to check the rules between two plugins.
const twoPluginConfigs: Linter.Config[] = [
  parserConfig,
  ...buildBoundaryConfigs({
    severity: 'error',
    requireDomainIndex: true,
    plugins: [...PLUGINS, 'other-plugin']
  })
];

function boundaryErrors(file: string, code: string, withConfigs = configs) {
  return linter
    .verify(code, withConfigs, { filename: path.join(process.cwd(), file) })
    .filter((message) => message.ruleId === 'no-restricted-imports');
}

describe('import boundaries', () => {
  it.each([
    ['src/domains/rules/x.ts', '#use-cases/bootstrap.js'],
    ['src/domains/rules/x.ts', '#domains/actors/index.js'],
    ['src/domains/cadence/x.ts', '#domains/actors/characters/types.js'],
    ['src/tools/x.ts', '#composition/index.js'],
    ['src/domains/game-system/x.ts', '#use-cases/authoring/examples.js'],
    ['src/domains/rules/x.ts', '#domains/game-system/index.js'],
    ['src/composition/x.ts', '#domains/game-system/module-loader.js'],
    ['src/shared/x.ts', '#infra/db/database.js'],
    ['src/domains/narrative/x.ts', '../cadence/types.js'],
    ['src/use-cases/x.ts', '../tools/registry.js'],
    ['src/use-cases/x.ts', '#use-cases/bootstrap.js'],
    ['src/domains/cadence/x.ts', '#domains/cadence/types.js'],
    ['tests/x.test.ts', '../src/tools/registry.js'],
    ['src/apps/tui/x.ts', '#apps/other/x.js'],
    ['src/apps/tui/x.ts', '../../tools/registry.js'],
    ['src/apps/tui/x.ts', '#domains/audit/index.js'],
    ['src/apps/tui/x.ts', '#use-cases/storywarden.js'],
    ['src/apps/mcp-server/x.ts', '#composition/index.js'],
    ['src/apps/mcp-server/x.ts', '#use-cases/tool-server/launch.js'],
    ['src/apps/mcp-server/x.ts', '../tui/app.js'],
    ['src/apps/module-check/x.ts', '#domains/game-system/index.js'],
    ['src/domains/game-system/x.ts', '#plugins/dnd5e-srd-v1/index.js'],
    ['src/domains/actors/x.ts', '#plugins/dnd5e-srd-v1/index.js'],
    ['src/use-cases/x.ts', '#plugins/dnd5e-srd-v1/index.js'],
    ['src/tools/x.ts', '#plugins/dnd5e-srd-v1/index.js'],
    ['src/apps/tui/x.ts', '#plugins/dnd5e-srd-v1/index.js'],
    ['src/composition/x.ts', '#plugins/dnd5e-srd-v1/provider.js'],
    ['src/plugins/dnd5e-srd-v1/x.ts', '#composition/index.js'],
    ['src/plugins/dnd5e-srd-v1/x.ts', '#infra/db/database.js'],
    ['src/plugins/dnd5e-srd-v1/x.ts', '#domains/actors/advancement/types.js'],
    ['src/plugins/dnd5e-srd-v1/x.ts', '#plugins/dnd5e-srd-v1/lookup.js'],
    ['src/plugins/dnd5e-srd-v1/x.ts', '#domains/rules/rules-pack.js'],
    ['src/plugins/dnd5e-srd-v1/x.ts', '#use-cases/index.js'],
    ['src/plugins/dnd5e-srd-v1/x.ts', '../../domains/actors/index.js'],
    ['src/plugins/dnd5e-srd-v1/sub/x.ts', '../../../shared/json-pointer.js'],
    ['src/plugins/dnd5e-srd-v1/x.ts', '../../plugins/other-plugin/x.js']
  ])('forbids %s importing %s', (file, specifier) => {
    expect(boundaryErrors(file, `import { x } from '${specifier}';\nexport { x };\n`)).toHaveLength(
      1
    );
  });

  it.each([
    ['src/plugins/other-plugin/x.ts', '../dnd5e-srd-v1/lookup.js'],
    ['src/plugins/other-plugin/sub/x.ts', '../../dnd5e-srd-v1/index.js'],
    ['src/plugins/other-plugin/x.ts', '#plugins/dnd5e-srd-v1/index.js'],
    ['src/plugins/dnd5e-srd-v1/x.ts', '../other-plugin/x.js']
  ])('forbids plugin %s importing another plugin through %s', (file, specifier) => {
    expect(
      boundaryErrors(file, `import { x } from '${specifier}';\nexport { x };\n`, twoPluginConfigs)
    ).toHaveLength(1);
  });

  it.each([
    ['src/plugins/other-plugin/x.ts', './lookup.js'],
    ['src/plugins/other-plugin/sub/x.ts', '../lookup.js'],
    ['src/plugins/other-plugin/x.ts', '#domains/actors/index.js']
  ])('allows plugin %s importing %s', (file, specifier) => {
    expect(
      boundaryErrors(file, `import { x } from '${specifier}';\nexport { x };\n`, twoPluginConfigs)
    ).toEqual([]);
  });

  it('forbids type-only imports across a boundary too', () => {
    expect(
      boundaryErrors(
        'src/domains/rules/x.ts',
        "import type { X } from '#use-cases/bootstrap.js';\n"
      )
    ).toHaveLength(1);
  });

  it.each([
    ['src/domains/cadence/x.ts', '#domains/actors/index.js'],
    ['src/domains/cadence/x.ts', './types.js'],
    ['src/domains/actors/state/x.ts', '../characters/types.js'],
    ['src/use-cases/x.ts', '#domains/campaign/index.js'],
    ['src/domains/game-system/x.ts', '#domains/rules/index.js'],
    ['src/domains/game-system/validation/x.ts', '../diagnostics.js'],
    ['src/use-cases/x.ts', '#domains/game-system/index.js'],
    ['src/tools/x.ts', './support/scope.js'],
    ['src/tools/support/x.ts', '../narrative/schemas.js'],
    ['src/apps/tui/x.ts', '#use-cases/index.js'],
    ['src/apps/tui/x.ts', '#shared/errors.js'],
    ['src/apps/tui/x.ts', './components/footer.js'],
    ['src/apps/mcp-server/x.ts', '#use-cases/index.js'],
    ['src/apps/mcp-server/x.ts', './server.js'],
    ['src/apps/module-check/x.ts', '#shared/promise-try.js'],
    ['src/composition/x.ts', '#plugins/dnd5e-srd-v1/index.js'],
    ['src/plugins/dnd5e-srd-v1/x.ts', '#domains/actors/index.js'],
    ['src/plugins/dnd5e-srd-v1/x.ts', '#shared/json-pointer.js'],
    ['src/plugins/dnd5e-srd-v1/x.ts', './lookup.js'],
    ['tests/x.test.ts', '#plugins/dnd5e-srd-v1/provider.js'],
    ['tests/x.test.ts', '#use-cases/storywarden.js'],
    ['tests/x.test.ts', '#domains/actors/characters/types.js']
  ])('allows %s importing %s', (file, specifier) => {
    expect(boundaryErrors(file, `import { x } from '${specifier}';\nexport { x };\n`)).toEqual([]);
  });
});
