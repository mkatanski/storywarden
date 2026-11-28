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
import type { CadenceStateRepository } from '../../infrastructure/persistence/sqlite-combat-state.repository';
import type { ProgressionRepository } from '../../infrastructure/persistence/sqlite-progression.repository';
import type { CadenceProjector } from '../combat-projector';
import type { CadenceDefinitionsDocument } from '../../domain/combat.types';

/** The cadence state the commands and the side effects read. */
export type CadenceStateReader = Pick<
  CadenceStateRepository,
  'getEncounter' | 'listEncounterCombatants' | 'listCombatantSlots' | 'getActiveRestState'
>;

export type CadenceServiceDeps = {
  sessionId: string;
  progression: Pick<ProgressionRepository, 'appendBatch'>;
  cadenceState: CadenceStateReader;
  projector: Pick<CadenceProjector, 'applyRecords' | 'buildSnapshot'>;
  cadenceDefinitions: CadenceDefinitionsDocument;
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
