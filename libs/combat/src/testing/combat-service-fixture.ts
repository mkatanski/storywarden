import { vi } from 'vitest';
import { createDatabase, runMigrations } from '@storywarden/core/database';
import {
  seedCampaign,
  seedSession,
  transactionRunnerOn,
  gameDatabaseOn,
  drizzleDatabaseOn
} from '@storywarden/core/testing';
import { DrizzleTurnRepository, DrizzleEventLogRepository } from '@storywarden/audit/testing';
import {
  CharacterEffectExpiry,
  CharacterScope,
  EffectStateService,
  RecoveryStateService,
  ResourceStateService
} from '@storywarden/characters';
import {
  charactersSystem,
  DrizzleCharacterRepository,
  DrizzleRuntimeSubjectEffectRepository,
  DrizzleRuntimeSubjectResourceRepository,
  StaticCharactersSystemSource
} from '@storywarden/characters/testing';
import type { SessionContext } from '@storywarden/shared/domain';
import { DrizzleProgressionRepository } from '../infrastructure/persistence/drizzle-progression.repository';
import { DrizzleCombatStateRepository } from '../infrastructure/persistence/drizzle-combat-state.repository';
import { CombatService } from '../application/combat.service';
import type { CombatDefinitionsDocument } from '../domain/combat.types';
import { CombatProjector } from '../application/combat-projector';
import { combatPin, createCombatDefinitions, StaticCombatSystemSource } from './combat-systems';

/**
 * A combat service on a fresh in-memory database, with its collaborators built for real: a
 * campaign pinned to `combatPin` whose one character is `pc_1`, a session with a turn in
 * progress, and the given cadence definitions (`createCombatDefinitions()` by default). The
 * characters' effect expiry and recovery are spied on and return empty results, so a spec sees
 * what combat asks of them without the definitions they would need.
 */
export function seedCombatService(input: { definitions?: CombatDefinitionsDocument } = {}) {
  const db = createDatabase(':memory:');
  runMigrations(db);

  const database = gameDatabaseOn(db);
  const drizzle = drizzleDatabaseOn(db);
  const transaction = transactionRunnerOn(db);
  const turns = new DrizzleTurnRepository(drizzle);
  const eventLog = new DrizzleEventLogRepository(drizzle);
  const progression = new DrizzleProgressionRepository(drizzle);
  const combatState = new DrizzleCombatStateRepository(drizzle);
  const characters = new DrizzleCharacterRepository(drizzle);
  const campaignId = seedCampaign(db, {
    name: 'Ashfall',
    playMode: 'solo',
    systemModuleId: combatPin.systemModuleId,
    systemModuleVersion: combatPin.systemModuleVersion,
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
  const session: SessionContext = {
    campaignId,
    system: combatPin,
    sessionId,
    turn: { turnId: turn.id, policyVersionId: 1 }
  };

  characters.upsert({
    id: 'pc_1',
    campaignId,
    systemModuleId: combatPin.systemModuleId,
    systemModuleVersion: combatPin.systemModuleVersion,
    kind: 'player',
    sheetVersion: 1,
    moduleSheet: {}
  });

  const charactersSystems = new StaticCharactersSystemSource(charactersSystem());
  const effectStateService = new EffectStateService(
    new DrizzleRuntimeSubjectEffectRepository(drizzle),
    charactersSystems
  );
  const characterEffectExpiry = new CharacterEffectExpiry(effectStateService);
  const characterRecovery = new RecoveryStateService(
    charactersSystems,
    new ResourceStateService(
      new DrizzleRuntimeSubjectResourceRepository(drizzle),
      charactersSystems
    ),
    effectStateService,
    transaction
  );
  const effectService = {
    evaluateEffectExpiry: vi
      .spyOn(characterEffectExpiry, 'evaluateEffectExpiry')
      .mockReturnValue({ expiringEffectIds: [], durationUpdates: [] }),
    expireEffects: vi.spyOn(characterEffectExpiry, 'expireEffects').mockReturnValue({
      expiredEffectIds: [],
      durationUpdates: [],
      reasonCode: 'cadence_progressed'
    })
  };
  const recoveryService = {
    applyRecovery: vi.spyOn(characterRecovery, 'applyRecovery').mockReturnValue({
      subject: { kind: 'character', id: 'pc_1' },
      recoveryId: 'breather',
      reasonCode: 'rest_completed',
      resourceChanges: [],
      effectChanges: []
    })
  };
  const service = new CombatService(
    progression,
    combatState,
    new CombatProjector(combatState),
    eventLog,
    new StaticCombatSystemSource({
      cadence: { definitions: input.definitions ?? createCombatDefinitions() }
    }),
    new CharacterScope(characters),
    characterEffectExpiry,
    characterRecovery,
    transaction
  );

  return {
    service,
    session,
    progression,
    combatState,
    effectService,
    recoveryService,
    eventLog,
    sessionId
  };
}
