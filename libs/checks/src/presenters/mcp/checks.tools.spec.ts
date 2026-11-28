import { describe, it, vi } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { createFakeEventLog } from '@storywarden/audit/testing';
import type { SessionContext } from '@storywarden/shared/domain';
import type { CheckResolutionResult } from '../../domain/check.types';
import { createToolRegistry } from '@storywarden/core/mcp';
import { createChecksService } from '../../testing/checks-service-fixture';
import { ChecksTools } from './checks.tools';

/** The session the tools serve, in a turn: a check's event still carries no turn metadata. */
const session: SessionContext = {
  campaignId: 'campaign-1',
  system: { systemModuleId: 'example-fantasy', systemModuleVersion: '0.2.0' },
  sessionId: 'session-1',
  turn: { turnId: 'turn-1', policyVersionId: 1 }
};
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

/** A real checks service with no profiles and no subjects, whose four resolutions are canned. */
function stubChecksService() {
  const service = createChecksService([], () => null);

  return {
    service,
    resolveCheck: vi.spyOn(service, 'resolveCheck').mockReturnValue({
      ...baseResult,
      kind: 'check',
      profileId: 'stealth',
      target: { kind: 'dc', value: 12, visibility: 'public' }
    }),
    resolveSave: vi.spyOn(service, 'resolveSave').mockReturnValue({
      ...baseResult,
      kind: 'save',
      profileId: 'dex-save',
      target: { kind: 'dc', value: 13, visibility: 'public' }
    }),
    resolveAttack: vi.spyOn(service, 'resolveAttack').mockReturnValue({
      ...baseResult,
      kind: 'attack',
      profileId: 'longsword',
      opponentSubject,
      target: { kind: 'armor_class', value: 13, visibility: 'public' }
    }),
    resolveContest: vi.spyOn(service, 'resolveContest').mockReturnValue({
      ...baseResult,
      kind: 'contest',
      profileId: 'grapple',
      opponentSubject,
      opponentModifiers: [],
      target: { kind: 'opposed_total', participant: 'opponent', value: 11, visibility: 'public' }
    })
  };
}

function setup() {
  const checksService = stubChecksService();
  const eventLog = createFakeEventLog();
  const tools = new ChecksTools(checksService.service, eventLog);

  return {
    eventLog,
    checksService,
    registry: createToolRegistry([tools], { turnContextAvailable: true }).forSession(session)
  };
}

describe('resolution tools', () => {
  it('registers its tools in declaration order', () => {
    expect(setup().registry.tools.map((tool) => tool.name)).toEqual([
      'resolve_check',
      'resolve_save',
      'resolve_attack',
      'resolve_contest'
    ]);
  });

  it('routes resolution tools to the checks service and logs resolution_resolved', async () => {
    const { eventLog, registry, checksService } = setup();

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

    expect(checksService.resolveCheck).toHaveBeenCalledWith(session, {
      profileId: 'stealth',
      actorSubject,
      actor: { source: 'rolled', seed: 7 },
      target: { kind: 'dc', value: 12, visibility: 'public' }
    });
    expect(checksService.resolveSave).toHaveBeenCalledWith(session, {
      profileId: 'dex-save',
      actorSubject,
      actor: { source: 'rolled', seed: 8 },
      target: { kind: 'dc', value: 13, visibility: 'public' },
      requestedClassification: 'success_with_cost'
    });
    expect(checksService.resolveContest).toHaveBeenCalledWith(session, {
      profileId: 'grapple',
      actorSubject,
      opponentSubject,
      actor: { source: 'rolled', seed: 10 },
      opponent: { source: 'passive', reasonCode: 'prone' }
    });
    expect(eventLog.events.map((event) => [event.kind, event.visibility])).toEqual([
      ['resolution_resolved', 'public'],
      ['resolution_resolved', 'public'],
      ['resolution_resolved', 'public'],
      ['resolution_resolved', 'public']
    ]);
  });

  it('does not forward an absent requestedClassification', async () => {
    const { registry, checksService } = setup();
    checksService.resolveAttack.mockReturnValue({
      ...baseResult,
      kind: 'attack',
      profileId: 'longsword',
      target: { kind: 'armor_class', value: 13, visibility: 'public' }
    });

    await registry.execute('resolve_attack', {
      profileId: 'longsword',
      actorSubject,
      actor: { source: 'rolled', seed: 9 }
    });

    expect(checksService.resolveAttack.mock.calls[0]).toStrictEqual([
      session,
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
    const { eventLog, registry, checksService } = setup();
    checksService.resolveCheck.mockReturnValue(hiddenCheck);

    await registry.execute('resolve_check', {
      profileId: 'stealth',
      actorSubject,
      actor: { source: 'hidden_roll', seed: 7 },
      target: { kind: 'dc', value: 12, visibility: 'public' }
    });

    expect(eventLog.events).toEqual([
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
    const { eventLog, registry, checksService } = setup();
    checksService.resolveSave.mockReturnValue({
      ...baseResult,
      kind: 'save',
      profileId: 'dex-save',
      target: { kind: 'dc', value: 13, visibility: 'hidden' }
    });

    await registry.execute('resolve_save', {
      profileId: 'dex-save',
      actorSubject,
      actor: { source: 'rolled', seed: 8 },
      target: { kind: 'dc', value: 13, visibility: 'hidden' }
    });

    expect(eventLog.events.map((event) => event.visibility)).toEqual(['gm_hidden']);
  });

  it('rejects an unknown participant source before calling the checks service', async () => {
    const { registry, checksService } = setup();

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
    expect(checksService.resolveCheck).not.toHaveBeenCalled();
    expect(checksService.resolveContest).not.toHaveBeenCalled();
  });
});
