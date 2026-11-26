import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, it } from 'vitest';
import { expect } from '../support/expect.js';
import { loadSystemModule } from '../../src/modules/module-loader.js';
import { createModuleRoot, writeCompendiumBundle } from './support/module-loader-fixtures.js';

describe('loadSystemModule', () => {
  it('loads explicit phase 1 capability family declarations from the module manifest', () => {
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
      [
        'canonicalAdvancementPath: /mechanics/advancement',
        'lookupRoles:',
        '  classTrackSource: required',
        '  breakpointResolution: required',
        '  progressionScaling: required',
        '  grantedFeatureResolution: required',
        'compatibility:',
        '  derivedCacheLayout: dnd5e_srd_v1'
      ].join('\n'),
      'utf8'
    );

    const system = loadSystemModule(pathToFileURL(moduleRoot + path.sep));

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
      [
        'canonicalAdvancementPath: /mechanics/advancement',
        'lookupRoles:',
        '  classTrackSource: required',
        '  breakpointResolution: required',
        '  progressionScaling: required',
        '  grantedFeatureResolution: required',
        'compatibility:',
        '  derivedCacheLayout: dnd5e_srd_v1'
      ].join('\n'),
      'utf8'
    );

    const system = loadSystemModule(pathToFileURL(moduleRoot + path.sep));

    expect(system.advancementDerivedActorState).toEqual({
      provider: 'dnd5e_srd_v1',
      configPath: expect.stringContaining('capabilities/advancement-derived-state.yaml'),
      config: {
        canonicalAdvancementPath: '/mechanics/advancement',
        lookupRoles: {
          classTrackSource: 'required',
          breakpointResolution: 'required',
          progressionScaling: 'required',
          grantedFeatureResolution: 'required'
        },
        compatibility: {
          derivedCacheLayout: 'dnd5e_srd_v1'
        }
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
      [
        'canonicalAdvancementPath: /mechanics/advancement',
        'lookupRoles: {}',
        'compatibility:',
        '  derivedCacheLayout: dnd5e_srd_v1'
      ].join('\n'),
      'utf8'
    );

    expect(() => loadSystemModule(pathToFileURL(moduleRoot + path.sep))).toThrowError(
      /Unknown advancement-derived-state provider: unknown_provider/
    );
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

    expect(() => loadSystemModule(pathToFileURL(moduleRoot + path.sep))).toThrowError(
      /Duplicate capability family id: rules_compendium_access/
    );
  });
});
