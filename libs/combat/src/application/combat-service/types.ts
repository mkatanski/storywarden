import type { EffectStateService, RecoveryStateService } from '#domains/actors/index.js';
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

export type CadenceServiceDeps = {
  sessionId: string;
  progression: Pick<ProgressionRepository, 'appendBatch'>;
  cadenceState: CadenceStateReader;
  projector: Pick<CadenceProjector, 'applyRecords' | 'buildSnapshot'>;
  cadenceDefinitions: CadenceDefinitionsDocument;
  eventLog: Pick<EventLog, 'append'>;
  listCharacterIds: () => string[];
  effectService: Pick<EffectStateService, 'evaluateEffectExpiry' | 'expireEffects'>;
  /** Applies a completed rest's recoveries; `rest_completed` subjects are always characters. */
  recoveryService: Pick<RecoveryStateService, 'applyRecovery'>;
  getEventMetadata: () => { turnId: string; policyVersionId: number } | undefined;
  transaction: TransactionRunner;
};
