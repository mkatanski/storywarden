import type { PackScopedRef } from '@storywarden/shared/domain';
import { AdvancementDerivedStateService } from '../application/advancement/advancement-derived-state.service';
import { CharacterScope } from '../application/characters/character-scope';
import { AdvancementGrantedPowers } from '../application/owned-collections/advancement-granted-powers';
import { OwnedCollectionLegality } from '../application/owned-collections/owned-collection-legality';
import { CharacterReconciliationRecorder } from '../application/state/character-reconciliation-recorder';
import { EffectStateService } from '../application/state/effect-state.service';
import { RecoveryStateService } from '../application/state/recovery-state.service';
import { ResourceStateService } from '../application/state/resource-state.service';
import { createDatabase, runMigrations } from '@storywarden/core/database';
import {
  seedCampaign,
  seedSession,
  transactionRunnerOn,
  gameDatabaseOn
} from '@storywarden/core/testing';
import { SqliteCharacterDerivedStateRepository } from '../infrastructure/persistence/sqlite-character-derived-state.repository';
import { SqliteCharacterRepository } from '../infrastructure/persistence/sqlite-character.repository';
import { SqliteOwnedItemRepository } from '../infrastructure/persistence/sqlite-owned-item.repository';
import { SqlitePreparedPowerRepository } from '../infrastructure/persistence/sqlite-prepared-power.repository';
import { SqliteRuntimeSubjectEffectRepository } from '../infrastructure/persistence/sqlite-runtime-subject-effect.repository';
import { SqliteRuntimeSubjectResourceRepository } from '../infrastructure/persistence/sqlite-runtime-subject-resource.repository';
import { SqliteEventLogRepository } from '@storywarden/audit/testing';
import { OwnedRuntimeCollectionsService } from '../application/owned-collections/owned-runtime-collections.service';
import { charactersCampaign, charactersSession } from './characters-contexts';
import {
  charactersSystem,
  StaticAdvancementProviders,
  StaticCharacterRulesLookups,
  StaticCharactersSystemSource
} from './characters-systems';

/**
 * The advancement provider the seeded module names. Its derived state is seeded, never compiled:
 * the seed stores each character's granted powers as the access refs of a stored document.
 */
const grantingProviders = new StaticAdvancementProviders({
  granted_powers: {
    id: 'granted_powers',
    version: '1',
    compile() {
      throw new Error('The runtime state seed stores derived state; nothing compiles it');
    }
  }
});

/**
 * Character runtime state over a real in-memory database: one campaign with character `pc_1`, a
 * second campaign with `pc_2`, a `stamina` resource, and effects `fx_public`, `fx_hidden`,
 * `fx_recovery` (all on `pc_1`) and `fx_other_campaign` (on `pc_2`). Each character's stored
 * derived state grants `options.grantedPowerRefs`. It returns the real repositories and services, the
 * first campaign and a session of it without a turn, in which reconciliations are recorded in the
 * real event log; each tool test builds its tool class's deps from the ones that class takes.
 */
export function seedRuntimeState(options: { grantedPowerRefs?: PackScopedRef[] } = {}) {
  const db = createDatabase(':memory:');
  runMigrations(db);

  const database = gameDatabaseOn(db);
  const characters = new SqliteCharacterRepository(database);
  const resourceRepo = new SqliteRuntimeSubjectResourceRepository(database);
  const effectRepo = new SqliteRuntimeSubjectEffectRepository(database);
  const campaignId = seedCampaign(db, {
    systemModuleId: 'example-fantasy',
    systemModuleVersion: '0.2.0',
    name: 'Ashfall',
    playMode: 'solo'
  });
  const otherCampaignId = seedCampaign(db, {
    systemModuleId: 'example-fantasy',
    systemModuleVersion: '0.2.0',
    name: 'Blackglass',
    playMode: 'solo'
  });
  const sessionId = seedSession(db, { id: 'session_1', campaignId, title: 'Runtime Session' });

  characters.upsert({
    id: 'pc_1',
    campaignId,
    systemModuleId: 'example-fantasy',
    systemModuleVersion: '0.2.0',
    kind: 'player',
    sheetVersion: 1,
    moduleSheet: { identity: { name: 'Nim' } },
    derivedCache: {}
  });
  characters.upsert({
    id: 'pc_2',
    campaignId: otherCampaignId,
    systemModuleId: 'example-fantasy',
    systemModuleVersion: '0.2.0',
    kind: 'player',
    sheetVersion: 1,
    moduleSheet: { identity: { name: 'Vey' } },
    derivedCache: {}
  });

  resourceRepo.upsert({
    subject: { kind: 'character', id: 'pc_1' },
    resourceId: 'stamina',
    currentValue: 2,
    maxValue: 6,
    visibility: 'public'
  });

  effectRepo.create({
    id: 'fx_public',
    subject: { kind: 'character', id: 'pc_1' },
    effectId: 'brief_haste',
    status: 'active',
    visibility: 'public',
    durationJson: JSON.stringify({ kind: 'elapsed_time', unit: 'minute', remaining: 2 }),
    stateJson: JSON.stringify({}),
    appliedAt: '2026-04-19T10:00:00.000Z'
  });
  effectRepo.create({
    id: 'fx_hidden',
    subject: { kind: 'character', id: 'pc_1' },
    effectId: 'shadow_clock',
    status: 'active',
    visibility: 'gm_hidden',
    durationJson: JSON.stringify({ kind: 'step_count', counter: 'round', remaining: 2 }),
    stateJson: JSON.stringify({}),
    appliedAt: '2026-04-19T10:01:00.000Z'
  });
  effectRepo.create({
    id: 'fx_recovery',
    subject: { kind: 'character', id: 'pc_1' },
    effectId: 'lingering_silence',
    status: 'active',
    visibility: 'gm_hidden',
    durationJson: JSON.stringify({ kind: 'indefinite' }),
    stateJson: JSON.stringify({}),
    appliedAt: '2026-04-19T10:02:00.000Z'
  });
  effectRepo.create({
    id: 'fx_other_campaign',
    subject: { kind: 'character', id: 'pc_2' },
    effectId: 'shadow_clock',
    status: 'active',
    visibility: 'gm_hidden',
    durationJson: JSON.stringify({ kind: 'step_count', counter: 'round', remaining: 2 }),
    stateJson: JSON.stringify({}),
    appliedAt: '2026-04-19T10:03:00.000Z'
  });

  const transaction = transactionRunnerOn(db);
  const systems = new StaticCharactersSystemSource(
    charactersSystem({
      advancementDerivedActorState: {
        provider: 'granted_powers',
        configPath: 'capabilities/advancement-derived-state.yaml',
        config: { canonicalAdvancementPath: '/mechanics/advancement' }
      },
      resources: {
        resources: [
          {
            id: 'stamina',
            visibility: 'public',
            initialValue: { kind: 'fixed', value: 2 },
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
            resourceChanges: [{ resourceId: 'stamina', mode: 'restore_by_amount', amount: 2 }],
            effectChanges: [{ effectId: 'lingering_silence', mode: 'remove_active' }]
          }
        ]
      },
      effects: {
        effects: [
          {
            id: 'brief_haste',
            visibility: 'public',
            exclusiveBehavior: 'reject',
            duration: { kind: 'elapsed_time', unit: 'minute', amount: 2 }
          },
          {
            id: 'shadow_clock',
            visibility: 'gm_hidden',
            exclusiveSlotKey: 'stance',
            exclusiveBehavior: 'supersede',
            duration: { kind: 'step_count', counter: 'round', amount: 2 }
          },
          {
            id: 'silver_guard',
            visibility: 'public',
            exclusiveSlotKey: 'stance',
            exclusiveBehavior: 'supersede',
            duration: { kind: 'step_count', counter: 'round', amount: 2 }
          },
          {
            id: 'veil_guard',
            visibility: 'gm_hidden',
            exclusiveSlotKey: 'stance',
            exclusiveBehavior: 'supersede',
            duration: { kind: 'step_count', counter: 'round', amount: 2 }
          },
          {
            id: 'lingering_silence',
            visibility: 'gm_hidden',
            exclusiveBehavior: 'reject',
            duration: { kind: 'indefinite' }
          }
        ]
      }
    })
  );
  const resourceStateService = new ResourceStateService(resourceRepo, systems);
  const effectStateService = new EffectStateService(effectRepo, systems);
  const recoveryService = new RecoveryStateService(
    systems,
    resourceStateService,
    effectStateService,
    transaction
  );
  const eventLog = new SqliteEventLogRepository(database);
  const characterScope = new CharacterScope(characters);
  const derivedState = new SqliteCharacterDerivedStateRepository(database);

  for (const characterId of ['pc_1', 'pc_2']) {
    derivedState.upsert({
      characterId,
      advancementState: { tracks: [] },
      document: {
        providerId: 'granted_powers',
        providerVersion: '1',
        sourceSheetVersion: 1,
        compiledAt: '2026-04-19T09:00:00.000Z',
        outputs: (options.grantedPowerRefs ?? []).map((ref) => ({
          kind: 'access_ref' as const,
          id: 'granted_power',
          ref
        }))
      }
    });
  }

  const ownedRuntimeCollections = new OwnedRuntimeCollectionsService(
    new SqliteOwnedItemRepository(database),
    new SqlitePreparedPowerRepository(database),
    new AdvancementGrantedPowers(
      new AdvancementDerivedStateService(derivedState, grantingProviders, systems)
    ),
    new OwnedCollectionLegality(characterScope, new StaticCharacterRulesLookups())
  );
  const reconciliationRecorder = new CharacterReconciliationRecorder(eventLog, resourceRepo);
  const campaign = charactersCampaign(campaignId);
  const session = charactersSession(campaign, sessionId);

  return {
    db,
    campaignId,
    sessionId,
    campaign,
    session,
    transaction,
    eventLog,
    characterScope,
    effectRepo,
    resourceRepo,
    resourceStateService,
    effectStateService,
    recoveryService,
    ownedRuntimeCollections,
    reconciliationRecorder
  };
}
