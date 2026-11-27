import { vi } from 'vitest';
import { createDatabase, runMigrations } from '#infra/db/database.js';
import { SqliteCampaignRepository } from '#domains/campaign/campaign-repository.js';
import { SqliteSessionRepository } from '#domains/campaign/sessions/session-repository.js';
import { SqliteTurnRepository } from '#domains/audit/turn-repository.js';
import { SqliteEventLog } from '#domains/audit/event-log.js';
import { SqliteProgressionRepository } from '#domains/cadence/progression-repository.js';
import { SqliteCadenceStateRepository } from '#domains/cadence/cadence-state-repository.js';
import { CadenceService } from '#domains/cadence/service.js';
import type { CadenceDefinitionsDocument } from '#domains/cadence/types.js';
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

  const campaigns = new SqliteCampaignRepository(db);
  const sessions = new SqliteSessionRepository(db);
  const turns = new SqliteTurnRepository(db);
  const eventLog = new SqliteEventLog(db);
  const progression = new SqliteProgressionRepository(db);
  const cadenceState = new SqliteCadenceStateRepository(db) as CadenceStateStub;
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
  const service = new CadenceService({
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
