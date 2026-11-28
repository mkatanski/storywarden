import { describe, expectTypeOf, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createDatabase, runMigrations } from '@storywarden/core/database';
import { type RulesPack, loadRulesPack } from '../../application/rules-pack';
import type { RulesRepository } from '../../application/ports/rules.repository';
import { DrizzleRulesRepository } from './drizzle-rules.repository';
import type { LinkedRuleRef } from '../../domain/rules.types';
import { drizzleDatabaseOn } from '@storywarden/core/testing';

type CompendiumRulesPack = RulesPack & {
  compendium: NonNullable<RulesPack['compendium']>;
};

type PackRecord = NonNullable<NonNullable<RulesPack['compendium']>['records']>[number];

expectTypeOf<RulesPack['sections'][number]['linkedRules']>().toEqualTypeOf<
  LinkedRuleRef[] | undefined
>();
expectTypeOf<PackRecord['linkedRules']>().toEqualTypeOf<LinkedRuleRef[] | undefined>();

function createCompendiumPack(): CompendiumRulesPack {
  return {
    id: 'demo@0.1.0',
    system: 'demo',
    version: '0.1.0',
    sections: [
      {
        id: 'spellcasting_basics',
        title: 'Spellcasting Basics',
        summary: 'How spells are cast.',
        text: 'Casting a spell uses an action unless a rule says otherwise.',
        sectionType: 'procedure',
        tags: ['magic'],
        linkedRules: [],
        relationships: [],
        source: [{ sourceId: 'core', citation: 'Core Rules' }]
      }
    ],
    compendium: {
      definitions: {
        kinds: [
          {
            id: 'class',
            dataSchema: 'compendium/schema/class.schema.yaml',
            filterableFacetKeys: ['role'],
            relationshipKinds: []
          },
          {
            id: 'spell',
            dataSchema: 'compendium/schema/spell.schema.yaml',
            filterableFacetKeys: ['level', 'school', 'ritual'],
            relationshipKinds: ['available_to']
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
      },
      records: [
        {
          kind: 'class',
          id: 'mage',
          name: 'Mage',
          aliases: ['wizard-like'],
          summary: 'A studied caster.',
          tags: ['arcane'],
          facets: [{ key: 'role', type: 'string', value: 'caster' }],
          linkedRules: [],
          relationships: [],
          source: [{ sourceId: 'core', citation: 'Core Rules' }],
          data: {}
        },
        {
          kind: 'class',
          id: 'priest',
          name: 'Priest',
          aliases: ['cleric-like'],
          summary: 'A devoted miracle worker.',
          tags: ['divine'],
          facets: [{ key: 'role', type: 'string', value: 'support' }],
          linkedRules: [],
          relationships: [],
          source: [{ sourceId: 'core', citation: 'Core Rules' }],
          data: {}
        },
        {
          kind: 'spell',
          id: 'ember_dart',
          name: 'Ember Dart',
          aliases: ['ember-dart'],
          summary: 'A quick burst of fire.',
          text: 'You hurl a mote of fire.',
          tags: ['attack'],
          facets: [
            { key: 'level', type: 'number', value: 1 },
            { key: 'school', type: 'string', value: 'evocation' },
            { key: 'ritual', type: 'boolean', value: false }
          ],
          linkedRules: [{ kind: 'rules_section', id: 'spellcasting_basics' }],
          relationships: [
            {
              kind: 'available_to',
              target: { kind: 'class', id: 'mage' },
              qualifiers: [{ key: 'access_mode', type: 'string', value: 'prepared' }]
            }
          ],
          source: [{ sourceId: 'core', citation: 'Core Rules' }],
          data: {}
        },
        {
          kind: 'spell',
          id: 'soothing_word',
          name: 'Soothing Word',
          aliases: ['soothing-word'],
          summary: 'A calming divine phrase.',
          text: 'You speak a steadying word of grace.',
          tags: ['support'],
          facets: [
            { key: 'level', type: 'number', value: 1 },
            { key: 'school', type: 'string', value: 'enchantment' },
            { key: 'ritual', type: 'boolean', value: false }
          ],
          linkedRules: [],
          relationships: [
            {
              kind: 'available_to',
              target: { kind: 'class', id: 'priest' },
              qualifiers: [{ key: 'access_mode', type: 'string', value: 'known' }]
            }
          ],
          source: [{ sourceId: 'core', citation: 'Core Rules' }],
          data: {}
        }
      ],
      recipes: [
        {
          id: 'spell_use',
          seedKinds: ['spell'],
          includeDirectLinkedRules: true,
          relationshipKinds: ['available_to'],
          allowFollowupHop: false,
          maxRecords: 3,
          maxRulesSections: 2,
          maxRelationships: 2
        }
      ]
    }
  };
}

function requireCompendium(pack: CompendiumRulesPack) {
  const { compendium } = pack;

  if (
    !compendium.records ||
    !compendium.recipes ||
    !compendium.definitions ||
    !compendium.definitions.kinds ||
    !compendium.definitions.relationshipKinds
  ) {
    throw new Error('Expected a fully populated compendium fixture.');
  }

  return {
    records: compendium.records,
    recipes: compendium.recipes,
    definitions: {
      kinds: compendium.definitions.kinds,
      relationshipKinds: compendium.definitions.relationshipKinds
    }
  };
}

describe('DrizzleRulesRepository', () => {
  it('loads a pack and finds sections with exact term search', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'codex-dm-rules-'));
    const file = path.join(dir, 'rules.json');

    writeFileSync(
      file,
      JSON.stringify({
        id: 'demo',
        system: 'demo20',
        version: '0.1.0',
        sections: [
          { id: 'skill-checks', title: 'Skill Checks', text: 'Use stealth when sneaking.' }
        ]
      })
    );

    const db = createDatabase(':memory:');
    runMigrations(db);

    const pack = loadRulesPack(file);
    const service = new DrizzleRulesRepository(drizzleDatabaseOn(db));
    service.indexPack(pack);

    expect(service.search({ packId: 'demo', term: 'stealth' })).toEqual([
      expect.objectContaining({ sectionId: 'skill-checks', title: 'Skill Checks' })
    ]);
  });

  it('replaces removed sections when re-indexing a pack', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);
    const service = new DrizzleRulesRepository(drizzleDatabaseOn(db));

    service.indexPack({
      id: 'demo',
      system: 'demo20',
      version: '0.1.0',
      sections: [
        { id: 'skill-checks', title: 'Skill Checks', text: 'Use stealth when sneaking.' },
        { id: 'initiative', title: 'Initiative', text: 'Act in order.' }
      ]
    });

    service.indexPack({
      id: 'demo',
      system: 'demo20',
      version: '0.2.0',
      sections: [{ id: 'initiative', title: 'Initiative', text: 'Act in strict order.' }]
    });

    expect(
      db.prepare('SELECT COUNT(*) AS count FROM rules_sections WHERE pack_id = ?').get('demo')
    ).toEqual({ count: 1 });
    expect(service.search({ packId: 'demo', term: 'stealth' })).toEqual([]);
    expect(service.search({ packId: 'demo', term: 'strict order' })).toEqual([
      expect.objectContaining({ sectionId: 'initiative', title: 'Initiative' })
    ]);
  });

  it('searches only the pack it names', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);
    const service = new DrizzleRulesRepository(drizzleDatabaseOn(db));

    service.indexPack({
      id: 'demo@0.1.0',
      system: 'demo',
      version: '0.1.0',
      sections: [{ id: 'combat', title: 'Combat Rules', text: 'Use focus to hold the line.' }]
    });
    service.indexPack({
      id: 'other@0.1.0',
      system: 'other',
      version: '0.1.0',
      sections: [{ id: 'magic', title: 'Magic Rules', text: 'Use focus to shape a spell.' }]
    });

    expect(service.search({ packId: 'demo@0.1.0', term: 'focus' })).toEqual([
      expect.objectContaining({ packId: 'demo@0.1.0', sectionId: 'combat' })
    ]);
    expect(service.search({ packId: 'other@0.1.0', term: 'focus' })).toEqual([
      expect.objectContaining({ packId: 'other@0.1.0', sectionId: 'magic' })
    ]);
    expect(service.search({ packId: 'demo@0.1.0', term: 'spell' })).toEqual([]);
    expect(service.search({ packId: 'missing@0.1.0', term: 'focus' })).toEqual([]);
  });

  it('takes the pack id of every search and lookup as a required string', () => {
    // A rules lookup must stay inside the campaign's pinned pack, so no lookup compiles without
    // naming one.
    expectTypeOf<Parameters<RulesRepository['search']>[0]>().toEqualTypeOf<{
      packId: string;
      term: string;
    }>();
    expectTypeOf<
      Parameters<RulesRepository['getCompendiumEntry']>[0]['packId']
    >().toEqualTypeOf<string>();
    expectTypeOf<
      Parameters<RulesRepository['searchCompendium']>[0]['packId']
    >().toEqualTypeOf<string>();
    expectTypeOf<Parameters<RulesRepository['getRelated']>[0]['packId']>().toEqualTypeOf<string>();
    expectTypeOf<
      Parameters<RulesRepository['buildPlayBundle']>[0]['packId']
    >().toEqualTypeOf<string>();
  });

  it('indexes enriched rules metadata and exact compendium lookup by id, name, and alias', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);
    const service = new DrizzleRulesRepository(drizzleDatabaseOn(db));

    service.indexPack(createCompendiumPack());

    expect(
      db
        .prepare(
          `SELECT summary, section_type AS sectionType, tags_json AS tagsJson
         FROM rules_sections
         WHERE pack_id = ? AND section_id = ?`
        )
        .get('demo@0.1.0', 'spellcasting_basics')
    ).toEqual({
      summary: 'How spells are cast.',
      sectionType: 'procedure',
      tagsJson: '["magic"]'
    });

    expect(
      service.getCompendiumEntry({
        packId: 'demo@0.1.0',
        kind: 'spell',
        idOrName: 'ember_dart'
      })
    ).toEqual(expect.objectContaining({ kind: 'spell', id: 'ember_dart' }));

    expect(
      service.getCompendiumEntry({
        packId: 'demo@0.1.0',
        kind: 'spell',
        idOrName: 'Ember Dart'
      })
    ).toEqual(expect.objectContaining({ kind: 'spell', id: 'ember_dart' }));

    expect(
      service.getCompendiumEntry({
        packId: 'demo@0.1.0',
        kind: 'spell',
        idOrName: 'ember-dart'
      })
    ).toEqual(expect.objectContaining({ kind: 'spell', id: 'ember_dart' }));
  });

  it('searches rules sections across title, summary, and text', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);
    const service = new DrizzleRulesRepository(drizzleDatabaseOn(db));

    service.indexPack(createCompendiumPack());

    expect(service.search({ packId: 'demo@0.1.0', term: 'spells are cast' })).toEqual([
      expect.objectContaining({
        packId: 'demo@0.1.0',
        sectionId: 'spellcasting_basics',
        title: 'Spellcasting Basics'
      })
    ]);
  });

  it('filters compendium records by scalar facets and traverses relationships separately', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);
    const service = new DrizzleRulesRepository(drizzleDatabaseOn(db));

    service.indexPack(createCompendiumPack());

    expect(
      service.searchCompendium({
        packId: 'demo@0.1.0',
        kind: 'spell',
        filters: [{ key: 'level', equals: 1 }]
      })
    ).toEqual([
      expect.objectContaining({ kind: 'spell', id: 'ember_dart' }),
      expect.objectContaining({ kind: 'spell', id: 'soothing_word' })
    ]);

    expect(
      service.searchCompendium({
        packId: 'demo@0.1.0',
        kind: 'spell',
        query: 'steadying word',
        filters: [{ key: 'school', equals: 'enchantment' }]
      })
    ).toEqual([expect.objectContaining({ kind: 'spell', id: 'soothing_word' })]);

    expect(
      service.getRelated({
        packId: 'demo@0.1.0',
        ref: { kind: 'class', id: 'mage' },
        direction: 'reverse',
        relationshipKinds: ['available_to'],
        targetKinds: ['spell']
      })
    ).toEqual([
      expect.objectContaining({
        relationship: expect.objectContaining({
          kind: 'available_to',
          source: { kind: 'spell', id: 'ember_dart' },
          target: { kind: 'class', id: 'mage' },
          qualifiers: [{ key: 'access_mode', type: 'string', value: 'prepared' }]
        }),
        record: expect.objectContaining({ kind: 'spell', id: 'ember_dart' })
      })
    ]);
  });

  it('builds a bounded play bundle from a recipe and seed refs', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);
    const service = new DrizzleRulesRepository(drizzleDatabaseOn(db));

    service.indexPack(createCompendiumPack());

    expect(
      service.buildPlayBundle({
        packId: 'demo@0.1.0',
        recipeId: 'spell_use',
        focusRefs: [{ kind: 'spell', id: 'ember_dart' }]
      })
    ).toEqual({
      recipeId: 'spell_use',
      focusRefs: [{ kind: 'spell', id: 'ember_dart' }],
      records: [
        expect.objectContaining({ kind: 'spell', id: 'ember_dart' }),
        expect.objectContaining({ kind: 'class', id: 'mage' })
      ],
      rulesSections: [
        expect.objectContaining({
          id: 'spellcasting_basics',
          title: 'Spellcasting Basics',
          sectionType: 'procedure'
        })
      ],
      relationships: [
        expect.objectContaining({
          kind: 'available_to',
          source: { kind: 'spell', id: 'ember_dart' },
          target: { kind: 'class', id: 'mage' }
        })
      ]
    });
  });

  it('stores the column defaults for what a section built in code leaves out', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);
    const service = new DrizzleRulesRepository(drizzleDatabaseOn(db));
    const pack = createCompendiumPack();

    // Only id, title and text: no summary, section type, tags, relationships or source.
    pack.sections = [
      {
        id: 'spellcasting_basics',
        title: 'Spellcasting Basics',
        text: 'Casting a spell uses an action unless a rule says otherwise.'
      }
    ];
    service.indexPack(pack);

    expect(
      db
        .prepare(
          'SELECT summary, section_type AS sectionType, source_json AS sourceJson FROM rules_sections'
        )
        .get()
    ).toEqual({ summary: null, sectionType: null, sourceJson: '[]' });
    expect(
      service.buildPlayBundle({
        packId: 'demo@0.1.0',
        recipeId: 'spell_use',
        focusRefs: [{ kind: 'spell', id: 'ember_dart' }]
      })?.rulesSections
    ).toEqual([
      {
        id: 'spellcasting_basics',
        title: 'Spellcasting Basics',
        text: 'Casting a spell uses an action unless a rule says otherwise.',
        tags: [],
        linkedRules: [],
        relationships: [],
        source: []
      }
    ]);
  });

  it('returns null when a play bundle recipe is missing', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);
    const service = new DrizzleRulesRepository(drizzleDatabaseOn(db));

    service.indexPack(createCompendiumPack());

    expect(
      service.buildPlayBundle({
        packId: 'demo@0.1.0',
        recipeId: 'missing',
        focusRefs: [{ kind: 'spell', id: 'ember_dart' }]
      })
    ).toBeNull();
  });

  it('includes linked rules from records added by relationship traversal', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);
    const service = new DrizzleRulesRepository(drizzleDatabaseOn(db));
    const pack = structuredClone(createCompendiumPack());
    const compendium = requireCompendium(pack);
    const mage = compendium.records.find(
      (record) => record.kind === 'class' && record.id === 'mage'
    );

    pack.sections.push({
      id: 'mage_training',
      title: 'Mage Training',
      summary: 'Study habits for apprentice mages.',
      text: 'Mages memorize formulas through disciplined practice.',
      sectionType: 'reference',
      tags: ['magic'],
      linkedRules: [],
      relationships: [],
      source: [{ sourceId: 'core', citation: 'Core Rules' }]
    });

    if (!mage) {
      throw new Error('Expected mage record in test fixture.');
    }

    mage.linkedRules = [{ kind: 'rules_section', id: 'mage_training' }];

    service.indexPack(pack);

    expect(
      service.buildPlayBundle({
        packId: 'demo@0.1.0',
        recipeId: 'spell_use',
        focusRefs: [{ kind: 'spell', id: 'ember_dart' }]
      })
    ).toEqual(
      expect.objectContaining({
        rulesSections: expect.arrayContaining([
          expect.objectContaining({ id: 'spellcasting_basics' }),
          expect.objectContaining({ id: 'mage_training' })
        ])
      })
    );
  });

  it('includes linked rules from relationship-added records even when direct seed linked rules are disabled', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);
    const service = new DrizzleRulesRepository(drizzleDatabaseOn(db));
    const pack = structuredClone(createCompendiumPack());
    const compendium = requireCompendium(pack);
    const mage = compendium.records.find(
      (record) => record.kind === 'class' && record.id === 'mage'
    );

    pack.sections.push({
      id: 'mage_training',
      title: 'Mage Training',
      summary: 'Study habits for apprentice mages.',
      text: 'Mages memorize formulas through disciplined practice.',
      sectionType: 'reference',
      tags: ['magic'],
      linkedRules: [],
      relationships: [],
      source: [{ sourceId: 'core', citation: 'Core Rules' }]
    });
    compendium.recipes[0].includeDirectLinkedRules = false;

    if (!mage) {
      throw new Error('Expected mage record in test fixture.');
    }

    mage.linkedRules = [{ kind: 'rules_section', id: 'mage_training' }];

    service.indexPack(pack);

    const bundle = service.buildPlayBundle({
      packId: 'demo@0.1.0',
      recipeId: 'spell_use',
      focusRefs: [{ kind: 'spell', id: 'ember_dart' }]
    });

    expect(bundle?.rulesSections.map((section) => section.id)).toEqual(['mage_training']);
  });

  it('does not follow a second relationship hop when the recipe disables it', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);
    const service = new DrizzleRulesRepository(drizzleDatabaseOn(db));
    const pack = structuredClone(createCompendiumPack());
    const compendium = requireCompendium(pack);
    const mage = compendium.records.find(
      (record) => record.kind === 'class' && record.id === 'mage'
    );

    compendium.definitions.kinds[0].relationshipKinds = ['grants_spell'];
    compendium.definitions.relationshipKinds.push({
      id: 'grants_spell',
      sourceKinds: ['class'],
      targetKinds: ['spell'],
      qualifierKeys: []
    });
    compendium.recipes[0].relationshipKinds = ['available_to', 'grants_spell'];
    compendium.records.push({
      kind: 'spell',
      id: 'warding_shield',
      name: 'Warding Shield',
      aliases: ['warding-shield'],
      summary: 'A protective veil of force.',
      text: 'You conjure a ward of force around an ally.',
      tags: ['defense'],
      facets: [
        { key: 'level', type: 'number', value: 1 },
        { key: 'school', type: 'string', value: 'abjuration' },
        { key: 'ritual', type: 'boolean', value: false }
      ],
      linkedRules: [],
      relationships: [],
      source: [{ sourceId: 'core', citation: 'Core Rules' }],
      data: {}
    });

    if (!mage) {
      throw new Error('Expected mage record in test fixture.');
    }

    mage.relationships = [
      {
        kind: 'grants_spell',
        target: { kind: 'spell', id: 'warding_shield' },
        qualifiers: []
      }
    ];

    service.indexPack(pack);

    expect(
      service.buildPlayBundle({
        packId: 'demo@0.1.0',
        recipeId: 'spell_use',
        focusRefs: [{ kind: 'spell', id: 'ember_dart' }]
      })
    ).toEqual(
      expect.objectContaining({
        records: [
          expect.objectContaining({ kind: 'spell', id: 'ember_dart' }),
          expect.objectContaining({ kind: 'class', id: 'mage' })
        ],
        relationships: [
          expect.objectContaining({
            kind: 'available_to',
            source: { kind: 'spell', id: 'ember_dart' },
            target: { kind: 'class', id: 'mage' }
          })
        ]
      })
    );
  });

  it('follows one additional bounded hop when the recipe allows it', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);
    const service = new DrizzleRulesRepository(drizzleDatabaseOn(db));
    const pack = structuredClone(createCompendiumPack());
    const compendium = requireCompendium(pack);
    const mage = compendium.records.find(
      (record) => record.kind === 'class' && record.id === 'mage'
    );

    compendium.definitions.kinds[0].relationshipKinds = ['grants_spell'];
    compendium.definitions.relationshipKinds.push({
      id: 'grants_spell',
      sourceKinds: ['class'],
      targetKinds: ['spell'],
      qualifierKeys: []
    });
    compendium.recipes[0].allowFollowupHop = true;
    compendium.recipes[0].relationshipKinds = ['available_to', 'grants_spell'];
    compendium.recipes[0].maxRecords = 4;
    compendium.recipes[0].maxRelationships = 3;
    compendium.records.push({
      kind: 'spell',
      id: 'warding_shield',
      name: 'Warding Shield',
      aliases: ['warding-shield'],
      summary: 'A protective veil of force.',
      text: 'You conjure a ward of force around an ally.',
      tags: ['defense'],
      facets: [
        { key: 'level', type: 'number', value: 1 },
        { key: 'school', type: 'string', value: 'abjuration' },
        { key: 'ritual', type: 'boolean', value: false }
      ],
      linkedRules: [],
      relationships: [],
      source: [{ sourceId: 'core', citation: 'Core Rules' }],
      data: {}
    });

    if (!mage) {
      throw new Error('Expected mage record in test fixture.');
    }

    mage.relationships = [
      {
        kind: 'grants_spell',
        target: { kind: 'spell', id: 'warding_shield' },
        qualifiers: []
      }
    ];

    service.indexPack(pack);

    expect(
      service.buildPlayBundle({
        packId: 'demo@0.1.0',
        recipeId: 'spell_use',
        focusRefs: [{ kind: 'spell', id: 'ember_dart' }]
      })
    ).toEqual(
      expect.objectContaining({
        records: expect.arrayContaining([
          expect.objectContaining({ kind: 'spell', id: 'ember_dart' }),
          expect.objectContaining({ kind: 'class', id: 'mage' }),
          expect.objectContaining({ kind: 'spell', id: 'warding_shield' })
        ]),
        relationships: expect.arrayContaining([
          expect.objectContaining({
            kind: 'available_to',
            source: { kind: 'spell', id: 'ember_dart' },
            target: { kind: 'class', id: 'mage' }
          }),
          expect.objectContaining({
            kind: 'grants_spell',
            source: { kind: 'class', id: 'mage' },
            target: { kind: 'spell', id: 'warding_shield' }
          })
        ])
      })
    );
  });

  it('rejects duplicate section ids while loading a pack', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'codex-dm-rules-'));
    const file = path.join(dir, 'rules.json');

    writeFileSync(
      file,
      JSON.stringify({
        id: 'demo',
        system: 'demo20',
        version: '0.1.0',
        sections: [
          { id: 'duplicate', title: 'First', text: 'One' },
          { id: 'duplicate', title: 'Second', text: 'Two' }
        ]
      })
    );

    expect(() => loadRulesPack(file)).toThrow(/Duplicate rules section id: duplicate/);
  });

  it('rejects a linkedRules entry that is not a rules_section ref while loading a pack', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'codex-dm-rules-'));
    const file = path.join(dir, 'rules.json');

    writeFileSync(
      file,
      JSON.stringify({
        id: 'demo',
        system: 'demo20',
        version: '0.1.0',
        sections: [
          {
            id: 'combat',
            title: 'Combat',
            text: 'Strike true.',
            linkedRules: [{ kind: 'feature', id: 'power_strike' }]
          }
        ]
      })
    );

    expect(() => loadRulesPack(file)).toThrow(
      [
        'Invalid rules pack: ✖ linkedRules may only hold rules_section refs, not "feature"; link other kinds through relationships',
        '  → at sections[0].linkedRules[0].kind'
      ].join('\n')
    );
  });

  it('treats search terms as literal phrases', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);
    const service = new DrizzleRulesRepository(drizzleDatabaseOn(db));

    service.indexPack({
      id: 'demo',
      system: 'demo20',
      version: '0.1.0',
      sections: [
        {
          id: 'combat',
          title: 'Combat Rules',
          text: 'Use stealth when sneaking and 1 + 1 equals 2.'
        }
      ]
    });

    expect(service.search({ packId: 'demo', term: 'stealth when' })).toEqual([
      expect.objectContaining({ sectionId: 'combat', title: 'Combat Rules' })
    ]);
    expect(() => service.search({ packId: 'demo', term: 'stealth OR sneaking' })).not.toThrow();
    expect(service.search({ packId: 'demo', term: 'stealth OR sneaking' })).toEqual([]);
    expect(() => service.search({ packId: 'demo', term: '1 + 1' })).not.toThrow();
    expect(service.search({ packId: 'demo', term: '1 + 1' })).toEqual([
      expect.objectContaining({ sectionId: 'combat', title: 'Combat Rules' })
    ]);
  });

  it('does not match pack ids or section ids unless they appear in content', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);
    const service = new DrizzleRulesRepository(drizzleDatabaseOn(db));

    service.indexPack({
      id: 'pack-demo',
      system: 'demo20',
      version: '0.1.0',
      sections: [
        {
          id: 'secret-section',
          title: 'Rules Overview',
          text: 'Use stealth when sneaking.'
        }
      ]
    });

    expect(service.search({ packId: 'pack-demo', term: 'pack-demo' })).toEqual([]);
    expect(service.search({ packId: 'pack-demo', term: 'secret-section' })).toEqual([]);
    expect(service.search({ packId: 'pack-demo', term: 'stealth' })).toEqual([
      expect.objectContaining({
        packId: 'pack-demo',
        sectionId: 'secret-section',
        title: 'Rules Overview'
      })
    ]);
  });

  it('returns no results for blank search terms', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);
    const service = new DrizzleRulesRepository(drizzleDatabaseOn(db));

    service.indexPack({
      id: 'demo',
      system: 'demo20',
      version: '0.1.0',
      sections: [{ id: 'combat', title: 'Combat Rules', text: 'Use stealth when sneaking.' }]
    });

    expect(service.search({ packId: 'demo', term: '' })).toEqual([]);
    expect(service.search({ packId: 'demo', term: '   ' })).toEqual([]);
  });

  it('returns no results for punctuation-only search terms', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);
    const service = new DrizzleRulesRepository(drizzleDatabaseOn(db));

    service.indexPack({
      id: 'demo',
      system: 'demo20',
      version: '0.1.0',
      sections: [{ id: 'combat', title: 'Combat Rules', text: 'Use stealth when sneaking.' }]
    });

    expect(service.search({ packId: 'demo', term: '"' })).toEqual([]);
  });

  it('surfaces non-fts search errors', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);

    const service = new DrizzleRulesRepository(drizzleDatabaseOn(db));

    // Without its FTS5 table the search fails with an error that is not an FTS syntax error.
    db.exec('DROP TABLE rules_sections_fts');

    expect(() => service.search({ packId: 'demo', term: 'stealth' })).toThrow(
      'no such table: rules_sections_fts'
    );
  });

  it('rolls back pack indexing when a section insert fails', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);
    db.exec(`
      CREATE TRIGGER fail_on_boom
      BEFORE INSERT ON rules_sections
      WHEN NEW.section_id = 'boom'
      BEGIN
        SELECT RAISE(FAIL, 'boom');
      END;
    `);

    const service = new DrizzleRulesRepository(drizzleDatabaseOn(db));
    const pack = {
      id: 'demo',
      system: 'demo20',
      version: '0.1.0',
      sections: [
        { id: 'first', title: 'First', text: 'Alpha' },
        { id: 'boom', title: 'Boom', text: 'Beta' }
      ]
    };

    expect(() => {
      service.indexPack(pack);
    }).toThrow('boom');
    expect(db.prepare('SELECT COUNT(*) AS count FROM rules_sections').get()).toEqual({
      count: 0
    });
    expect(db.prepare('SELECT COUNT(*) AS count FROM rules_sections_fts').get()).toEqual({
      count: 0
    });
  });

  it('rejects duplicate compendium record ids while indexing a pack', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);
    const service = new DrizzleRulesRepository(drizzleDatabaseOn(db));
    const pack = structuredClone(createCompendiumPack());
    const compendium = requireCompendium(pack);

    compendium.records.push({
      ...compendium.records[0],
      name: 'Mage Duplicate'
    });

    expect(() => {
      service.indexPack(pack);
    }).toThrow(/Duplicate compendium record id: class:mage/);
  });

  it('rejects duplicate play bundle recipe ids while indexing a pack', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);
    const service = new DrizzleRulesRepository(drizzleDatabaseOn(db));
    const pack = structuredClone(createCompendiumPack());
    const compendium = requireCompendium(pack);

    compendium.recipes.push({
      ...compendium.recipes[0],
      maxRecords: 5
    });

    expect(() => {
      service.indexPack(pack);
    }).toThrow(/Duplicate play bundle recipe id: spell_use/);
  });

  it('rejects a pack built in code whose linkedRules hold another kind, before indexing it', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);
    const service = new DrizzleRulesRepository(drizzleDatabaseOn(db));
    const sectionPack = structuredClone(createCompendiumPack());
    const recordPack = structuredClone(createCompendiumPack());
    const featureRef = { kind: 'feature', id: 'power_strike' };

    service.indexPack(createCompendiumPack());
    // The pack type allows only rules_section refs here, but a pack built from untyped data can
    // still carry another kind, and only the schema check in indexPack stops it.
    Object.assign(sectionPack.sections[0], { linkedRules: [featureRef] });
    Object.assign(requireCompendium(recordPack).records[0], { linkedRules: [featureRef] });

    expect(() => {
      service.indexPack(sectionPack);
    }).toThrow(
      /^Invalid rules pack: ✖ linkedRules may only hold rules_section refs, not "feature"; link other kinds through relationships\n {2}→ at sections\[0\]\.linkedRules\[0\]\.kind$/
    );
    expect(() => {
      service.indexPack(recordPack);
    }).toThrow(
      /^Invalid rules pack: ✖ linkedRules may only hold rules_section refs, not "feature"; link other kinds through relationships\n {2}→ at compendium\.records\[0\]\.linkedRules\[0\]\.kind$/
    );
    // The rejected packs never reached the index, so the pack indexed first is still there.
    expect(
      service.getCompendiumEntry({ packId: 'demo@0.1.0', kind: 'class', idOrName: 'mage' })
    ).toEqual(requireCompendium(createCompendiumPack()).records[0]);
  });

  it('returns every JSON column of a stored record exactly as it was indexed', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);
    const service = new DrizzleRulesRepository(drizzleDatabaseOn(db));
    const pack = createCompendiumPack();

    service.indexPack(pack);

    expect(
      service.getCompendiumEntry({ packId: 'demo@0.1.0', kind: 'spell', idOrName: 'ember_dart' })
    ).toEqual(requireCompendium(pack).records.find((record) => record.id === 'ember_dart'));
  });

  it('rejects malformed JSON read back from the database', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);
    const service = new DrizzleRulesRepository(drizzleDatabaseOn(db));

    service.indexPack(createCompendiumPack());
    db.prepare(
      `UPDATE compendium_records SET facets_json = ? WHERE pack_id = ? AND record_id = ?`
    ).run(JSON.stringify([{ key: 'level', type: 'number', value: 'one' }]), 'demo@0.1.0', 'mage');
    db.prepare(
      `UPDATE compendium_records SET tags_json = ? WHERE pack_id = ? AND record_id = ?`
    ).run('not json', 'demo@0.1.0', 'priest');

    expect(() =>
      service.getCompendiumEntry({ packId: 'demo@0.1.0', kind: 'class', idOrName: 'mage' })
    ).toThrow(/Invalid facets_json stored for compendium record class:mage/);
    expect(() =>
      service.getCompendiumEntry({ packId: 'demo@0.1.0', kind: 'class', idOrName: 'priest' })
    ).toThrow(/Invalid tags_json stored for compendium record class:priest/);
  });

  it('rejects rows whose columns do not have the types the queries expect', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);
    const service = new DrizzleRulesRepository(drizzleDatabaseOn(db));

    service.indexPack(createCompendiumPack());
    // A blob is not text, and text that is not a number keeps its type in an INTEGER column.
    db.prepare(
      `UPDATE compendium_records SET name = X'41' WHERE pack_id = ? AND record_id = ?`
    ).run('demo@0.1.0', 'mage');
    db.prepare(`UPDATE play_bundle_recipes SET max_records = 'many' WHERE pack_id = ?`).run(
      'demo@0.1.0'
    );

    expect(() =>
      service.getCompendiumEntry({ packId: 'demo@0.1.0', kind: 'class', idOrName: 'mage' })
    ).toThrow(/Unexpected compendium record row read from the database[\s\S]*name/);
    expect(() => service.searchCompendium({ packId: 'demo@0.1.0', kind: 'class' })).toThrow(
      /Unexpected compendium record row read from the database/
    );
    expect(() =>
      service.buildPlayBundle({
        packId: 'demo@0.1.0',
        recipeId: 'spell_use',
        focusRefs: [{ kind: 'spell', id: 'ember_dart' }]
      })
    ).toThrow(
      /Unexpected play bundle recipe row read from the database[\s\S]*expected number, received NaN[\s\S]*maxRecords/
    );
  });

  it('rejects malformed rules section and recipe JSON read back from the database', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);
    const service = new DrizzleRulesRepository(drizzleDatabaseOn(db));

    service.indexPack(createCompendiumPack());
    db.prepare(`UPDATE rules_sections SET source_json = ? WHERE pack_id = ?`).run(
      JSON.stringify([{ citation: 'Core Rules' }]),
      'demo@0.1.0'
    );

    expect(() =>
      service.buildPlayBundle({
        packId: 'demo@0.1.0',
        recipeId: 'spell_use',
        focusRefs: [{ kind: 'spell', id: 'ember_dart' }]
      })
    ).toThrow(/Invalid source_json stored for rules section "spellcasting_basics"/);

    db.prepare(`UPDATE play_bundle_recipes SET seed_kinds_json = ? WHERE pack_id = ?`).run(
      JSON.stringify({ kinds: ['spell'] }),
      'demo@0.1.0'
    );

    expect(() =>
      service.buildPlayBundle({
        packId: 'demo@0.1.0',
        recipeId: 'spell_use',
        focusRefs: [{ kind: 'spell', id: 'ember_dart' }]
      })
    ).toThrow(/Invalid seed_kinds_json stored for play bundle recipe "spell_use"/);
  });

  it('rejects a stored linkedRules entry that is not a rules_section ref', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);
    const service = new DrizzleRulesRepository(drizzleDatabaseOn(db));
    const featureRefs = JSON.stringify([{ kind: 'feature', id: 'power_strike' }]);

    service.indexPack(createCompendiumPack());
    db.prepare(
      `UPDATE compendium_records SET linked_rules_json = ? WHERE pack_id = ? AND record_id = ?`
    ).run(featureRefs, 'demo@0.1.0', 'mage');

    expect(() =>
      service.getCompendiumEntry({ packId: 'demo@0.1.0', kind: 'class', idOrName: 'mage' })
    ).toThrow(
      /Invalid linked_rules_json stored for compendium record class:mage: ✖ linkedRules may only hold rules_section refs, not "feature"/
    );

    db.prepare(`UPDATE rules_sections SET linked_rules_json = ? WHERE pack_id = ?`).run(
      featureRefs,
      'demo@0.1.0'
    );

    expect(() =>
      service.buildPlayBundle({
        packId: 'demo@0.1.0',
        recipeId: 'spell_use',
        focusRefs: [{ kind: 'spell', id: 'ember_dart' }]
      })
    ).toThrow(
      /Invalid linked_rules_json stored for rules section "spellcasting_basics": ✖ linkedRules may only hold rules_section refs, not "feature"/
    );
  });
});
