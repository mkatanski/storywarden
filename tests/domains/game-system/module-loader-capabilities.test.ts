import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, it } from 'vitest';
import { expect } from '../../support/expect.js';
import { loadSystemModule } from '#domains/game-system/module-loader.js';
import { createModuleRoot, writeCompendiumBundle } from './support/module-loader-fixtures.js';
import { builtInAdvancementProviders } from '#use-cases/scopes/advancement-providers.js';
import type { AdvancementDerivedStateProviderRegistry } from '#domains/actors/index.js';

describe('loadSystemModule', () => {
  it('loads every capability family declared in the module manifest', () => {
    const moduleRoot = createModuleRoot({
      effectsDocumentLines: ['effects: []'],
      extraTopLevelLines: [
        'capabilities:',
        '  families:',
        '    - rules_compendium_access',
        '    - advancement_derived_actor_state',
        '    - owned_runtime_collections',
        '    - entity_instantiation',
        '  advancementDerivedActorState:',
        '    provider: dnd5e_srd_v1',
        '    config: capabilities/advancement-derived-state.yaml',
        'compendium:',
        '  definitions: compendium/definitions.yaml',
        '  sources: compendium/sources.yaml',
        '  records:',
        '    - compendium/records.yaml',
        '  recipes: compendium/recipes.yaml'
      ]
    });

    writeCompendiumBundle(moduleRoot, {
      definitionsLines: [
        'kinds:',
        '  - id: class',
        '    dataSchema: schema/class.schema.yaml',
        'relationshipKinds: []'
      ],
      sourcesLines: ['sources:', '  - id: core_rules', '    title: Core Rules'],
      recordsLines: [
        'records:',
        '  - kind: class',
        '    id: fighter',
        '    name: Fighter',
        '    aliases: []',
        '    summary: Martial expert.',
        '    tags: []',
        '    facets: []',
        '    linkedRules: []',
        '    relationships: []',
        '    source:',
        '      - sourceId: core_rules',
        '        citation: Core Rules',
        '    data:',
        '      hitDie: d10'
      ],
      recipesLines: ['recipes: []'],
      schemaFiles: {
        'class.schema.yaml': [
          'type: object',
          'required:',
          '  - hitDie',
          'properties:',
          '  hitDie:',
          '    type: string',
          'additionalProperties: false'
        ]
      }
    });
    const capabilitiesRoot = path.join(moduleRoot, 'capabilities');
    mkdirSync(capabilitiesRoot, { recursive: true });
    writeFileSync(
      path.join(capabilitiesRoot, 'advancement-derived-state.yaml'),
      'canonicalAdvancementPath: /mechanics/advancement',
      'utf8'
    );

    const system = loadSystemModule(
      pathToFileURL(moduleRoot + path.sep),
      builtInAdvancementProviders
    );

    expect(system.capabilities).toEqual({
      families: [
        'rules_compendium_access',
        'advancement_derived_actor_state',
        'owned_runtime_collections',
        'entity_instantiation'
      ],
      advancementDerivedActorState: {
        provider: 'dnd5e_srd_v1',
        config: 'capabilities/advancement-derived-state.yaml'
      }
    });
  });

  it('loads advancement-derived-state provider config without hardcoding authored kind ids', () => {
    const moduleRoot = createModuleRoot({
      effectsDocumentLines: ['effects: []'],
      extraTopLevelLines: [
        'capabilities:',
        '  families:',
        '    - advancement_derived_actor_state',
        '  advancementDerivedActorState:',
        '    provider: dnd5e_srd_v1',
        '    config: capabilities/advancement-derived-state.yaml'
      ]
    });

    const capabilitiesRoot = path.join(moduleRoot, 'capabilities');
    mkdirSync(capabilitiesRoot, { recursive: true });
    writeFileSync(
      path.join(capabilitiesRoot, 'advancement-derived-state.yaml'),
      'canonicalAdvancementPath: /mechanics/advancement',
      'utf8'
    );

    const system = loadSystemModule(
      pathToFileURL(moduleRoot + path.sep),
      builtInAdvancementProviders
    );

    expect(system.advancementDerivedActorState).toEqual({
      provider: 'dnd5e_srd_v1',
      configPath: expect.stringContaining('capabilities/advancement-derived-state.yaml'),
      config: {
        canonicalAdvancementPath: '/mechanics/advancement'
      }
    });
  });

  it('rejects unknown advancement-derived-state providers during module load', () => {
    const moduleRoot = createModuleRoot({
      effectsDocumentLines: ['effects: []'],
      extraTopLevelLines: [
        'capabilities:',
        '  families:',
        '    - advancement_derived_actor_state',
        '  advancementDerivedActorState:',
        '    provider: unknown_provider',
        '    config: capabilities/advancement-derived-state.yaml'
      ]
    });

    const capabilitiesRoot = path.join(moduleRoot, 'capabilities');
    mkdirSync(capabilitiesRoot, { recursive: true });
    writeFileSync(
      path.join(capabilitiesRoot, 'advancement-derived-state.yaml'),
      'canonicalAdvancementPath: /mechanics/advancement',
      'utf8'
    );

    expect(() =>
      loadSystemModule(pathToFileURL(moduleRoot + path.sep), builtInAdvancementProviders)
    ).toThrowError(/Unknown advancement-derived-state provider: unknown_provider/);
  });

  it('knows only the advancement providers of the registry it is given', () => {
    const moduleRoot = createModuleRoot({
      effectsDocumentLines: ['effects: []'],
      extraTopLevelLines: [
        'capabilities:',
        '  families:',
        '    - advancement_derived_actor_state',
        '  advancementDerivedActorState:',
        '    provider: custom_provider',
        '    config: capabilities/advancement-derived-state.yaml'
      ]
    });
    const customProviders: AdvancementDerivedStateProviderRegistry = {
      custom_provider: {
        id: 'custom_provider',
        version: '1',
        compile: () => {
          throw new Error('not compiled by module validation');
        }
      }
    };

    mkdirSync(path.join(moduleRoot, 'capabilities'), { recursive: true });
    writeFileSync(
      path.join(moduleRoot, 'capabilities', 'advancement-derived-state.yaml'),
      'canonicalAdvancementPath: /mechanics/advancement',
      'utf8'
    );

    expect(
      loadSystemModule(pathToFileURL(moduleRoot + path.sep), customProviders)
        .advancementDerivedActorState?.provider
    ).toBe('custom_provider');
    expect(() =>
      loadSystemModule(pathToFileURL(moduleRoot + path.sep), builtInAdvancementProviders)
    ).toThrowError(/Unknown advancement-derived-state provider: custom_provider/);
  });

  it('rejects duplicate capability family declarations in the module manifest', () => {
    const moduleRoot = createModuleRoot({
      extraTopLevelLines: [
        'capabilities:',
        '  families:',
        '    - rules_compendium_access',
        '    - rules_compendium_access'
      ]
    });

    expect(() =>
      loadSystemModule(pathToFileURL(moduleRoot + path.sep), builtInAdvancementProviders)
    ).toThrowError(/Duplicate capability family id: rules_compendium_access/);
  });
});
