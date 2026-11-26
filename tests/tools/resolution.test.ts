import { describe, it, vi } from 'vitest';
import { expect } from '../support/expect.js';
import type {
  AttackResolutionResult,
  CheckResolutionResult,
  ContestResolutionResult,
  SaveResolutionResult
} from '../../src/resolution/types.js';
import type { ToolContext } from '../../src/tools/context.js';
import { createToolRegistry } from '../../src/tools/registry.js';
import { resolutionTools } from '../../src/tools/resolution.js';
import { createFakeToolContext, fakeEvents } from './support/fake-tool-context.js';

const actorSubject = { kind: 'character' as const, id: 'pc-1' };
const opponentSubject = { kind: 'encounter_entity' as const, id: 'wolf_1' };
const roll = {
  notation: '1d20' as const,
  seed: 7,
  rolls: [14],
  kept: [14],
  modifier: 3,
  total: 17,
  naturalD20: 14
};
const baseResult = {
  sourceOfResolution: 'rolled' as const,
  rollVisibility: 'public' as const,
  classification: 'success' as const,
  actorSubject,
  rolls: [roll],
  modifiers: [],
  total: 17,
  specialFlags: []
};

function setup(overrides: Partial<ToolContext['resolutionService']> = {}) {
  const resolutionService = {
    resolveCheck: vi.fn((): CheckResolutionResult => ({
      ...baseResult,
      kind: 'check',
      profileId: 'stealth',
      target: { kind: 'dc', value: 12, visibility: 'public' }
    })),
    resolveSave: vi.fn((): SaveResolutionResult => ({
      ...baseResult,
      kind: 'save',
      profileId: 'dex-save',
      target: { kind: 'dc', value: 13, visibility: 'public' }
    })),
    resolveAttack: vi.fn((): AttackResolutionResult => ({
      ...baseResult,
      kind: 'attack',
      profileId: 'longsword',
      opponentSubject,
      target: { kind: 'armor_class', value: 13, visibility: 'public' }
    })),
    resolveContest: vi.fn((): ContestResolutionResult => ({
      ...baseResult,
      kind: 'contest',
      profileId: 'grapple',
      opponentSubject,
      opponentModifiers: [],
      target: { kind: 'opposed_total', participant: 'opponent', value: 11, visibility: 'public' }
    })),
    ...overrides
  };
  const ctx = createFakeToolContext({ resolutionService });

  return { ctx, resolutionService, registry: createToolRegistry(ctx, resolutionTools) };
}

describe('resolution tools', () => {
  it('routes resolution tools to the resolution service and logs resolution_resolved', async () => {
    const { ctx, registry, resolutionService } = setup();

    await expect(
      registry.execute('resolve_check', {
        profileId: ' stealth ',
        actorSubject: { kind: 'character', id: ' pc-1 ' },
        actor: { source: 'rolled', seed: 7 },
        target: { kind: 'dc', value: 12, visibility: 'public' }
      })
    ).resolves.toMatchObject({ kind: 'check', profileId: 'stealth' });
    await expect(
      registry.execute('resolve_save', {
        profileId: 'dex-save',
        actorSubject,
        actor: { source: 'rolled', seed: 8 },
        target: { kind: 'dc', value: 13, visibility: 'public' },
        requestedClassification: 'success_with_cost'
      })
    ).resolves.toMatchObject({ kind: 'save' });
    await expect(
      registry.execute('resolve_attack', {
        profileId: 'longsword',
        actorSubject,
        opponentSubject,
        actor: { source: 'rolled', seed: 9 }
      })
    ).resolves.toMatchObject({ kind: 'attack' });
    await expect(
      registry.execute('resolve_contest', {
        profileId: 'grapple',
        actorSubject,
        opponentSubject,
        actor: { source: 'rolled', seed: 10 },
        opponent: { source: 'passive', reasonCode: ' prone ' }
      })
    ).resolves.toMatchObject({ kind: 'contest' });

    expect(resolutionService.resolveCheck).toHaveBeenCalledWith({
      profileId: 'stealth',
      actorSubject,
      actor: { source: 'rolled', seed: 7 },
      target: { kind: 'dc', value: 12, visibility: 'public' }
    });
    expect(resolutionService.resolveSave).toHaveBeenCalledWith({
      profileId: 'dex-save',
      actorSubject,
      actor: { source: 'rolled', seed: 8 },
      target: { kind: 'dc', value: 13, visibility: 'public' },
      requestedClassification: 'success_with_cost'
    });
    expect(resolutionService.resolveContest).toHaveBeenCalledWith({
      profileId: 'grapple',
      actorSubject,
      opponentSubject,
      actor: { source: 'rolled', seed: 10 },
      opponent: { source: 'passive', reasonCode: 'prone' }
    });
    expect(fakeEvents(ctx).map((event) => [event.kind, event.visibility])).toEqual([
      ['resolution_resolved', 'public'],
      ['resolution_resolved', 'public'],
      ['resolution_resolved', 'public'],
      ['resolution_resolved', 'public']
    ]);
  });

  it('does not forward an absent requestedClassification', async () => {
    const resolveAttack = vi.fn((): AttackResolutionResult => ({
      ...baseResult,
      kind: 'attack',
      profileId: 'longsword',
      target: { kind: 'armor_class', value: 13, visibility: 'public' }
    }));
    const { registry } = setup({ resolveAttack });

    await registry.execute('resolve_attack', {
      profileId: 'longsword',
      actorSubject,
      actor: { source: 'rolled', seed: 9 }
    });

    expect(resolveAttack.mock.calls[0]).toStrictEqual([
      {
        profileId: 'longsword',
        actorSubject,
        actor: { source: 'rolled', seed: 9 }
      }
    ]);
  });

  it('logs a hidden-roll resolution with hidden visibility', async () => {
    const hiddenCheck: CheckResolutionResult = {
      ...baseResult,
      kind: 'check',
      profileId: 'stealth',
      sourceOfResolution: 'hidden_roll',
      rollVisibility: 'hidden',
      target: { kind: 'dc', value: 12, visibility: 'public' }
    };
    const { ctx, registry } = setup({ resolveCheck: vi.fn(() => hiddenCheck) });

    await registry.execute('resolve_check', {
      profileId: 'stealth',
      actorSubject,
      actor: { source: 'hidden_roll', seed: 7 },
      target: { kind: 'dc', value: 12, visibility: 'public' }
    });

    expect(fakeEvents(ctx)).toEqual([
      {
        sessionId: 'session-1',
        kind: 'resolution_resolved',
        payload: hiddenCheck,
        visibility: 'gm_hidden',
        metadata: undefined
      }
    ]);
  });

  it('logs a resolution against a hidden target with hidden visibility', async () => {
    const { ctx, registry } = setup({
      resolveSave: vi.fn((): SaveResolutionResult => ({
        ...baseResult,
        kind: 'save',
        profileId: 'dex-save',
        target: { kind: 'dc', value: 13, visibility: 'hidden' }
      }))
    });

    await registry.execute('resolve_save', {
      profileId: 'dex-save',
      actorSubject,
      actor: { source: 'rolled', seed: 8 },
      target: { kind: 'dc', value: 13, visibility: 'hidden' }
    });

    expect(fakeEvents(ctx).map((event) => event.visibility)).toEqual(['gm_hidden']);
  });

  it('rejects an unknown participant source before calling the resolution service', async () => {
    const { registry, resolutionService } = setup();

    await expect(
      registry.execute('resolve_check', {
        profileId: 'stealth',
        actorSubject,
        actor: { source: 'guessed', seed: 7 },
        target: { kind: 'dc', value: 12, visibility: 'public' }
      })
    ).rejects.toThrow(/^Input validation error: Invalid arguments for tool resolve_check: /);
    await expect(
      registry.execute('resolve_contest', {
        profileId: 'grapple',
        actorSubject,
        opponentSubject,
        actor: { source: 'auto', reasonCode: '  ' },
        opponent: { source: 'rolled', seed: 11 }
      })
    ).rejects.toThrow(/^Input validation error: Invalid arguments for tool resolve_contest: /);
    expect(resolutionService.resolveCheck).not.toHaveBeenCalled();
    expect(resolutionService.resolveContest).not.toHaveBeenCalled();
  });
});
