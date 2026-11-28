import { vi } from 'vitest';
import { createDatabase, runMigrations } from '@storywarden/core/database';
import { SqliteCampaignRepository, SqliteSessionRepository } from '@storywarden/campaigns/testing';
import { SqliteTurnRepository, SqliteEventLog } from '@storywarden/audit/testing';
import { SqliteProgressionRepository } from '../infrastructure/persistence/sqlite-progression.repository';
import { SqliteCadenceStateRepository } from '../infrastructure/persistence/sqlite-combat-state.repository';
import { CadenceService } from '../application/combat.service';
import type { CadenceDefinitionsDocument } from '../domain/combat.types';
import { CadenceProjector } from '../application/combat-projector';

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
  const cadenceState = new SqliteCadenceStateRepository(db);
  const cadenceDefinitions = input.cadenceDefinitions ?? createCadenceDefinitions();
  const projector = new CadenceProjector(cadenceState, cadenceDefinitions);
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
