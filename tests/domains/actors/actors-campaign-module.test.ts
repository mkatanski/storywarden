import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, it, vi } from 'vitest';
import { expect } from '../../support/expect.js';
import { builtInAdvancementProviders } from '#use-cases/scopes/advancement-providers.js';
import { ActorsCampaignModule } from '#domains/actors/actors-campaign-module.js';
import { ActorsModule } from '#domains/actors/actors-module.js';
import type { OwnedRuntimeCollectionsLookup } from '#domains/actors/ports.js';
import { SqliteCampaignRepository } from '#domains/campaign/campaign-repository.js';
import { loadPinnedSystemModule } from '#domains/game-system/module-loader.js';
import { DEFAULT_SYSTEMS_ROOT } from '#domains/game-system/module-root.js';
import { RulesModule } from '#domains/rules/rules-module.js';
import { createDatabase, runInTransaction, runMigrations } from '#infra/db/database.js';

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function loadSystem(id: string, version: string) {
  return loadPinnedSystemModule(DEFAULT_SYSTEMS_ROOT, id, version, builtInAdvancementProviders);
}

function buildModule(
  system = loadSystem('example-fantasy', '0.2.0'),
  ownedRuntimeCollectionsLookup?: OwnedRuntimeCollectionsLookup
) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'codex-dm-actors-module-'));
  tempDirs.push(dataDir);
  const db = createDatabase(':memory:');
  runMigrations(db);
  const campaignId = new SqliteCampaignRepository(db).create({
    name: 'Ashfall',
    playMode: 'solo',
    systemModuleId: system.id,
    systemModuleVersion: system.version
  });
  const actors = new ActorsModule(db);
  const removeSubjectCombatants = vi.fn((): string[] => ['wolf']);
  const module = new ActorsCampaignModule({
    scope: {
      campaign: { id: campaignId, systemModuleId: system.id, systemModuleVersion: system.version },
      system,
      rulesPackId: `${system.id}@${system.version}`,
      dataDir,
      transaction: (work) => runInTransaction(db, work),
      advancementProviders: builtInAdvancementProviders,
      ownedRuntimeCollectionsLookup
    },
    actors,
    rules: new RulesModule(db),
    combatantRemoval: { removeSubjectCombatants }
  });

  return { campaignId, actors, module, removeSubjectCombatants };
}

describe('ActorsCampaignModule', () => {
  it('builds the advancement service only for a module with the capability', () => {
    expect(buildModule().module.advancementDerivedStateService).toBeUndefined();
    expect(
      buildModule(loadSystem('dnd5e-basic', '1.0.0')).module.advancementDerivedStateService
    ).toBeDefined();
  });

  it('checks item moves against the legality lookup only when one is given', () => {
    const moveShield = (lookup?: OwnedRuntimeCollectionsLookup) => {
      const { campaignId, module } = buildModule(undefined, lookup);
      const { characterId } = module.characterService.importLibraryCharacter({
        campaignId,
        templateId: 'apprentice-scout'
      });
      const item = module.ownedRuntimeCollections.grantItem({
        owner: { kind: 'character', id: characterId },
        itemRef: { kind: 'item', id: 'shield' },
        quantity: 1
      });

      return () =>
        module.ownedRuntimeCollections.setItemLocation({
          itemInstanceId: item.id,
          location: 'equipped'
        });
    };

    expect(moveShield()).not.toThrow();
    expect(moveShield({ isItemAssignmentLegal: () => false })).toThrow(
      'Illegal item assignment for item:shield at equipped'
    );
  });

  it("removes an encounter entity's combatants through the combatant removal port", () => {
    const { actors, module, removeSubjectCombatants } = buildModule();
    const entity = actors.encounterEntities.create({
      encounterId: 'enc_1',
      blueprintRef: { kind: 'creature', id: 'wolf' },
      displayName: 'Wolf',
      summary: ['Beast'],
      moduleState: {},
      status: 'active'
    });

    expect(module.entityInstantiation.remove({ entityId: entity.id, reasonCode: 'fled' })).toEqual({
      entityId: entity.id,
      removedCombatantIds: ['wolf']
    });
    expect(removeSubjectCombatants).toHaveBeenCalledWith('enc_1', {
      kind: 'encounter_entity',
      id: entity.id
    });
  });
});
