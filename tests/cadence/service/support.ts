import { vi } from 'vitest';
import { createDatabase, runMigrations } from '../../../src/db/database.js';
import { createCampaignRepository } from '../../../src/db/repositories/campaign-repository.js';
import { createSessionRepository } from '../../../src/db/repositories/session-repository.js';
import { createTurnRepository } from '../../../src/db/repositories/turn-repository.js';
import { createEventLog } from '../../../src/memory/event-log.js';
import { createProgressionRepository } from '../../../src/db/repositories/progression-repository.js';
import { createCadenceStateRepository } from '../../../src/db/repositories/cadence-state-repository.js';
import { createCadenceService } from '../../../src/cadence/service.js';
import type { CadenceDefinitionsDocument } from '../../../src/cadence/types.js';
import { createProjectorStub, type CadenceStateStub } from './projector-stub.js';

export function createCadenceDefinitions(
  overrides: Partial<CadenceDefinitionsDocument> = {}
): CadenceDefinitionsDocument {
  return {
    initiative: {
      mode: 'manual',
      ties: 'stable'
    },
    counters: [{ id: 'round' }],
    actionSlots: [
      { id: 'main', refreshOn: ['turn_started'] },
      { id: 'response', refreshOn: ['round_advanced'] }
    ],
    travelPaces: [{ id: 'steady' }, { id: 'cautious' }],
    restKinds: [{ id: 'breather', completionRecoveries: ['breather'] }],
    ...overrides
  };
}

export function seedCadenceService(
  input: {
    cadenceDefinitions?: CadenceDefinitionsDocument;
  } = {}
) {
  const db = createDatabase(':memory:');
  runMigrations(db);

  const campaigns = createCampaignRepository(db);
  const sessions = createSessionRepository(db);
  const turns = createTurnRepository(db);
  const eventLog = createEventLog(db);
  const progression = createProgressionRepository(db);
  const cadenceState = createCadenceStateRepository(db) as CadenceStateStub;
  const cadenceDefinitions = input.cadenceDefinitions ?? createCadenceDefinitions();
  const projector = createProjectorStub({ cadenceState, cadenceDefinitions });
  const campaignId = campaigns.create({
    name: 'Ashfall',
    playMode: 'solo',
    systemModuleId: 'example-fantasy',
    systemModuleVersion: '0.2.0',
    activePolicyVersion: 1
  });
  const sessionId = sessions.create({
    campaignId,
    title: 'Session 1'
  });
  const turn = turns.start({
    sessionId,
    policyVersionId: 1
  });
  const effectService = {
    evaluateEffectExpiry: vi.fn(() => ({
      expiringEffectIds: [],
      durationUpdates: []
    })),
    expireEffects: vi.fn(() => ({
      expiredEffectIds: [],
      durationUpdates: [],
      reasonCode: 'cadence_progressed'
    }))
  };
  const recoveryService = {
    applyRecovery: vi.fn(() => ({
      subject: { kind: 'character' as const, id: 'pc_1' },
      recoveryId: 'breather',
      reasonCode: 'rest_completed',
      resourceChanges: [],
      effectChanges: []
    }))
  };
  const service = createCadenceService({
    sessionId,
    progression,
    cadenceState,
    projector,
    cadenceDefinitions,
    eventLog,
    listCharacterIds: () => ['pc_1'],
    effectService: {
      evaluateEffectExpiry: effectService.evaluateEffectExpiry,
      expireEffects: effectService.expireEffects
    },
    recoveryService: {
      applyRecovery: recoveryService.applyRecovery
    },
    getEventMetadata: () => ({
      turnId: turn.id,
      policyVersionId: 1
    }),
    transaction: <T>(work: () => T) => db.transaction(work)()
  });

  return {
    service,
    progression,
    cadenceState,
    effectService,
    recoveryService,
    eventLog,
    sessionId
  };
}
