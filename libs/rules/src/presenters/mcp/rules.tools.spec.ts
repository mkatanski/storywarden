import { afterEach, describe, it, vi } from 'vitest';
import type { SessionContext } from '@storywarden/shared/domain';
import { expect } from '@storywarden/shared/testing';
import { createToolRegistry } from '@storywarden/core/mcp';
import { LookUpRulesCommand } from '../../application/commands/look-up-rules.command';
import { LookUpRulesHandler } from '../../application/commands/look-up-rules.handler';
import { GetCompendiumEntryHandler } from '../../application/queries/get-compendium-entry.handler';
import { GetCompendiumEntryQuery } from '../../application/queries/get-compendium-entry.query';
import { GetCompendiumRecordsHandler } from '../../application/queries/get-compendium-records.handler';
import { GetCompendiumRecordsQuery } from '../../application/queries/get-compendium-records.query';
import { GetPlayBundleHandler } from '../../application/queries/get-play-bundle.handler';
import { GetPlayBundleQuery } from '../../application/queries/get-play-bundle.query';
import { GetRelatedRecordsHandler } from '../../application/queries/get-related-records.handler';
import { GetRelatedRecordsQuery } from '../../application/queries/get-related-records.query';
import { closeRules, openRules } from '../../testing/rules-fixture';
import { RulesTools } from './rules.tools';

afterEach(closeRules);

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

/**
 * The real handlers on the buses, whose answers are canned: the tools only map their input to a
 * command or query, dispatch it and wrap the answer.
 */
async function setup() {
  const { moduleRef, commandBus, queryBus } = await openRules();
  const handlers = {
    lookUpRules: vi.spyOn(moduleRef.get(LookUpRulesHandler), 'execute').mockResolvedValue([]),
    getCompendiumEntry: vi
      .spyOn(moduleRef.get(GetCompendiumEntryHandler), 'execute')
      .mockResolvedValue(emberDart),
    getCompendiumRecords: vi
      .spyOn(moduleRef.get(GetCompendiumRecordsHandler), 'execute')
      .mockResolvedValue([emberDart]),
    getRelatedRecords: vi
      .spyOn(moduleRef.get(GetRelatedRecordsHandler), 'execute')
      .mockResolvedValue([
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
    getPlayBundle: vi.spyOn(moduleRef.get(GetPlayBundleHandler), 'execute').mockResolvedValue({
      recipeId: 'spell_use',
      focusRefs: [{ kind: 'spell', id: 'ember_dart' }],
      records: [emberDart],
      rulesSections: [],
      relationships: []
    })
  };

  return {
    handlers,
    registry: createToolRegistry([new RulesTools(commandBus, queryBus)], {
      turnContextAvailable: true
    }).forSession(session)
  };
}

describe('rules tools', () => {
  it('registers its tools in declaration order', async () => {
    expect((await setup()).registry.tools.map((tool) => tool.name)).toEqual([
      'lookup_rules',
      'get_compendium_entry',
      'search_compendium',
      'get_related_compendium',
      'build_play_rules_bundle'
    ]);
  });

  it('dispatches a rules lookup with the trimmed query and wraps its hits', async () => {
    const hits = [
      {
        packId: 'example-fantasy@0.2.0',
        sectionId: 'grapple',
        title: 'Grapple',
        text: 'Rules text.'
      }
    ];
    const { handlers, registry } = await setup();
    handlers.lookUpRules.mockResolvedValue(hits);

    await expect(registry.execute('lookup_rules', { query: ' grapple ' })).resolves.toEqual({
      hits
    });
    expect(handlers.lookUpRules).toHaveBeenCalledWith(new LookUpRulesCommand(session, 'grapple'));
  });

  it('dispatches the compendium queries with the session and wraps their answers', async () => {
    const { handlers, registry } = await setup();

    await expect(
      registry.execute('get_compendium_entry', { kind: 'spell', idOrName: 'Ember Dart' })
    ).resolves.toEqual({ entry: emberDart });
    expect(handlers.getCompendiumEntry).toHaveBeenCalledWith(
      new GetCompendiumEntryQuery(session, { kind: 'spell', idOrName: 'Ember Dart' })
    );

    await expect(
      registry.execute('search_compendium', {
        kind: 'spell',
        query: 'fire',
        filters: [{ key: 'level', equals: 1 }]
      })
    ).resolves.toEqual({ records: [emberDart] });
    expect(handlers.getCompendiumRecords).toHaveBeenCalledWith(
      new GetCompendiumRecordsQuery(session, {
        kind: 'spell',
        query: 'fire',
        filters: [{ key: 'level', equals: 1 }]
      })
    );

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
    expect(handlers.getRelatedRecords).toHaveBeenCalledWith(
      new GetRelatedRecordsQuery(session, {
        ref: { kind: 'class', id: 'mage' },
        direction: 'reverse',
        relationshipKinds: ['available_to'],
        targetKinds: ['spell'],
        limit: 3
      })
    );

    await expect(
      registry.execute('build_play_rules_bundle', {
        recipeId: 'spell_use',
        focusRefs: [{ kind: 'spell', id: 'ember_dart' }]
      })
    ).resolves.toEqual({ bundle: expect.objectContaining({ recipeId: 'spell_use' }) });
    expect(handlers.getPlayBundle).toHaveBeenCalledWith(
      new GetPlayBundleQuery(session, {
        recipeId: 'spell_use',
        focusRefs: [{ kind: 'spell', id: 'ember_dart' }]
      })
    );
  });

  it('returns a null entry and a null bundle when nothing matches', async () => {
    const { handlers, registry } = await setup();
    handlers.getCompendiumEntry.mockResolvedValue(null);
    handlers.getPlayBundle.mockResolvedValue(null);

    await expect(
      registry.execute('get_compendium_entry', { kind: 'spell', idOrName: 'Nope' })
    ).resolves.toEqual({ entry: null });
    await expect(
      registry.execute('build_play_rules_bundle', { recipeId: 'spell_use', focusRefs: [] })
    ).resolves.toEqual({ bundle: null });
  });

  it('defaults related direction to outbound', async () => {
    const { handlers, registry } = await setup();

    await registry.execute('get_related_compendium', { ref: { kind: 'class', id: 'mage' } });

    expect(handlers.getRelatedRecords).toHaveBeenCalledWith(
      new GetRelatedRecordsQuery(session, {
        ref: { kind: 'class', id: 'mage' },
        direction: 'outbound'
      })
    );
  });

  it('rejects empty relationshipKinds before dispatching', async () => {
    const { handlers, registry } = await setup();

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
    expect(handlers.getRelatedRecords).not.toHaveBeenCalled();
  });

  it('rejects a whitespace-only compendium kind before dispatching', async () => {
    const { handlers, registry } = await setup();

    await expect(
      registry.execute('get_compendium_entry', { kind: '   ', idOrName: 'Ember Dart' })
    ).rejects.toThrow(/^Input validation error: Invalid arguments for tool get_compendium_entry: /);
    expect(handlers.getCompendiumEntry).not.toHaveBeenCalled();
  });
});
