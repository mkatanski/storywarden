import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { CommandBus, CqrsModule } from '@nestjs/cqrs';
import { Test, type TestingModule } from '@nestjs/testing';
import { afterEach, describe, it, vi } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import type { RuntimeSubjectRef, SessionContext, TurnMetadata } from '@storywarden/shared/domain';
import { DatabaseModule, DatabaseOptions, GameDatabase } from '@storywarden/core/database';
import { seedCampaign, seedSession } from '@storywarden/core/testing';
import {
  AdvancementDerivedStateService,
  CharacterRulesLookups,
  CharactersModule,
  CombatantRemoval,
  EncounterEntityRepository,
  ImportCharacterCommand,
  RemoveEncounterEntityCommand,
  type OwnedRuntimeCollectionsLookup
} from '@storywarden/characters';
import {
  charactersCampaign,
  CharactersPortsModule,
  charactersSession,
  OwnedCollections,
  StaticCharacterRulesLookups
} from '@storywarden/characters/testing';
import { BuiltInAdvancementProviders } from '../../infrastructure/built-in-advancement-providers';
import { RegistryCharacterRulesLookups } from '../../infrastructure/system-sources/registry-character-rules-lookups';
import { RegistryCharactersSystemSource } from '../../infrastructure/system-sources/registry-characters-system-source';
import { RegistryRulesSystemSource } from '../../infrastructure/system-sources/registry-rules-system-source';
import { createGameSystemRegistry } from '../../testing/providers';

/** The combatant removal combat implements, recording each call and removing combatant `wolf`. */
class RecordingCombatantRemoval extends CombatantRemoval {
  readonly removed = vi.fn<
    (
      session: SessionContext,
      turn: TurnMetadata | undefined,
      encounterId: string,
      subject: RuntimeSubjectRef
    ) => string[]
  >(() => ['wolf']);

  override removeSubjectCombatants(
    session: SessionContext,
    turn: TurnMetadata | undefined,
    encounterId: string,
    subject: RuntimeSubjectRef
  ): string[] {
    return this.removed(session, turn, encounterId, subject);
  }
}

const tempDirs: string[] = [];
const openModules: TestingModule[] = [];

const exampleFantasy = { systemModuleId: 'example-fantasy', systemModuleVersion: '0.2.0' };
const dnd5eBasic = { systemModuleId: 'dnd5e-basic', systemModuleVersion: '1.0.0' };

afterEach(async () => {
  await Promise.all(openModules.splice(0).map((moduleRef) => moduleRef.close()));

  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

/**
 * `CharactersModule` on a database in a temp data directory, with its ports and the rules system
 * source bound to the registry of the repository's `systems/`, the built-in advancement providers,
 * the given rules lookups (by default the ones the registry serves) and a recording combatant
 * removal, and a campaign pinned to `example-fantasy@0.2.0`.
 */
async function compileCharactersModule(rulesLookups?: CharacterRulesLookups) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'codex-dm-characters-module-'));
  tempDirs.push(dataDir);
  const registry = createGameSystemRegistry();
  const advancementProviders = new BuiltInAdvancementProviders();
  const combatantRemoval = new RecordingCombatantRemoval();
  const moduleRef = await Test.createTestingModule({
    imports: [
      // The root module's buses: `CharactersModule`'s handlers register on them, and the rules tools
      // of the imported `RulesModule` inject them.
      CqrsModule.forRoot(),
      DatabaseModule.forRootAsync({
        useFactory: () => new DatabaseOptions(path.join(dataDir, 'game.sqlite'))
      }),
      CharactersModule,
      CharactersPortsModule.forSpec({
        systems: new RegistryCharactersSystemSource(registry),
        advancementProviders,
        rulesLookups:
          rulesLookups ?? new RegistryCharacterRulesLookups(registry, advancementProviders),
        combatantRemoval,
        rulesSystems: new RegistryRulesSystemSource(registry)
      })
    ]
  }).compile();
  // CqrsModule registers the handlers when the application bootstraps.
  await moduleRef.init();
  openModules.push(moduleRef);
  const campaignId = seedCampaign(moduleRef.get<GameDatabase>(GameDatabase).connection, {
    name: 'Ashfall',
    playMode: 'solo',
    systemModuleId: exampleFantasy.systemModuleId,
    systemModuleVersion: exampleFantasy.systemModuleVersion
  });

  return { moduleRef, campaignId, removeSubjectCombatants: combatantRemoval.removed };
}

describe('CharactersModule', () => {
  it('enables the advancement service only for a module with the capability', async () => {
    const { moduleRef, campaignId } = await compileCharactersModule();
    const advancement = moduleRef.get(AdvancementDerivedStateService);

    expect(advancement.isEnabled(charactersCampaign(campaignId, { system: exampleFantasy }))).toBe(
      false
    );
    expect(advancement.isEnabled(charactersCampaign(campaignId, { system: dnd5eBasic }))).toBe(
      true
    );
  });

  it('checks item moves against the legality lookup only when one is given', async () => {
    const moveShield = async (lookup?: OwnedRuntimeCollectionsLookup) => {
      const { moduleRef, campaignId } = await compileCharactersModule(
        new StaticCharacterRulesLookups({ ownedRuntimeCollectionsLookup: lookup })
      );
      const campaign = charactersCampaign(campaignId);
      const ownedCollections = moduleRef.get(OwnedCollections);
      const { characterId } = await moduleRef
        .get(CommandBus)
        .execute(new ImportCharacterCommand(campaign, null, 'apprentice-scout'));
      const { item } = ownedCollections.grantItem({
        owner: { kind: 'character', id: characterId },
        itemRef: { kind: 'item', id: 'shield' },
        quantity: 1
      });

      return () =>
        ownedCollections.setItemLocation(campaign, {
          itemInstanceId: item.id,
          location: 'equipped'
        });
    };

    expect(await moveShield()).not.toThrow();
    expect(await moveShield({ isItemAssignmentLegal: () => false })).toThrow(
      'Illegal item assignment for item:shield at equipped'
    );
  });

  it("removes an encounter entity's combatants through the combatant removal port", async () => {
    const { moduleRef, campaignId, removeSubjectCombatants } = await compileCharactersModule();
    const session = charactersSession(
      charactersCampaign(campaignId),
      seedSession(moduleRef.get<GameDatabase>(GameDatabase).connection, { campaignId })
    );
    const entity = moduleRef.get<EncounterEntityRepository>(EncounterEntityRepository).create({
      encounterId: 'enc_1',
      blueprintRef: { kind: 'creature', id: 'wolf' },
      displayName: 'Wolf',
      summary: ['Beast'],
      moduleState: {},
      status: 'active'
    });

    await expect(
      moduleRef
        .get(CommandBus)
        .execute(
          new RemoveEncounterEntityCommand(session, { entityId: entity.id, reasonCode: 'fled' })
        )
    ).resolves.toEqual({
      entityId: entity.id,
      removedCombatantIds: ['wolf']
    });
    expect(removeSubjectCombatants).toHaveBeenCalledWith(session, session.turn, 'enc_1', {
      kind: 'encounter_entity',
      id: entity.id
    });
  });
});
