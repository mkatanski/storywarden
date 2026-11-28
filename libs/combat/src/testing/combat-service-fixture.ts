import { vi } from 'vitest';
import { createDatabase, runMigrations } from '@storywarden/core/database';
import {
  seedCampaign,
  seedSession,
  transactionRunnerOn,
  gameDatabaseOn
} from '@storywarden/core/testing';
import { SqliteTurnRepository, SqliteEventLogRepository } from '@storywarden/audit/testing';
import { SqliteProgressionRepository } from '../infrastructure/persistence/sqlite-progression.repository';
import { SqliteCombatStateRepository } from '../infrastructure/persistence/sqlite-combat-state.repository';
import { CombatService } from '../application/combat.service';
import type { CombatDefinitionsDocument } from '../domain/combat.types';
import { CombatProjector } from '../application/combat-projector';

export function createCombatDefinitions(
  overrides: Partial<CombatDefinitionsDocument> = {}
): CombatDefinitionsDocument {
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

export function seedCombatService(
  input: {
    combatDefinitions?: CombatDefinitionsDocument;
  } = {}
) {
  const db = createDatabase(':memory:');
  runMigrations(db);

  const database = gameDatabaseOn(db);
  const turns = new SqliteTurnRepository(database);
  const eventLog = new SqliteEventLogRepository(database);
  const progression = new SqliteProgressionRepository(db);
  const combatState = new SqliteCombatStateRepository(db);
  const combatDefinitions = input.combatDefinitions ?? createCombatDefinitions();
  const projector = new CombatProjector(combatState, combatDefinitions);
  const campaignId = seedCampaign(db, {
    name: 'Ashfall',
    playMode: 'solo',
    systemModuleId: 'example-fantasy',
    systemModuleVersion: '0.2.0',
    activePolicyVersion: 1
  });
  const sessionId = seedSession(db, {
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
  const service = new CombatService({
    sessionId,
    progression,
    combatState,
    projector,
    combatDefinitions,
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
    transaction: transactionRunnerOn(db)
  });

  return {
    service,
    progression,
    combatState,
    effectService,
    recoveryService,
    eventLog,
    sessionId
  };
}
