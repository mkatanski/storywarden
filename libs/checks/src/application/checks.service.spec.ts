import { describe, expectTypeOf, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { createChecksService } from '../testing/checks-service-fixture';
import { checksCampaign } from '../testing/checks-systems';
import type {
  AttackResolutionRequest,
  CheckResolutionRequest,
  ContestResolutionRequest,
  SaveResolutionRequest
} from '../domain/check.types';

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
  actor: { source: 'rolled', seed: 7 },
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

function createService() {
  return createChecksService(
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
          : null
  );
}

describe('ChecksService', () => {
  it('resolves a public check and returns success_with_cost only on success', () => {
    const service = createService();

    const result = service.resolveCheck(checksCampaign, {
      profileId: 'stealth',
      actorSubject: { kind: 'character', id: 'pc-1' },
      actor: { source: 'rolled', seed: 7 },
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
      total: 18,
      target: {
        kind: 'dc',
        value: 8,
        visibility: 'public'
      }
    });
  });

  it('resolves a public save', () => {
    const service = createService();

    const result = service.resolveSave(checksCampaign, {
      profileId: 'dex_save',
      actorSubject: { kind: 'character', id: 'pc-1' },
      actor: { source: 'rolled', seed: 11 },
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

  it('rejects requests that name the actor by character id', () => {
    const service = createService();

    expect(() =>
      service.resolveCheck(checksCampaign, {
        profileId: 'stealth',
        // @ts-expect-error requests name the actor by subject, not by character id
        actorCharacterId: 'pc-1',
        actor: { source: 'rolled', seed: 7 },
        target: {
          kind: 'dc',
          value: 8,
          visibility: 'public'
        }
      })
    ).toThrow(/invalid subject reference/);

    expect(() =>
      service.resolveAttack(checksCampaign, {
        profileId: 'longsword_attack',
        // @ts-expect-error requests name the actor by subject, not by character id
        actorCharacterId: 'pc-1',
        opponentCharacterId: 'npc-1',
        actor: { source: 'rolled', seed: 7 }
      })
    ).toThrow(/invalid subject reference/);
  });

  it('resolves hidden attacks and stores hidden targets separately from roll facts', () => {
    const service = createService();

    const result = service.resolveAttack(checksCampaign, {
      profileId: 'longsword_attack',
      actorSubject: { kind: 'character', id: 'pc-1' },
      opponentSubject: { kind: 'encounter_entity', id: 'npc-1' },
      actor: { source: 'hidden_roll', seed: 19 },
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

  it('uses attack targetOverride instead of the profile-derived opponent target', () => {
    const service = createService();

    const result = service.resolveAttack(checksCampaign, {
      profileId: 'longsword_attack',
      actorSubject: { kind: 'character', id: 'pc-1' },
      actor: { source: 'rolled', seed: 7 },
      targetOverride: {
        kind: 'dc',
        value: 19,
        visibility: 'public'
      }
    });

    expect(result).toMatchObject({
      kind: 'attack',
      classification: 'failure',
      total: 18,
      target: {
        kind: 'dc',
        value: 19,
        visibility: 'public'
      }
    });
  });

  it('resolves contests with actor-centric totals and aggregate hidden visibility', () => {
    const service = createService();

    const result = service.resolveContest(checksCampaign, {
      profileId: 'grapple_contest',
      actorSubject: { kind: 'character', id: 'pc-1' },
      opponentSubject: { kind: 'encounter_entity', id: 'npc-1' },
      actor: { source: 'rolled', seed: 11 },
      opponent: { source: 'hidden_roll', seed: 7 }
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
      }
    });
  });

  it('applies advantage and disadvantage and records kept and dropped rolls', () => {
    const service = createService();

    expect(
      service.resolveCheck(checksCampaign, {
        profileId: 'stealth',
        actorSubject: { kind: 'character', id: 'pc-1' },
        actor: {
          source: 'rolled',
          seed: 7,
          edge: {
            advantageCount: 1,
            disadvantageCount: 0
          }
        },
        target: {
          kind: 'dc',
          value: 18,
          visibility: 'public'
        }
      })
    ).toMatchObject({
      sourceOfResolution: 'rolled',
      appliedRollMode: 'advantage',
      classification: 'success',
      total: 18,
      rolls: [
        {
          notation: '2d20',
          rolls: [13, 12],
          kept: [13],
          dropped: [12],
          naturalD20: 13
        }
      ]
    });

    expect(
      service.resolveCheck(checksCampaign, {
        profileId: 'stealth',
        actorSubject: { kind: 'character', id: 'pc-1' },
        actor: {
          source: 'rolled',
          seed: 7,
          edge: {
            advantageCount: 0,
            disadvantageCount: 1
          }
        },
        target: {
          kind: 'dc',
          value: 18,
          visibility: 'public'
        }
      })
    ).toMatchObject({
      sourceOfResolution: 'rolled',
      appliedRollMode: 'disadvantage',
      classification: 'failure',
      total: 17,
      rolls: [
        {
          notation: '2d20',
          rolls: [13, 12],
          kept: [12],
          dropped: [13],
          naturalD20: 12
        }
      ]
    });

    expect(
      service.resolveCheck(checksCampaign, {
        profileId: 'stealth',
        actorSubject: { kind: 'character', id: 'pc-1' },
        actor: {
          source: 'rolled',
          seed: 7,
          edge: {
            advantageCount: 1,
            disadvantageCount: 1
          }
        },
        target: {
          kind: 'dc',
          value: 18,
          visibility: 'public'
        }
      })
    ).toMatchObject({
      sourceOfResolution: 'rolled',
      appliedRollMode: 'normal',
      classification: 'success',
      total: 18,
      rolls: [
        {
          notation: '1d20',
          rolls: [13],
          kept: [13]
        }
      ]
    });
  });

  it('supports passive checks without dice rolls', () => {
    const service = createService();

    expect(
      service.resolveCheck(checksCampaign, {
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

  it('supports passive checks when the rolled modifier path is invalid but the passive path is valid', () => {
    const service = createChecksService(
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
      service.resolveCheck(checksCampaign, {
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

  it('supports mixed contest passive and rolled participants and keeps hidden visibility aggregated', () => {
    const service = createService();

    expect(
      service.resolveContest(checksCampaign, {
        profileId: 'grapple_contest',
        actorSubject: { kind: 'character', id: 'pc-1' },
        opponentSubject: { kind: 'encounter_entity', id: 'npc-1' },
        actor: {
          source: 'passive',
          reasonCode: 'passive_watch'
        },
        opponent: {
          source: 'hidden_roll',
          seed: 7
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

  it('supports auto check, save, and attack success paths', () => {
    const service = createService();

    expect(
      service.resolveCheck(checksCampaign, {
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
      service.resolveSave(checksCampaign, {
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
      service.resolveAttack(checksCampaign, {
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

  it('rejects auto contests', () => {
    const service = createService();

    expect(() =>
      service.resolveContest(checksCampaign, {
        profileId: 'grapple_contest',
        actorSubject: { kind: 'character', id: 'pc-1' },
        opponentSubject: { kind: 'encounter_entity', id: 'npc-1' },
        actor: {
          source: 'auto',
          reasonCode: 'not_supported'
        },
        opponent: {
          source: 'rolled',
          seed: 7
        }
      })
    ).toThrow(/auto.*contest/i);
  });

  it('rejects auto contests before evaluating invalid contest modifiers', () => {
    const service = createChecksService(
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

    expect(() =>
      service.resolveContest(checksCampaign, {
        profileId: 'broken_contest',
        actorSubject: { kind: 'character', id: 'pc-1' },
        opponentSubject: { kind: 'encounter_entity', id: 'npc-1' },
        actor: {
          source: 'auto',
          reasonCode: 'not_supported'
        },
        opponent: {
          source: 'rolled',
          seed: 7
        }
      })
    ).toThrow('Auto resolution is not supported for contests');

    expect(() =>
      service.resolveContest(checksCampaign, {
        profileId: 'broken_contest',
        actorSubject: { kind: 'character', id: 'pc-1' },
        opponentSubject: { kind: 'encounter_entity', id: 'npc-1' },
        actor: {
          source: 'rolled',
          seed: 7
        },
        opponent: {
          source: 'auto',
          reasonCode: 'not_supported'
        }
      })
    ).toThrow('Auto resolution is not supported for contests');
  });

  it('rejects success_with_cost when the roll fails', () => {
    const service = createService();

    expect(() =>
      service.resolveCheck(checksCampaign, {
        profileId: 'stealth',
        actorSubject: { kind: 'character', id: 'pc-1' },
        actor: { source: 'rolled', seed: 19 },
        target: {
          kind: 'dc',
          value: 10,
          visibility: 'public'
        },
        requestedClassification: 'success_with_cost'
      })
    ).toThrow('success_with_cost is only valid on a successful resolution');
  });

  it('records nat_1 and nat_20 flags on rolled outcomes', () => {
    const service = createService();

    expect(
      service.resolveCheck(checksCampaign, {
        profileId: 'stealth',
        actorSubject: { kind: 'character', id: 'pc-1' },
        actor: { source: 'rolled', seed: 19 },
        target: {
          kind: 'dc',
          value: 1,
          visibility: 'public'
        }
      }).specialFlags
    ).toEqual(['nat_1']);

    expect(
      service.resolveCheck(checksCampaign, {
        profileId: 'stealth',
        actorSubject: { kind: 'character', id: 'pc-1' },
        actor: { source: 'rolled', seed: 21 },
        target: {
          kind: 'dc',
          value: 25,
          visibility: 'public'
        }
      }).specialFlags
    ).toEqual(['nat_20']);
  });
});
