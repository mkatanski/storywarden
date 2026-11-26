import { describe, it, vi } from 'vitest';
import { expect } from '../support/expect.js';
import { createToolRegistry } from '../../src/tools/registry.js';
import { rulesTools } from '../../src/tools/rules.js';
import type { ToolContext } from '../../src/tools/context.js';
import { createFakeToolContext, fakeEvents } from './support/fake-tool-context.js';

type RulesStubs = ToolContext['rules'];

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

function createRulesStubs(overrides: Partial<RulesStubs> = {}): RulesStubs {
  return {
    search: vi.fn(() => []),
    getCompendiumEntry: vi.fn(() => emberDart),
    searchCompendium: vi.fn(() => [emberDart]),
    getRelated: vi.fn(() => [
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
    buildPlayBundle: vi.fn(() => ({
      recipeId: 'spell_use',
      focusRefs: [{ kind: 'spell', id: 'ember_dart' }],
      records: [emberDart],
      rulesSections: [],
      relationships: []
    })),
    ...overrides
  };
}

function setup(overrides: Partial<RulesStubs> = {}) {
  const rules = createRulesStubs(overrides);
  const ctx = createFakeToolContext({ rules });

  return { ctx, rules, registry: createToolRegistry(ctx, rulesTools) };
}

describe('rules tools', () => {
  it('scopes lookups to the pinned pack and logs rules_lookup', async () => {
    const hits = Array.from({ length: 7 }, (_, index) => ({
      packId: 'pack-1',
      sectionId: `section-${String(index)}`,
      title: `Section ${String(index)}`,
      text: 'Rules text.'
    }));
    const search = vi.fn(() => hits);
    const { ctx, registry } = setup({ search });

    await expect(registry.execute('lookup_rules', { query: ' grapple ' })).resolves.toEqual({
      hits: hits.slice(0, 5)
    });
    expect(search).toHaveBeenCalledWith('grapple', { packId: 'pack-1' });
    expect(fakeEvents(ctx)).toEqual([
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
      packId: 'pack-1',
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
      packId: 'pack-1',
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
      packId: 'pack-1',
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
      packId: 'pack-1',
      recipeId: 'spell_use',
      focusRefs: [{ kind: 'spell', id: 'ember_dart' }]
    });
  });

  it('returns a null entry and a null bundle when nothing matches', async () => {
    const { registry } = setup({
      getCompendiumEntry: vi.fn(() => null),
      buildPlayBundle: vi.fn(() => null)
    });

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
      packId: 'pack-1',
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
