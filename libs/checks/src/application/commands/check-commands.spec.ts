import { afterEach, describe, expectTypeOf, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { closeChecks, openChecks } from '../../testing/checks-fixture';
import { checksSession } from '../../testing/checks-systems';
import type {
  AttackResolutionRequest,
  CheckProfile,
  CheckResolutionRequest,
  ContestResolutionRequest,
  SaveResolutionRequest
} from '../../domain/check.types';
import type { FindSubjectSheet } from '../../testing/checks-fixture';
import { ResolveAttackCommand } from './resolve-attack.command';
import { ResolveCheckCommand } from './resolve-check.command';
import { ResolveContestCommand } from './resolve-contest.command';
import { ResolveSaveCommand } from './resolve-save.command';

afterEach(closeChecks);

expectTypeOf<CheckResolutionRequest>().toExtend<{ actorSubject: unknown }>();
expectTypeOf<SaveResolutionRequest>().toExtend<{ actorSubject: unknown }>();
expectTypeOf<AttackResolutionRequest>().toExtend<{ actorSubject: unknown }>();
expectTypeOf<AttackResolutionRequest>().toExtend<{ opponentSubject?: unknown }>();
expectTypeOf<ContestResolutionRequest>().toExtend<{ actorSubject: unknown }>();
expectTypeOf<ContestResolutionRequest>().toExtend<{ opponentSubject: unknown }>();
expectTypeOf<CheckResolutionRequest>().not.toExtend<{ actorCharacterId: string }>();
expectTypeOf<SaveResolutionRequest>().not.toExtend<{ actorCharacterId: string }>();
expectTypeOf<AttackResolutionRequest>().not.toExtend<{ actorCharacterId: string }>();
expectTypeOf<AttackResolutionRequest>().not.toExtend<{ opponentCharacterId: string }>();
expectTypeOf<ContestResolutionRequest>().not.toExtend<{ actorCharacterId: string }>();
expectTypeOf<ContestResolutionRequest>().not.toExtend<{ opponentCharacterId: string }>();

const characterIdCheckRequest: CheckResolutionRequest = {
  profileId: 'stealth',
  // @ts-expect-error requests name the actor by subject, not by character id
  actorCharacterId: 'pc-1',
  actor: { source: 'rolled' },
  target: {
    kind: 'dc',
    value: 8,
    visibility: 'public'
  }
};

expectTypeOf(characterIdCheckRequest).toEqualTypeOf<CheckResolutionRequest>();

const actor = {
  id: 'pc-1',
  campaignId: 'campaign-1',
  systemModuleId: 'example-fantasy',
  systemModuleVersion: '0.2.0',
  kind: 'player',
  sheetVersion: 1,
  moduleSheet: {},
  derivedCache: {
    checks: {
      stealth: { total: 5, passive: 15 },
      athletics: { total: 4, passive: 14 }
    },
    saves: {
      dex: { total: 3 }
    },
    attacks: {
      longsword: { hit_bonus: 5 }
    }
  }
};

const opponent = {
  id: 'npc-1',
  campaignId: 'campaign-1',
  systemModuleId: 'example-fantasy',
  systemModuleVersion: '0.2.0',
  kind: 'npc',
  sheetVersion: 1,
  moduleSheet: {},
  derivedCache: {
    defense: {
      armor_class: 14
    },
    checks: {
      acrobatics: { total: 2, passive: 12 }
    }
  }
};

/**
 * The four resolutions of `checksSession`, each dispatched as its command through the command bus,
 * over `profiles` and the subjects `findSubject` hands out, with rolls that draw `diceSeeds` in
 * order (by default 7, a natural 6 on a d20, and 6 and 5 on two).
 */
async function createResolver(
  profiles: CheckProfile[],
  findSubject: FindSubjectSheet,
  diceSeeds?: readonly number[]
) {
  const { commandBus } = await openChecks(profiles, findSubject, diceSeeds);

  return {
    resolveCheck: (request: CheckResolutionRequest) =>
      commandBus.execute(new ResolveCheckCommand(checksSession, request)),
    resolveSave: (request: SaveResolutionRequest) =>
      commandBus.execute(new ResolveSaveCommand(checksSession, request)),
    resolveAttack: (request: AttackResolutionRequest) =>
      commandBus.execute(new ResolveAttackCommand(checksSession, request)),
    resolveContest: (request: ContestResolutionRequest) =>
      commandBus.execute(new ResolveContestCommand(checksSession, request))
  };
}

/** The resolutions over the spec's profiles and subjects, with rolls that draw `diceSeeds`. */
function createService(diceSeeds?: readonly number[]) {
  return createResolver(
    [
      {
        id: 'stealth',
        kind: 'check',
        modifier: {
          terms: [
            {
              label: 'Stealth total',
              source: 'derived_cache',
              scope: 'actor',
              path: '/checks/stealth/total'
            }
          ]
        },
        passive: {
          terms: [
            {
              label: 'Passive stealth',
              source: 'derived_cache',
              scope: 'actor',
              path: '/checks/stealth/passive'
            }
          ]
        }
      },
      {
        id: 'dex_save',
        kind: 'save',
        modifier: {
          terms: [
            {
              label: 'Dex save total',
              source: 'derived_cache',
              scope: 'actor',
              path: '/saves/dex/total'
            }
          ]
        }
      },
      {
        id: 'longsword_attack',
        kind: 'attack',
        modifier: {
          terms: [
            {
              label: 'Hit bonus',
              source: 'derived_cache',
              scope: 'actor',
              path: '/attacks/longsword/hit_bonus'
            }
          ]
        },
        target: {
          label: 'Armor Class',
          targetKind: 'armor_class',
          source: 'derived_cache',
          scope: 'opponent',
          path: '/defense/armor_class'
        }
      },
      {
        id: 'grapple_contest',
        kind: 'contest',
        actorModifier: {
          terms: [
            {
              label: 'Athletics total',
              source: 'derived_cache',
              scope: 'actor',
              path: '/checks/athletics/total'
            }
          ]
        },
        opponentModifier: {
          terms: [
            {
              label: 'Acrobatics total',
              source: 'derived_cache',
              scope: 'opponent',
              path: '/checks/acrobatics/total'
            }
          ]
        },
        actorPassive: {
          terms: [
            {
              label: 'Passive athletics',
              source: 'derived_cache',
              scope: 'actor',
              path: '/checks/athletics/passive'
            }
          ]
        },
        opponentPassive: {
          terms: [
            {
              label: 'Passive acrobatics',
              source: 'derived_cache',
              scope: 'opponent',
              path: '/checks/acrobatics/passive'
            }
          ]
        },
        ties: 'opponent_wins'
      }
    ],
    (subject) =>
      subject.kind === 'character' && subject.id === 'pc-1'
        ? actor
        : subject.kind === 'encounter_entity' && subject.id === 'npc-1'
          ? opponent
          : null,
    diceSeeds
  );
}

describe('the check commands', () => {
  it('resolves a public check and returns success_with_cost only on success', async () => {
    const service = await createService();

    const result = await service.resolveCheck({
      profileId: 'stealth',
      actorSubject: { kind: 'character', id: 'pc-1' },
      actor: { source: 'rolled' },
      target: {
        kind: 'dc',
        value: 8,
        visibility: 'public'
      },
      requestedClassification: 'success_with_cost'
    });

    expect(result).toMatchObject({
      kind: 'check',
      profileId: 'stealth',
      sourceOfResolution: 'rolled',
      rollVisibility: 'public',
      classification: 'success_with_cost',
      total: 11,
      target: {
        kind: 'dc',
        value: 8,
        visibility: 'public'
      }
    });
  });

  it('resolves a public save', async () => {
    const service = await createService([11]);

    const result = await service.resolveSave({
      profileId: 'dex_save',
      actorSubject: { kind: 'character', id: 'pc-1' },
      actor: { source: 'rolled' },
      target: {
        kind: 'dc',
        value: 10,
        visibility: 'public'
      }
    });

    expect(result).toMatchObject({
      kind: 'save',
      profileId: 'dex_save',
      sourceOfResolution: 'rolled',
      rollVisibility: 'public',
      classification: 'success',
      total: 12,
      target: {
        kind: 'dc',
        value: 10,
        visibility: 'public'
      }
    });
  });

  it('rejects requests that name the actor by character id', async () => {
    const service = await createService();

    await expect(
      service.resolveCheck({
        profileId: 'stealth',
        // @ts-expect-error requests name the actor by subject, not by character id
        actorCharacterId: 'pc-1',
        actor: { source: 'rolled' },
        target: {
          kind: 'dc',
          value: 8,
          visibility: 'public'
        }
      })
    ).rejects.toThrow(/invalid subject reference/);

    await expect(
      service.resolveAttack({
        profileId: 'longsword_attack',
        // @ts-expect-error requests name the actor by subject, not by character id
        actorCharacterId: 'pc-1',
        opponentCharacterId: 'npc-1',
        actor: { source: 'rolled' }
      })
    ).rejects.toThrow(/invalid subject reference/);
  });

  it('resolves hidden attacks and stores hidden targets separately from roll facts', async () => {
    const service = await createService([19]);

    const result = await service.resolveAttack({
      profileId: 'longsword_attack',
      actorSubject: { kind: 'character', id: 'pc-1' },
      opponentSubject: { kind: 'encounter_entity', id: 'npc-1' },
      actor: { source: 'hidden_roll' },
      targetVisibility: 'hidden'
    });

    expect(result).toMatchObject({
      kind: 'attack',
      sourceOfResolution: 'hidden_roll',
      rollVisibility: 'hidden',
      classification: 'failure',
      target: {
        kind: 'armor_class',
        value: 14,
        visibility: 'hidden'
      }
    });
  });

  it('uses attack targetOverride instead of the profile-derived opponent target', async () => {
    const service = await createService();

    const result = await service.resolveAttack({
      profileId: 'longsword_attack',
      actorSubject: { kind: 'character', id: 'pc-1' },
      actor: { source: 'rolled' },
      targetOverride: {
        kind: 'dc',
        value: 19,
        visibility: 'public'
      }
    });

    expect(result).toMatchObject({
      kind: 'attack',
      classification: 'failure',
      total: 11,
      target: {
        kind: 'dc',
        value: 19,
        visibility: 'public'
      }
    });
  });

  it('resolves contests with actor-centric totals and aggregate hidden visibility', async () => {
    const service = await createService([11, 7]);

    const result = await service.resolveContest({
      profileId: 'grapple_contest',
      actorSubject: { kind: 'character', id: 'pc-1' },
      opponentSubject: { kind: 'encounter_entity', id: 'npc-1' },
      actor: { source: 'rolled' },
      opponent: { source: 'hidden_roll' }
    });

    expect(result).toMatchObject({
      kind: 'contest',
      sourceOfResolution: 'rolled',
      rollVisibility: 'hidden',
      total: expect.any(Number),
      target: {
        kind: 'opposed_total',
        participant: 'opponent',
        visibility: 'hidden'
      },
      // The actor rolls first, so it draws the first seed.
      rolls: [{ seed: 11 }, { seed: 7 }]
    });
  });

  it('applies advantage and disadvantage and records kept and dropped rolls', async () => {
    const service = await createService();

    expect(
      await service.resolveCheck({
        profileId: 'stealth',
        actorSubject: { kind: 'character', id: 'pc-1' },
        actor: {
          source: 'rolled',
          edge: {
            advantageCount: 1,
            disadvantageCount: 0
          }
        },
        target: {
          kind: 'dc',
          value: 11,
          visibility: 'public'
        }
      })
    ).toMatchObject({
      sourceOfResolution: 'rolled',
      appliedRollMode: 'advantage',
      classification: 'success',
      total: 11,
      rolls: [
        {
          notation: '2d20',
          rolls: [6, 5],
          kept: [6],
          dropped: [5],
          naturalD20: 6
        }
      ]
    });

    expect(
      await service.resolveCheck({
        profileId: 'stealth',
        actorSubject: { kind: 'character', id: 'pc-1' },
        actor: {
          source: 'rolled',
          edge: {
            advantageCount: 0,
            disadvantageCount: 1
          }
        },
        target: {
          kind: 'dc',
          value: 11,
          visibility: 'public'
        }
      })
    ).toMatchObject({
      sourceOfResolution: 'rolled',
      appliedRollMode: 'disadvantage',
      classification: 'failure',
      total: 10,
      rolls: [
        {
          notation: '2d20',
          rolls: [6, 5],
          kept: [5],
          dropped: [6],
          naturalD20: 5
        }
      ]
    });

    expect(
      await service.resolveCheck({
        profileId: 'stealth',
        actorSubject: { kind: 'character', id: 'pc-1' },
        actor: {
          source: 'rolled',
          edge: {
            advantageCount: 1,
            disadvantageCount: 1
          }
        },
        target: {
          kind: 'dc',
          value: 11,
          visibility: 'public'
        }
      })
    ).toMatchObject({
      sourceOfResolution: 'rolled',
      appliedRollMode: 'normal',
      classification: 'success',
      total: 11,
      rolls: [
        {
          notation: '1d20',
          rolls: [6],
          kept: [6]
        }
      ]
    });
  });

  it('supports passive checks without dice rolls', async () => {
    // No seed to draw: a passive check rolls nothing.
    const service = await createService([]);

    expect(
      await service.resolveCheck({
        profileId: 'stealth',
        actorSubject: { kind: 'character', id: 'pc-1' },
        actor: {
          source: 'passive',
          reasonCode: 'passive_threshold_met'
        },
        target: {
          kind: 'dc',
          value: 14,
          visibility: 'hidden'
        }
      })
    ).toMatchObject({
      kind: 'check',
      sourceOfResolution: 'passive',
      rollVisibility: 'public',
      reasonCode: 'passive_threshold_met',
      rolls: [],
      total: 15,
      classification: 'success',
      target: {
        kind: 'dc',
        value: 14,
        visibility: 'hidden'
      }
    });
  });

  it('supports passive checks when the rolled modifier path is invalid but the passive path is valid', async () => {
    const service = await createResolver(
      [
        {
          id: 'stealth',
          kind: 'check',
          modifier: {
            terms: [
              {
                label: 'Broken stealth total',
                source: 'derived_cache',
                scope: 'actor',
                path: '/checks/stealth/missing_total'
              }
            ]
          },
          passive: {
            terms: [
              {
                label: 'Passive stealth',
                source: 'derived_cache',
                scope: 'actor',
                path: '/checks/stealth/passive'
              }
            ]
          }
        }
      ],
      (subject) => (subject.kind === 'character' && subject.id === 'pc-1' ? actor : null)
    );

    expect(
      await service.resolveCheck({
        profileId: 'stealth',
        actorSubject: { kind: 'character', id: 'pc-1' },
        actor: {
          source: 'passive',
          reasonCode: 'passive_threshold_met'
        },
        target: {
          kind: 'dc',
          value: 14,
          visibility: 'public'
        }
      })
    ).toMatchObject({
      sourceOfResolution: 'passive',
      reasonCode: 'passive_threshold_met',
      rolls: [],
      total: 15,
      classification: 'success'
    });
  });

  it('supports mixed contest passive and rolled participants and keeps hidden visibility aggregated', async () => {
    // Seed 1 rolls a natural 13: the opponent's 15 beats the actor's passive 14.
    const service = await createService([1]);

    expect(
      await service.resolveContest({
        profileId: 'grapple_contest',
        actorSubject: { kind: 'character', id: 'pc-1' },
        opponentSubject: { kind: 'encounter_entity', id: 'npc-1' },
        actor: {
          source: 'passive',
          reasonCode: 'passive_watch'
        },
        opponent: {
          source: 'hidden_roll'
        }
      })
    ).toMatchObject({
      kind: 'contest',
      sourceOfResolution: 'passive',
      rollVisibility: 'hidden',
      reasonCode: 'passive_watch',
      classification: 'failure',
      total: 14,
      target: {
        kind: 'opposed_total',
        participant: 'opponent',
        value: 15,
        visibility: 'hidden'
      },
      rolls: [
        {
          notation: '1d20',
          rolls: [13],
          kept: [13]
        }
      ]
    });
  });

  it('supports auto check, save, and attack success paths', async () => {
    const service = await createService();

    expect(
      await service.resolveCheck({
        profileId: 'stealth',
        actorSubject: { kind: 'character', id: 'pc-1' },
        actor: {
          source: 'auto',
          reasonCode: 'obvious_success'
        },
        target: {
          kind: 'dc',
          value: 99,
          visibility: 'public'
        },
        requestedClassification: 'success_with_cost'
      })
    ).toMatchObject({
      kind: 'check',
      sourceOfResolution: 'auto',
      rollVisibility: 'public',
      reasonCode: 'obvious_success',
      classification: 'success_with_cost',
      rolls: [],
      target: {
        kind: 'dc',
        value: 99,
        visibility: 'public'
      }
    });

    expect(
      await service.resolveSave({
        profileId: 'dex_save',
        actorSubject: { kind: 'character', id: 'pc-1' },
        actor: {
          source: 'auto',
          reasonCode: 'legendary_resistance'
        },
        target: {
          kind: 'dc',
          value: 25,
          visibility: 'public'
        }
      })
    ).toMatchObject({
      kind: 'save',
      sourceOfResolution: 'auto',
      rollVisibility: 'public',
      reasonCode: 'legendary_resistance',
      classification: 'success',
      rolls: [],
      target: {
        kind: 'dc',
        value: 25,
        visibility: 'public'
      }
    });

    expect(
      await service.resolveAttack({
        profileId: 'longsword_attack',
        actorSubject: { kind: 'character', id: 'pc-1' },
        opponentSubject: { kind: 'encounter_entity', id: 'npc-1' },
        actor: {
          source: 'auto',
          reasonCode: 'helpless_target'
        },
        targetVisibility: 'hidden'
      })
    ).toMatchObject({
      kind: 'attack',
      sourceOfResolution: 'auto',
      rollVisibility: 'public',
      reasonCode: 'helpless_target',
      classification: 'success',
      rolls: [],
      target: {
        kind: 'armor_class',
        value: 14,
        visibility: 'hidden'
      }
    });
  });

  it('rejects auto contests', async () => {
    const service = await createService();

    await expect(
      service.resolveContest({
        profileId: 'grapple_contest',
        actorSubject: { kind: 'character', id: 'pc-1' },
        opponentSubject: { kind: 'encounter_entity', id: 'npc-1' },
        actor: {
          source: 'auto',
          reasonCode: 'not_supported'
        },
        opponent: {
          source: 'rolled'
        }
      })
    ).rejects.toThrow(/auto.*contest/i);
  });

  it('rejects auto contests before evaluating invalid contest modifiers', async () => {
    const service = await createResolver(
      [
        {
          id: 'broken_contest',
          kind: 'contest',
          actorModifier: {
            terms: [
              {
                label: 'Broken athletics total',
                source: 'derived_cache',
                scope: 'actor',
                path: '/checks/athletics/missing_total'
              }
            ]
          },
          opponentModifier: {
            terms: [
              {
                label: 'Broken acrobatics total',
                source: 'derived_cache',
                scope: 'opponent',
                path: '/checks/acrobatics/missing_total'
              }
            ]
          },
          ties: 'opponent_wins'
        }
      ],
      (subject) =>
        subject.kind === 'character' && subject.id === 'pc-1'
          ? actor
          : subject.kind === 'encounter_entity' && subject.id === 'npc-1'
            ? opponent
            : null
    );

    await expect(
      service.resolveContest({
        profileId: 'broken_contest',
        actorSubject: { kind: 'character', id: 'pc-1' },
        opponentSubject: { kind: 'encounter_entity', id: 'npc-1' },
        actor: {
          source: 'auto',
          reasonCode: 'not_supported'
        },
        opponent: {
          source: 'rolled'
        }
      })
    ).rejects.toThrow('Auto resolution is not supported for contests');

    await expect(
      service.resolveContest({
        profileId: 'broken_contest',
        actorSubject: { kind: 'character', id: 'pc-1' },
        opponentSubject: { kind: 'encounter_entity', id: 'npc-1' },
        actor: {
          source: 'rolled'
        },
        opponent: {
          source: 'auto',
          reasonCode: 'not_supported'
        }
      })
    ).rejects.toThrow('Auto resolution is not supported for contests');
  });

  it('rejects success_with_cost when the roll fails', async () => {
    // Seed 4 rolls a natural 1: 6 against DC 10.
    const service = await createService([4]);

    await expect(
      service.resolveCheck({
        profileId: 'stealth',
        actorSubject: { kind: 'character', id: 'pc-1' },
        actor: { source: 'rolled' },
        target: {
          kind: 'dc',
          value: 10,
          visibility: 'public'
        },
        requestedClassification: 'success_with_cost'
      })
    ).rejects.toThrow('success_with_cost is only valid on a successful resolution');
  });

  it('records nat_1 and nat_20 flags on rolled outcomes', async () => {
    // Seed 4 rolls a natural 1, seed 18 a natural 20.
    const service = await createService([4, 18]);

    expect(
      (
        await service.resolveCheck({
          profileId: 'stealth',
          actorSubject: { kind: 'character', id: 'pc-1' },
          actor: { source: 'rolled' },
          target: {
            kind: 'dc',
            value: 1,
            visibility: 'public'
          }
        })
      ).specialFlags
    ).toEqual(['nat_1']);

    expect(
      (
        await service.resolveCheck({
          profileId: 'stealth',
          actorSubject: { kind: 'character', id: 'pc-1' },
          actor: { source: 'rolled' },
          target: {
            kind: 'dc',
            value: 25,
            visibility: 'public'
          }
        })
      ).specialFlags
    ).toEqual(['nat_20']);
  });
});
