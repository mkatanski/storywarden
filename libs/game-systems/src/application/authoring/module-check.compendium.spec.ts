import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { hasModuleErrors } from '../../domain/module-diagnostics';
import { checkSystemModuleRoot } from './module-check';
import { builtInModuleCheck } from '../../testing/providers';

function createModuleRootWithBrokenCompendium() {
  const sourceRoot = fileURLToPath(
    new URL('../../../../../systems/example-fantasy/0.2.0/', import.meta.url)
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

function createModuleRootWithMissingCompendiumPath() {
  const sourceRoot = fileURLToPath(
    new URL('../../../../../systems/example-fantasy/0.2.0/', import.meta.url)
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
    new URL('../../../../../systems/example-fantasy/0.2.0/', import.meta.url)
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
    new URL('../../../../../systems/example-fantasy/0.2.0/', import.meta.url)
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
    new URL('../../../../../systems/example-fantasy/0.2.0/', import.meta.url)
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
    new URL('../../../../../systems/example-fantasy/0.2.0/', import.meta.url)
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
    new URL('../../../../../systems/example-fantasy/0.2.0/', import.meta.url)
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
    new URL('../../../../../systems/example-fantasy/0.2.0/', import.meta.url)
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
    new URL('../../../../../systems/example-fantasy/0.2.0/', import.meta.url)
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

describe('module diagnostics', () => {
  it('surfaces compendium validation diagnostics through module-check', () => {
    const rootDir = createModuleRootWithBrokenCompendium();

    const result = checkSystemModuleRoot(pathToFileURL(rootDir + path.sep), builtInModuleCheck);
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

    const result = checkSystemModuleRoot(pathToFileURL(rootDir + path.sep), builtInModuleCheck);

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

    const result = checkSystemModuleRoot(pathToFileURL(rootDir + path.sep), builtInModuleCheck);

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

    const result = checkSystemModuleRoot(pathToFileURL(rootDir + path.sep), builtInModuleCheck);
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

    const result = checkSystemModuleRoot(pathToFileURL(rootDir + path.sep), builtInModuleCheck);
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

    const result = checkSystemModuleRoot(pathToFileURL(rootDir + path.sep), builtInModuleCheck);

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

    const result = checkSystemModuleRoot(pathToFileURL(rootDir + path.sep), builtInModuleCheck);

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

    const result = checkSystemModuleRoot(pathToFileURL(rootDir + path.sep), builtInModuleCheck);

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

    const result = checkSystemModuleRoot(pathToFileURL(rootDir + path.sep), builtInModuleCheck);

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
});
