import { afterEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { getPointer } from '@storywarden/shared/util';
import { CharacterStateProjectionService } from '@storywarden/characters';
import {
  charactersCampaign,
  DrizzleRuntimeSubjectResourceRepository,
  DrizzleRuntimeSubjectStateRepository,
  StaticCharactersSystemSource
} from '@storywarden/characters/testing';
import { createDatabase, runMigrations } from '@storywarden/core/database';
import { drizzleDatabaseOn } from '@storywarden/core/testing';
import { loadSystemModule } from '../../infrastructure/system-module.loader';
import {
  ResolveAttackCommand,
  ResolveCheckCommand,
  ResolveContestCommand,
  ResolveSaveCommand,
  type CheckProfile
} from '@storywarden/checks';
import { checksSession, closeChecks, openChecks } from '@storywarden/checks/testing';
import { compileStarterDerivedCache, moduleUrl, pointerTerms } from '../../testing/srd5e-basic';
import { builtInAdvancementProviders } from '../../testing/providers';

afterEach(closeChecks);

/**
 * Every way to fill `path`'s placeholders with the values `profile`'s parameters take. An `id`
 * parameter takes values no module lists, so a profile with one needs its ids from the spec.
 */
function filledPaths(
  profile: CheckProfile,
  path: string,
  ids: Partial<Record<string, string[]>> = {}
): string[] {
  return (profile.parameters ?? []).reduce(
    (paths, parameter) => {
      const values = parameter.kind === 'enum' ? parameter.values : ids[parameter.name];

      if (!values) {
        throw new Error(`List the ids parameter ${parameter.name} of ${profile.id} takes`);
      }

      return paths.flatMap((filled) =>
        values.map((value) => filled.replaceAll(`{${parameter.name}}`, value))
      );
    },
    [path]
  );
}

/** The weapons a sheet has equipped, the ids `weapon_attack`'s `weapon` parameter takes. */
function equippedWeapons(moduleSheet: Record<string, unknown>) {
  return z
    .object({ mechanics: z.object({ equipped: z.object({ weapons: z.array(z.string()) }) }) })
    .parse(moduleSheet).mechanics.equipped.weapons;
}

/** The two starter characters as check subjects, by the ids the specs give them. */
async function openStarterChecks() {
  const system = loadSystemModule(moduleUrl, builtInAdvancementProviders);
  const fighter = compileStarterDerivedCache('ironvale-fighter.yaml');
  const cleric = compileStarterDerivedCache('briarbridge-cleric.yaml');

  return openChecks(system.resolution?.profiles ?? [], (subject) =>
    subject.id === 'fighter' ? fighter : subject.id === 'cleric' ? cleric : null
  );
}

const fighterSubject = { kind: 'character' as const, id: 'fighter' };
const clericSubject = { kind: 'character' as const, id: 'cleric' };
const autoSuccess = { source: 'auto' as const, reasonCode: 'spec' };
const dc = { kind: 'dc' as const, value: 10, visibility: 'public' as const };

describe('srd5e-basic module', () => {
  it('declares srd5e-basic runtime mechanics definitions', () => {
    const system = loadSystemModule(moduleUrl, builtInAdvancementProviders);

    expect(system.resources.resources.map((resource) => resource.id).sort()).toEqual([
      'action_surge',
      'channel_divinity',
      'hit_dice',
      'hit_points',
      'second_wind',
      'spell_slot_1',
      'spell_slot_2'
    ]);
    expect(system.effects.effects.map((effect) => effect.id).sort()).toEqual([
      'blinded',
      'charmed',
      'concentration',
      'frightened',
      'grappled',
      'incapacitated',
      'invisible',
      'paralyzed',
      'poisoned',
      'prone',
      'restrained',
      'unconscious'
    ]);
    expect(system.resolution?.profiles.map((profile) => profile.id).sort()).toEqual([
      'ability_check',
      'saving_throw',
      'skill_check',
      'spell_attack',
      'spell_save',
      'weapon_attack'
    ]);
    expect(system.cadence?.definitions.counters.map((counter) => counter.id)).toContain('round');
    expect(
      system.effects.effects.find((effect) => effect.id === 'concentration')?.duration
    ).toEqual({
      kind: 'indefinite'
    });
    expect(
      system.resolution?.profiles.find((profile) => profile.id === 'spell_save')
    ).toMatchObject({
      kind: 'contest',
      parameters: [
        {
          name: 'ability',
          kind: 'enum',
          values: ['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma']
        }
      ],
      actorModifier: {
        terms: [
          {
            label: 'Caster fixed save DC marker',
            source: 'constant',
            value: 0
          }
        ]
      },
      actorPassive: {
        terms: [
          {
            source: 'derived_cache',
            scope: 'actor',
            path: '/spellcasting/spellSaveDc'
          }
        ]
      },
      opponentModifier: {
        terms: [
          {
            source: 'derived_cache',
            scope: 'opponent',
            path: '/saves/{ability}/total'
          }
        ]
      },
      ties: 'opponent_wins'
    });
  });

  it('backs every srd5e-basic resource with a starter number, and a starter without it with its default', () => {
    const system = loadSystemModule(moduleUrl, builtInAdvancementProviders);
    const starters = ['ironvale-fighter.yaml', 'briarbridge-cleric.yaml'].map((fileName) =>
      compileStarterDerivedCache(fileName)
    );

    // A class has only its own limited features and spell slots, so a pointer may be missing for
    // one starter; then the resource's default applies. Some starter must back each pointer, so
    // a mistyped one fails here.
    for (const resource of system.resources.resources) {
      for (const source of [resource.initialValue, resource.maxValue]) {
        expect(source.kind, resource.id).toBe('character_pointer');

        if (source.kind === 'character_pointer') {
          const values = starters.map((starter) =>
            getPointer(
              source.source === 'module_sheet' ? starter.moduleSheet : starter.derivedCache,
              source.path
            )
          );

          expect(
            values.some((value) => typeof value === 'number'),
            resource.id
          ).toBe(true);
          expect(
            values.every((value) => typeof value === 'number' || source.default !== undefined),
            resource.id
          ).toBe(true);
        }
      }
    }
  });

  it('backs every srd5e-basic resolution pointer with starter derived cache numbers', () => {
    const system = loadSystemModule(moduleUrl, builtInAdvancementProviders);

    for (const fileName of ['ironvale-fighter.yaml', 'briarbridge-cleric.yaml']) {
      const actor = compileStarterDerivedCache(fileName);
      const opponent = compileStarterDerivedCache(
        fileName === 'ironvale-fighter.yaml' ? 'briarbridge-cleric.yaml' : 'ironvale-fighter.yaml'
      );

      for (const profile of system.resolution?.profiles ?? []) {
        for (const term of pointerTerms(profile)) {
          if (term.source === 'constant') {
            continue;
          }

          const subject = term.scope === 'actor' ? actor : opponent;
          const root = term.source === 'module_sheet' ? subject.moduleSheet : subject.derivedCache;
          const ids = { weapon: equippedWeapons(subject.moduleSheet) };

          for (const path of filledPaths(profile, term.path, ids)) {
            expect(getPointer(root, path), `${fileName} ${profile.id} ${path}`).toEqual(
              expect.any(Number)
            );
          }
        }
      }
    }
  });

  it("adds a Fighter's proficiency to its Strength save, but not to its Wisdom save", async () => {
    const { commandBus } = await openStarterChecks();
    const save = (ability: string) =>
      commandBus.execute(
        new ResolveSaveCommand(checksSession, {
          profileId: 'saving_throw',
          profileArguments: { ability },
          actorSubject: fighterSubject,
          actor: autoSuccess,
          target: dc
        })
      );

    // Strength 17 (+3) and the proficiency bonus (+2); Wisdom 12 (+1) alone.
    await expect(save('strength')).resolves.toMatchObject({
      profileArguments: { ability: 'strength' },
      modifiers: [{ label: 'Saving throw total', value: 5, source: 'derived_cache' }],
      total: 5
    });
    await expect(save('wisdom')).resolves.toMatchObject({
      profileArguments: { ability: 'wisdom' },
      total: 1
    });
  });

  it('adds proficiency to a skill check only for a skill the sheet records', async () => {
    const { commandBus } = await openStarterChecks();
    const check = (profileId: string, profileArguments: Record<string, string>) =>
      commandBus.execute(
        new ResolveCheckCommand(checksSession, {
          profileId,
          profileArguments,
          actorSubject: clericSubject,
          actor: autoSuccess,
          target: dc
        })
      );

    // The Acolyte's Religion: Intelligence 10 (+0) and the proficiency bonus (+2).
    await expect(check('skill_check', { skill: 'religion' })).resolves.toMatchObject({
      total: 2
    });
    // Arcana, from the same Intelligence, without proficiency.
    await expect(check('skill_check', { skill: 'arcana' })).resolves.toMatchObject({ total: 0 });
    // A plain Wisdom check (17, +3) adds no proficiency.
    await expect(check('ability_check', { ability: 'wisdom' })).resolves.toMatchObject({
      total: 3
    });
  });

  it('adds the attack bonus of the weapon the GM names, and reads none for a weapon not equipped', async () => {
    const { commandBus } = await openStarterChecks();
    const attack = (weapon: string) =>
      commandBus.execute(
        new ResolveAttackCommand(checksSession, {
          profileId: 'weapon_attack',
          profileArguments: { weapon },
          actorSubject: fighterSubject,
          opponentSubject: clericSubject,
          actor: autoSuccess
        })
      );

    // The greatsword: Strength 17 (+3) and the proficiency bonus (+2), against the Cleric's Chain
    // Shirt and Shield (13 + Dexterity 8 (-1) + 2).
    await expect(attack('greatsword')).resolves.toMatchObject({
      profileArguments: { weapon: 'greatsword' },
      modifiers: [{ label: 'Weapon attack hit bonus', value: 5, source: 'derived_cache' }],
      target: { kind: 'armor_class', value: 14 }
    });
    await expect(attack('longbow')).rejects.toThrow(
      'Resolution term "Weapon attack hit bonus" did not resolve to a number: the actor\'s derived_cache holds no number at /attacks/longbow/hitBonus (profileArguments: weapon=longbow)'
    );
  });

  it('refuses a check or save without its argument, or with one the profile does not take', async () => {
    const { commandBus, eventLog } = await openStarterChecks();
    const check = (profileId: string, profileArguments?: Record<string, string>) =>
      commandBus.execute(
        new ResolveCheckCommand(checksSession, {
          profileId,
          ...(profileArguments ? { profileArguments } : {}),
          actorSubject: clericSubject,
          actor: autoSuccess,
          target: dc
        })
      );

    await expect(check('ability_check')).rejects.toThrow(
      'Resolution profile ability_check needs profileArguments.ability: one of strength, dexterity, constitution, intelligence, wisdom, charisma'
    );
    await expect(check('skill_check', { skill: 'lockpicking' })).rejects.toThrow(
      'Resolution profile skill_check cannot take "lockpicking" for profileArguments.skill: one of acrobatics,'
    );
    await expect(check('skill_check', { ability: 'wisdom' })).rejects.toThrow(
      'Resolution profile skill_check has no parameter "ability"; it takes profileArguments skill'
    );
    expect(eventLog.events).toEqual([]);
  });

  it('reconciles starter resources from non-zero derived cache maxima where supported', () => {
    const system = loadSystemModule(moduleUrl, builtInAdvancementProviders);
    const systems = new StaticCharactersSystemSource(system);
    const campaign = charactersCampaign('campaign_1', {
      system: { systemModuleId: 'srd5e-basic', systemModuleVersion: '1.0.0' }
    });

    for (const [fileName, expected] of [
      [
        'ironvale-fighter.yaml',
        {
          hit_points: 28,
          hit_dice: 3,
          second_wind: 2,
          action_surge: 1
        }
      ],
      [
        'briarbridge-cleric.yaml',
        {
          hit_points: 27,
          hit_dice: 3,
          channel_divinity: 2,
          spell_slot_1: 4,
          spell_slot_2: 2
        }
      ]
    ] as const) {
      const db = createDatabase(':memory:');
      runMigrations(db);
      const drizzle = drizzleDatabaseOn(db);
      const resourceRepo = new DrizzleRuntimeSubjectResourceRepository(drizzle);
      const compiled = compileStarterDerivedCache(fileName);
      const projection = new CharacterStateProjectionService(
        new DrizzleRuntimeSubjectStateRepository(drizzle),
        systems
      );

      projection.reconcileCharacterState(campaign, {
        character: {
          id: fileName,
          campaignId: 'campaign_1',
          systemModuleId: 'srd5e-basic',
          systemModuleVersion: '1.0.0',
          kind: 'pc',
          sheetVersion: 1,
          moduleSheet: compiled.moduleSheet,
          derivedCache: compiled.derivedCache
        },
        trigger: 'imported'
      });

      const resources = new Map(
        resourceRepo
          .listBySubject({ kind: 'character', id: fileName })
          .map((resource) => [resource.resourceId, resource])
      );

      for (const [resourceId, maxValue] of Object.entries(expected)) {
        expect(resources.get(resourceId)?.maxValue, `${fileName} ${resourceId}`).toBe(maxValue);
      }
    }
  });

  it("models spell_save as caster passive DC against the target's rolled save of the spell's ability", async () => {
    const system = loadSystemModule(moduleUrl, builtInAdvancementProviders);
    const cleric = compileStarterDerivedCache('briarbridge-cleric.yaml');
    const fighter = compileStarterDerivedCache('ironvale-fighter.yaml');
    const { commandBus } = await openChecks(system.resolution?.profiles ?? [], (subject) => {
      if (subject.id === 'cleric') {
        return cleric;
      }

      if (subject.id === 'fighter') {
        return fighter;
      }

      return null;
    });

    const result = await commandBus.execute(
      new ResolveContestCommand(checksSession, {
        profileId: 'spell_save',
        profileArguments: { ability: 'wisdom' },
        actorSubject: {
          kind: 'character',
          id: 'cleric'
        },
        opponentSubject: {
          kind: 'character',
          id: 'fighter'
        },
        actor: {
          source: 'passive',
          reasonCode: 'spell_save_dc'
        },
        opponent: {
          source: 'rolled'
        }
      })
    );

    expect(result.sourceOfResolution).toBe('passive');
    expect(result.total).toBe(13);
    expect(result.rolls).toHaveLength(1);
    expect(result.modifiers).toEqual([
      {
        label: 'Spell save DC',
        value: 13,
        source: 'derived_cache'
      }
    ]);
    // The Fighter's Wisdom save: Wisdom 12 (+1), without proficiency.
    expect(result.opponentModifiers).toEqual([
      {
        label: 'Saving throw total',
        value: 1,
        source: 'derived_cache'
      }
    ]);
    expect(result.target).toMatchObject({
      kind: 'opposed_total',
      participant: 'opponent'
    });
  });
});
