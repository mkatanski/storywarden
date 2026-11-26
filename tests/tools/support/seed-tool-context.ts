import type { PackScopedRef } from '../../../src/capabilities/types.js';
import { createEffectStateService } from '../../../src/character-state/effect-state-service.js';
import { createRecoveryService } from '../../../src/character-state/recovery-service.js';
import { createResourceStateService } from '../../../src/character-state/resource-state-service.js';
import { createDatabase, runMigrations } from '../../../src/db/database.js';
import { createCampaignRepository } from '../../../src/db/repositories/campaign-repository.js';
import { createCharacterRepository } from '../../../src/db/repositories/character-repository.js';
import { createOwnedItemRepository } from '../../../src/db/repositories/owned-item-repository.js';
import { createPreparedPowerRepository } from '../../../src/db/repositories/prepared-power-repository.js';
import { createRuntimeSubjectEffectRepository } from '../../../src/db/repositories/runtime-subject-effect-repository.js';
import { createRuntimeSubjectResourceRepository } from '../../../src/db/repositories/runtime-subject-resource-repository.js';
import { createSessionRepository } from '../../../src/db/repositories/session-repository.js';
import { createEventLog } from '../../../src/memory/event-log.js';
import { createOwnedRuntimeCollectionsService } from '../../../src/owned-runtime-collections/service.js';
import type { ToolContext } from '../../../src/tools/context.js';
import { createFakeToolContext } from './fake-tool-context.js';

/**
 * A `ToolContext` over a real in-memory database: one campaign with character `pc_1`, a second
 * campaign with `pc_2`, a `stamina` resource, and effects `fx_public`, `fx_hidden`,
 * `fx_recovery` (all on `pc_1`) and `fx_other_campaign` (on `pc_2`). Owned collections grant
 * `options.grantedPowerRefs` to every owner. Services that a test does
 * not override come from `createFakeToolContext` and throw when called.
 */
export function seedToolContext(
  overrides: Partial<ToolContext> = {},
  options: { grantedPowerRefs?: PackScopedRef[] } = {}
) {
  const db = createDatabase(':memory:');
  runMigrations(db);

  const campaigns = createCampaignRepository(db);
  const characters = createCharacterRepository(db);
  const resourceRepo = createRuntimeSubjectResourceRepository(db);
  const effectRepo = createRuntimeSubjectEffectRepository(db);
  const sessions = createSessionRepository(db);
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
  const resourceStateService = createResourceStateService({
    resourceRepo,
    resources: [
      {
        id: 'stamina',
        visibility: 'public',
        initialValue: { kind: 'fixed', value: 2 },
        maxValue: { kind: 'fixed', value: 6 }
      }
    ]
  });
  const effectStateService = createEffectStateService({
    effectRepo,
    effectDefinitions: [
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
  });
  const recoveryService = createRecoveryService({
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
  const eventLog = createEventLog(db);
  const ownedRuntimeCollections = createOwnedRuntimeCollectionsService({
    ownedItems: createOwnedItemRepository(db),
    preparedPowers: createPreparedPowerRepository(db),
    listGrantedPowerRefs: () => options.grantedPowerRefs ?? []
  });
  const ctx = createFakeToolContext({
    campaignId,
    sessionId,
    systemModuleId: 'example-fantasy',
    systemModuleVersion: '0.2.0',
    transaction,
    eventLog,
    characters,
    resourceRepo,
    effectRepo,
    resourceStateService,
    effectStateService,
    recoveryService,
    ownedRuntimeCollections,
    refreshCharacterProjection: () => null,
    ...overrides
  });

  return { ctx, db, eventLog, effectRepo, resourceRepo, sessionId, campaignId };
}
