import { describe, expectTypeOf, it } from 'vitest';
import type { z } from 'zod';
import { expect } from '../../support/expect.js';
import {
  authoredCompendiumRecordSchema,
  authoredRulesSectionSchema,
  compendiumDefinitionsDocumentSchema,
  compendiumRecordSchema,
  facetValueSchema,
  playBundleRecipeDocumentSchema,
  rulesSectionSchema,
  type LinkedRuleRef
} from '#domains/rules/types.js';

expectTypeOf<LinkedRuleRef>().toEqualTypeOf<{ kind: 'rules_section'; id: string }>();
expectTypeOf<z.infer<typeof rulesSectionSchema>['linkedRules']>().toEqualTypeOf<LinkedRuleRef[]>();
expectTypeOf<z.infer<typeof compendiumRecordSchema>['linkedRules']>().toEqualTypeOf<
  LinkedRuleRef[]
>();

const linkedRulesWithFeature = [
  { kind: 'rules_section', id: 'initiative' },
  { kind: 'feature', id: 'power_strike' }
];

const sectionWithFeatureLink = {
  id: 'combat',
  title: 'Combat',
  text: 'Strike true.',
  linkedRules: linkedRulesWithFeature,
  source: [{ sourceId: 'core', citation: 'Core Rules' }]
};

const recordWithFeatureLink = {
  kind: 'feature',
  id: 'second_wind',
  name: 'Second Wind',
  summary: 'Catch your breath.',
  linkedRules: linkedRulesWithFeature,
  source: [{ sourceId: 'core', citation: 'Core Rules' }],
  data: {}
};

const featureInLinkedRulesIssue = {
  code: 'invalid_value',
  path: ['linkedRules', 1, 'kind'],
  message:
    'linkedRules may only hold rules_section refs, not "feature"; link other kinds through relationships'
};

describe('rules and compendium schemas', () => {
  it('accepts scalar facet values and rejects ref-valued facets', () => {
    expect(
      facetValueSchema.parse({
        key: 'level',
        type: 'number',
        value: 1
      })
    ).toEqual({
      key: 'level',
      type: 'number',
      value: 1
    });

    expect(() =>
      facetValueSchema.parse({
        key: 'class_ref',
        type: 'ref',
        value: { kind: 'class', id: 'wizard' }
      })
    ).toThrowError(/Invalid discriminator value|type/i);
  });

  it('accepts enriched rules sections with linked rules and provenance', () => {
    expect(
      rulesSectionSchema.parse({
        id: 'spellcasting_basics',
        title: 'Spellcasting Basics',
        summary: 'Core spellcasting loop for the module.',
        text: 'Casting a spell uses an action unless a rule says otherwise.',
        sectionType: 'procedure',
        tags: ['magic', 'combat'],
        linkedRules: [{ kind: 'rules_section', id: 'concentration' }],
        source: [
          {
            sourceId: 'srd_core',
            citation: 'SRD Core Rules',
            locator: 'Spellcasting',
            excerptRef: 'spellcasting-basics'
          }
        ]
      })
    ).toEqual(
      expect.objectContaining({
        id: 'spellcasting_basics',
        sectionType: 'procedure'
      })
    );
  });

  it('accepts compendium records, relationship definitions, and play bundle recipes', () => {
    expect(
      compendiumDefinitionsDocumentSchema.parse({
        kinds: [
          {
            id: 'spell',
            dataSchema: 'compendium/schema/spell.schema.yaml',
            filterableFacetKeys: ['level', 'school', 'ritual'],
            relationshipKinds: ['available_to', 'clarified_by']
          }
        ],
        relationshipKinds: [
          {
            id: 'available_to',
            sourceKinds: ['spell'],
            targetKinds: ['class'],
            qualifierKeys: [{ key: 'access_mode', type: 'string' }]
          }
        ]
      })
    ).toEqual(
      expect.objectContaining({
        kinds: [expect.objectContaining({ id: 'spell' })]
      })
    );

    expect(
      compendiumRecordSchema.parse({
        kind: 'spell',
        id: 'ember_dart',
        name: 'Ember Dart',
        aliases: ['ember-dart'],
        summary: 'A quick burst of fire.',
        text: 'You hurl a mote of fire at a creature you can see.',
        facets: [
          { key: 'level', type: 'number', value: 1 },
          { key: 'ritual', type: 'boolean', value: false }
        ],
        relationships: [
          {
            kind: 'available_to',
            target: { kind: 'class', id: 'mage' },
            qualifiers: [{ key: 'access_mode', type: 'string', value: 'prepared' }]
          }
        ],
        linkedRules: [{ kind: 'rules_section', id: 'spellcasting_basics' }],
        source: [{ sourceId: 'srd_core', citation: 'SRD Core Rules' }],
        data: { damage: '1d6 fire' }
      })
    ).toEqual(
      expect.objectContaining({
        kind: 'spell',
        id: 'ember_dart'
      })
    );

    expect(
      playBundleRecipeDocumentSchema.parse({
        recipes: [
          {
            id: 'spell_use',
            seedKinds: ['spell'],
            includeDirectLinkedRules: true,
            relationshipKinds: ['available_to', 'clarified_by'],
            allowFollowupHop: true,
            maxRecords: 6,
            maxRulesSections: 6,
            maxRelationships: 10
          }
        ]
      })
    ).toEqual(
      expect.objectContaining({
        recipes: [expect.objectContaining({ id: 'spell_use' })]
      })
    );
  });

  it('rejects a linkedRules entry that is not a rules_section ref', () => {
    expect(rulesSectionSchema.safeParse(sectionWithFeatureLink).error?.issues).toEqual([
      expect.objectContaining(featureInLinkedRulesIssue)
    ]);
    expect(compendiumRecordSchema.safeParse(recordWithFeatureLink).error?.issues).toEqual([
      expect.objectContaining(featureInLinkedRulesIssue)
    ]);
  });

  it('accepts any pack-scoped ref in authored linkedRules, so module validation can report it', () => {
    expect(authoredRulesSectionSchema.parse(sectionWithFeatureLink).linkedRules).toEqual(
      linkedRulesWithFeature
    );
    expect(authoredCompendiumRecordSchema.parse(recordWithFeatureLink).linkedRules).toEqual(
      linkedRulesWithFeature
    );
  });
});
