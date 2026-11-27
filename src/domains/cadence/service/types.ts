import type {
  EffectStateService,
  RecoveryApplicationResult,
  RecoveryStateService
} from '#domains/actors/index.js';
import type { EventLog } from '#domains/audit/index.js';
import type { TransactionRunner } from '#infra/db/database.js';
import type { CadenceStateRepository } from '../cadence-state-repository.js';
import type { ProgressionRepository } from '../progression-repository.js';
import type { CadenceProjector } from '../projector.js';
import type { CadenceDefinitionsDocument } from '../types.js';

/** The cadence state the commands and the side effects read. */
export type CadenceStateReader = Pick<
  CadenceStateRepository,
  'getEncounter' | 'listEncounterCombatants' | 'listCombatantSlots' | 'getActiveRestState'
>;

/**
 * Applies a completed rest's recoveries to one resting subject. It takes the input of
 * `RecoveryStateService.applyRecovery`, but may return `undefined`: composition skips subjects
 * that are not characters. Cadence ignores the result.
 *
 * Migration wrapper for SW-65: the final step replaces this with
 * `Pick<RecoveryStateService, 'applyRecovery'>` and passes the recovery service directly.
 * `rest_completed` subjects are always characters, so the adapter's other branch never runs.
 */
export interface RecoveryApplier {
  applyRecovery(
    input: Parameters<RecoveryStateService['applyRecovery']>[0]
  ): RecoveryApplicationResult | undefined;
}

export type CadenceServiceDeps = {
  sessionId: string;
  progression: Pick<ProgressionRepository, 'appendBatch'>;
  cadenceState: CadenceStateReader;
  projector: Pick<CadenceProjector, 'applyRecords' | 'buildSnapshot'>;
  cadenceDefinitions: CadenceDefinitionsDocument;
  eventLog: Pick<EventLog, 'append'>;
  listCharacterIds: () => string[];
  effectService: Pick<EffectStateService, 'evaluateEffectExpiry' | 'expireEffects'>;
  recoveryService: RecoveryApplier;
  getEventMetadata: () => { turnId: string; policyVersionId: number } | undefined;
  transaction: TransactionRunner;
};
