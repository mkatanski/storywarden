import type {
  ApplyRecoveryInput,
  EffectExpiryEvaluation,
  EvaluateEffectExpiryInput,
  ExpireEffectsInput,
  ExpireEffectsResult,
  RecoveryApplicationResult
} from '@storywarden/characters';
import type { EventLogRepository } from '@storywarden/audit';
import type { TransactionRunner } from '@storywarden/core/database';
import type { CombatStateRepository } from '../../infrastructure/persistence/sqlite-combat-state.repository';
import type { ProgressionRepository } from '../../infrastructure/persistence/sqlite-progression.repository';
import type { CombatProjector } from '../combat-projector';
import type { CombatDefinitionsDocument } from '../../domain/combat.types';

/** The cadence state the commands and the side effects read. */
export type CombatStateReader = Pick<
  CombatStateRepository,
  'getEncounter' | 'listEncounterCombatants' | 'listCombatantSlots' | 'getActiveRestState'
>;

export type CombatServiceDeps = {
  sessionId: string;
  progression: Pick<ProgressionRepository, 'appendBatch'>;
  combatState: CombatStateReader;
  projector: Pick<CombatProjector, 'applyRecords' | 'buildSnapshot'>;
  combatDefinitions: CombatDefinitionsDocument;
  eventLog: Pick<EventLogRepository, 'append'>;
  listCharacterIds: () => string[];
  /** The character effect expiry, on the session's campaign. */
  effectService: {
    evaluateEffectExpiry: (input: EvaluateEffectExpiryInput) => EffectExpiryEvaluation;
    expireEffects: (input: ExpireEffectsInput) => ExpireEffectsResult;
  };
  /**
   * Applies a completed rest's recoveries, on the session's campaign; `rest_completed` subjects
   * are always characters.
   */
  recoveryService: { applyRecovery: (input: ApplyRecoveryInput) => RecoveryApplicationResult };
  getEventMetadata: () => { turnId: string; policyVersionId: number } | undefined;
  transaction: TransactionRunner;
};
