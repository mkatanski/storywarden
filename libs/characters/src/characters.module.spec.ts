import { Injectable } from '@nestjs/common';
import { CommandBus, CqrsModule } from '@nestjs/cqrs';
import { Test, type TestingModule } from '@nestjs/testing';
import { afterEach, describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { DatabaseModule, DatabaseOptions, GameDatabase } from '@storywarden/core/database';
import { createToolRegistry } from '@storywarden/core/mcp';
import { seedCampaign, seedSession } from '@storywarden/core/testing';
import { EventLogRepository, TurnRepository } from '@storywarden/audit';
import { CharactersModule } from './characters.module';
import { AdvancementDerivedStateService } from './application/advancement/advancement-derived-state.service';
import { CharacterCreationService } from './application/characters/character-creation.service';
import { CharacterScope } from './application/characters/character-scope';
import { CharacterService } from './application/characters/character.service';
import { ApplyEffectCommand } from './application/commands/apply-effect.command';
import { SpendResourceCommand } from './application/commands/spend-resource.command';
import { EntityInstantiationService } from './application/encounter-entities/entity-instantiation.service';
import { OwnedRuntimeCollectionsService } from './application/owned-collections/owned-runtime-collections.service';
import { CharacterRepository } from './application/ports/character.repository';
import { CombatantRemoval } from './application/ports/combatant-removal.port';
import { RuntimeSubjectEffectRepository } from './application/ports/runtime-subject-effect.repository';
import { RuntimeSubjectResourceRepository } from './application/ports/runtime-subject-resource.repository';
import { RuntimeSubjectSheets } from './application/runtime-subject-sheets';
import { CharacterEffectExpiry } from './application/state/character-effect-expiry';
import { CharacterReconciliationRecorder } from './application/state/character-reconciliation-recorder';
import { CharacterStateProjectionService } from './application/state/character-state-projection.service';
import { RecoveryStateService } from './application/state/recovery-state.service';
import { DrizzleCharacterRepository } from './infrastructure/persistence/drizzle-character.repository';
import { DrizzleRuntimeSubjectEffectRepository } from './infrastructure/persistence/drizzle-runtime-subject-effect.repository';
import { DrizzleRuntimeSubjectResourceRepository } from './infrastructure/persistence/drizzle-runtime-subject-resource.repository';
import { CharacterTools } from './presenters/mcp/character.tools';
import { EffectTools } from './presenters/mcp/effect.tools';
import { EncounterEntityTools } from './presenters/mcp/encounter-entity.tools';
import { OwnedItemTools } from './presenters/mcp/owned-item.tools';
import { PowerTools } from './presenters/mcp/power.tools';
import { RecoveryTools } from './presenters/mcp/recovery.tools';
import { RuntimeStateTools } from './presenters/mcp/runtime-state.tools';
import { charactersCampaign, charactersSession } from './testing/characters-contexts';
import { CharactersPortsModule } from './testing/characters-ports';
import {
  charactersSystem,
  StaticAdvancementProviders,
  StaticCharacterRulesLookups,
  StaticCharactersSystemSource
} from './testing/characters-systems';

/**
 * A provider outside `CharactersModule` that injects every provider the module exports.
 * `moduleRef.get` finds a provider the module does not export too, so only an importer proves the
 * exports: a missing one fails the compile with "Nest can't resolve dependencies".
 */
@Injectable()
class CharactersConsumer {
  constructor(
    readonly characters: CharacterRepository,
    readonly runtimeSubjectEffects: RuntimeSubjectEffectRepository,
    readonly runtimeSubjectResources: RuntimeSubjectResourceRepository,
    readonly characterScope: CharacterScope,
    readonly advancementDerivedState: AdvancementDerivedStateService,
    readonly projection: CharacterStateProjectionService,
    readonly recovery: RecoveryStateService,
    readonly characterEffectExpiry: CharacterEffectExpiry,
    readonly reconciliationRecorder: CharacterReconciliationRecorder,
    readonly ownedRuntimeCollections: OwnedRuntimeCollectionsService,
    readonly entityInstantiation: EntityInstantiationService,
    readonly subjectSheets: RuntimeSubjectSheets,
    readonly characterService: CharacterService,
    readonly creationService: CharacterCreationService,
    readonly characterTools: CharacterTools,
    readonly ownedItemTools: OwnedItemTools,
    readonly powerTools: PowerTools,
    readonly encounterEntityTools: EncounterEntityTools,
    readonly runtimeStateTools: RuntimeStateTools,
    readonly effectTools: EffectTools,
    readonly recoveryTools: RecoveryTools
  ) {}
}

/** Combat implements the port; no character here is in an encounter. */
class NoCombatants extends CombatantRemoval {
  override removeSubjectCombatants(): string[] {
    return [];
  }
}

/** `example-fantasy@0.2.0` with one resource, one effect and one recovery that restores both. */
const system = charactersSystem({
  resources: {
    resources: [
      {
        id: 'stamina',
        visibility: 'public',
        initialValue: { kind: 'fixed', value: 4 },
        maxValue: { kind: 'fixed', value: 6 }
      }
    ],
    recoveries: [
      {
        id: 'breather',
        requirements: {
          minimumElapsed: { unit: 'minute', amount: 10 },
          interruptionsInvalidate: true
        },
        resourceChanges: [{ resourceId: 'stamina', mode: 'restore_to_max' }],
        effectChanges: [{ effectId: 'winded', mode: 'remove_active' }]
      }
    ]
  },
  effects: {
    effects: [
      {
        id: 'winded',
        visibility: 'public',
        exclusiveBehavior: 'reject',
        duration: { kind: 'step_count', counter: 'round', amount: 2 }
      }
    ]
  }
});

const openModules: TestingModule[] = [];

async function compileCharactersModule() {
  const moduleRef = await Test.createTestingModule({
    imports: [
      // The root module's buses: the module's handlers register on them, and the rules tools of the
      // imported `RulesModule` inject them.
      CqrsModule.forRoot(),
      DatabaseModule.forRootAsync({ useFactory: () => new DatabaseOptions(':memory:') }),
      CharactersPortsModule.forSpec({
        systems: new StaticCharactersSystemSource(system),
        advancementProviders: new StaticAdvancementProviders(),
        rulesLookups: new StaticCharacterRulesLookups(),
        combatantRemoval: new NoCombatants()
      }),
      CharactersModule
    ],
    providers: [CharactersConsumer]
  }).compile();
  openModules.push(moduleRef);
  // CqrsModule registers the handlers when the application bootstraps.
  await moduleRef.init();
  return moduleRef;
}

afterEach(async () => {
  await Promise.all(openModules.splice(0).map((moduleRef) => moduleRef.close()));
});

describe('CharactersModule', () => {
  it('exports the character, effect and resource repository ports, bound to their Drizzle adapters, and its services', async () => {
    const consumer = (await compileCharactersModule()).get(CharactersConsumer);

    expect(consumer.characters).toBeInstanceOf(DrizzleCharacterRepository);
    expect(consumer.runtimeSubjectEffects).toBeInstanceOf(DrizzleRuntimeSubjectEffectRepository);
    expect(consumer.runtimeSubjectResources).toBeInstanceOf(
      DrizzleRuntimeSubjectResourceRepository
    );
    expect(consumer.characterService).toBeInstanceOf(CharacterService);
    expect(consumer.creationService).toBeInstanceOf(CharacterCreationService);
  });

  it('exports its seven tool classes, each listing its tools in declaration order', async () => {
    const consumer = (await compileCharactersModule()).get(CharactersConsumer);
    const toolNames = (tools: object) =>
      createToolRegistry([tools], { turnContextAvailable: true }).tools.map((tool) => tool.name);

    expect(toolNames(consumer.characterTools)).toEqual([
      'list_characters',
      'export_character_yaml',
      'reload_character_yaml'
    ]);
    expect(toolNames(consumer.ownedItemTools)).toEqual([
      'list_owned_items',
      'grant_owned_item',
      'set_owned_item_location'
    ]);
    expect(toolNames(consumer.powerTools)).toEqual([
      'list_power_state',
      'prepare_power',
      'unprepare_power'
    ]);
    expect(toolNames(consumer.encounterEntityTools)).toEqual([
      'instantiate_encounter_entity',
      'remove_encounter_entity'
    ]);
    expect(toolNames(consumer.runtimeStateTools)).toEqual([
      'get_character_runtime_state',
      'spend_resource',
      'restore_resource',
      'set_resource_value'
    ]);
    expect(toolNames(consumer.effectTools)).toEqual([
      'apply_effect',
      'remove_effect',
      'evaluate_effect_expiry',
      'expire_effects'
    ]);
    expect(toolNames(consumer.recoveryTools)).toEqual(['apply_recovery']);
  });

  it("plays one campaign's character through the exported services and its commands, reading the definitions of its pin", async () => {
    const moduleRef = await compileCharactersModule();
    const db = moduleRef.get<GameDatabase>(GameDatabase).connection;
    const consumer = moduleRef.get(CharactersConsumer);
    const campaignId = seedCampaign(db);
    const campaign = charactersCampaign(campaignId);
    const sessionId = seedSession(db, { campaignId });
    const turn = moduleRef
      .get<TurnRepository>(TurnRepository)
      .start({ sessionId, policyVersionId: 1 });
    const session = charactersSession(campaign, sessionId, {
      turnId: turn.id,
      policyVersionId: 1
    });
    const subject = { kind: 'character' as const, id: 'pc_1' };

    consumer.characters.upsert({
      id: 'pc_1',
      campaignId,
      systemModuleId: 'example-fantasy',
      systemModuleVersion: '0.2.0',
      kind: 'player',
      sheetVersion: 1,
      moduleSheet: { identity: { name: 'Nim' } },
      derivedCache: { displayName: 'Nim', summary: [] }
    });
    const character = consumer.characterScope.require(campaign, 'pc_1');
    const reconciliation = consumer.projection.reconcileCharacterState(campaign, {
      character,
      trigger: 'startup'
    });
    consumer.reconciliationRecorder.record(session, { characterId: 'pc_1', reconciliation });
    const commandBus = moduleRef.get(CommandBus);

    await commandBus.execute(
      new SpendResourceCommand(session, {
        subject,
        resourceId: 'stamina',
        amount: 3,
        reasonCode: 'sprint'
      })
    );
    await commandBus.execute(
      new ApplyEffectCommand(session, { subject, effectId: 'winded', reasonCode: 'sprint' })
    );
    const recovery = consumer.recovery.applyRecovery(campaign, {
      subject,
      recoveryId: 'breather',
      context: { elapsed: { unit: 'minute', amount: 10 }, interrupted: false },
      reasonCode: 'rest'
    });

    expect(reconciliation.initializedResources).toEqual(['stamina']);
    expect(recovery.resourceChanges).toEqual([
      expect.objectContaining({ before: { currentValue: 1, maxValue: 6 } })
    ]);
    expect(recovery.effectChanges).toEqual([expect.objectContaining({ effectId: 'winded' })]);
    expect(consumer.subjectSheets.find(campaign, subject)).toMatchObject({
      moduleSheet: { identity: { name: 'Nim' } }
    });
    expect(consumer.advancementDerivedState.isEnabled(campaign)).toBe(false);
    expect(
      moduleRef.get<EventLogRepository>(EventLogRepository).listRecent(session.sessionId)
    ).toEqual([
      expect.objectContaining({ kind: 'effect_state_changed', turnId: turn.id }),
      expect.objectContaining({ kind: 'resource_state_changed', turnId: turn.id }),
      expect.objectContaining({
        kind: 'character_state_reconciled',
        turnId: turn.id,
        policyVersionId: 1
      })
    ]);
  });

  it('keeps every lookup inside the campaign of the call', async () => {
    const moduleRef = await compileCharactersModule();
    const db = moduleRef.get<GameDatabase>(GameDatabase).connection;
    const { characters, characterScope } = moduleRef.get(CharactersConsumer);
    const campaignId = seedCampaign(db);
    const otherCampaignId = seedCampaign(db, { name: 'Elsewhere' });

    characters.upsert({
      id: 'pc_1',
      campaignId,
      systemModuleId: 'example-fantasy',
      systemModuleVersion: '0.2.0',
      kind: 'player',
      sheetVersion: 1,
      moduleSheet: {}
    });

    expect(characterScope.find(charactersCampaign(campaignId), 'pc_1')).not.toBeNull();
    expect(characterScope.find(charactersCampaign(otherCampaignId), 'pc_1')).toBeNull();
    expect(
      characterScope.find(
        charactersCampaign(campaignId, {
          system: { systemModuleId: 'example-fantasy', systemModuleVersion: '0.1.0' }
        }),
        'pc_1'
      )
    ).toBeNull();
  });
});
