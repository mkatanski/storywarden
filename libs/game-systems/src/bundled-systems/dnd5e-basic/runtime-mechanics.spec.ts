import { afterEach, describe, expect, it } from 'vitest';
import { getPointer } from '@storywarden/shared/util';
import { CharacterStateProjectionService } from '@storywarden/characters';
import {
  charactersCampaign,
  DrizzleRuntimeSubjectEffectRepository,
  DrizzleRuntimeSubjectResourceRepository,
  StaticCharactersSystemSource
} from '@storywarden/characters/testing';
import { createDatabase, runMigrations } from '@storywarden/core/database';
import { drizzleDatabaseOn } from '@storywarden/core/testing';
import { loadSystemModule } from '../../infrastructure/system-module.loader';
import { ResolveContestCommand } from '@storywarden/checks';
import { checksSession, closeChecks, openChecks } from '@storywarden/checks/testing';
import { compileStarterDerivedCache, moduleUrl, pointerTerms } from '../../testing/dnd5e-basic';
import { builtInAdvancementProviders } from '../../testing/providers';

afterEach(closeChecks);

describe('dnd5e-basic module', () => {
  it('declares dnd5e-basic runtime mechanics definitions', () => {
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
            path: '/saves/default/total'
          }
        ]
      },
      ties: 'opponent_wins'
    });
  });

  it('backs every dnd5e-basic resource and resolution pointer with starter derived cache numbers', () => {
    const system = loadSystemModule(moduleUrl, builtInAdvancementProviders);

    for (const fileName of ['ironvale-fighter.yaml', 'briarbridge-cleric.yaml']) {
      const actor = compileStarterDerivedCache(fileName);
      const opponent = compileStarterDerivedCache(
        fileName === 'ironvale-fighter.yaml' ? 'briarbridge-cleric.yaml' : 'ironvale-fighter.yaml'
      );

      for (const resource of system.resources.resources) {
        for (const source of [resource.initialValue, resource.maxValue]) {
          expect(source.kind, `${fileName} ${resource.id}`).toBe('character_pointer');

          if (source.kind === 'character_pointer') {
            const root = source.source === 'module_sheet' ? actor.moduleSheet : actor.derivedCache;
            expect(getPointer(root, source.path), `${fileName} ${resource.id}`).toEqual(
              expect.any(Number)
            );
          }
        }
      }

      for (const profile of system.resolution?.profiles ?? []) {
        for (const term of pointerTerms(profile)) {
          if (term.source === 'constant') {
            continue;
          }

          const subject = term.scope === 'actor' ? actor : opponent;
          const root = term.source === 'module_sheet' ? subject.moduleSheet : subject.derivedCache;
          expect(getPointer(root, term.path), `${fileName} ${profile.id} ${term.path}`).toEqual(
            expect.any(Number)
          );
        }
      }
    }
  });

  it('keeps generic ability check and saving throw profile defaults neutral until ability selection exists', () => {
    const fighter = compileStarterDerivedCache('ironvale-fighter.yaml');
    const cleric = compileStarterDerivedCache('briarbridge-cleric.yaml');

    // The current generic profiles have no ability/save selector. Do not hide a
    // best-ability choice behind /checks/default or /saves/default.
    for (const { fileName, derivedCache } of [
      { fileName: 'ironvale-fighter.yaml', derivedCache: fighter.derivedCache },
      { fileName: 'briarbridge-cleric.yaml', derivedCache: cleric.derivedCache }
    ]) {
      expect(getPointer(derivedCache, '/checks/default/total'), fileName).toBe(0);
      expect(getPointer(derivedCache, '/saves/default/total'), fileName).toBe(0);
    }
  });

  it('reconciles starter resources from non-zero derived cache maxima where supported', () => {
    const system = loadSystemModule(moduleUrl, builtInAdvancementProviders);
    const systems = new StaticCharactersSystemSource(system);
    const campaign = charactersCampaign('campaign_1', {
      system: { systemModuleId: 'dnd5e-basic', systemModuleVersion: '1.0.0' }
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
        resourceRepo,
        new DrizzleRuntimeSubjectEffectRepository(drizzle),
        systems
      );

      projection.reconcileCharacterState(campaign, {
        character: {
          id: fileName,
          campaignId: 'campaign_1',
          systemModuleId: 'dnd5e-basic',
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

  it('models spell_save as caster passive DC against a target rolled save', async () => {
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
          source: 'rolled',
          seed: 123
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
    expect(result.opponentModifiers).toEqual([
      {
        label: 'Saving throw total',
        value: 0,
        source: 'derived_cache'
      }
    ]);
    expect(result.target).toMatchObject({
      kind: 'opposed_total',
      participant: 'opponent'
    });
  });
});
