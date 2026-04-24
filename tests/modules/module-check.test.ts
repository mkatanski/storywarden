import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { formatModuleDiagnostics, hasModuleErrors } from '../../src/modules/diagnostics.js';
import { loadSystemModule } from '../../src/modules/module-loader.js';
import {
  checkInstalledModules,
  checkSystemModuleRoot,
  formatModuleCheckRun,
  parseModuleTarget
} from '../../src/modules/checker.js';
import { main as runModuleCheckCli } from '../../src/module-check-cli.js';

function createBrokenModuleRoot() {
  const rootDir = mkdtempSync(path.join(os.tmpdir(), 'module-check-'));

  mkdirSync(path.join(rootDir, 'schema'), { recursive: true });
  mkdirSync(path.join(rootDir, 'prompts'), { recursive: true });

  writeFileSync(
    path.join(rootDir, 'module.yaml'),
    [
      'id: example-fantasy',
      'version: 0.2.0',
      'displayName: Example Fantasy',
      'engineVersion: 1',
      'defaultLocale: en',
      'supportedLocales:',
      '  - en',
      'schema:',
      '  character: schema/missing-character.yaml',
      '  resources: schema/resources.yaml',
      '  effects: schema/effects.yaml',
      'character:',
      '  creation: creation/character.yaml',
      '  mappings:',
      '    displayName: /identity/name',
      'rules: []',
      'prompts:',
      '  root: prompts',
      'extensions:',
      '  mode: declarative'
    ].join('\n')
  );

  return rootDir;
}

function writeModuleManifest(rootDir: string, lines: string[]) {
  writeFileSync(path.join(rootDir, 'module.yaml'), lines.join('\n'));
}

function createMalformedCreationModuleRoot() {
  const rootDir = createBrokenModuleRoot();

  mkdirSync(path.join(rootDir, 'creation'), { recursive: true });
  writeFileSync(
    path.join(rootDir, 'creation', 'character.yaml'),
    [
      'type: prompt_assisted',
      'steps: ['
    ].join('\n')
  );

  return rootDir;
}

function createModuleRootWithExamples(exampleFiles: Record<string, string>) {
  const sourceRoot = fileURLToPath(
    new URL('../../systems/example-fantasy/0.2.0/', import.meta.url)
  );
  const rootDir = mkdtempSync(path.join(os.tmpdir(), 'module-check-examples-'));

  cpSync(sourceRoot, rootDir, { recursive: true });
  mkdirSync(path.join(rootDir, 'examples'), { recursive: true });

  for (const [fileName, contents] of Object.entries(exampleFiles)) {
    writeFileSync(path.join(rootDir, 'examples', fileName), contents, 'utf8');
  }

  return rootDir;
}

function createModuleRootWithBrokenStateDefinitionsAndExamples(
  exampleFiles: Record<string, string>
) {
  const rootDir = createModuleRootWithExamples(exampleFiles);

  writeFileSync(
    path.join(rootDir, 'schema', 'resources.yaml'),
    [
      'resources: ['
    ].join('\n'),
    'utf8'
  );

  return rootDir;
}

function createModuleRootWithBrokenCompendium() {
  const sourceRoot = fileURLToPath(
    new URL('../../systems/example-fantasy/0.2.0/', import.meta.url)
  );
  const rootDir = mkdtempSync(path.join(os.tmpdir(), 'module-check-compendium-'));

  cpSync(sourceRoot, rootDir, { recursive: true });
  writeFileSync(
    path.join(rootDir, 'compendium', 'records.yaml'),
    [
      'records:',
      '  - kind: class',
      '    id: fighter',
      '    name: Fighter',
      '    aliases: []',
      '    summary: Martial expert who thrives in direct combat.',
      '    tags:',
      '      - martial',
      '    facets:',
      '      - key: role',
      '        type: string',
      '        value: defender',
      '    linkedRules:',
      '      - kind: rules_section',
      '        id: missing_rule',
      '    relationships:',
      '      - kind: grants_feature',
      '        target:',
      '          kind: feature',
      '          id: power_strike',
      '        qualifiers: []',
      '    source:',
      '      - sourceId: missing_source',
      '        citation: Missing Source',
      '    data:',
      '      hitDie: d10'
    ].join('\n'),
    'utf8'
  );

  return rootDir;
}

function createModuleRootWithAdvancementDerivedStateProvider(provider: string) {
  const rootDir = createModuleRootWithExamples({});
  const modulePath = path.join(rootDir, 'module.yaml');
  const manifest = readFileSync(modulePath, 'utf8').replace(
    'capabilities:\n  families:\n    - rules_compendium_access',
    [
      'capabilities:',
      '  families:',
      '    - rules_compendium_access',
      '    - advancement_derived_actor_state',
      '  advancementDerivedActorState:',
      `    provider: ${provider}`,
      '    config: capabilities/advancement-derived-state.yaml'
    ].join('\n')
  );

  mkdirSync(path.join(rootDir, 'capabilities'), { recursive: true });
  writeFileSync(
    path.join(rootDir, 'capabilities', 'advancement-derived-state.yaml'),
    [
      'canonicalAdvancementPath: /mechanics/advancement',
      'lookupRoles: {}',
      'compatibility:',
      '  derivedCacheLayout: dnd5e_srd_v1'
    ].join('\n'),
    'utf8'
  );
  writeFileSync(modulePath, manifest, 'utf8');

  return rootDir;
}

function createModuleRootWithMissingCompendiumPath() {
  const sourceRoot = fileURLToPath(
    new URL('../../systems/example-fantasy/0.2.0/', import.meta.url)
  );
  const rootDir = mkdtempSync(path.join(os.tmpdir(), 'module-check-missing-compendium-'));

  cpSync(sourceRoot, rootDir, { recursive: true });

  const manifestPath = path.join(rootDir, 'module.yaml');
  const manifest = readFileSync(manifestPath, 'utf8').replace(
    'sources: compendium/sources.yaml',
    'sources: compendium/missing-sources.yaml'
  );

  writeFileSync(manifestPath, manifest, 'utf8');

  return rootDir;
}

function createModuleRootWithEscapingCompendiumSchema() {
  const sourceRoot = fileURLToPath(
    new URL('../../systems/example-fantasy/0.2.0/', import.meta.url)
  );
  const rootDir = mkdtempSync(path.join(os.tmpdir(), 'module-check-escaping-schema-'));

  cpSync(sourceRoot, rootDir, { recursive: true });
  writeFileSync(
    path.join(path.dirname(rootDir), 'outside.schema.yaml'),
    [
      'type: object',
      'properties:',
      '  hitDie:',
      '    type: string',
      'additionalProperties: true'
    ].join('\n'),
    'utf8'
  );
  writeFileSync(
    path.join(rootDir, 'compendium', 'definitions.yaml'),
    [
      'kinds:',
      '  - id: class',
      '    dataSchema: ../../outside.schema.yaml',
      '    filterableFacetKeys:',
      '      - role',
      '    relationshipKinds:',
      '      - grants_feature',
      'relationshipKinds:',
      '  - id: grants_feature',
      '    sourceKinds:',
      '      - class',
      '    targetKinds:',
      '      - feature'
    ].join('\n'),
    'utf8'
  );

  return rootDir;
}

function createModuleRootWithSemanticCompendiumViolations() {
  const sourceRoot = fileURLToPath(
    new URL('../../systems/example-fantasy/0.2.0/', import.meta.url)
  );
  const rootDir = mkdtempSync(path.join(os.tmpdir(), 'module-check-semantic-compendium-'));

  cpSync(sourceRoot, rootDir, { recursive: true });
  writeFileSync(
    path.join(rootDir, 'compendium', 'definitions.yaml'),
    [
      'kinds:',
      '  - id: class',
      '    dataSchema: schema/class.schema.yaml',
      '    filterableFacetKeys:',
      '      - role',
      '    relationshipKinds:',
      '      - grants_feature',
      '  - id: feature',
      '    dataSchema: schema/feature.schema.yaml',
      '    filterableFacetKeys:',
      '      - tier',
      '  - id: spell',
      '    dataSchema: schema/spell.schema.yaml',
      '    filterableFacetKeys:',
      '      - level',
      '      - school',
      '    relationshipKinds:',
      '      - available_to',
      'relationshipKinds:',
      '  - id: grants_feature',
      '    sourceKinds:',
      '      - class',
      '    targetKinds:',
      '      - feature',
      '    qualifierKeys:',
      '      - key: rank',
      '        type: number',
      '  - id: available_to',
      '    sourceKinds:',
      '      - spell',
      '    targetKinds:',
      '      - class'
    ].join('\n'),
    'utf8'
  );
  writeFileSync(
    path.join(rootDir, 'compendium', 'records.yaml'),
    [
      'records:',
      '  - kind: class',
      '    id: fighter',
      '    name: Fighter',
      '    aliases: []',
      '    summary: Martial expert.',
      '    tags: []',
      '    facets:',
      '      - key: invalid_facet',
      '        type: string',
      '        value: bad',
      '    linkedRules:',
      '      - kind: rules_section',
      '        id: ability_checks',
      '    relationships:',
      '      - kind: available_to',
      '        target:',
      '          kind: spell',
      '          id: ember_dart',
      '        qualifiers: []',
      '    source:',
      '      - sourceId: core_rules',
      '        citation: Core Rules',
      '    data:',
      '      hitDie: d10',
      '  - kind: spell',
      '    id: ember_dart',
      '    name: Ember Dart',
      '    aliases: []',
      '    summary: Fire attack.',
      '    tags: []',
      '    facets:',
      '      - key: level',
      '        type: number',
      '        value: 1',
      '      - key: school',
      '        type: string',
      '        value: evocation',
      '    linkedRules:',
      '      - kind: rules_section',
      '        id: ability_checks',
      '    relationships:',
      '      - kind: grants_feature',
      '        target:',
      '          kind: spell',
      '          id: ember_dart',
      '        qualifiers:',
      '          - key: rank',
      '            type: string',
      '            value: novice',
      '          - key: undeclared',
      '            type: string',
      '            value: bad',
      '    source:',
      '      - sourceId: core_rules',
      '        citation: Core Rules',
      '    data:',
      '      level: 1',
      '      school: evocation'
    ].join('\n'),
    'utf8'
  );
  writeFileSync(
    path.join(rootDir, 'compendium', 'recipes.yaml'),
    [
      'recipes:',
      '  - id: invalid_recipe',
      '    seedKinds:',
      '      - class',
      '      - missing_kind',
      '    includeDirectLinkedRules: true',
      '    relationshipKinds:',
      '      - grants_feature',
      '      - missing_relationship',
      '    allowFollowupHop: false',
      '    maxRecords: 4',
      '    maxRulesSections: 4',
      '    maxRelationships: 4'
    ].join('\n'),
    'utf8'
  );

  return rootDir;
}

function createModuleRootWithRuleIntegrityViolations() {
  const sourceRoot = fileURLToPath(
    new URL('../../systems/example-fantasy/0.2.0/', import.meta.url)
  );
  const rootDir = mkdtempSync(path.join(os.tmpdir(), 'module-check-rule-integrity-'));

  cpSync(sourceRoot, rootDir, { recursive: true });
  writeFileSync(
    path.join(rootDir, 'rules', 'ability_checks.yaml'),
    [
      'id: ability_checks',
      'title: Ability Checks',
      'summary: Core procedure for uncertain character actions.',
      'text: When the GM asks for a check, roll a d20 and add the relevant modifier.',
      'sectionType: procedure',
      'tags:',
      '  - core',
      'linkedRules:',
      '  - kind: rules_section',
      '    id: missing_rule',
      'relationships:',
      '  - kind: grants_feature',
      '    target:',
      '      kind: feature',
      '      id: missing_feature',
      '    qualifiers:',
      '      - key: undeclared',
      '        type: string',
      '        value: bad',
      'source:',
      '  - sourceId: missing_source',
      '    citation: Missing Source'
    ].join('\n'),
    'utf8'
  );
  writeFileSync(
    path.join(rootDir, 'rules', 'initiative.yaml'),
    [
      'id: initiative',
      'title: Initiative',
      'summary: Procedure for determining turn order in combat.',
      'text: Roll initiative at the start of combat and act in descending order.',
      'sectionType: combat_procedure',
      'tags:',
      '  - combat',
      'linkedRules: []',
      'relationships:',
      '  - kind: missing_relationship',
      '    target:',
      '      kind: class',
      '      id: fighter',
      '    qualifiers: []',
      '  - kind: grants_feature',
      '    target:',
      '      kind: rules_section',
      '      id: missing_rule',
      '    qualifiers: []',
      'source:',
      '  - sourceId: core_rules',
      '    citation: Core Rules'
    ].join('\n'),
    'utf8'
  );

  return rootDir;
}

function createModuleRootWithMalformedMultiDocumentRule() {
  const sourceRoot = fileURLToPath(
    new URL('../../systems/example-fantasy/0.2.0/', import.meta.url)
  );
  const rootDir = mkdtempSync(path.join(os.tmpdir(), 'module-check-rule-multidoc-'));

  cpSync(sourceRoot, rootDir, { recursive: true });

  const manifestPath = path.join(rootDir, 'module.yaml');
  const manifest = readFileSync(manifestPath, 'utf8').replace(
    'rules:\n  - rules/ability_checks.yaml\n  - rules/initiative.yaml',
    'rules:\n  - rules/core-rules.yaml'
  );

  writeFileSync(manifestPath, manifest, 'utf8');
  writeFileSync(
    path.join(rootDir, 'rules', 'core-rules.yaml'),
    [
      'id: ability_checks',
      'title: Ability Checks',
      'summary: Core procedure for uncertain character actions.',
      'text: When the GM asks for a check, roll a d20 and add the relevant modifier.',
      'sectionType: procedure',
      'tags: []',
      'linkedRules: []',
      'relationships: []',
      'source:',
      '  - sourceId: core_rules',
      '    citation: Core Rules',
      '---',
      'id: initiative',
      'title: Initiative',
      'summary: Procedure for determining turn order in combat.',
      'sectionType: combat_procedure',
      'tags: []',
      'linkedRules: []',
      'relationships: []',
      'source:',
      '  - sourceId: core_rules',
      '    citation: Core Rules'
    ].join('\n'),
    'utf8'
  );

  return rootDir;
}

function createModuleRootWithMultiFileRecordViolation() {
  const sourceRoot = fileURLToPath(
    new URL('../../systems/example-fantasy/0.2.0/', import.meta.url)
  );
  const rootDir = mkdtempSync(path.join(os.tmpdir(), 'module-check-multi-records-'));

  cpSync(sourceRoot, rootDir, { recursive: true });

  const manifestPath = path.join(rootDir, 'module.yaml');
  const manifest = readFileSync(manifestPath, 'utf8').replace(
    'records:\n    - compendium/records.yaml',
    'records:\n    - compendium/records.yaml\n    - compendium/records-extra.yaml'
  );
  writeFileSync(manifestPath, manifest, 'utf8');
  writeFileSync(
    path.join(rootDir, 'compendium', 'records.yaml'),
    [
      'records:',
      '  - kind: class',
      '    id: fighter',
      '    name: Fighter',
      '    aliases: []',
      '    summary: Martial expert.',
      '    tags: []',
      '    facets:',
      '      - key: role',
      '        type: string',
      '        value: defender',
      '    linkedRules:',
      '      - kind: rules_section',
      '        id: ability_checks',
      '    relationships: []',
      '    source:',
      '      - sourceId: core_rules',
      '        citation: Core Rules',
      '    data:',
      '      hitDie: d10'
    ].join('\n'),
    'utf8'
  );
  writeFileSync(
    path.join(rootDir, 'compendium', 'records-extra.yaml'),
    [
      'records:',
      '  - kind: spell',
      '    id: ember_dart',
      '    name: Ember Dart',
      '    aliases: []',
      '    summary: Fire attack.',
      '    tags: []',
      '    facets:',
      '      - key: invalid_facet',
      '        type: string',
      '        value: wrong',
      '    linkedRules:',
      '      - kind: rules_section',
      '        id: ability_checks',
      '    relationships: []',
      '    source:',
      '      - sourceId: core_rules',
      '        citation: Core Rules',
      '    data:',
      '      level: 1',
      '      school: evocation'
    ].join('\n'),
    'utf8'
  );

  return rootDir;
}

function createModuleRootWithDuplicateCompendiumRecordIds() {
  const sourceRoot = fileURLToPath(
    new URL('../../systems/example-fantasy/0.2.0/', import.meta.url)
  );
  const rootDir = mkdtempSync(path.join(os.tmpdir(), 'module-check-duplicate-records-'));

  cpSync(sourceRoot, rootDir, { recursive: true });

  const manifestPath = path.join(rootDir, 'module.yaml');
  const manifest = readFileSync(manifestPath, 'utf8').replace(
    'records:\n    - compendium/records.yaml',
    'records:\n    - compendium/records.yaml\n    - compendium/records-extra.yaml'
  );
  writeFileSync(manifestPath, manifest, 'utf8');
  writeFileSync(
    path.join(rootDir, 'compendium', 'records-extra.yaml'),
    [
      'records:',
      '  - kind: class',
      '    id: fighter',
      '    name: Fighter Duplicate',
      '    aliases: []',
      '    summary: Duplicate fighter record to test validation.',
      '    tags:',
      '      - martial',
      '    facets:',
      '      - key: role',
      '        type: string',
      '        value: striker',
      '    linkedRules:',
      '      - kind: rules_section',
      '        id: ability_checks',
      '    relationships: []',
      '    source:',
      '      - sourceId: core_rules',
      '        citation: Core Rules',
      '    data:',
      '      hitDie: d10'
    ].join('\n'),
    'utf8'
  );

  return rootDir;
}

function createModuleRootWithDuplicateRecipeIds() {
  const sourceRoot = fileURLToPath(
    new URL('../../systems/example-fantasy/0.2.0/', import.meta.url)
  );
  const rootDir = mkdtempSync(path.join(os.tmpdir(), 'module-check-duplicate-recipes-'));

  cpSync(sourceRoot, rootDir, { recursive: true });
  writeFileSync(
    path.join(rootDir, 'compendium', 'recipes.yaml'),
    [
      'recipes:',
      '  - id: starter_class_reference',
      '    seedKinds:',
      '      - class',
      '    includeDirectLinkedRules: true',
      '    relationshipKinds:',
      '      - grants_feature',
      '    allowFollowupHop: true',
      '    maxRecords: 4',
      '    maxRulesSections: 4',
      '    maxRelationships: 4',
      '  - id: starter_class_reference',
      '    seedKinds:',
      '      - class',
      '    includeDirectLinkedRules: false',
      '    relationshipKinds:',
      '      - grants_feature',
      '    allowFollowupHop: false',
      '    maxRecords: 2',
      '    maxRulesSections: 2',
      '    maxRelationships: 2'
    ].join('\n'),
    'utf8'
  );

  return rootDir;
}

function createModuleRootWithCompendiumMissingCapability() {
  const sourceRoot = fileURLToPath(
    new URL('../../systems/example-fantasy/0.2.0/', import.meta.url)
  );
  const rootDir = mkdtempSync(path.join(os.tmpdir(), 'module-check-missing-capability-'));

  cpSync(sourceRoot, rootDir, { recursive: true });

  const manifestPath = path.join(rootDir, 'module.yaml');
  const manifest = readFileSync(manifestPath, 'utf8').replace(
    'capabilities:\n  families:\n    - rules_compendium_access\n',
    ''
  );
  writeFileSync(manifestPath, manifest, 'utf8');

  return rootDir;
}

function createModuleRootWithCapabilityMissingCompendium() {
  const sourceRoot = fileURLToPath(
    new URL('../../systems/example-fantasy/0.2.0/', import.meta.url)
  );
  const rootDir = mkdtempSync(path.join(os.tmpdir(), 'module-check-missing-compendium-block-'));

  cpSync(sourceRoot, rootDir, { recursive: true });

  const manifestPath = path.join(rootDir, 'module.yaml');
  const manifest = readFileSync(manifestPath, 'utf8').replace(
    [
      'compendium:',
      '  definitions: compendium/definitions.yaml',
      '  sources: compendium/sources.yaml',
      '  records:',
      '    - compendium/records.yaml',
      '  recipes: compendium/recipes.yaml',
      ''
    ].join('\n'),
    ''
  );
  writeFileSync(manifestPath, manifest, 'utf8');

  return rootDir;
}
describe('module diagnostics', () => {
  it('parses module targets with and without explicit versions', () => {
    expect(parseModuleTarget('example-fantasy')).toEqual({
      id: 'example-fantasy',
      version: undefined
    });

    expect(parseModuleTarget('example-fantasy@0.2.0')).toEqual({
      id: 'example-fantasy',
      version: '0.2.0'
    });
  });

  it('returns structured diagnostics for invalid module roots', () => {
    const result = checkSystemModuleRoot(
      pathToFileURL(createBrokenModuleRoot() + path.sep)
    );

    expect(result.diagnostics.length).toBeGreaterThan(0);
    expect(hasModuleErrors(result.diagnostics)).toBe(true);
    expect(formatModuleDiagnostics(result.diagnostics)).toContain('schema/missing-character.yaml');
  });

  it('surfaces duplicate capability declarations as module manifest diagnostics', () => {
    const rootDir = createBrokenModuleRoot();

    writeModuleManifest(rootDir, [
      'id: example-fantasy',
      'version: 0.2.0',
      'displayName: Example Fantasy',
      'engineVersion: 1',
      'defaultLocale: en',
      'supportedLocales:',
      '  - en',
      'schema:',
      '  character: schema/missing-character.yaml',
      '  resources: schema/resources.yaml',
      '  effects: schema/effects.yaml',
      'character:',
      '  creation: creation/character.yaml',
      '  mappings:',
      '    displayName: /identity/name',
      'rules: []',
      'prompts:',
      '  root: prompts',
      'extensions:',
      '  mode: declarative',
      'capabilities:',
      '  families:',
      '    - rules_compendium_access',
      '    - rules_compendium_access'
    ]);

    const result = checkSystemModuleRoot(pathToFileURL(rootDir + path.sep));

    expect(result.diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'module_manifest_invalid',
          message: expect.stringContaining(
            'Duplicate capability family id: rules_compendium_access'
          )
        })
      ])
    );
    expect(hasModuleErrors(result.diagnostics)).toBe(true);
  });

  it('returns structured diagnostics for malformed character creation documents', () => {
    const result = checkSystemModuleRoot(
      pathToFileURL(createMalformedCreationModuleRoot() + path.sep)
    );

    expect(result.diagnostics.length).toBeGreaterThan(0);
    expect(hasModuleErrors(result.diagnostics)).toBe(true);
    expect(formatModuleDiagnostics(result.diagnostics)).toContain('creation/character.yaml');
  });

  it('surfaces compendium validation diagnostics through module-check', () => {
    const rootDir = createModuleRootWithBrokenCompendium();

    const result = checkSystemModuleRoot(pathToFileURL(rootDir + path.sep));
    const compendiumDiagnostics = result.diagnostics.filter(
      (diagnostic) => diagnostic.code === 'module_compendium_invalid'
    );

    expect(compendiumDiagnostics.length).toBeGreaterThan(0);
    expect(compendiumDiagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'module_compendium_invalid',
          message: expect.stringContaining('missing_rule')
        }),
        expect.objectContaining({
          code: 'module_compendium_invalid',
          message: expect.stringContaining('missing_source')
        })
      ])
    );
  });

  it('reports missing compendium paths as module_compendium_invalid', () => {
    const rootDir = createModuleRootWithMissingCompendiumPath();

    const result = checkSystemModuleRoot(pathToFileURL(rootDir + path.sep));

    expect(result.diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'module_compendium_invalid',
          file: 'compendium/missing-sources.yaml',
          message: expect.stringContaining('compendium/missing-sources.yaml')
        })
      ])
    );
    expect(result.diagnostics).not.toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'module_file_invalid',
          file: 'compendium/missing-sources.yaml'
        })
      ])
    );
  });

  it('reports escaping compendium data schemas as module_compendium_invalid', () => {
    const rootDir = createModuleRootWithEscapingCompendiumSchema();

    const result = checkSystemModuleRoot(pathToFileURL(rootDir + path.sep));

    expect(result.diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'module_compendium_invalid',
          message: expect.stringContaining('escapes module root')
        })
      ])
    );
  });

  it('reports semantic compendium contract violations as module_compendium_invalid', () => {
    const rootDir = createModuleRootWithSemanticCompendiumViolations();

    const result = checkSystemModuleRoot(pathToFileURL(rootDir + path.sep));
    const compendiumDiagnostics = result.diagnostics.filter(
      (diagnostic) => diagnostic.code === 'module_compendium_invalid'
    );
    const messages = compendiumDiagnostics.map((diagnostic) => diagnostic.message).join('\n');

    expect(messages).toContain('invalid_facet');
    expect(messages).toContain('available_to');
    expect(messages).toContain('grants_feature');
    expect(messages).toContain('rank');
    expect(messages).toContain('undeclared');
    expect(messages).toContain('missing_kind');
    expect(messages).toContain('missing_relationship');
  });

  it('reports rule source, linked rule, and relationship integrity diagnostics', () => {
    const rootDir = createModuleRootWithRuleIntegrityViolations();

    const result = checkSystemModuleRoot(pathToFileURL(rootDir + path.sep));
    const ruleDiagnostics = result.diagnostics.filter(
      (diagnostic) => diagnostic.code === 'module_rule_invalid'
    );
    const messages = ruleDiagnostics.map((diagnostic) => diagnostic.message).join('\n');

    expect(hasModuleErrors(ruleDiagnostics)).toBe(true);
    expect(messages).toContain('missing_source');
    expect(messages).toContain('missing_rule');
    expect(messages).toContain('grants_feature');
    expect(messages).toContain('missing_feature');
    expect(messages).toContain('undeclared');
    expect(messages).toContain('missing_relationship');
  });

  it('reports malformed multi-document rule files at the rule file level', () => {
    const rootDir = createModuleRootWithMalformedMultiDocumentRule();

    const result = checkSystemModuleRoot(pathToFileURL(rootDir + path.sep));

    expect(result.diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'module_rule_invalid',
          file: 'rules/core-rules.yaml',
          message: expect.stringContaining('Invalid rule document')
        })
      ])
    );
  });

  it('preserves per-record-file provenance for multi-file compendium diagnostics', () => {
    const rootDir = createModuleRootWithMultiFileRecordViolation();

    const result = checkSystemModuleRoot(pathToFileURL(rootDir + path.sep));

    expect(result.diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'module_compendium_invalid',
          file: 'compendium/records-extra.yaml',
          message: expect.stringContaining('invalid_facet')
        })
      ])
    );
    expect(result.diagnostics).not.toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'module_compendium_invalid',
          file: 'compendium/records.yaml',
          message: expect.stringContaining('invalid_facet')
        })
      ])
    );
  });

  it('reports duplicate compendium record ids across record files', () => {
    const rootDir = createModuleRootWithDuplicateCompendiumRecordIds();

    const result = checkSystemModuleRoot(pathToFileURL(rootDir + path.sep));

    expect(result.diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'module_compendium_invalid',
          file: 'compendium/records-extra.yaml',
          message: 'Duplicate compendium record id "class:fighter"',
          related: expect.arrayContaining([
            expect.objectContaining({
              file: 'compendium/records.yaml',
              path: 'records[0].id',
              message: 'First declaration'
            })
          ])
        })
      ])
    );
    expect(hasModuleErrors(result.diagnostics)).toBe(true);
  });

  it('reports duplicate play bundle recipe ids', () => {
    const rootDir = createModuleRootWithDuplicateRecipeIds();

    const result = checkSystemModuleRoot(pathToFileURL(rootDir + path.sep));

    expect(result.diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'module_compendium_invalid',
          file: 'compendium/recipes.yaml',
          path: 'recipes[1].id',
          message: 'Duplicate play bundle recipe id "starter_class_reference"',
          related: expect.arrayContaining([
            expect.objectContaining({
              file: 'compendium/recipes.yaml',
              path: 'recipes[0].id',
              message: 'First declaration'
            })
          ])
        })
      ])
    );
    expect(hasModuleErrors(result.diagnostics)).toBe(true);
  });

  it('requires rules_compendium_access when compendium is declared', () => {
    const rootDir = createModuleRootWithCompendiumMissingCapability();

    const result = checkSystemModuleRoot(pathToFileURL(rootDir + path.sep));

    expect(result.diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'module_manifest_invalid',
          file: 'module.yaml',
          message: expect.stringContaining(
            'compendium requires capabilities.families to include "rules_compendium_access"'
          )
        })
      ])
    );
    expect(hasModuleErrors(result.diagnostics)).toBe(true);
  });

  it('rejects rules_compendium_access without a compendium block', () => {
    const rootDir = createModuleRootWithCapabilityMissingCompendium();

    const result = checkSystemModuleRoot(pathToFileURL(rootDir + path.sep));

    expect(result.diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'module_manifest_invalid',
          file: 'module.yaml',
          message: expect.stringContaining(
            'rules_compendium_access requires a compendium block'
          )
        })
      ])
    );
    expect(hasModuleErrors(result.diagnostics)).toBe(true);
  });

  it('surfaces unknown advancement-derived-state providers during module inspection', () => {
    const result = checkSystemModuleRoot(
      pathToFileURL(createModuleRootWithAdvancementDerivedStateProvider('unknown_provider') + path.sep)
    );

    expect(result.diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'module_advancement_derived_actor_state_provider_invalid',
          message: expect.stringContaining(
            'Unknown advancement-derived-state provider: unknown_provider'
          ),
          file: 'module.yaml',
          path: 'capabilities.advancementDerivedActorState.provider'
        })
      ])
    );
    expect(hasModuleErrors(result.diagnostics)).toBe(true);
  });

  it('still reports malformed example documents when state definitions fail to load', () => {
    const rootDir = createBrokenModuleRoot();
    mkdirSync(path.join(rootDir, 'examples'), { recursive: true });
    writeFileSync(
      path.join(rootDir, 'examples', 'malformed.yaml'),
      [
        'id: malformed',
        'kind: resolution',
        'request: ['
      ].join('\n')
    );

    const result = checkSystemModuleRoot(pathToFileURL(rootDir + path.sep));

    expect(result.diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'module_example_invalid',
          file: 'examples/malformed.yaml'
        })
      ])
    );
  });

  it('still validates rule and resolution references when state definitions fail to load', () => {
    const rootDir = createModuleRootWithBrokenStateDefinitionsAndExamples({
      'partial_reference.yaml': [
        'id: partial_reference',
        'kind: resolution',
        'ruleIds:',
        '  - missing_rule',
        'characters:',
        '  - id: scout_1',
        '    role: actor',
        '    moduleSheet:',
        '      identity:',
        '        name: Nim',
        '        archetype: Scout',
        '      narrative:',
        '        origin: Road camp',
        '      mechanics:',
        '        core:',
        '          focus: awareness',
        'request:',
        '  method: check',
        '  payload:',
        '    profileId: missing_profile',
        '    actorSubject:',
        '      kind: character',
        '      id: scout_1',
        '    actor:',
        '      source: passive',
        '      reasonCode: partial_reference',
        '    target:',
        '      kind: dc',
        '      value: 14',
        '      visibility: hidden',
        'expect:',
        '  classification: success'
      ].join('\n')
    });

    const result = checkSystemModuleRoot(pathToFileURL(rootDir + path.sep));

    expect(result.diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'module_example_invalid',
          file: 'examples/partial_reference.yaml',
          message: expect.stringContaining('Unknown rule id "missing_rule"')
        }),
        expect.objectContaining({
          code: 'module_example_invalid',
          file: 'examples/partial_reference.yaml',
          message: expect.stringContaining('Unknown resolution profile id "missing_profile"')
        })
      ])
    );
  });

  it('still reports cadence-to-resolution linkage when state definitions fail to load', () => {
    const rootDir = createModuleRootWithBrokenStateDefinitionsAndExamples({});

    writeFileSync(
      path.join(rootDir, 'cadence', 'definitions.yaml'),
      [
        'initiative:',
        '  mode: profile',
        '  profileId: missing_profile',
        'counters:',
        '  - id: round',
        'actionSlots: []',
        'travelPaces: []',
        'restKinds: []'
      ].join('\n'),
      'utf8'
    );

    const result = checkSystemModuleRoot(pathToFileURL(rootDir + path.sep));

    expect(result.diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'module_character_state_invalid',
          file: 'schema/resources.yaml'
        }),
        expect.objectContaining({
          code: 'module_cadence_invalid',
          message: expect.stringContaining('missing_profile')
        })
      ])
    );
  });

  it('formats diagnostics in a normalized way', () => {
    const output = formatModuleDiagnostics([
      {
        severity: 'error',
        code: 'module_missing_file',
        message: 'Missing required file',
        file: 'schema/character.yaml',
        rootDir: '/tmp/example-fantasy/0.2.0'
      }
    ]);

    expect(output).toContain('ERROR');
    expect(output).toContain('module_missing_file');
    expect(output).toContain('schema/character.yaml');
    expect(hasModuleErrors([
      {
        severity: 'error',
        code: 'module_missing_file',
        message: 'Missing required file',
        file: 'schema/character.yaml',
        rootDir: '/tmp/example-fantasy/0.2.0'
      }
    ])).toBe(true);
  });

  it('keeps examples authoring-only and outside module.yaml', () => {
    const system = loadSystemModule(
      new URL('../../systems/example-fantasy/0.2.0/', import.meta.url)
    );

    expect(system).not.toHaveProperty('examples');
  });

  it('surfaces invalid example references through the shared module-check path', () => {
    const rootDir = createModuleRootWithExamples({
      'bad_reference.yaml': [
        'id: bad_reference',
        'kind: resolution',
        'ruleIds:',
        '  - missing_rule',
        'characters:',
        '  - id: scout_1',
        '    role: actor',
        '    moduleSheet:',
        '      identity:',
        '        name: Nim',
        '        archetype: Scout',
        '      narrative:',
        '        origin: Road camp',
        '      mechanics:',
        '        core:',
        '          focus: awareness',
        'request:',
        '  method: check',
        '  payload:',
        '    profileId: missing_profile',
        '    actorSubject:',
        '      kind: character',
        '      id: missing_character',
        '    actor:',
        '      source: passive',
        '      reasonCode: invalid_reference',
        '    target:',
        '      kind: dc',
        '      value: 14',
        '      visibility: hidden',
        'expect:',
        '  classification: success'
      ].join('\n')
    });

    const result = checkSystemModuleRoot(pathToFileURL(rootDir + path.sep));

    expect(result.diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'module_example_invalid',
          file: 'examples/bad_reference.yaml',
          message: expect.stringContaining('Unknown resolution actorSubject')
        })
      ])
    );
    expect(hasModuleErrors(result.diagnostics)).toBe(true);
  });

  it('validates bundled example character sheets through the shared module-check path', () => {
    const rootDir = createModuleRootWithExamples({
      'bad_sheet.yaml': [
        'id: bad_sheet',
        'kind: resolution',
        'characters:',
        '  - id: scout_1',
        '    role: actor',
        '    moduleSheet:',
        '      identity:',
        '        name: Nim',
        '        archetype: Scout',
        '      mechanics:',
        '        core:',
        '          focus: awareness',
        'request:',
        '  method: check',
        '  payload:',
        '    profileId: stealth',
        '    actorSubject:',
        '      kind: character',
        '      id: scout_1',
        '    actor:',
        '      source: passive',
        '      reasonCode: bad_sheet',
        '    target:',
        '      kind: dc',
        '      value: 14',
        '      visibility: hidden',
        'expect: {}'
      ].join('\n')
    });

    const result = checkSystemModuleRoot(pathToFileURL(rootDir + path.sep));

    expect(result.diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'module_example_invalid',
          file: 'examples/bad_sheet.yaml',
          path: 'characters[0].moduleSheet',
          message: expect.stringContaining('Character sheet validation failed')
        })
      ])
    );
    expect(hasModuleErrors(result.diagnostics)).toBe(true);
  });

  it('rejects malformed cadence example commands through the shared module-check path', () => {
    const rootDir = createModuleRootWithExamples({
      'bad_cadence.yaml': [
        'id: bad_cadence',
        'kind: cadence',
        'characters:',
        '  - id: scout_1',
        '    role: actor',
        '    moduleSheet:',
        '      identity:',
        '        name: Nim',
        '        archetype: Scout',
        '      narrative:',
        '        origin: Road camp',
        '      mechanics:',
        '        core:',
        '          focus: awareness',
        'request:',
        '  command:',
        '    kind: start_rest',
        '    restKindId: breather',
        'expect: {}'
      ].join('\n')
    });

    const result = checkSystemModuleRoot(pathToFileURL(rootDir + path.sep));

    expect(result.diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'module_example_invalid',
          file: 'examples/bad_cadence.yaml',
          message: expect.stringContaining('subjects')
        })
      ])
    );
    expect(hasModuleErrors(result.diagnostics)).toBe(true);
  });

  it('validates the richer reference module through checkInstalledModules', () => {
    const result = checkInstalledModules({
      systemsRoot: new URL('../../systems/', import.meta.url),
      target: parseModuleTarget('reference-adventure@0.1.0')
    });

    expect(result.hasErrors).toBe(false);
    expect(result.modules).toHaveLength(1);
    expect(result.modules[0]).toMatchObject({
      id: 'reference-adventure',
      version: '0.1.0'
    });
    expect(formatModuleCheckRun(result)).toContain('reference-adventure@0.1.0');
  });

  it('formats the installed module check output with both bundled modules', () => {
    const result = checkInstalledModules({
      systemsRoot: new URL('../../systems/', import.meta.url)
    });

    expect(formatModuleCheckRun(result)).toContain('reference-adventure@0.1.0');
    expect(formatModuleCheckRun(result)).toContain('example-fantasy@0.2.0');
  });

  it('returns diagnostics instead of throwing for malformed example documents', () => {
    const rootDir = createModuleRootWithExamples({
      'malformed.yaml': [
        'id: malformed',
        'kind: resolution',
        'request: ['
      ].join('\n')
    });

    const result = checkSystemModuleRoot(pathToFileURL(rootDir + path.sep));

    expect(result.diagnostics.length).toBeGreaterThan(0);
    expect(result.diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'module_example_invalid',
          file: 'examples/malformed.yaml'
        })
      ])
    );
  });

  it('normalizes malformed CLI target input', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const originalExitCode = process.exitCode;
    process.exitCode = undefined;

    await runModuleCheckCli(['example-fantasy@']);

    expect(errorSpy).toHaveBeenCalledWith(
      expect.stringContaining('module_target_invalid')
    );
    expect(process.exitCode).toBe(1);

    errorSpy.mockRestore();
    process.exitCode = originalExitCode;
  });
});
