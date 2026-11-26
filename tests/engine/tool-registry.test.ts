import { describe, expect, it } from 'vitest';
import * as z from 'zod';
import { bridgeToolRegistries, createLegacyToolRegistry } from '../../src/engine/tool-registry.js';
import { promiseTry } from '../../src/core/promise-try.js';
import type { ToolRegistry } from '../../src/tools/registry.js';

describe('tool registry', () => {
  it('routes resolution tools to provided handlers', async () => {
    const registry = createLegacyToolRegistry({
      resolveSave: () =>
        Promise.resolve({
          kind: 'save',
          profileId: 'dex-save',
          sourceOfResolution: 'rolled',
          rollVisibility: 'public',
          classification: 'success',
          actorSubject: { kind: 'character', id: 'pc-1' },
          rolls: [],
          modifiers: [],
          total: 14,
          target: {
            kind: 'dc',
            value: 12,
            visibility: 'public'
          },
          specialFlags: []
        }),
      resolveAttack: () =>
        promiseTry(() => {
          return {
            kind: 'attack',
            profileId: 'longsword',
            sourceOfResolution: 'rolled',
            rollVisibility: 'public',
            classification: 'success',
            actorSubject: { kind: 'character', id: 'pc-1' },
            opponentSubject: { kind: 'encounter_entity', id: 'npc-1' },
            rolls: [],
            modifiers: [],
            total: 17,
            target: {
              kind: 'armor_class',
              value: 15,
              visibility: 'public'
            },
            specialFlags: []
          };
        }),
      resolveContest: () =>
        promiseTry(() => {
          return {
            kind: 'contest',
            profileId: 'grapple',
            sourceOfResolution: 'rolled',
            rollVisibility: 'public',
            classification: 'success',
            actorSubject: { kind: 'character', id: 'pc-1' },
            opponentSubject: { kind: 'encounter_entity', id: 'npc-1' },
            rolls: [],
            modifiers: [],
            opponentModifiers: [],
            total: 16,
            target: {
              kind: 'opposed_total',
              participant: 'opponent',
              value: 13,
              visibility: 'public'
            },
            specialFlags: []
          };
        }),
      resolveCheck: () =>
        Promise.resolve({
          kind: 'check',
          profileId: 'stealth',
          sourceOfResolution: 'rolled',
          rollVisibility: 'public',
          classification: 'success',
          actorSubject: { kind: 'character', id: 'pc-1' },
          rolls: [],
          modifiers: [],
          total: 15,
          target: {
            kind: 'dc',
            value: 10,
            visibility: 'public'
          },
          specialFlags: []
        })
    });

    await expect(
      registry.execute('resolve_check', {
        profileId: 'stealth',
        actorSubject: { kind: 'character', id: 'pc-1' },
        actor: { source: 'rolled', seed: 7 },
        target: { kind: 'dc', value: 10, visibility: 'public' }
      })
    ).resolves.toMatchObject({
      kind: 'check',
      classification: 'success'
    });
    await expect(
      registry.execute('resolve_save', {
        profileId: 'dex-save',
        actorSubject: { kind: 'character', id: 'pc-1' },
        actor: { source: 'rolled', seed: 8 },
        target: { kind: 'dc', value: 12, visibility: 'public' }
      })
    ).resolves.toMatchObject({
      kind: 'save',
      classification: 'success'
    });
    await expect(
      registry.execute('resolve_attack', {
        profileId: 'longsword',
        actorSubject: { kind: 'character', id: 'pc-1' },
        opponentSubject: { kind: 'encounter_entity', id: 'npc-1' },
        actor: { source: 'rolled', seed: 9 }
      })
    ).resolves.toMatchObject({
      kind: 'attack',
      classification: 'success'
    });
    await expect(
      registry.execute('resolve_contest', {
        profileId: 'grapple',
        actorSubject: { kind: 'character', id: 'pc-1' },
        opponentSubject: { kind: 'encounter_entity', id: 'npc-1' },
        actor: { source: 'rolled', seed: 10 },
        opponent: { source: 'rolled', seed: 11 }
      })
    ).resolves.toMatchObject({
      kind: 'contest',
      classification: 'success'
    });
  });
});

describe('bridgeToolRegistries', () => {
  const next: ToolRegistry = {
    tools: [
      {
        name: 'migrated_tool',
        description: 'Already in the tool table.',
        input: z.object({}),
        output: z.object({}),
        invoke: () => Promise.resolve({ from: 'next' })
      }
    ],
    execute: (name, input) => Promise.resolve({ from: 'next', name, input })
  };
  const legacy = {
    execute: (name: string, input: Record<string, unknown>) =>
      Promise.resolve({ from: 'legacy', name, input })
  };

  it('lists only the tools of the new registry', () => {
    expect(bridgeToolRegistries(next, legacy).tools).toBe(next.tools);
  });

  it('routes migrated tools to the new registry and the rest to the legacy one', async () => {
    const bridge = bridgeToolRegistries(next, legacy);

    await expect(bridge.execute('migrated_tool', { a: 1 })).resolves.toEqual({
      from: 'next',
      name: 'migrated_tool',
      input: { a: 1 }
    });
    await expect(bridge.execute('roll_dice', { notation: 'd6' })).resolves.toEqual({
      from: 'legacy',
      name: 'roll_dice',
      input: { notation: 'd6' }
    });
  });

  it('rejects non-object input for legacy tools', async () => {
    const bridge = bridgeToolRegistries(next, legacy);

    await expect(bridge.execute('roll_dice', 'd6')).rejects.toThrow(
      'Invalid arguments for tool roll_dice: expected an object'
    );
    await expect(bridge.execute('roll_dice', ['d6'])).rejects.toThrow(
      'Invalid arguments for tool roll_dice: expected an object'
    );
  });
});
