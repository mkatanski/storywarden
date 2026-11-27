import type { PackScopedRef } from '#domains/rules/types.js';
import { CharacterReconciliationRecorder } from '#domains/actors/state/character-reconciliation-recorder.js';
import { EffectStateService } from '#domains/actors/state/effect-state-service.js';
import { RecoveryStateService } from '#domains/actors/state/recovery-service.js';
import { ResourceStateService } from '#domains/actors/state/resource-state-service.js';
import { createDatabase, runMigrations } from '#infra/db/database.js';
import { SqliteCampaignRepository } from '#domains/campaign/campaign-repository.js';
import { SqliteCharacterRepository } from '#domains/actors/characters/character-repository.js';
import { SqliteOwnedItemRepository } from '#domains/actors/owned-collections/owned-item-repository.js';
import { SqlitePreparedPowerRepository } from '#domains/actors/owned-collections/prepared-power-repository.js';
import { SqliteRuntimeSubjectEffectRepository } from '#domains/actors/state/runtime-subject-effect-repository.js';
import { SqliteRuntimeSubjectResourceRepository } from '#domains/actors/state/runtime-subject-resource-repository.js';
import { SqliteSessionRepository } from '#domains/campaign/sessions/session-repository.js';
import { SqliteEventLog } from '#domains/audit/event-log.js';
import { OwnedRuntimeCollectionsService } from '#domains/actors/owned-collections/service.js';
import type { ToolContext } from '#tools/context.js';
import { createFakeToolContext } from './fake-tool-context.js';

/**
 * A `ToolContext` over a real in-memory database: one campaign with character `pc_1`, a second
 * campaign with `pc_2`, a `stamina` resource, and effects `fx_public`, `fx_hidden`,
 * `fx_recovery` (all on `pc_1`) and `fx_other_campaign` (on `pc_2`). Owned collections grant
 * `options.grantedPowerRefs` to every owner. Reconciliations are recorded in the real event log,
 * without turn metadata. Services that a test does not override come from `createFakeToolContext`
 * and throw when called.
 */
export function seedToolContext(
  overrides: Partial<ToolContext> = {},
  options: { grantedPowerRefs?: PackScopedRef[] } = {}
) {
  const db = createDatabase(':memory:');
  runMigrations(db);

  const campaigns = new SqliteCampaignRepository(db);
  const characters = new SqliteCharacterRepository(db);
  const resourceRepo = new SqliteRuntimeSubjectResourceRepository(db);
  const effectRepo = new SqliteRuntimeSubjectEffectRepository(db);
  const sessions = new SqliteSessionRepository(db);
  const campaignId = campaigns.create({
    systemModuleId: 'example-fantasy',
    systemModuleVersion: '0.2.0',
    name: 'Ashfall',
    playMode: 'solo'
  });
  const otherCampaignId = campaigns.create({
    systemModuleId: 'example-fantasy',
    systemModuleVersion: '0.2.0',
    name: 'Blackglass',
    playMode: 'solo'
  });
  const sessionId = sessions.ensure({ id: 'session_1', campaignId, title: 'Runtime Session' });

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

  const transaction = <T>(work: () => T) => db.transaction(work)();
  const resourceStateService = new ResourceStateService(resourceRepo, [
    {
      id: 'stamina',
      visibility: 'public',
      initialValue: { kind: 'fixed', value: 2 },
      maxValue: { kind: 'fixed', value: 6 }
    }
  ]);
  const effectStateService = new EffectStateService(effectRepo, [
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
  ]);
  const recoveryService = new RecoveryStateService({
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
    ],
    resourceDefinitions: [{ id: 'stamina' }],
    effectDefinitions: [{ id: 'brief_haste' }, { id: 'shadow_clock' }, { id: 'lingering_silence' }],
    resourceService: resourceStateService,
    effectService: effectStateService,
    transaction
  });
  const eventLog = new SqliteEventLog(db);
  const ownedRuntimeCollections = new OwnedRuntimeCollectionsService({
    ownedItems: new SqliteOwnedItemRepository(db),
    preparedPowers: new SqlitePreparedPowerRepository(db),
    grantedPowers: { listGrantedPowerRefs: () => options.grantedPowerRefs ?? [] }
  });
  const ctx = createFakeToolContext({
    campaignId,
    sessionId,
    systemModuleId: 'example-fantasy',
    systemModuleVersion: '0.2.0',
    transaction,
    eventLog,
    characters,
    effectRepo,
    resourceStateService,
    effectStateService,
    recoveryService,
    ownedRuntimeCollections,
    refreshCharacterProjection: () => null,
    reconciliationRecorder: new CharacterReconciliationRecorder({
      sessionId,
      getEventMetadata: () => undefined,
      eventLog,
      resources: resourceRepo
    }),
    ...overrides
  });

  return { ctx, db, eventLog, effectRepo, resourceRepo, sessionId, campaignId };
}
