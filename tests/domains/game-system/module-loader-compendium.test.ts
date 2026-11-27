import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, it } from 'vitest';
import { expect } from '../../support/expect.js';
import { loadSystemModule } from '#domains/game-system/module-loader.js';
import {
  createModuleRoot,
  createRuleFileLines,
  writeCompendiumBundle
} from './support/module-loader-fixtures.js';
import { builtInAdvancementProviders } from '#use-cases/scopes/advancement-providers.js';

describe('loadSystemModule', () => {
  it('loads a module with enriched rules metadata, compendium records, and bundle recipes', () => {
    const moduleRoot = createModuleRoot({
      rulesPaths: ['rules/ability_checks.yaml', 'rules/initiative.yaml'],
      effectsDocumentLines: ['effects: []'],
      extraTopLevelLines: [
        'capabilities:',
        '  families:',
        '    - rules_compendium_access',
        'compendium:',
        '  definitions: compendium/definitions.yaml',
        '  sources: compendium/sources.yaml',
        '  records:',
        '    - compendium/records.yaml',
        '  recipes: compendium/recipes.yaml'
      ],
      ruleFileLines: createRuleFileLines({
        linkedRules: ['initiative'],
        relationships: [
          {
            kind: 'cross_reference',
            targetKind: 'rules_section',
            targetId: 'initiative'
          }
        ]
      })
    });

    writeFileSync(
      path.join(moduleRoot, 'rules', 'initiative.yaml'),
      createRuleFileLines({
        id: 'initiative',
        title: 'Initiative',
        summary: 'Combat turn order for the module.',
        text: 'Roll initiative at the start of combat and act in descending order.',
        sectionType: 'combat_procedure',
        tags: ['combat', 'order'],
        linkedRules: ['ability_checks'],
        relationships: [
          {
            kind: 'cross_reference',
            targetKind: 'rules_section',
            targetId: 'ability_checks'
          }
        ],
        locator: 'Initiative'
      }).join('\n')
    );

    writeCompendiumBundle(moduleRoot, {
      definitionsLines: [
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
        'relationshipKinds:',
        '  - id: grants_feature',
        '    sourceKinds:',
        '      - class',
        '    targetKinds:',
        '      - feature',
        '  - id: cross_reference',
        '    sourceKinds:',
        '      - rules_section',
        '    targetKinds:',
        '      - rules_section'
      ],
      sourcesLines: [
        'sources:',
        '  - id: core_rules',
        '    title: Core Rules',
        '    locator: Chapter 1'
      ],
      recordsLines: [
        'records:',
        '  - kind: class',
        '    id: fighter',
        '    name: Fighter',
        '    aliases: []',
        '    summary: Martial expert who thrives in direct combat.',
        '    text: Fighters master arms, armor, and battlefield control.',
        '    tags:',
        '      - martial',
        '    facets:',
        '      - key: role',
        '        type: string',
        '        value: defender',
        '    linkedRules:',
        '      - kind: rules_section',
        '        id: ability_checks',
        '    relationships:',
        '      - kind: grants_feature',
        '        target:',
        '          kind: feature',
        '          id: second_wind',
        '        qualifiers: []',
        '    source:',
        '      - sourceId: core_rules',
        '        citation: Core Rules',
        '        locator: Class Chapter',
        '    data:',
        '      hitDie: d10',
        '  - kind: feature',
        '    id: second_wind',
        '    name: Second Wind',
        '    aliases: []',
        '    summary: Recover resolve in the middle of a fight.',
        '    tags:',
        '      - recovery',
        '    facets:',
        '      - key: tier',
        '        type: number',
        '        value: 1',
        '    linkedRules:',
        '      - kind: rules_section',
        '        id: initiative',
        '    relationships: []',
        '    source:',
        '      - sourceId: core_rules',
        '        citation: Core Rules',
        '        locator: Feature Chapter',
        '    data:',
        '      level: 1'
      ],
      recipesLines: [
        'recipes:',
        '  - id: starter_class_package',
        '    seedKinds:',
        '      - class',
        '    includeDirectLinkedRules: true',
        '    relationshipKinds:',
        '      - grants_feature',
        '    allowFollowupHop: true',
        '    maxRecords: 6',
        '    maxRulesSections: 6',
        '    maxRelationships: 6'
      ],
      schemaFiles: {
        'class.schema.yaml': [
          'type: object',
          'required:',
          '  - hitDie',
          'properties:',
          '  hitDie:',
          '    type: string',
          '    minLength: 2',
          'additionalProperties: false'
        ],
        'feature.schema.yaml': [
          'type: object',
          'required:',
          '  - level',
          'properties:',
          '  level:',
          '    type: integer',
          '    minimum: 1',
          'additionalProperties: false'
        ]
      }
    });

    const system = loadSystemModule(
      pathToFileURL(moduleRoot + path.sep),
      builtInAdvancementProviders
    );

    expect(system.rules).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: 'ability_checks',
          summary: 'Core guidance for uncertain actions.',
          sectionType: 'procedure',
          tags: ['core', 'resolution'],
          linkedRules: [{ kind: 'rules_section', id: 'initiative' }],
          relationships: [
            expect.objectContaining({
              kind: 'cross_reference',
              target: { kind: 'rules_section', id: 'initiative' }
            })
          ],
          source: [
            expect.objectContaining({
              sourceId: 'core_rules'
            })
          ]
        })
      ])
    );
    expect(system.compendium).toEqual(
      expect.objectContaining({
        definitions: expect.objectContaining({
          kinds: expect.arrayContaining([
            expect.objectContaining({ id: 'class' }),
            expect.objectContaining({ id: 'feature' })
          ])
        }),
        records: expect.arrayContaining([
          expect.objectContaining({
            kind: 'class',
            id: 'fighter',
            linkedRules: [{ kind: 'rules_section', id: 'ability_checks' }]
          }),
          expect.objectContaining({
            kind: 'feature',
            id: 'second_wind'
          })
        ]),
        recipes: [
          expect.objectContaining({
            id: 'starter_class_package',
            relationshipKinds: ['grants_feature']
          })
        ]
      })
    );
  });

  it('rejects undeclared kinds, bad linked rules, and unknown relationship targets', () => {
    const moduleRoot = createModuleRoot({
      effectsDocumentLines: ['effects: []'],
      extraTopLevelLines: [
        'capabilities:',
        '  families:',
        '    - rules_compendium_access',
        'compendium:',
        '  definitions: compendium/definitions.yaml',
        '  sources: compendium/sources.yaml',
        '  records:',
        '    - compendium/records.yaml',
        '  recipes: compendium/recipes.yaml'
      ],
      ruleFileLines: createRuleFileLines()
    });

    writeCompendiumBundle(moduleRoot, {
      definitionsLines: [
        'kinds:',
        '  - id: class',
        '    dataSchema: schema/class.schema.yaml',
        '    relationshipKinds:',
        '      - grants_feature',
        '  - id: feature',
        '    dataSchema: schema/feature.schema.yaml',
        'relationshipKinds:',
        '  - id: grants_feature',
        '    sourceKinds:',
        '      - class',
        '      - spell',
        '    targetKinds:',
        '      - feature'
      ],
      sourcesLines: ['sources:', '  - id: core_rules', '    title: Core Rules'],
      recordsLines: [
        'records:',
        '  - kind: spell',
        '    id: ember_dart',
        '    name: Ember Dart',
        '    aliases: []',
        '    summary: A quick burst of fire.',
        '    tags: []',
        '    facets: []',
        '    linkedRules:',
        '      - kind: rules_section',
        '        id: missing_rule',
        '    relationships:',
        '      - kind: grants_feature',
        '        target:',
        '          kind: feature',
        '          id: missing',
        '        qualifiers: []',
        '    source:',
        '      - sourceId: core_rules',
        '        citation: Core Rules',
        '    data:',
        '      level: 1'
      ],
      recipesLines: ['recipes: []'],
      schemaFiles: {
        'class.schema.yaml': ['type: object', 'properties: {}', 'additionalProperties: true'],
        'feature.schema.yaml': ['type: object', 'properties: {}', 'additionalProperties: true']
      }
    });

    expect(() =>
      loadSystemModule(pathToFileURL(moduleRoot + path.sep), builtInAdvancementProviders)
    ).toThrowError(/spell[\s\S]*missing_rule[\s\S]*missing/i);
  });

  it('rejects duplicate compendium record ids across record files', () => {
    const moduleRoot = createModuleRoot({
      effectsDocumentLines: ['effects: []'],
      extraTopLevelLines: [
        'capabilities:',
        '  families:',
        '    - rules_compendium_access',
        'compendium:',
        '  definitions: compendium/definitions.yaml',
        '  sources: compendium/sources.yaml',
        '  records:',
        '    - compendium/records.yaml',
        '    - compendium/records-extra.yaml',
        '  recipes: compendium/recipes.yaml'
      ]
    });

    writeCompendiumBundle(moduleRoot, {
      definitionsLines: [
        'kinds:',
        '  - id: class',
        '    dataSchema: schema/class.schema.yaml',
        '    filterableFacetKeys:',
        '      - role',
        'relationshipKinds: []'
      ],
      sourcesLines: ['sources:', '  - id: core_rules', '    title: Core Rules'],
      recordsLines: [
        'records:',
        '  - kind: class',
        '    id: fighter',
        '    name: Fighter',
        '    aliases: []',
        '    summary: First fighter declaration.',
        '    tags: []',
        '    facets:',
        '      - key: role',
        '        type: string',
        '        value: defender',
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
    writeFileSync(
      path.join(moduleRoot, 'compendium', 'records-extra.yaml'),
      [
        'records:',
        '  - kind: class',
        '    id: fighter',
        '    name: Fighter Duplicate',
        '    aliases: []',
        '    summary: Second fighter declaration.',
        '    tags: []',
        '    facets:',
        '      - key: role',
        '        type: string',
        '        value: striker',
        '    linkedRules: []',
        '    relationships: []',
        '    source:',
        '      - sourceId: core_rules',
        '        citation: Core Rules',
        '    data:',
        '      hitDie: d10'
      ].join('\n')
    );

    expect(() =>
      loadSystemModule(pathToFileURL(moduleRoot + path.sep), builtInAdvancementProviders)
    ).toThrowError(/Duplicate compendium record id "class:fighter"/);
  });

  it('requires rules_compendium_access when compendium is declared', () => {
    const moduleRoot = createModuleRoot({
      effectsDocumentLines: ['effects: []'],
      extraTopLevelLines: [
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

    expect(() =>
      loadSystemModule(pathToFileURL(moduleRoot + path.sep), builtInAdvancementProviders)
    ).toThrowError(
      /compendium requires capabilities\.families to include "rules_compendium_access"/
    );
  });

  it('rejects rules_compendium_access without a compendium block', () => {
    const moduleRoot = createModuleRoot({
      effectsDocumentLines: ['effects: []'],
      extraTopLevelLines: ['capabilities:', '  families:', '    - rules_compendium_access']
    });

    expect(() =>
      loadSystemModule(pathToFileURL(moduleRoot + path.sep), builtInAdvancementProviders)
    ).toThrowError(/rules_compendium_access requires a compendium block/);
  });
});
