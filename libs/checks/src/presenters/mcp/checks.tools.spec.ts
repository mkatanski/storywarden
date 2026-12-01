import { afterEach, describe, it, vi } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { createToolRegistry } from '@storywarden/core/mcp';
import { ResolveAttackCommand } from '../../application/commands/resolve-attack.command';
import { ResolveAttackHandler } from '../../application/commands/resolve-attack.handler';
import { ResolveCheckCommand } from '../../application/commands/resolve-check.command';
import { ResolveCheckHandler } from '../../application/commands/resolve-check.handler';
import { ResolveContestCommand } from '../../application/commands/resolve-contest.command';
import { ResolveContestHandler } from '../../application/commands/resolve-contest.handler';
import { ResolveSaveCommand } from '../../application/commands/resolve-save.command';
import { ResolveSaveHandler } from '../../application/commands/resolve-save.handler';
import { closeChecks, openChecks } from '../../testing/checks-fixture';
import { checksSession as session } from '../../testing/checks-systems';
import { ChecksTools } from './checks.tools';

afterEach(closeChecks);

const actorSubject = { kind: 'character' as const, id: 'pc-1' };
const opponentSubject = { kind: 'encounter_entity' as const, id: 'wolf_1' };
const roll = {
  notation: '1d20' as const,
  seed: 7,
  rollAlgorithm: 2 as const,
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

/**
 * The real command handlers on the bus, with no profiles and no subjects, whose four resolutions
 * are canned: the tools only map their input to a command and dispatch it.
 */
async function setup() {
  const { moduleRef, commandBus } = await openChecks([], () => null);
  const handlers = {
    resolveCheck: vi.spyOn(moduleRef.get(ResolveCheckHandler), 'execute').mockResolvedValue({
      ...baseResult,
      kind: 'check',
      profileId: 'stealth',
      target: { kind: 'dc', value: 12, visibility: 'public' }
    }),
    resolveSave: vi.spyOn(moduleRef.get(ResolveSaveHandler), 'execute').mockResolvedValue({
      ...baseResult,
      kind: 'save',
      profileId: 'dex-save',
      target: { kind: 'dc', value: 13, visibility: 'public' }
    }),
    resolveAttack: vi.spyOn(moduleRef.get(ResolveAttackHandler), 'execute').mockResolvedValue({
      ...baseResult,
      kind: 'attack',
      profileId: 'longsword',
      opponentSubject,
      target: { kind: 'armor_class', value: 13, visibility: 'public' }
    }),
    resolveContest: vi.spyOn(moduleRef.get(ResolveContestHandler), 'execute').mockResolvedValue({
      ...baseResult,
      kind: 'contest',
      profileId: 'grapple',
      opponentSubject,
      opponentModifiers: [],
      target: { kind: 'opposed_total', participant: 'opponent', value: 11, visibility: 'public' }
    })
  };

  return {
    handlers,
    registry: createToolRegistry([new ChecksTools(commandBus)], {
      turnContextAvailable: true
    }).bind(session)
  };
}

describe('check tools', () => {
  it('registers its tools in declaration order', async () => {
    expect((await setup()).registry.tools.map((tool) => tool.name)).toEqual([
      'resolve_check',
      'resolve_save',
      'resolve_attack',
      'resolve_contest'
    ]);
  });

  it("dispatches each tool's command with the parsed input and the call's session", async () => {
    const { registry, handlers } = await setup();

    await expect(
      registry.execute('resolve_check', {
        profileId: ' stealth ',
        actorSubject: { kind: 'character', id: ' pc-1 ' },
        actor: { source: 'rolled' },
        target: { kind: 'dc', value: 12, visibility: 'public' }
      })
    ).resolves.toMatchObject({ kind: 'check', profileId: 'stealth' });
    await expect(
      registry.execute('resolve_save', {
        profileId: 'dex-save',
        actorSubject,
        actor: { source: 'rolled' },
        target: { kind: 'dc', value: 13, visibility: 'public' },
        requestedClassification: 'success_with_cost'
      })
    ).resolves.toMatchObject({ kind: 'save' });
    await expect(
      registry.execute('resolve_attack', {
        profileId: 'longsword',
        actorSubject,
        opponentSubject,
        actor: { source: 'rolled' }
      })
    ).resolves.toMatchObject({ kind: 'attack' });
    await expect(
      registry.execute('resolve_contest', {
        profileId: 'grapple',
        actorSubject,
        opponentSubject,
        actor: { source: 'rolled' },
        opponent: { source: 'passive', reasonCode: ' prone ' }
      })
    ).resolves.toMatchObject({ kind: 'contest' });

    expect(handlers.resolveCheck).toHaveBeenCalledWith(
      new ResolveCheckCommand(session, {
        profileId: 'stealth',
        actorSubject,
        actor: { source: 'rolled' },
        target: { kind: 'dc', value: 12, visibility: 'public' }
      })
    );
    expect(handlers.resolveSave).toHaveBeenCalledWith(
      new ResolveSaveCommand(session, {
        profileId: 'dex-save',
        actorSubject,
        actor: { source: 'rolled' },
        target: { kind: 'dc', value: 13, visibility: 'public' },
        requestedClassification: 'success_with_cost'
      })
    );
    expect(handlers.resolveAttack).toHaveBeenCalledWith(
      new ResolveAttackCommand(session, {
        profileId: 'longsword',
        actorSubject,
        opponentSubject,
        actor: { source: 'rolled' }
      })
    );
    expect(handlers.resolveContest).toHaveBeenCalledWith(
      new ResolveContestCommand(session, {
        profileId: 'grapple',
        actorSubject,
        opponentSubject,
        actor: { source: 'rolled' },
        opponent: { source: 'passive', reasonCode: 'prone' }
      })
    );
  });

  it('returns each result without the algorithm versions of its rolls, which the stored result keeps', async () => {
    const { registry, handlers } = await setup();
    const advantage = {
      notation: '2d20' as const,
      seed: 9,
      rollAlgorithm: 2 as const,
      rolls: [4, 16],
      kept: [16],
      dropped: [4],
      modifier: 3,
      total: 19,
      naturalD20: 16
    };
    const target = { kind: 'dc' as const, value: 12, visibility: 'public' as const };
    handlers.resolveCheck.mockResolvedValue({
      ...baseResult,
      kind: 'check',
      profileId: 'stealth',
      appliedRollMode: 'advantage',
      rolls: [advantage],
      total: 19,
      target
    });
    const request = { profileId: 'stealth', actorSubject, actor: { source: 'rolled' }, target };

    await expect(registry.execute('resolve_check', request)).resolves.toStrictEqual({
      ...baseResult,
      kind: 'check',
      profileId: 'stealth',
      appliedRollMode: 'advantage',
      rolls: [
        {
          notation: '2d20',
          seed: 9,
          rolls: [4, 16],
          kept: [16],
          dropped: [4],
          modifier: 3,
          total: 19,
          naturalD20: 16
        }
      ],
      total: 19,
      target
    });
    await expect(
      registry.execute('resolve_save', { ...request, profileId: 'dex-save' })
    ).resolves.toStrictEqual({
      ...baseResult,
      kind: 'save',
      profileId: 'dex-save',
      rolls: [
        {
          notation: '1d20',
          seed: 7,
          rolls: [14],
          kept: [14],
          modifier: 3,
          total: 17,
          naturalD20: 14
        }
      ],
      target: { kind: 'dc', value: 13, visibility: 'public' }
    });
  });

  it('takes no seed from a participant: one in the input is dropped before dispatch', async () => {
    const { registry, handlers } = await setup();

    await registry.execute('resolve_contest', {
      profileId: 'grapple',
      actorSubject,
      opponentSubject,
      actor: { source: 'rolled', seed: 20 },
      opponent: {
        source: 'hidden_roll',
        seed: 1,
        edge: { advantageCount: 1, disadvantageCount: 0 }
      }
    });

    expect(handlers.resolveContest.mock.calls[0]).toStrictEqual([
      new ResolveContestCommand(session, {
        profileId: 'grapple',
        actorSubject,
        opponentSubject,
        actor: { source: 'rolled' },
        opponent: { source: 'hidden_roll', edge: { advantageCount: 1, disadvantageCount: 0 } }
      })
    ]);
  });

  it('does not forward an absent requestedClassification', async () => {
    const { registry, handlers } = await setup();
    handlers.resolveAttack.mockResolvedValue({
      ...baseResult,
      kind: 'attack',
      profileId: 'longsword',
      target: { kind: 'armor_class', value: 13, visibility: 'public' }
    });

    await registry.execute('resolve_attack', {
      profileId: 'longsword',
      actorSubject,
      actor: { source: 'rolled' }
    });

    expect(handlers.resolveAttack.mock.calls[0]).toStrictEqual([
      new ResolveAttackCommand(session, {
        profileId: 'longsword',
        actorSubject,
        actor: { source: 'rolled' }
      })
    ]);
  });

  it('hides from the players a result whose roll or target is hidden, as its event is', async () => {
    const { registry } = await setup();
    const checkResult = {
      ...baseResult,
      kind: 'check',
      profileId: 'stealth',
      target: { kind: 'dc', value: 12, visibility: 'public' }
    };

    for (const tool of registry.tools) {
      expect(tool.hidesResult(checkResult), tool.name).toBe(false);
      expect(tool.hidesResult({ ...checkResult, rollVisibility: 'hidden' }), tool.name).toBe(true);
      expect(
        tool.hidesResult({
          ...checkResult,
          target: { ...checkResult.target, visibility: 'hidden' }
        }),
        tool.name
      ).toBe(true);
    }
  });

  it('returns the rejection of a command unchanged', async () => {
    const { registry, handlers } = await setup();
    handlers.resolveCheck.mockRejectedValue(new Error('Resolution profile not found: stealth'));

    await expect(
      registry.execute('resolve_check', {
        profileId: 'stealth',
        actorSubject,
        actor: { source: 'rolled' },
        target: { kind: 'dc', value: 12, visibility: 'public' }
      })
    ).rejects.toThrow(/^Resolution profile not found: stealth$/);
  });

  it('rejects an unknown participant source before dispatching a command', async () => {
    const { registry, handlers } = await setup();

    await expect(
      registry.execute('resolve_check', {
        profileId: 'stealth',
        actorSubject,
        actor: { source: 'guessed' },
        target: { kind: 'dc', value: 12, visibility: 'public' }
      })
    ).rejects.toThrow(/^Input validation error: Invalid arguments for tool resolve_check: /);
    await expect(
      registry.execute('resolve_contest', {
        profileId: 'grapple',
        actorSubject,
        opponentSubject,
        actor: { source: 'auto', reasonCode: '  ' },
        opponent: { source: 'rolled' }
      })
    ).rejects.toThrow(/^Input validation error: Invalid arguments for tool resolve_contest: /);
    expect(handlers.resolveCheck).not.toHaveBeenCalled();
    expect(handlers.resolveContest).not.toHaveBeenCalled();
  });

  it("forwards each tool's profileArguments, trimmed, to its command", async () => {
    const { registry, handlers } = await setup();
    const actor = { source: 'passive' as const, reasonCode: 'watchful' };
    const profileArguments = { ability: 'wisdom' };

    await registry.execute('resolve_check', {
      profileId: 'stealth',
      profileArguments: { ability: ' wisdom ' },
      actorSubject,
      actor,
      target: { kind: 'dc', value: 12, visibility: 'public' }
    });
    await registry.execute('resolve_save', {
      profileId: 'dex-save',
      profileArguments,
      actorSubject,
      actor,
      target: { kind: 'dc', value: 13, visibility: 'public' }
    });
    await registry.execute('resolve_attack', {
      profileId: 'longsword',
      profileArguments,
      actorSubject,
      opponentSubject,
      actor
    });
    await registry.execute('resolve_contest', {
      profileId: 'grapple',
      profileArguments,
      actorSubject,
      opponentSubject,
      actor,
      opponent: actor
    });

    for (const handler of Object.values(handlers)) {
      expect(handler.mock.calls[0]?.[0].request.profileArguments).toEqual(profileArguments);
    }
  });

  it('rejects an empty argument before dispatching a command', async () => {
    const { registry, handlers } = await setup();

    await expect(
      registry.execute('resolve_save', {
        profileId: 'dex-save',
        profileArguments: { ability: '  ' },
        actorSubject,
        actor: { source: 'passive', reasonCode: 'watchful' },
        target: { kind: 'dc', value: 13, visibility: 'public' }
      })
    ).rejects.toThrow(/^Input validation error: Invalid arguments for tool resolve_save: /);
    expect(handlers.resolveSave).not.toHaveBeenCalled();
  });
});
