import { describe, it, vi } from 'vitest';
import type { SessionContext } from '@storywarden/shared/domain';
import { expect } from '@storywarden/shared/testing';
import { createFakeEventLog } from '@storywarden/audit/testing';
import { createDatabase, runMigrations } from '@storywarden/core/database';
import { createToolRegistry } from '@storywarden/core/mcp';
import { drizzleDatabaseOn } from '@storywarden/core/testing';
import { DrizzleRulesRepository } from '../../infrastructure/persistence/drizzle-rules.repository';
import { StaticRulesSystemSource } from '../../testing/rules-systems';
import { RulesTools } from './rules.tools';

/** The pack of the module the static system source serves by default, which the session pins. */
const packId = 'example-fantasy@0.2.0';

const session: SessionContext = {
  campaignId: 'campaign-1',
  system: { systemModuleId: 'example-fantasy', systemModuleVersion: '0.2.0' },
  sessionId: 'session-1'
};

const emberDart = {
  kind: 'spell',
  id: 'ember_dart',
  name: 'Ember Dart',
  aliases: [],
  summary: 'A dart of flame.',
  tags: ['fire'],
  facets: [{ key: 'level', type: 'number' as const, value: 1 }],
  linkedRules: [],
  relationships: [],
  source: [],
  data: { damage: '1d10' }
};

/** A real repository on an empty database, whose lookups answer the canned results below. */
function stubRules() {
  const db = createDatabase(':memory:');
  runMigrations(db);
  const repository = new DrizzleRulesRepository(drizzleDatabaseOn(db));

  return {
    repository,
    search: vi.spyOn(repository, 'search').mockReturnValue([]),
    getCompendiumEntry: vi.spyOn(repository, 'getCompendiumEntry').mockReturnValue(emberDart),
    searchCompendium: vi.spyOn(repository, 'searchCompendium').mockReturnValue([emberDart]),
    getRelated: vi.spyOn(repository, 'getRelated').mockReturnValue([
      {
        relationship: {
          kind: 'available_to',
          source: { kind: 'spell', id: 'ember_dart' },
          target: { kind: 'class', id: 'mage' },
          qualifiers: []
        },
        record: emberDart
      }
    ]),
    buildPlayBundle: vi.spyOn(repository, 'buildPlayBundle').mockReturnValue({
      recipeId: 'spell_use',
      focusRefs: [{ kind: 'spell', id: 'ember_dart' }],
      records: [emberDart],
      rulesSections: [],
      relationships: []
    })
  };
}

function setup() {
  const rules = stubRules();
  const eventLog = createFakeEventLog();
  const tools = new RulesTools(rules.repository, new StaticRulesSystemSource(), eventLog);

  return {
    eventLog,
    rules,
    registry: createToolRegistry([tools], { turnContextAvailable: true }).forSession(session)
  };
}

describe('rules tools', () => {
  it('registers its tools in declaration order', () => {
    expect(setup().registry.tools.map((tool) => tool.name)).toEqual([
      'lookup_rules',
      'get_compendium_entry',
      'search_compendium',
      'get_related_compendium',
      'build_play_rules_bundle'
    ]);
  });

  it('scopes lookups to the pinned pack and logs rules_lookup', async () => {
    const hits = Array.from({ length: 7 }, (_, index) => ({
      packId,
      sectionId: `section-${String(index)}`,
      title: `Section ${String(index)}`,
      text: 'Rules text.'
    }));
    const { eventLog, registry, rules } = setup();
    rules.search.mockReturnValue(hits);

    await expect(registry.execute('lookup_rules', { query: ' grapple ' })).resolves.toEqual({
      hits: hits.slice(0, 5)
    });
    expect(rules.search).toHaveBeenCalledWith('grapple', { packId });
    expect(eventLog.events).toEqual([
      {
        sessionId: 'session-1',
        kind: 'rules_lookup',
        payload: { query: 'grapple' },
        visibility: undefined,
        metadata: undefined
      }
    ]);
  });

  it('wraps compendium results and passes the pinned pack id', async () => {
    const { registry, rules } = setup();

    await expect(
      registry.execute('get_compendium_entry', { kind: 'spell', idOrName: 'Ember Dart' })
    ).resolves.toEqual({ entry: emberDart });
    expect(rules.getCompendiumEntry).toHaveBeenCalledWith({
      packId,
      kind: 'spell',
      idOrName: 'Ember Dart'
    });

    await expect(
      registry.execute('search_compendium', {
        kind: 'spell',
        query: 'fire',
        filters: [{ key: 'level', equals: 1 }]
      })
    ).resolves.toEqual({ records: [emberDart] });
    expect(rules.searchCompendium).toHaveBeenCalledWith({
      packId,
      kind: 'spell',
      query: 'fire',
      filters: [{ key: 'level', equals: 1 }]
    });

    await expect(
      registry.execute('get_related_compendium', {
        ref: { kind: 'class', id: 'mage' },
        direction: 'reverse',
        relationshipKinds: ['available_to'],
        targetKinds: ['spell'],
        limit: 3
      })
    ).resolves.toEqual({
      related: [expect.objectContaining({ record: emberDart })]
    });
    expect(rules.getRelated).toHaveBeenCalledWith({
      packId,
      ref: { kind: 'class', id: 'mage' },
      direction: 'reverse',
      relationshipKinds: ['available_to'],
      targetKinds: ['spell'],
      limit: 3
    });

    await expect(
      registry.execute('build_play_rules_bundle', {
        recipeId: 'spell_use',
        focusRefs: [{ kind: 'spell', id: 'ember_dart' }]
      })
    ).resolves.toEqual({ bundle: expect.objectContaining({ recipeId: 'spell_use' }) });
    expect(rules.buildPlayBundle).toHaveBeenCalledWith({
      packId,
      recipeId: 'spell_use',
      focusRefs: [{ kind: 'spell', id: 'ember_dart' }]
    });
  });

  it('returns a null entry and a null bundle when nothing matches', async () => {
    const { registry, rules } = setup();
    rules.getCompendiumEntry.mockReturnValue(null);
    rules.buildPlayBundle.mockReturnValue(null);

    await expect(
      registry.execute('get_compendium_entry', { kind: 'spell', idOrName: 'Nope' })
    ).resolves.toEqual({ entry: null });
    await expect(
      registry.execute('build_play_rules_bundle', { recipeId: 'spell_use', focusRefs: [] })
    ).resolves.toEqual({ bundle: null });
  });

  it('defaults related direction to outbound', async () => {
    const { registry, rules } = setup();

    await registry.execute('get_related_compendium', { ref: { kind: 'class', id: 'mage' } });

    expect(rules.getRelated).toHaveBeenCalledWith({
      packId,
      ref: { kind: 'class', id: 'mage' },
      direction: 'outbound'
    });
  });

  it('rejects empty relationshipKinds before calling rules', async () => {
    const { registry, rules } = setup();

    await expect(
      registry.execute('get_related_compendium', {
        ref: { kind: 'class', id: 'mage' },
        relationshipKinds: []
      })
    ).rejects.toThrow(
      /^Input validation error: Invalid arguments for tool get_related_compendium: /
    );
    await expect(
      registry.execute('get_related_compendium', {
        ref: { kind: 'class', id: 'mage' },
        targetKinds: []
      })
    ).rejects.toThrow(
      /^Input validation error: Invalid arguments for tool get_related_compendium: /
    );
    expect(rules.getRelated).not.toHaveBeenCalled();
  });

  it('rejects a whitespace-only compendium kind before calling rules', async () => {
    const { registry, rules } = setup();

    await expect(
      registry.execute('get_compendium_entry', { kind: '   ', idOrName: 'Ember Dart' })
    ).rejects.toThrow(/^Input validation error: Invalid arguments for tool get_compendium_entry: /);
    expect(rules.getCompendiumEntry).not.toHaveBeenCalled();
  });
});
